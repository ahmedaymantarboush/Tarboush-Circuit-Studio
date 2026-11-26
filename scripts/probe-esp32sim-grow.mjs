import fs from 'node:fs';
import { setMemoryMax } from './wasm-limits.mjs';
const raw=new Uint8Array(fs.readFileSync(process.env.HOME+'/spike/esp32sim/web/wasm/esp32sim.wasm'));
const bytes=setMemoryMax(raw,400);
for (const [board,flash,psram] of [['esp32c3',4,0],['none',16,8],['esp32',16,4]]) {
  const logs=[]; let w; const {instance}=await WebAssembly.instantiate(bytes,{env:{host_jit_compile:()=>0,host_jit_release:()=>{},host_log:(p,n)=>logs.push(Buffer.from(w.memory.buffer,p,n).toString()),host_profile_now:()=>performance.now()}});
  w=instance.exports; const e=new TextEncoder().encode(board); const p=w.esp32sim_alloc(e.length); new Uint8Array(w.memory.buffer).set(e,p);
  let h; try{h=w.esp32sim_new(p,e.length,flash,psram);}catch(x){h='THROW '+x.constructor.name+': '+x.message}
  console.log(board,flash,psram,'->',h,'pages',w.memory.buffer.byteLength/65536,'logs',JSON.stringify(logs).slice(0,200));
  // can the instance still be used after the failure?
  try { const q=w.esp32sim_alloc(16); console.log('  alloc after failure ->', q); } catch(x){ console.log('  alloc after failure THROWS', x.constructor.name+': '+x.message); }
}
