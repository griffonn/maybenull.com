import torch,litert_torch,numpy as np,flatbuffers,surgery,layer as L,sys
from ai_edge_litert import schema_py_generated as s
D,N=2816,65536; m=torch.load('real/misc.pt')
class H(torch.nn.Module):
    def __init__(h): super().__init__(); h.n=L.RMS(D); h.f=torch.nn.Linear(D,N,bias=False)
    def forward(h,x): return torch.tanh(h.f(h.n(x))*(1/30))*30
class SC(torch.nn.Module):
    def __init__(h):
        super().__init__(); h.pre=L.RMS(D); h.post=L.RMS(D,scale=False)
        for n,a,b in(('gate',D,2112),('up',D,2112),('down',2112,D)): setattr(h,n,torch.nn.Linear(a,b,bias=False))
    def forward(h,e,z):
        x=h.pre(z); return h.post(e+h.down(torch.nn.functional.gelu(h.gate(x),approximate='tanh')*h.up(x)))
sc=SC(); sc.pre.weight.data=m['pre_norm'].float()
for n in('gate','up','down'): getattr(sc,n).weight.data=m[n+'_proj'].float()
litert_torch.convert(sc.eval(),(torch.zeros(1,256,D),torch.zeros(1,256,D))).export('real/selfcond.tflite')
h=H(); h.n.weight.data=m['norm'].float(); litert_torch.convert(h.eval(),(torch.zeros(1,256,D),)).export('real/head.fp')
E=np.memmap('real/embed.i8',np.int8,'r').reshape(262144,D); es=np.fromfile('real/embed_scale.f32',np.float32); fp=open('real/head.fp','rb').read()
for c in range(4):
    mo=s.ModelT.InitFromPackedBuf(fp,0); g=mo.subgraphs[0]
    (op,)=[o for o in g.operators if mo.operatorCodes[o.opcodeIndex].builtinCode==s.BuiltinOperator.FULLY_CONNECTED]; mo.operatorCodes[op.opcodeIndex].version=12
    t=g.tensors[op.inputs[1]]; old=np.frombuffer(bytes(mo.buffers[t.buffer].data),np.float32); fac=float(np.median(old[:4096]/h.f.weight.detach().numpy().reshape(-1)[:4096])) if c==0 else fac
    t.type=s.TensorType.INT8; t.quantization=surgery.quant_t(es[c*N:(c+1)*N]*fac,np.zeros(N),0); b=mo.buffers[t.buffer]; b.data=None
    def pack(): fb=flatbuffers.Builder(1<<20); fb.Finish(mo.Pack(fb),b'TFL3'); return bytes(fb.Output())
    b.offset=1<<24; b.size=N*D; base=surgery.al(len(pack())+256); b.offset=base; gb=pack().ljust(base,b'\0')
    with open(f'real/head{c}.tflite','wb') as f: f.write(gb); f.write(E[c*N:(c+1)*N].tobytes())
print('scalar folded into FC weights:',fac)
