# standalone moe op through python LiteRT + dumps for the browser
import sys,torch,numpy as np,json,litert_torch,layer as L,surgery,flatbuffers
from flatbuffers import flexbuffers
from ai_edge_litert import schema_py_generated as s
from litert_torch.generative.layers import moe
D,E,K,mi,S,bits,block=map(int,sys.argv[1:8]); mode=sys.argv[8] if len(sys.argv)>8 else 'plain'
class M(torch.nn.Module):
    def forward(s_,x,lg):
        tw,ti=torch.topk(torch.softmax(lg,-1),K,-1); tw=tw/tw.sum(-1,keepdim=True)
        o=torch.zeros(1,1,1,1); return moe.moe_experts(x*1.0,tw,ti.to(torch.int32),o,o+1,o+2,o+3,num_experts=E,num_active_experts=K,model_dim=D,hidden_dim=mi)
torch.manual_seed(1); x=torch.randn(1,S,D); lg=torch.randn(1,S,E)*2
n=f'moe_{D}_{E}_{K}_{mi}_{S}_b{bits}_{block}'; litert_torch.convert(M(),(x,lg)).export(n+'.fp')
m=s.ModelT.InitFromPackedBuf(open(n+'.fp','rb').read(),0); g=m.subgraphs[0]
W={'gate':torch.randn(E,mi,D)*.1,'ff1':torch.randn(E,mi,D)*.1,'lin':torch.randn(E,D,mi)*.1}; pes=torch.rand(E)+.5
(mop,)=[op for op in g.operators if m.operatorCodes[op.opcodeIndex].customCode in(b'moe','moe')]
ins=[int(i) for i in mop.inputs[:3]]; deq={}
def add(nm,arr,ty,q=None):
    b=s.BufferT(); b.data=np.frombuffer(arr.tobytes(),np.uint8); m.buffers.append(b); t=s.TensorT(); t.name=nm; t.type=ty; t.buffer=len(m.buffers)-1; t.quantization=q; g.tensors.append(t); return t,len(g.tensors)-1
for nm,w in W.items():
    f=moe.flatten_expert_weight(w); sh=list(f.shape)
    if bits==32: t,i=add(nm,f.numpy(),0); t.shape=sh; ins.append(i); deq[nm]=w; continue
    q,sc=L.qblocks(f,bits,block or None); t,i=add(nm,surgery.pack4(q.numpy()) if bits==4 else q.numpy(),s.TensorType.INT4 if bits==4 else s.TensorType.INT8,surgery.quant_t([1.],[0])); t.shape=sh; ins.append(i)
    t,i=add(nm+'s',sc.numpy(),0); t.shape=[*sh[:3],sc.shape[-1]]; ins.append(i)
    d=(q.reshape(*sh[:3],sc.shape[-1],-1).float()*sc[...,None]).reshape(sh); deq[nm]=d[:,:,0].permute(1,0,2)
t,i=add('pes',pes.numpy(),0); t.shape=[1,1,1,E]; ins.append(i); mop.inputs=ins
mop.customOptions=list(bytes(flexbuffers.Dumps(dict(num_experts=E,num_active_experts=K,model_dim=D,hidden_dim=mi,activation='gelu_tanh',weight_type='fp32' if bits==32 else f'int{bits}',renormalized_top_weights=True))))
fb=flatbuffers.Builder(1<<20); fb.Finish(m.Pack(fb),b'TFL3'); open(n+'.tflite','wb').write(bytes(fb.Output()))
tw,ti=torch.topk(torch.softmax(lg,-1),K,-1); tw=tw/tw.sum(-1,keepdim=True); out=torch.zeros(1,S,D)
for t_ in range(S):
    for k in range(K):
        e=ti[0,t_,k]; h=torch.nn.functional.gelu(deq['gate'][e]@x[0,t_],approximate='tanh')*(deq['ff1'][e]@x[0,t_]); out[0,t_]+=(deq['lin'][e]@h)*tw[0,t_,k]*pes[e]
from ai_edge_litert.interpreter import Interpreter
it=Interpreter(n+'.tflite',num_threads=1); it.allocate_tensors(); r=it.get_signature_runner(); o=r(args_0=x.numpy(),args_1=lg.numpy())['output_0']
print(n,'python litert err',float(np.linalg.norm(o-out.numpy())/out.norm()))
p=n+'.tflite'; x.numpy().tofile(p+'.args_0.bin'); lg.numpy().tofile(p+'.args_1.bin'); out.numpy().tofile(p+'.output_0.bin')
json.dump({'in':{'args_0':[1,S,D],'args_1':[1,S,E]},'out':{'output_0':[1,S,D]}},open(p+'.json','w'))
