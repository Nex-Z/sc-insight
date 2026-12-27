import React,{useEffect,useRef,useState} from 'react';
import './video-route-settings.css';

const choices=[
 ['direct-fallback','优先直连，失败走代理'],
 ['direct-only','仅直连，失败停止'],
 ['proxy','使用现有代理设置']
];

function routeHint(mode,proxyEnabled){
 if(mode==='direct-only')return '直连失败后停止拉取视频，不会切换到代理。';
 if(!proxyEnabled)return '当前未启用代理，视频将直连，失败时无法回退。';
 return mode==='proxy'?'视频将使用已启用的网络代理。':'网络代理已启用，直连失败时可切换到代理。';
}

export default function VideoRouteSettings(){
 const [saved,setSaved]=useState(null),[draft,setDraft]=useState(null);
 const [proxyEnabled,setProxyEnabled]=useState(false),[busy,setBusy]=useState(false);
 const [error,setError]=useState(''),[message,setMessage]=useState('');
 const request=useRef(null),proxyRevision=useRef(0);
 const mode=draft??saved;

 async function update(next){
  if(request.current)return;
  const controller=new AbortController(),revision=proxyRevision.current;
  request.current=controller;
  setBusy(true);setError('');setMessage('');
  try{
   const options=next?{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:next})}:{};
   const response=await fetch('/api/video-route',{...options,signal:controller.signal});
   const result=await response.json().catch(()=>null);
   if(!response.ok||!result)throw Error(result?.error||(next?'视频线路保存失败':'视频线路读取失败'));
   if(!choices.some(([value])=>value===result.mode)||typeof result.proxyEnabled!=='boolean')throw Error('视频线路设置无效');
   if(controller.signal.aborted)return;
   setSaved(result.mode);setDraft(null);
   if(proxyRevision.current===revision)setProxyEnabled(result.proxyEnabled);
   if(next)setMessage('视频线路已保存');
  }catch(e){if(!controller.signal.aborted)setError(e.message);}
  finally{if(request.current===controller){request.current=null;setBusy(false);}}
 }

 useEffect(()=>{
  function syncProxy(event){
   if(typeof event.detail?.enabled!=='boolean')return;
   proxyRevision.current++;
   setProxyEnabled(event.detail.enabled);
  }
  document.addEventListener('sc:proxy-change',syncProxy);
  void update();
  return()=>{
   document.removeEventListener('sc:proxy-change',syncProxy);
   request.current?.abort();request.current=null;
  };
 },[]);

 return <section className="panel video-route-settings" aria-labelledby="video-route-title">
  <div className="panel-head"><h3 id="video-route-title">视频线路</h3></div>
  <p>仅影响观看、录像和高光所用的公开直播视频清单和分片。页面与查询请求沿用原网络设置。</p>
  {saved?<form onSubmit={e=>{e.preventDefault();if(mode!==saved)void update(mode);}}>
   <fieldset disabled={busy} aria-labelledby="video-route-title" aria-describedby="video-route-hint">
    {choices.map(([value,label])=><label key={value}>
     <input type="radio" name="video-route" value={value} checked={mode===value}
      onChange={()=>{setDraft(value);setError('');setMessage('');}}/>
     {label}{value==='direct-fallback'&&<small aria-hidden="true">默认</small>}
    </label>)}
   </fieldset>
   <p id="video-route-hint" aria-live="polite">{routeHint(mode,proxyEnabled)}</p>
   <div className="form-actions">
    <button className="primary" disabled={busy||mode===saved}>{busy?'保存中…':'保存视频线路'}</button>
    <span role="status">{message}</span>
   </div>
  </form>:error?<button type="button" onClick={()=>void update()}>重新读取</button>:<p role="status">正在读取视频线路…</p>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
