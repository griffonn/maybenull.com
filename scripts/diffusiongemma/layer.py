"""One DiffusionGemma transformer layer, shared by the causal encoder pass and the
bidirectional denoiser pass. Everything that differs between the two is an input."""
import torch, torch.nn as nn, torch.nn.functional as F
from litert_torch.generative.layers import moe

class RMS(nn.Module):
    def __init__(s, d, eps=1e-6, scale=True):
        super().__init__(); s.eps=eps; s.weight = nn.Parameter(torch.ones(d)) if scale else None
    def forward(s, x):
        x = x * torch.rsqrt(x.pow(2).mean(-1, keepdim=True) + s.eps)
        return x * s.weight if s.weight is not None else x

def rot(x, cos, sin):  # x [1,S,H,d]; cos/sin [1,S,1,d]
    a, b = x.chunk(2, -1)
    return x*cos + torch.cat((-b, a), -1)*sin

def qblocks(w, bits, block):
    """symmetric blockwise quant over the last dim -> int8 tensor, scales [..., blocks]"""
    *lead, n = w.shape; b = block or n
    v = w.reshape(*lead, n//b, b); lo = 2**(bits-1)
    # signed-max scaling (like GGUF Q4_0): the largest-|x| entry maps to -lo exactly
    i = v.abs().argmax(-1, keepdim=True); m = v.gather(-1, i)
    s = m / -lo; s = torch.where(s == 0, torch.full_like(s, 1e-9), s)
    q = torch.clamp(torch.round(v/s), -lo, lo-1)
    neg = s < 0      # keep scales positive: fall back to abs-max / (lo-1) there
    s2 = (m.abs()/(lo-1)).clamp_min(1e-9); q2 = torch.clamp(torch.round(v/s2), -(lo-1), lo-1)
    # choose the lower-error positive-scale option per block
    s1 = (m.abs()/lo).clamp_min(1e-9); q1 = torch.clamp(torch.round(v/s1), -lo, lo-1)
    e1 = ((q1*s1-v)**2).sum(-1, keepdim=True); e2 = ((q2*s2-v)**2).sum(-1, keepdim=True)
    pick = e1 < e2
    q = torch.where(pick, q1, q2); s = torch.where(pick, s1, s2)
    return q.reshape(w.shape).to(torch.int8), s.squeeze(-1)

class Layer(nn.Module):
    def __init__(s, D, H, KH, hd, inter, moe_inter, E, K, wtype='fp32', block=None, has_v=True):
        super().__init__()
        s.D,s.H,s.KH,s.hd,s.E,s.K,s.mi,s.wtype,s.block = D,H,KH,hd,E,K,moe_inter,wtype,block
        L = lambda i,o: nn.Linear(i,o,bias=False)
        s.q_proj,s.k_proj,s.o_proj = L(D,H*hd),L(D,KH*hd),L(H*hd,D)
        s.v_proj = L(D,KH*hd) if has_v else None
        s.q_norm,s.k_norm,s.v_norm = RMS(hd),RMS(hd),RMS(hd,scale=False)
        s.gate_proj,s.up_proj,s.down_proj = L(D,inter),L(D,inter),L(inter,D)
        for n in ('in_ln','post_attn','pre_ff','post_ff','post_ff1','post_ff2','pre_ff2'): setattr(s,n,RMS(D))
        s.r_norm = RMS(D,scale=False); s.r_proj = L(D,E); s.r_scale = nn.Parameter(torch.ones(D))
        s.register_buffer('pes', torch.ones(1,1,1,E))
        shp = {'gate':(moe_inter,E,1,D),'ff1':(moe_inter,E,1,D),'lin':(D,E,1,moe_inter)}
        for n,sh in shp.items():
            if wtype=='fp32': s.register_buffer(n, torch.zeros(sh))
            else:
                s.register_buffer(n, torch.zeros(sh,dtype=torch.int8))
                s.register_buffer(n+'_s', torch.ones(*sh[:3], sh[3]//block if block else 1))
    def forward(s, x, cos, sin, mask, ck, cv, lscale):
        B,S,_ = x.shape
        h = s.in_ln(x)
        q = rot(s.q_norm(s.q_proj(h).reshape(1,S,s.H,s.hd)),cos,sin).transpose(1,2)
        kr = s.k_proj(h).reshape(1,S,s.KH,s.hd)
        vr = s.v_proj(h).reshape(1,S,s.KH,s.hd) if s.v_proj is not None else kr
        k = rot(s.k_norm(kr),cos,sin).transpose(1,2); v = s.v_norm(vr).transpose(1,2)
        K_,V_ = torch.cat((ck,k),2), torch.cat((cv,v),2)       # [1,KH,C+S,hd]
        G = s.H//s.KH; T = K_.shape[2]
        # grouped attention without materialising repeat_kv
        q = q.reshape(s.KH, G*S, s.hd)
        a = torch.matmul(q, K_.reshape(s.KH,T,s.hd).transpose(1,2)).reshape(s.KH,G,S,T) + mask
        a = torch.softmax(a,-1).reshape(s.KH,G*S,T)
        o = torch.matmul(a, V_.reshape(s.KH,T,s.hd)).reshape(1,s.H,S,s.hd).transpose(1,2).reshape(1,S,s.H*s.hd)
        x = x + s.post_attn(s.o_proj(o))
        r = x; h = s.pre_ff(x)
        h1 = s.post_ff1(s.down_proj(F.gelu(s.gate_proj(h),approximate='tanh')*s.up_proj(h)))
        p = torch.softmax(s.r_proj(s.r_norm(r)*s.r_scale),-1)
        tw,ti = torch.topk(p,s.K,-1); tw = tw/tw.sum(-1,keepdim=True)
        kw = {} if s.wtype=='fp32' else dict(ff_gate_scale=s.gate_s,ff1_scale=s.ff1_s,linear_scale=s.lin_s)
        h2 = moe.moe_experts(s.pre_ff2(r), tw, ti.to(torch.int32), s.gate, s.ff1, s.lin, s.pes,
             num_experts=s.E,num_active_experts=s.K,model_dim=s.D,hidden_dim=s.mi,weight_type=s.wtype,**kw)
        x = (r + s.post_ff(h1 + s.post_ff2(h2)))*lscale
        return x, k, v

NAMES = {'input_layernorm':'in_ln','post_attention_layernorm':'post_attn','pre_feedforward_layernorm':'pre_ff',
 'post_feedforward_layernorm':'post_ff','post_feedforward_layernorm_1':'post_ff1','post_feedforward_layernorm_2':'post_ff2',
 'pre_feedforward_layernorm_2':'pre_ff2'}
def load(layer, sd, prefix):
    """sd: dict of tensors; float32 in, experts quantised on the way"""
    g = lambda n: sd[prefix+n].float()
    with torch.no_grad():
        for a,b in NAMES.items(): getattr(layer,b).weight.data = g(a+'.weight')
        for n in 'qkov':
            if n=='v' and layer.v_proj is None: continue
            getattr(layer,n+'_proj').weight.data = g(f'self_attn.{n}_proj.weight')
        layer.q_norm.weight.data=g('self_attn.q_norm.weight'); layer.k_norm.weight.data=g('self_attn.k_norm.weight')
        for n in ('gate','up','down'): getattr(layer,n+'_proj').weight.data=g(f'mlp.{n}_proj.weight')
        layer.r_proj.weight.data=g('router.proj.weight'); layer.r_scale.data=g('router.scale')*(layer.D**-0.5)
        layer.pes.data=g('router.per_expert_scale').reshape(1,1,1,-1)
        gu=g('experts.gate_up_proj'); parts={'gate':gu[:,:layer.mi],'ff1':gu[:,layer.mi:],'lin':g('experts.down_proj')}
        for n,w in parts.items():
            w = moe.flatten_expert_weight(w)
            if layer.wtype=='fp32': getattr(layer,n).data=w
            else:
                q,sc=qblocks(w, int(layer.wtype[3:]), layer.block)
                getattr(layer,n).data=q; getattr(layer,n+'_s').data=sc.reshape(getattr(layer,n+'_s').shape)
    return layer
