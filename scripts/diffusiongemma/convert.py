"""Range-read DiffusionGemma from Hugging Face one layer at a time, write LiteRT files,
and carry a float32 reference pass (encoder + first denoise step) through the same layers."""
from concurrent.futures import ThreadPoolExecutor
import json,struct,sys,os,time,threading,urllib.request,numpy as np,torch,torch.nn.functional as F
import layer as L, surgery
from litert_torch.generative.layers import moe
R='https://huggingface.co/google/diffusiongemma-26B-A4B-it/resolve/main/'; OUT='real'; os.makedirs(OUT,exist_ok=True)
torch.set_num_threads(4); D,S,C=2816,256,256
def rng(u,a,b):
    for k in range(5):
        try: return urllib.request.urlopen(urllib.request.Request(R+u,headers={'Range':f'bytes={a}-{b}'}),timeout=120).read()
        except Exception as e: err=e; time.sleep(2)
    raise err
idx=json.loads(urllib.request.urlopen(R+'model.safetensors.index.json').read())['weight_map']; heads={}
def head(f):
    if f not in heads:
        n=struct.unpack('<Q',rng(f,0,7))[0]; heads[f]=(8+n,json.loads(rng(f,8,7+n)))
    return heads[f]
def get(name):
    f=idx[name]; base,h=head(f); a,b=h[name]['data_offsets']; sh=h[name]['shape']
    n=b-a; step=64<<20; parts=[None]*((n+step-1)//step)
    def w(i): parts[i]=rng(f,base+a+i*step,base+a+min(n,(i+1)*step)-1)
    ts=[threading.Thread(target=w,args=(i,)) for i in range(len(parts))]
    [t.start() for t in ts]; [t.join() for t in ts]
    return torch.frombuffer(bytearray(b''.join(parts)),dtype=torch.bfloat16).reshape(sh)
def fetch(i):
    p=f'model.decoder.layers.{i}.'; sd={k:get(k) for k in idx if k.startswith(p)}
    k=f'model.encoder.language_model.layers.{i}.layer_scalar'; sd[k]=get(k); return sd
types=['full_attention' if (i+1)%6==0 else 'sliding_attention' for i in range(30)]
def q4(w,block=32):  # chunked over rows
    def one(c):
        torch.set_num_threads(1); q,s=L.qblocks(c.float(),4,block); return surgery.pack4(q.numpy()),s.numpy()
    with ThreadPoolExecutor(4) as ex: r=list(ex.map(one,w.split(32)))
    qs,ss=[a for a,_ in r],[b for _,b in r]
    return np.concatenate(qs),np.concatenate(ss)
def qfc(w):
    w=w.float(); sc=(w.abs().amax(1)/127).clamp_min(1e-9); return torch.clamp(torch.round(w/sc[:,None]),-127,127).to(torch.int8).numpy(),sc.numpy()
def write_layer(i,sd):
    full=types[i]!='sliding_attention'; nm='full' if full else 'sliding'; p=f'model.decoder.layers.{i}.'
    dims=json.load(open(f'real_{nm}.dims.json')); dims['fc_markers']={int(k):v for k,v in dims['fc_markers'].items()}; dims['markers']={int(k):v for k,v in dims['markers'].items()}
    src={'q_proj':'self_attn.q_proj','k_proj':'self_attn.k_proj','v_proj':'self_attn.v_proj','o_proj':'self_attn.o_proj','gate_proj':'mlp.gate_proj','up_proj':'mlp.up_proj','down_proj':'mlp.down_proj'}
    Q={n:qfc(sd[p+src[n]+'.weight']) for n in dims['fc_order'] if n!='r_proj'}
    data={n:v[0] for n,v in Q.items()}; data['r_proj']=sd[p+'router.proj.weight'].float().numpy()
    for a,b in L.NAMES.items(): data[b]=sd[p+a+'.weight'].float().numpy()
    for n in 'qk': data[n+'_norm']=sd[p+f'self_attn.{n}_norm.weight'].float().numpy()
    data['r_scale']=(sd[p+'router.scale'].float()*D**-.5).numpy(); data['pes']=sd[p+'router.per_expert_scale'].float().numpy()
    gu=sd[p+'experts.gate_up_proj']; ws={'gate':gu[:,:704],'ff1':gu[:,704:],'lin':sd[p+'experts.down_proj']}
    for n,w in ws.items(): data[n],data[n+'_s']=q4(moe.flatten_expert_weight(w))
    gb,lay,tot=surgery.build(open(f'real_{nm}.fp','rb').read(),dims,4,32,{n:v[1] for n,v in Q.items()})
    with open(f'{OUT}/L{i}.tmp','wb') as f:
        f.write(gb)
        for n,(o,z) in lay.items():
            b=np.ascontiguousarray(data[n]).tobytes(); assert len(b)==z,(n,len(b),z); f.seek(o); f.write(b)
        f.truncate(tot)
    os.rename(f'{OUT}/L{i}.tmp',f'{OUT}/L{i}.tflite'); return len(gb),tot
class RefMoe:  # per-expert loop, float32
    def __init__(s,sd,p): s.gu=sd[p+'experts.gate_up_proj']; s.dn=sd[p+'experts.down_proj']; s.pes=sd[p+'router.per_expert_scale'].float()
    def __call__(s,x,tw,ti,*a,**k):
        x=x[0];tw=tw[0];ti=ti[0].long(); out=torch.zeros_like(x)
        for e in ti.unique().tolist():
            t,pos=torch.where(ti==e); g,u=(x[t]@s.gu[e].float().T).chunk(2,-1)
            out.index_add_(0,t,(F.gelu(g,approximate='tanh')*u)@s.dn[e].float().T*(tw[t,pos]*s.pes[e])[:,None])
        return out[None]
def ref_layer(i,sd):
    full=types[i]!='sliding_attention'; l=L.Layer(D,16,2 if full else 8,512 if full else 256,2112,1,1,8,'fp32',None,not full)
    p=f'model.decoder.layers.{i}.'; g=lambda n:sd[p+n].float()
    for a,b in L.NAMES.items(): getattr(l,b).weight.data=g(a+'.weight')
    for n in 'qkov':
        if n=='v' and full: continue
        getattr(l,n+'_proj').weight.data=g(f'self_attn.{n}_proj.weight')
    for n in 'qk': getattr(l,n+'_norm').weight.data=g(f'self_attn.{n}_norm.weight')
    for n in('gate','up','down'): getattr(l,n+'_proj').weight.data=g(f'mlp.{n}_proj.weight')
    l.r_proj.weight.data=g('router.proj.weight'); l.r_scale.data=g('router.scale')*D**-.5; return l,RefMoe(sd,p)
def inv_freq(full):
    if full: d=128; f=1.0/(1e6**(torch.arange(0,d,2).float()/512)); return torch.cat([f,torch.zeros(256-64)])  # 'proportional' rope, checked in main
    return 1.0/(1e4**(torch.arange(0,256,2).float()/256))
def cs(pos,full):
    e=pos[:,None].float()*inv_freq(full)[None]; e=torch.cat((e,e),-1); return e.cos()[None,:,None],e.sin()[None,:,None]
def masks(P,NEG=-1e4):
    em=torch.full((1,1,S,C+S),NEG); em[0,0,:,C:]=torch.triu(torch.full((S,S),NEG),1); dm=torch.zeros(1,1,S,C+S); dm[...,P:C]=NEG; return em,dm
