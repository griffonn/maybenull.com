# tokenise the demo prompt, check rope against transformers, write embedding + self-conditioning
import convert as K,torch,numpy as np,json
from transformers import AutoTokenizer,AutoConfig
from transformers.models.diffusion_gemma.modeling_diffusion_gemma import DiffusionGemmaTextRotaryEmbedding as Ro
c=AutoConfig.from_pretrained('google/diffusiongemma-26B-A4B-it').text_config; r=Ro(c)
for t,f in(('full_attention',1),('sliding_attention',0)):
    a,b=r(torch.zeros(1),torch.arange(300)[None],t); x,y=K.cs(torch.arange(300),f); print(t,a.shape,x.shape,(a[0]-x[0,:,0]).abs().max(),(b[0]-y[0,:,0]).abs().max(),getattr(r,t+'_attention_scaling'))
tk=AutoTokenizer.from_pretrained('google/diffusiongemma-26B-A4B-it')
ids=tk.apply_chat_template([{'role':'user','content':'Why is the sky blue? Answer in two sentences.'}],add_generation_prompt=True,tokenize=True,return_dict=False)
print(len(ids),repr(tk.decode(ids))); g=torch.Generator().manual_seed(0); canvas=torch.randint(0,262144,(256,),generator=g)
json.dump({'ids':ids,'canvas':canvas.tolist()},open('real/prompt.json','w'))
E=K.get('model.decoder.embed_tokens.weight'); print(E.shape)
q=np.empty((262144,2816),np.int8); s=np.empty(262144,np.float32)
for a in range(0,262144,16384): q[a:a+16384],s[a:a+16384]=K.qfc(E[a:a+16384])
q.tofile('real/embed.i8'); s.tofile('real/embed_scale.f32')
torch.save({'E_rows':E[torch.tensor(ids+canvas.tolist())].clone(),'norm':K.get('model.decoder.norm.weight'),**{n:K.get(f'model.decoder.self_conditioning.{n}.weight') for n in('pre_norm','gate_proj','up_proj','down_proj')}},'real/misc.pt'); print('ok')
