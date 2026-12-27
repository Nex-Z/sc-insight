import React,{useState,useEffect,useRef} from 'react';
import {snapshot,loadedSnapshot,preloadSnapshot} from './model-snapshot.js';
import {startVisiblePoll} from './visible-poll.js';
export default function ModelCover({model,throttled=false}){
 const ref=useRef(null),[visible,setVisible]=useState(false),[frame,setFrame]=useState(()=>({id:model.id,url:loadedSnapshot(model.id)})),[failed,setFailed]=useState([]);
 const live=model.online&&model.room_status==='public';
 useEffect(()=>{const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting));observer.observe(ref.current);return()=>observer.disconnect();},[]);
 useEffect(()=>{
  if(!visible||!live||throttled)return;
  let stopped=false;
  const stop=startVisiblePoll(async()=>{
   const url=await snapshot(model.id,model.snapshot_url);
   if(stopped||document.hidden)return;
   const ready=await preloadSnapshot(model.id,url);
   if(!stopped&&ready&&!document.hidden)setFrame({id:model.id,url:ready});
  },30000);
  return()=>{stopped=true;stop();};
 },[visible,model.id,live,model.snapshot_url,throttled]);
 const current=live?(frame.id===model.id?frame.url:loadedSnapshot(model.id)):null;
 const url=[current,model.cover_url,model.avatar_url].find(value=>value&&!failed.includes(value));
 return <span ref={ref} className="model-cover-media">{url&&<img className="model-cover-image" src={url} alt={`${model.name} ${url===current?'直播抓帧':'封面'}`} loading={visible?'eager':'lazy'} decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(values=>[...values.slice(-5),url])}/>}</span>;
}
