"""Turn an fp32 export of layer.Layer (made with 1x1x1x1 placeholder experts) into a small
graph whose weights live in one blob appended after it. Returns graph bytes + a layout:
{tensor name: (offset, size)} with offsets from the start of the file."""
import numpy as np, flatbuffers
from flatbuffers import flexbuffers
from ai_edge_litert import schema_py_generated as s
A=64; al=lambda x:(x+A-1)//A*A
FC=['q_proj','k_proj','v_proj','o_proj','gate_proj','up_proj','down_proj','r_proj']
def pack4(q):  # int8 values in [-8,7] -> nibbles, low first
    q=q.reshape(-1).view(np.uint8)&15; return (q[0::2]|(q[1::2]<<4)).astype(np.uint8)
def quant_t(scale,zp,dim=0):
    x=s.QuantizationParametersT(); x.scale=np.asarray(scale,np.float32); x.zeroPoint=np.asarray(zp,np.int64); x.quantizedDimension=dim; return x
def build(fp32_bytes, dims, bits=4, block=32, fc_scales=None):
    """dims: D,E,K,mi. fc_scales: {name: [out]} per-channel scales (stored inline in the graph)."""
    m=s.ModelT.InitFromPackedBuf(fp32_bytes,0); g=m.subgraphs[0]; D,E,K,mi=dims['D'],dims['E'],dims['K'],dims['mi']
    ext={}
    def newbuf(name):
        b=s.BufferT(); b.data=None; b.offset=2; b.size=2; m.buffers.append(b); ext[name]=len(m.buffers)-1; return len(m.buffers)-1
    def newt(name,shape,ty,q=None):
        t=s.TensorT(); t.name=name; t.shape=list(shape); t.type=ty; t.buffer=newbuf(name); t.quantization=q or s.QuantizationParametersT(); g.tensors.append(t); return len(g.tensors)-1
    code=lambda op:m.operatorCodes[op.opcodeIndex]
    # FULLY_CONNECTED weights in execution order: q,k,(v),o,gate,up,down,r
    fcs=[op for op in g.operators if code(op).builtinCode==s.BuiltinOperator.FULLY_CONNECTED]
    order=sorted(range(len(fcs)),key=lambda i:i)
    def fcname(op):
        n=g.tensors[op.inputs[1]].name.decode(); return n
    names=[dims['fc_markers'][round(float(np.frombuffer(bytes(m.buffers[g.tensors[op.inputs[1]].buffer].data),np.float32)[0]))] for op in fcs]
    assert sorted(names)==sorted(dims['fc_order']),names
    for op,n in zip(fcs,names):
        t=g.tensors[op.inputs[1]]; sh=dims['fc_shapes'][n]; assert list(t.shape)==list(sh),(n,t.shape,sh)
        if fc_scales is not None and n not in fc_scales:
            op.inputs=[int(x) for x in op.inputs]; op.inputs[1]=newt(n,sh,s.TensorType.FLOAT32); continue
        sc=fc_scales[n] if fc_scales is not None else np.ones(sh[0],np.float32)
        op.inputs=[int(x) for x in op.inputs]; op.inputs[1]=newt(n,sh,s.TensorType.INT8,quant_t(sc,np.zeros(sh[0]),0))
        c=code(op); c.version=max(c.version,12)
    (mop,)=[op for op in g.operators if code(op).customCode in (b'moe','moe')]
    i=list(mop.inputs); ty=s.TensorType.INT4 if bits==4 else s.TensorType.INT8
    bl=lambda n:n//block if block else 1
    q1=lambda:quant_t([1.0],[0])
    ins=i[:3]
    for n,sh in (('gate',(mi,E,1,D)),('ff1',(mi,E,1,D)),('lin',(D,E,1,mi))):
        ins+=[newt(n,sh,ty,q1()), newt(n+'_s',(*sh[:3],bl(sh[3])),s.TensorType.FLOAT32)]
    ins.append(newt('pes',(1,1,1,E),s.TensorType.FLOAT32)); mop.inputs=ins
    mop.customOptions=list(bytes(flexbuffers.Dumps(dict(num_experts=E,num_active_experts=K,model_dim=D,hidden_dim=mi,activation='gelu_tanh',weight_type=f'int{bits}',renormalized_top_weights=True))))
    # norm weights and router scale stay float but move to the blob too
    used={int(x) for op in g.operators for x in op.inputs if x>=0}
    norms=[]
    for ti,t in enumerate(g.tensors):
        b=m.buffers[t.buffer]
        if ti in used and b.data is not None and t.type==s.TensorType.FLOAT32 and len(b.data)>=4 and t.shape is not None and int(np.prod(t.shape))>1:
            v=np.frombuffer(bytes(b.data),np.float32); mark=float(v[0]); n=dims['markers'].get(round(mark))
            if n is None: assert ti in dims.setdefault('_moe_ph',set()) or int(np.prod(t.shape))==1,(t.name,t.shape,mark)
            bi=newbuf(n); t.buffer=bi; norms.append(n)
    assert sorted(norms)==sorted(dims['markers'].values()),set(dims['markers'].values())-set(norms)
    # drop unused tensors' data
    for ti,t in enumerate(g.tensors):
        if ti not in used and t.buffer and m.buffers[t.buffer].data is not None: t.buffer=0
    nb={int(t.buffer) for t in g.tensors}
    for bi,b in enumerate(m.buffers):
        if bi not in nb and bi not in ext.values() and b.data is not None and len(b.data)>4096: b.data=None
    sizes={}
    w={4:0.5,8:1}[bits]
    for t in g.tensors:
        for n,bi in ext.items():
            if t.buffer==bi:
                c=int(np.prod(t.shape)); sizes[n]=int(c*({s.TensorType.INT4:.5,s.TensorType.INT8:1,s.TensorType.FLOAT32:4}[t.type]))
    def pack():
        fb=flatbuffers.Builder(1<<16); fb.Finish(m.Pack(fb),b'TFL3'); return bytes(fb.Output())
    for n,bi in ext.items(): m.buffers[bi].offset=1<<20; m.buffers[bi].size=sizes[n]
    base=al(len(pack())+256); off=base; lay={}
    for n,bi in ext.items(): m.buffers[bi].offset=off; lay[n]=(off,sizes[n]); off=al(off+sizes[n])
    gb=pack(); assert len(gb)<=base
    return gb.ljust(base,b'\0'),lay,off
