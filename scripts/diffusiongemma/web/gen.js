const D=2816,S=256,C=256,V=262144,NEG=-1e4,NL=30;
const full=i=>(i+1)%6===0;
class W{constructor(){this.w=new Worker('/web/w.bundle.js',{type:'module'});this.n=0;this.p=new Map();this.w.onmessage=({data:{id,r,e}})=>{const[a,b]=this.p.get(id);this.p.delete(id);e?b(new Error(e)):a(r)};this.w.onerror=e=>console.log('WERR '+e.message)}
 c(op,a={}){return new Promise((x,y)=>{const id=++this.n;this.p.set(id,[x,y]);this.w.postMessage({id,op,...a})})}}
const buf=async u=>await(await fetch(u)).arrayBuffer();
const f32=async u=>new Float32Array(await buf(u));
function rope(pos0,isFull){const n=isFull?256:128,d=2*n,c=new Float32Array(S*d),s=new Float32Array(S*d);for(let p=0;p<S;p++)for(let j=0;j<n;j++){const f=isFull?(j<64?1/Math.pow(1e6,2*j/512):0):1/Math.pow(1e4,2*j/256);const a=(p+pos0)*Math.fround(f);c[p*d+j]=c[p*d+j+n]=Math.cos(a);s[p*d+j]=s[p*d+j+n]=Math.sin(a)}return[c,s,d]}
function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296}}
const rel=(a,b,n=b.length)=>{let e=0,s=0;for(let i=0;i<n;i++){e+=(a[i]-b[i])**2;s+=b[i]**2}return Math.sqrt(e/s)};
window.gen=async({ids,canvas,steps=48,workers=3,threads=4,check=false,seed=1,maxRun=999,N=48,tmin=.4,tmax=.8,bound=.1,conf=.005})=>{
 const P=ids.length,R=rng(seed),T0=performance.now(),sec=()=>((performance.now()-T0)/1000).toFixed(0)+'s';
 const E=new Int8Array(await buf('/real/embed.i8')),es=await f32('/real/embed_scale.f32'),sq=Math.sqrt(D);
 const embed=(t,out,o)=>{const k=es[t]*sq,b=t*D;for(let i=0;i<D;i++)out[o+i]=E[b+i]*k};
 const sc=await(await fetch('/real/scalars.json')).json();
 const ws=Array.from({length:workers},()=>new W());await Promise.all(ws.map(w=>w.c('init',{threads})));
 const aux=new W();await aux.c('init',{threads});await aux.c('load',{key:'sc',url:'/real/selfcond.tflite'});console.log('ready '+sec());
 const em=new Float32Array(S*(C+S)).fill(NEG),dm=new Float32Array(S*(C+S));for(let q=0;q<S;q++){for(let k=0;k<=q;k++)em[q*(C+S)+C+k]=0;for(let k=P;k<C;k++)dm[q*(C+S)+k]=NEG}
 const rE={},rD={};for(const f of[0,1]){rE[f]=rope(0,f);rD[f]=rope(P,f)}
 const urls=[...Array(NL).keys()].map(i=>`/real/L${i}.tflite`).concat([0,1,2,3].map(c=>`/real/head${c}.tflite`));
 const kv=[];let tl=0,tc=0,tr=0;
 const lay=(w,key,x,r,m,ck,cv,s,kh)=>w.c('run',{key,inputs:{args_0:[x,[1,S,D]],args_1:[r[0],[1,S,1,r[2]]],args_2:[r[1],[1,S,1,r[2]]],args_3:[m,[1,1,S,C+S]],args_4:[ck,[1,kh,C,r[2]]],args_5:[cv,[1,kh,C,r[2]]],args_6:[new Float32Array([s]),[1]]}});
 // stream every stage through the workers: stage i lives on worker i%n, loaded ahead of time
 async function sweep(fn){const free=ws.map(()=>Promise.resolve()),ready=[];const arm=i=>{if(i<urls.length)ready[i]=free[i%workers].then(()=>ws[i%workers].c('load',{key:i,url:urls[i]}))};for(let i=0;i<workers;i++)arm(i);
  for(let i=0;i<urls.length;i++){const l=await ready[i];tl+=l.fetch;tc+=l.compile;await fn(i,ws[i%workers]);free[i%workers]=ws[i%workers].c('unload',{key:i});arm(i+workers)}await Promise.all(free)}
 let x=new Float32Array(S*D);ids.forEach((t,p)=>embed(t,x,p*D));
 let cur=Int32Array.from(canvas),soft=null,prev=null;const out=[];
 for(let step=0;step<Math.min(steps,maxRun);step++){const ts=performance.now();tl=tc=tr=0;
  const e=new Float32Array(S*D);cur.forEach((t,p)=>embed(t,e,p*D));
  let y=(await aux.c('run',{key:'sc',inputs:{args_0:[e,[1,S,D]],args_1:[soft||new Float32Array(S*D),[1,S,D]]}})).o.output_0;
  const lg=[];
  await sweep(async(i,w)=>{if(i>=NL){const o=await w.c('run',{key:i,inputs:{args_0:[y,[1,S,D]]}});tr+=o.ms;lg.push(o.o.output_0);return}
   const f=+full(i),kh=f?2:8,z=()=>new Float32Array(kh*C*rE[f][2]);
   if(step===0){if(check){const a=await f32(`/real/ref/y${i}.bin`);console.log(`L${i} denoiser-in err ${rel(y,a).toFixed(4)} encoder-in err ${rel(x,await f32(`/real/ref/x${i}.bin`),P*D).toFixed(4)}`)}
    const o=await lay(w,i,x,rE[f],em,z(),z(),sc.enc[i],kh);tr+=o.ms;x=o.o.output_0;kv[i]=[o.o.output_1,o.o.output_2]}
   const o=await lay(w,i,y,rD[f],dm,kv[i][0],kv[i][1],sc.dec[i],kh);tr+=o.ms;y=o.o.output_0});
  // sampler: temperature, entropy, sample, argmax, soft embedding for self-conditioning
  const temp=tmin+(tmax-tmin)*(N-step)/N,arg=new Int32Array(S),smp=new Int32Array(S),H=new Float64Array(S);soft=new Float32Array(S*D);let kept=0;const VC=V/4;
  for(let p=0;p<S;p++){let mx=-1e9;for(let c=0;c<4;c++){const L=lg[c];for(let j=p*VC;j<(p+1)*VC;j++)if(L[j]>mx){mx=L[j];arg[p]=c*VC+j-p*VC}}
   let Z=0;for(const L of lg)for(let j=p*VC;j<(p+1)*VC;j++)Z+=Math.exp((L[j]-mx)/temp);let u=R()*Z,h=0,got=-1;const th=Z*1e-6;
   for(let c=0;c<4;c++){const L=lg[c];for(let j=p*VC;j<(p+1)*VC;j++){const q=Math.exp((L[j]-mx)/temp);h+=q*(L[j]-mx)/temp;if(got<0){u-=q;if(u<=0)got=c*VC+j-p*VC}
     if(q>th){const t=c*VC+j-p*VC,k=q/Z*es[t]*sq,b=t*D,o=p*D;kept+=q/Z;for(let i=0;i<D;i++)soft[o+i]+=E[b+i]*k}}}
   smp[p]=got<0?arg[p]:got;H[p]=Math.log(Z)-h/Z}
  const order=[...H.keys()].sort((a,b)=>H[a]-H[b]);let cum=0;const nx=new Int32Array(S);let acc=0;for(const p of order){if(cum<=bound){nx[p]=smp[p];acc++}else nx[p]=Math.floor(R()*V);cum+=H[p]}
  const mean=H.reduce((a,b)=>a+b)/S,stable=prev&&arg.every((t,p)=>t===prev[p]);prev=arg;cur=nx;
  const rec={step:step+1,accepted:acc,entropy:mean,softmass:kept/S,secs:(performance.now()-ts)/1000,load:tl/1000,compile:tc/1000,run:tr/1000,argmax:[...arg]};out.push(rec);if(step===0&&check)window.lg0=lg;console.log('STEP '+JSON.stringify(rec));
  if(stable&&mean<conf)break}
 return out};
