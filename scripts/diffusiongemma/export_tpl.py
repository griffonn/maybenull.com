"""fp32 export with placeholder experts and marker values, for tiny or real dims."""
import torch, litert_torch, layer as L
RMSN=['in_ln','post_attn','pre_ff','post_ff','post_ff1','post_ff2','pre_ff2']
def export(D,H,KH,hd,inter,mi,E,K,has_v,S,C,path):
    l=L.Layer(D,H,KH,hd,inter,1,1,K,'fp32',None,has_v)
    l.r_proj=torch.nn.Linear(D,E,bias=False); l.mi,l.E=mi,E
    l.gate=torch.zeros(1,1,1,1);l.ff1=torch.zeros(1,1,1,1);l.lin=torch.zeros(1,1,1,1);l.pes=torch.zeros(1,1,1,1)
    mk={}; k=0
    with torch.no_grad():
        for p in l.parameters():
            if p.dim()==2: p.copy_(torch.randn_like(p)*.01)
        fm={}
        for j,n in enumerate(['q_proj','k_proj','v_proj','o_proj','gate_proj','up_proj','down_proj','r_proj']):
            if n=='v_proj' and not has_v: continue
            getattr(l,n).weight[0,0]=200.+j; fm[200+j]=n
        for n in RMSN+['q_norm','k_norm']:
            k+=1; v=100+k; w=getattr(l,n).weight; w.copy_(torch.rand_like(w)); w[0]=v; mk[v]=n
        l.r_scale.copy_(torch.rand(D)); l.r_scale[0]=150.; mk[150]='r_scale'
    a=(torch.zeros(1,S,D),torch.zeros(1,S,1,hd),torch.zeros(1,S,1,hd),torch.zeros(1,1,S,C+S),torch.zeros(1,KH,C,hd),torch.zeros(1,KH,C,hd),torch.ones(1))
    litert_torch.convert(l.eval(),a).export(path)
    fo=['q_proj','k_proj']+(['v_proj'] if has_v else [])+['o_proj','gate_proj','up_proj','down_proj','r_proj']
    return dict(fc_markers=fm,D=D,E=E,K=K,mi=mi,markers=mk,fc_order=fo,fc_shapes={n:list(getattr(l,n).weight.shape) for n in fo})
