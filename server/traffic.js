import {randomUUID} from 'node:crypto';
import {createTrafficMeter} from './traffic-meter.js';
import {initTraffic,addTraffic} from './traffic-store.js';

const interval=15000;
const dayStart=time=>Math.floor((time+8*3600000)/86400000)*86400000-8*3600000;

// One writer per run. Once sent, a sample must remain identical on retries
// because a lost reply does not tell us whether PostgreSQL committed it.
export function trafficWriter(save){
 const runId=randomUUID(),queue=[];
 let sequence=0,writing;
 async function drain(){
  while(queue.length){
   const entry=queue[0];
   entry.sequence??=++sequence;
   await save(entry);
   queue.shift();
  }
 }
 return function write(at,delta){
  const tail=queue.at(-1);
  if(tail&&!tail.sequence&&dayStart(+tail.at)===dayStart(+at)){
   for(const key of Object.keys(delta))tail[key]=(tail[key]||0)+delta[key];
   tail.at=at;
  }else queue.push({runId,at,...delta});
  if(!writing)writing=drain().finally(()=>{writing=null;});
  return writing;
 };
}

export async function startTraffic(db){
 await initTraffic(db);
 const meter=createTrafficMeter();
 const write=trafficWriter(entry=>addTraffic(db,entry));
 let timer,last=Date.now();
 const report=()=>console.error('流量统计写入失败，将在下次采样时重试');
 function tick(){
  const now=Date.now();
  // Align the last interval with midnight in Beijing. The interval that
  // finishes at 00:00 belongs to the preceding day.
  const at=last<dayStart(now)?dayStart(now)-1:now;
  void write(new Date(at),meter.sample()).catch(report);
  if(at!==now)void write(new Date(now),meter.sample()).catch(report);
  last=now;
  timer=setTimeout(tick,interval-now%interval);
  timer.unref();
 }
 tick();
 return async()=>{
  clearTimeout(timer);
  try{await write(new Date(),meter.stop());}
  catch{
   try{await write(new Date(),meter.sample());}
   catch{console.error('流量统计关闭时存在未写入的采样');}
  }
 };
}
