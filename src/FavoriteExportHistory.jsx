import React,{useState,useEffect} from 'react';
import {Modal} from './MediaDialog.jsx';
import {startVisiblePoll} from './visible-poll.js';

function Records({onClose}){
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[page,setPage]=useState([]);
 const [more,setMore]=useState(false);
 const before=page.at(-1);
 useEffect(()=>{
  const controller=new AbortController();
  async function load(){
   try {
    const response=await fetch('/api/favorite-export-history'+(before?'?before='+before:''),{cache:'no-store',signal:controller.signal});
    if(!response.ok) throw Error();
    const data=await response.json();
    if(!controller.signal.aborted){setRows(data.items);setMore(data.more);setError('');}
   } catch { if(!controller.signal.aborted)setError('无法读取收藏导出记录'); }
  }
  setRows(null);setMore(false);setError('');
  const stop=startVisiblePoll(load,before?0:60000);
  return ()=>{stop();controller.abort();};
 },[before]);
 return <Modal title="收藏导出记录" onClose={onClose}><section className="md-section">
 {error&&<p role="alert">{error}</p>}
 {!rows&&!error&&<p role="status">正在读取…</p>}
 {rows?.length===0&&<p>暂无收藏导出记录</p>}
 {rows?.map(row=><article key={row.id} style={{padding:'12px 0',borderBottom:'1px solid currentColor',overflowWrap:'anywhere'}}>
 <strong>{row.name} · {row.status}</strong><div>{row.filename}</div>
 <time dateTime={row.time}>{new Date(row.time).toLocaleString('zh-CN',{timeZone:'Asia/Hong_Kong',hour12:false})}</time>
 {row.status==='失败'&&<div>失败原因：{row.reason}</div>}</article>)}
 {(more||page.length>0)&&<div className="insight-actions"><button disabled={!page.length} onClick={()=>setPage(page.slice(0,-1))}>上一页</button><span>第 {page.length+1} 页</span><button disabled={!more} onClick={()=>setPage([...page,rows.at(-1).id])}>下一页</button></div>}
 </section></Modal>;
}
export default function FavoriteExportHistory(){
 const [open,setOpen]=useState(false);
 return <><button onClick={()=>setOpen(true)}>收藏导出记录</button>{open&&<Records onClose={()=>setOpen(false)}/>}</>;
}
