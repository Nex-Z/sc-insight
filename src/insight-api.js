import {useEffect,useRef,useState} from 'react';
import {startVisiblePoll} from './visible-poll.js';
async function requestJson(path,options){
 const r=await fetch('/api'+path,options);
 const data=await r.json();if(!r.ok)throw Error(data.error||'读取失败');return data;
}
export function insightApi(path,body,method='POST'){
 return requestJson(path,body===undefined?undefined:{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
}
export function useInsight(path,interval=30000,retainOnReload=false){
 const [data,setData]=useState(null),[error,setError]=useState(''),[version,setVersion]=useState(0);
 const lastPath=useRef(path);
 useEffect(()=>{
  const controller=new AbortController();
  const {signal}=controller;
  if(!retainOnReload||lastPath.current!==path)setData(null);
  lastPath.current=path;setError('');
  let latest;
  async function run(){
   try{
    latest=await requestJson(path,{signal});
    if(!signal.aborted){setData(latest);setError('');}
   }catch(e){if(!signal.aborted)setError(e.message);}
  }
  const stop=startVisiblePoll(run,typeof interval==='function'?()=>interval(latest):interval);
  return()=>{stop();controller.abort();};
 },[path,version,interval,retainOnReload]);
 return {data,error,reload:()=>setVersion(v=>v+1)};
}
export const when=v=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Hong_Kong',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';
export const number=v=>v==null?'—':Number(v).toLocaleString('zh-CN',{maximumFractionDigits:1});
export const hours=v=>v==null?'—':v<60?number(v)+' 秒':v<3600?number(v/60)+' 分钟':number(v/3600)+' 小时';
export const fileUrl=m=>`/api/${m.kind==='highlight'?'highlights':'recordings'}/${m.id}/file`;
