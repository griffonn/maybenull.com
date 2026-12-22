import convert as K,torch,json,time,os,numpy as np
from concurrent.futures import ThreadPoolExecutor
torch.set_num_threads(3); pr=json.load(open('real/prompt.json')); P=len(pr['ids']); S,C=256,256
m=torch.load('real/misc.pt'); emb=m['E_rows'].float()*(2816**.5)
rms=lambda x:x*torch.rsqrt(x.pow(2).mean(-1,keepdim=True)+1e-6)
x=torch.zeros(1,S,2816); x[0,:P]=emb[:P]
y=rms(emb[P:][None])   # no self-conditioning on step 1: signal is zero -> post_norm(embeds)
em,dm=K.masks(P); os.makedirs('real/ref',exist_ok=True)
i0=max(int(f[1:-4]) for f in os.listdir('real/ref') if f[0]=='y'); 
if os.path.exists('real/ref/y1.npy'): x,y=(torch.from_numpy(np.load(f'real/ref/{n}{i0}.npy')) for n in 'xy')
print('resume at',i0,flush=True); ex=ThreadPoolExecutor(1); fut=ex.submit(K.fetch,i0)
with torch.no_grad():
  for i in range(i0,30):
    t0=time.time(); sd=fut.result(); fut=ex.submit(K.fetch,i+1) if i<29 else None; t1=time.time()
    g,tot=K.write_layer(i,sd); t2=time.time()
    torch.set_num_threads(4); full=K.types[i]!='sliding_attention'; l,mo=K.ref_layer(i,sd); K.L.moe.moe_experts=mo
    kh,hd=(2,512) if full else (8,256); z=torch.zeros(1,kh,C,hd)
    es=sd[f'model.encoder.language_model.layers.{i}.layer_scalar'].float().reshape(1); ds=sd[f'model.decoder.layers.{i}.layer_scalar'].float().reshape(1)
    np.save(f'real/ref/x{i}.npy',x.numpy()); np.save(f'real/ref/y{i}.npy',y.numpy()); json.dump({'enc':es.item(),'dec':ds.item(),'graph':g,'total':tot},open(f'real/L{i}.json','w'))
    x,k,v=l(x,*K.cs(torch.arange(S),full),em,z,z,es); y,_,_=l(y,*K.cs(torch.arange(S)+P,full),dm,k,v,ds)
    print(i,K.types[i],'fetch %.0f quant %.0f ref %.0f'%(t1-t0,t2-t1,time.time()-t2),'MB',tot//10**6,'scalars',es.item(),ds.item(),'|x|',x[0,:P].pow(2).mean().sqrt().item(),'|y|',y.pow(2).mean().sqrt().item(),flush=True)
    del sd,l,mo
np.save('real/ref/x30.npy',x.numpy()); np.save('real/ref/y30.npy',y.numpy())
E=torch.from_numpy(np.memmap('real/embed.i8',np.int8,'r').reshape(262144,2816)); s=torch.from_numpy(np.fromfile('real/embed_scale.f32',np.float32))
h=rms(y[0])*m['norm'].float(); lg=torch.cat([h@(E[a:a+16384].float()*s[a:a+16384,None]).T for a in range(0,262144,16384)],1); lg=torch.tanh(lg/30)*30
np.save('real/ref/logits.npy',lg.numpy()); from transformers import AutoTokenizer; tk=AutoTokenizer.from_pretrained('google/diffusiongemma-26B-A4B-it')
print('ARGMAX step1:',repr(tk.decode(lg.argmax(-1).tolist()))[:900],'entropy',torch.distributions.Categorical(logits=lg/.8).entropy().mean().item())
