import React,{useEffect,useRef,useState} from 'react';
import {insightApi,fileUrl} from './insight-api.js';

function time(ms){
 const seconds=Math.floor(ms/1000),hours=Math.floor(seconds/3600);
 const pad=n=>String(n).padStart(2,'0');
 return (hours?hours+':':'')+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60)+'.'+pad(Math.floor(ms%1000/10));
}

export default function ClipPanel({player,item,onSaved,onClose,busy,setBusy}){
 const [start,setStart]=useState(0),[end,setEnd]=useState(0),[duration,setDuration]=useState(0);
 const [error,setError]=useState(''),[saved,setSaved]=useState(null),[confirm,setConfirm]=useState(false);
 const frame=useRef();
 const valid=end-start>=100&&end<=duration;
 function stop(){cancelAnimationFrame(frame.current);player.current?.pause();}
 useEffect(()=>{
  const v=player.current;
  function init(){
   if(!Number.isFinite(v.duration))return;
   v.pause();
   const total=Math.round(v.duration*1000);
   setDuration(total);setStart(0);setEnd(total);
  }
  init();
  v.addEventListener('loadedmetadata',init);
  return ()=>{v.removeEventListener('loadedmetadata',init);cancelAnimationFrame(frame.current);};
 },[player]);
 function change(first,value){
  stop();setError('');setSaved(null);setConfirm(false);
  const next=first?Math.max(0,Math.min(end-100,value)):Math.min(duration,Math.max(start+100,value));
  if(first)setStart(next);else setEnd(next);
  player.current.currentTime=next/1000;
 }
 function preview(){
  stop();
  const v=player.current;
  v.currentTime=start/1000;
  function tick(){
   if(v.currentTime>=end/1000){v.pause();v.currentTime=end/1000;}
   else if(!v.paused)frame.current=requestAnimationFrame(tick);
  }
  v.play().then(tick).catch(()=>setError('无法预览，请重试'));
 }
 async function save(replace){
  stop();setBusy(true);setError('');
  try{
   const clip=await insightApi('/content/'+item.kind+'/'+item.id+'/clip',{
    start:start/1000,end:end/1000,...(replace?{replace:true,confirm:true,source:item.filename}:{})
   });
   setSaved(clip);onSaved(clip);
   if(clip.replaced)onClose();
  }catch(e){setError(e.message);}
  finally{setBusy(false);setConfirm(false);}
 }
 function point(first){
  const label=first?'起点':'终点',value=first?start:end;
  return <div className="clip-point">
   <button disabled={busy||!valid} onClick={()=>change(first,Math.round(player.current.currentTime*1000))}>设为{label}</button>
   <div><button aria-label={label+'前移 0.1 秒'} disabled={busy||!valid} onClick={()=>change(first,value-100)}>−</button>
    <strong>{time(value)}</strong>
    <button aria-label={label+'后移 0.1 秒'} disabled={busy||!valid} onClick={()=>change(first,value+100)}>+</button></div>
  </div>;
 }
 function handle(first){
  const value=first?start:end;
  return <input type="range" min="0" max={duration} step="1" value={value} disabled={busy||!valid}
   aria-label={first?'裁剪起点':'裁剪终点'} aria-valuetext={time(value)}
   onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();change(first,value+(e.key==='ArrowLeft'?-100:100));}}}
   onChange={e=>change(first,Number(e.target.value))}/>;
 }
 return <div className="clip-panel">
  <div className="clip-points">{point(true)}{point(false)}</div>
  <div className="clip-track">
   <div><i style={{left:100*start/(duration||1)+'%',right:100*(1-end/(duration||1))+'%'}}/></div>
   {handle(true)}{handle(false)}
  </div>
  <div role={error?'alert':'status'}>{error||(confirm?'将永久删除选段外的画面和标记，无法撤销。':saved?<>已另存高光 · <a href={fileUrl(saved)} target="_blank" rel="noreferrer">播放片段</a></>:valid?'拖动两端选择片段 · 已选 '+time(end-start):'等待读取视频时长…')}</div>
  <div className="clip-actions">
   {confirm?<><button disabled={busy} onClick={()=>setConfirm(false)}>取消</button>
    <button className="danger-action" disabled={busy} onClick={()=>save(true)}>{busy?'替换中…':'确认替换原视频'}</button></>:<>
    <button disabled={!valid||busy} onClick={preview}>预览选段</button>
    <button className="primary" disabled={!valid||busy||!!saved} onClick={()=>save(false)}>{busy?'裁剪中…':'另存为高光'}</button>
    <button disabled={!valid||busy||end-start===duration} onClick={()=>{stop();setError('');setConfirm(true);}}>替换原视频</button>
    <button disabled={busy} onClick={()=>{stop();onClose();}}>退出裁剪</button></>}
  </div>
 </div>;
}
