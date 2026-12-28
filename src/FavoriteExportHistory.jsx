import React,{useEffect,useRef,useState} from 'react';
import {Check,ChevronDown,ChevronLeft,ChevronRight,CircleAlert,History,SkipForward,X} from 'lucide-react';
import {Modal} from './MediaDialog.jsx';
import {startVisiblePoll} from './visible-poll.js';
import './favorite-export-history.css';

const timeZone='Asia/Hong_Kong';
const dayFormat=new Intl.DateTimeFormat('zh-CN',{timeZone,dateStyle:'long'});
const timeFormat=new Intl.DateTimeFormat('zh-CN',{timeZone,timeStyle:'medium',hourCycle:'h23'});
const icons={'成功':Check,'失败':CircleAlert,'重名跳过':SkipForward};

function FileName({name}){
 const text=useRef(null);
 const [clipped,setClipped]=useState(false),[expanded,setExpanded]=useState(false);
 useEffect(()=>{
  if(expanded)return;
  const el=text.current;
  const observer=new ResizeObserver(()=>setClipped(el.scrollWidth>el.clientWidth));
  observer.observe(el);
  return ()=>observer.disconnect();
 },[expanded,name]);
 return <div className="export-file">
  <span ref={text} className={expanded?'expanded':''} title={name}>{name}</span>
  {clipped&&<button aria-expanded={expanded} aria-label={expanded?'收起文件名':'展开文件名'} onClick={()=>setExpanded(!expanded)}>
   <ChevronDown size={15} aria-hidden="true"/>
  </button>}
 </div>;
}

function ExportRow({row}){
 const Icon=icons[row.status];
 return <article className="export-row">
  <strong>{row.name}</strong>
  <time dateTime={row.time}>{timeFormat.format(new Date(row.time))}</time>
  <span className="export-result" data-status={row.status}>
   {Icon&&<Icon size={16} aria-hidden="true"/>}{row.status}
  </span>
  <FileName name={row.filename}/>
  {row.status==='失败'&&row.reason&&<div className="export-reason">{row.reason}</div>}
 </article>;
}

function ExportDays({rows}){
 const days={};
 for(const row of rows){
  const day=dayFormat.format(new Date(row.time));
  (days[day]??=[]).push(row);
 }
 return Object.entries(days).map(([day,items])=><section key={day}>
  <h3>{day}</h3>
  {items.map(row=><ExportRow key={row.id} row={row}/>)}
 </section>);
}

function useExportHistory(status,before){
 const [data,setData]=useState(null),[error,setError]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller;
  const query=new URLSearchParams();
  if(status)query.set('status',status);
  if(before)query.set('before',before);
  const path='/api/favorite-export-history'+(query.size?'?'+query:'');
  setData(null);setError(false);
  const stop=startVisiblePoll(async()=>{
   try{
    const response=await fetch(path,{cache:'no-store',signal});
    if(!response.ok)throw Error();
    const result=await response.json();
    if(!signal.aborted){setData(result);setError(false);}
   }catch{if(!signal.aborted)setError(true);}
  },before?0:60000);
  return ()=>{stop();controller.abort();};
 },[status,before,attempt]);
 return {data,error,retry:()=>setAttempt(n=>n+1)};
}

function Records({onClose}){
 const [status,setStatus]=useState(''),[cursors,setCursors]=useState([]);
 const before=cursors.at(-1);
 const {data,error,retry}=useExportHistory(status,before);
 const rows=data?.items;
 const failed=rows?.filter(row=>row.status==='失败').length;
 function filter(value){
  if(value===status)return;
  setStatus(value);
  setCursors([]);
 }
 return <Modal title="收藏导出记录" onClose={onClose} className="export-history"
  titleIcon={<History size={21} aria-hidden="true"/>} closeIcon={<X size={20} aria-hidden="true"/>}>
  <div className="export-filters" role="group" aria-label="按导出状态筛选">
   {['',...Object.keys(icons)].map(value=><button key={value} aria-pressed={status===value} onClick={()=>filter(value)}>{value||'全部'}</button>)}
  </div>
  <div key={status+':'+before} className="export-list" role="region" aria-label="导出记录" tabIndex={0}>
   {error&&<div className="export-error" role="alert">无法读取收藏导出记录<button onClick={retry}>重试</button></div>}
   {!rows&&!error&&<p role="status">正在读取…</p>}
   {rows?.length===0&&<p role="status">{status?'暂无'+status+'记录':'暂无收藏导出记录'}</p>}
   {rows&&<ExportDays rows={rows}/>}
  </div>
  <footer>
   <span aria-live="polite">
    {rows&&<>本页 {rows.length} 条{!status&&failed>0&&<> · <span className="export-reason">{failed} 条失败</span></>}</>}
   </span>
   <nav aria-label="导出记录分页">
    <button aria-label="上一页" disabled={!before} onClick={()=>setCursors(cursors.slice(0,-1))}><ChevronLeft size={17}/></button>
    <span>第 {cursors.length+1} 页</span>
    <button aria-label="下一页" disabled={!data?.more} onClick={()=>setCursors([...cursors,rows.at(-1).id])}><ChevronRight size={17}/></button>
   </nav>
  </footer>
 </Modal>;
}

export default function FavoriteExportHistory(){
 const [open,setOpen]=useState(false);
 return <><button onClick={()=>setOpen(true)}><History size={16} aria-hidden="true"/>收藏导出记录</button>
  {open&&<Records onClose={()=>setOpen(false)}/>}</>;
}
