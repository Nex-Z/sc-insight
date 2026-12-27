import React,{useEffect,useState} from 'react';

export default function ModelRecording({models=[],initialTarget='',onChange,onCreated,showAutomation=true}){
 const [target,setTarget]=useState(initialTarget),[seconds,setSeconds]=useState(3600);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [automatic,setAutomatic]=useState(false);
 const [continuous,setContinuous]=useState(true);
 const [focused,setFocused]=useState(false),[suggestions,setSuggestions]=useState(null);
 const query=target.trim();
 useEffect(()=>{
  if(!focused)return;
  const controller=new AbortController();
  const {signal}=controller;
  const timer=setTimeout(async()=>{
   try{
    const r=await fetch('/api/models/recording-suggestions?'+new URLSearchParams({q:query}),{signal});
    if(!r.ok)return;
    const data=await r.json();
    if(!signal.aborted&&Array.isArray(data.models))setSuggestions({query,models:data.models});
   }catch{/* Direct entry and the current page's suggestions remain available. */}
  },200);
  return()=>{clearTimeout(timer);controller.abort();};
 },[focused,query]);
 const options=suggestions?.query===query?suggestions.models:models.filter(m=>m.name).slice(0,30);
 async function submit(preview){
  setBusy(true);setMessage('');
  try{
   const response=await fetch(preview?'/api/recording-target/resolve':'/api/recordings/by-target',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({target:target.trim(),max_seconds:Number(seconds),auto_record:automatic,until_offline:automatic&&continuous})});
   const data=await response.json();if(!response.ok)throw new Error(data.error||'提交失败');
   if(preview)setMessage(`${data.name} · ID ${data.source_id}：${data.reason}`);
   else{setMessage(data.auto_record?'已启用上线自动录制，最高画质；下线后自动归档，下次上线继续。':`任务 #${data.id} 已排队，后台正在解析直播源。`);await onChange?.();onCreated?.();}
  }catch(e){setMessage(e.message);}finally{setBusy(false);}
 }
 return <section className="panel model-recording">
  <h2>录制设置</h2><p className="muted">输入主播名称或已收录的平台 ID，使用最高可用画质录制。任务在后台进行，关闭弹窗不会停止录制。</p>
  <form onSubmit={e=>{e.preventDefault();void submit(false);}}>
   <label>主播名称 / 平台 ID<input required maxLength={80} list="recording-models" value={target} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)} onChange={e=>setTarget(e.target.value)} placeholder="主播名称或平台 ID"/></label>
   <datalist id="recording-models">{options.map(m=>{
    const byId=m.source_id&&(/^\d+$/.test(m.name)||(/^\d+$/.test(query)&&String(m.source_id).includes(query)));
    return <option key={m.id} value={byId?m.source_id:m.name}>{byId?m.name:m.source_id}</option>;
   })}</datalist>
   {!(automatic&&continuous)&&<label>每段最长时长（秒）<input type="number" required min={5} max={21600} value={seconds} onChange={e=>setSeconds(e.target.value)}/></label>}
   <label className="auto-record-option"><input type="checkbox" checked={automatic} onChange={e=>setAutomatic(e.target.checked)}/>上线自动录制</label>
   {automatic&&<label className="auto-record-option"><input type="checkbox" checked={continuous} onChange={e=>setContinuous(e.target.checked)}/>不分段，录到下线</label>}
   <button type="button" disabled={busy||!target.trim()} onClick={()=>void submit(true)}>检查直播源</button>
   <button className="primary" disabled={busy} type="submit">{busy?'处理中…':automatic?'启用上线自动录制':'开始后台录制'}</button>
  </form>
  {message&&<p role="status">{message}</p>}
  {automatic&&continuous&&<p className="muted">不设固定录制时长，下线或手动停止时归档。网络中断恢复后可能产生新文件。</p>}
  {automatic&&<p className="muted">每分钟检查上线／下线；上线后按最高可用画质录制，下线自动归档并继续等待。停止本场时可选择是否保留下次自动录制。</p>}
  {showAutomation&&models.filter(m=>m.auto_record).map(m=><p key={m.id}>{m.name} · {m.online?'已上线，自动录制已启用':'等待上线'} <button disabled={busy} onClick={async()=>{setBusy(true);try{const r=await fetch('/api/recording-sources/'+m.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({auto_record:false})});if(!r.ok)throw new Error('关闭失败');await onChange?.();}catch(e){setMessage(e.message);}finally{setBusy(false);}}}>关闭自动录制</button></p>)}
 </section>;
}
