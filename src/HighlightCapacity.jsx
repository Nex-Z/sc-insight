import React,{useEffect,useState} from 'react';
import {startVisiblePoll} from './visible-poll.js';
export default function HighlightCapacity({throttled}){
 const [data,setData]=useState(null),[value,setValue]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  const {signal}=controller;
  async function load(){
   try{
    const r=await fetch('/api/highlights/capacity',{signal});
    const j=await r.json();
    if(!r.ok)throw Error(j.error);
    if(!signal.aborted)setData(j);
   }catch(e){if(!signal.aborted)setMessage(e.message);}
  }
  const stop=startVisiblePoll(load,throttled?0:30000);
  return()=>{stop();controller.abort();};
 },[throttled]);
 return <section className="panel"><h2>高光录制容量</h2><p className="footnote">{data?`当前占用 ${data.active} / ${data.concurrency} 路 · ${data.waiting} 位主播等待`:'正在读取…'}</p><form className="directory-filters" onSubmit={async e=>{e.preventDefault();setBusy(true);setMessage('');try{const r=await fetch('/api/highlights/capacity',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({concurrency:Number(value??data.concurrency)})});const j=await r.json();if(!r.ok)throw Error(j.error);setData(j);setValue(null);setMessage('已保存，自动生效');}catch(e){setMessage(e.message);}finally{setBusy(false);}}}><label>同时拉流的主播数<input aria-label="高光并发数" type="number" min="1" max="32" required disabled={!data||busy} value={value??data?.concurrency??''} onChange={e=>setValue(e.target.value)}/></label><button className="primary" disabled={!data||busy}>保存高光容量</button></form><p className="footnote">每路对应一位正在缓存或录制的主播。提前缓存为 0 时，仅监测事件不占名额，触发录制才占用。调低后空闲缓存释放名额，正在录制的片段先收尾。</p><p role="status">{message}</p></section>;
}
