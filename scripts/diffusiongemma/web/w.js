import * as lrt from '@litertjs/core';
const nat=typeof self.importScripts==='function'?self.importScripts.bind(self):null; // same shim as src/gmr/litert-worker.js
self.importScripts=(...u)=>{for(const url of u){if(nat){try{nat(url);continue}catch(e){if(!(e instanceof TypeError))throw e}}const x=new XMLHttpRequest();x.open('GET',url,false);x.send();(0,eval)(x.responseText+'\n//# sourceURL='+url)}};
// Emscripten's threaded build spawns pthreads from self.location; inside a worker that is this bundle, so point it at the runtime.
const NW=self.Worker;self.Worker=function(u,o){return String(u)===self.location.href?new NW(location.origin+'/lrt/wasm/litert_wasm_threaded_internal.js',{name:o?.name}):new NW(u,o)};
const models=new Map();
const ops={
 async init({threads}){self.Module={locateFile:f=>new URL('/lrt/wasm/'+f,location.origin).href};await lrt.loadLiteRt(location.origin+'/lrt/wasm/',{threads:threads>1});self.nt=threads;return {}},
 async load({key,url}){const t0=performance.now();let b=new Uint8Array(await(await fetch(url)).arrayBuffer());const t1=performance.now();const m=await lrt.loadAndCompile(b,{accelerator:'wasm',cpuOptions:{numThreads:self.nt}});models.set(key,m);return{fetch:t1-t0,compile:performance.now()-t1}},
 async run({key,inputs}){const m=models.get(key),T={},t=performance.now();for(const[k,[d,s]]of Object.entries(inputs))T[k]=new lrt.Tensor(d,s);const o=await m.run(T),r={};for(const[k,x]of Object.entries(o)){r[k]=x.toTypedArray().slice();x.delete()}for(const x of Object.values(T))if(!x.deleted)x.delete();return{o:r,ms:performance.now()-t}},
 async unload({key}){models.get(key)?.delete();models.delete(key);return{}}};
self.onmessage=async({data:{id,op,...a}})=>{try{const r=await ops[op](a);self.postMessage({id,r},op==='run'?Object.values(r.o).map(x=>x.buffer):[])}catch(e){self.postMessage({id,e:String(e&&e.message||e).slice(0,800)})}};
