import json,numpy as np
s=[json.load(open(f'real/L{i}.json')) for i in range(30)]
json.dump({'enc':[a['enc'] for a in s],'dec':[a['dec'] for a in s]},open('real/scalars.json','w'))
for i in range(31):
    for n in 'xy': np.load(f'real/ref/{n}{i}.npy').astype(np.float32).tofile(f'real/ref/{n}{i}.bin')
print('total GB',sum(a['total'] for a in s)/1e9,'enc==dec scalars',sum(a['enc']==a['dec'] for a in s),'of 30')
