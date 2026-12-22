import json,sys,numpy as np
from tokenizers import Tokenizer
import glob,os
tk=Tokenizer.from_file(glob.glob(os.path.expanduser('~/.cache/huggingface/hub/models--google--diffusiongemma*/snapshots/*/tokenizer.json'))[0])
ref=np.load('real/ref/logits.npy').argmax(-1) if len(sys.argv)<3 else None
for l in open(sys.argv[1]):
    if l.startswith('STEP'):
        r=json.loads(l[5:]); a=np.array(r['argmax']); e=[i for i,t in enumerate(a) if t in(1,106,50)]; n=e[0] if e else 256
        m='' if ref is None or r['step']>1 else f" argmax match vs fp32 ref: {(a==ref).mean():.2f} (first 30: {(a[:30]==ref[:30]).mean():.2f})"
        print(f"[{r['step']}] acc {r['accepted']} H {r['entropy']:.4f} soft {r['softmass']:.4f} {r['secs']:.0f}s (load {r['load']:.0f} compile {r['compile']:.0f} run {r['run']:.0f}){m}\n    {tk.decode(a[:n].tolist(),skip_special_tokens=False)!r}")
    elif not l.startswith('L'): print(l.strip()[:500])
