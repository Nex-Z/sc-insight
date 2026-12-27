import ImmersivePlayer from './ImmersivePlayer';
import {VideoCard,GalleryLayout,useGalleryLayout,CardFavorite,CardMore} from './VideoGallery';
import BrowseVideo from './BrowseVideo';
import React,{useEffect,useState} from 'react';
import {startVisiblePoll} from './visible-poll.js';
import {Modal,DeleteMediaDialog} from './MediaDialog';
import HighlightSettings from './HighlightSettings';
import {Play,Settings2,Star,Download,Trash2} from 'lucide-react';
import './highlights.css';
const when=value=>value?new Date(value).toLocaleString('zh-CN'):'—';
export default function ModelHighlights({model,onChange,throttled=false}){
 const [saveError,setSaveError]=useState('');
 const [layout,setLayout]=useGalleryLayout();
 const [view,setView]=useState('clips'),[actionBusy,setActionBusy]=useState(false);
 const [deleting,setDeleting]=useState(null),[notice,setNotice]=useState('');
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState(null),[before,setBefore]=useState(null),[pages,setPages]=useState([]),[draft,setDraft]=useState(null),[version,setVersion]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  const {signal}=controller;
  async function load(){
   try{
    const r=await fetch(`/api/models/${model.id}/highlights${before?'?before='+before:''}`,{signal});
    const j=await r.json();
    if(!r.ok)throw new Error(j.error||'高光读取失败');
    if(!signal.aborted){setData(j);setError('');}
   }catch(e){if(!signal.aborted)setError(e.message);}
  }
  const stop=startVisiblePoll(load,before||throttled?0:30000);
  return()=>{stop();controller.abort();};
 },[model.id,before,version,throttled]);
 async function save(enabled,config=data.config){setBusy(true);setError('');try{const r=await fetch(`/api/models/${model.id}/highlights`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled,config})});const j=await r.json();if(!r.ok)throw new Error(j.error||'设置失败');setData(d=>({...d,enabled:j.enabled,config:j.config}));if(config===draft){setSaveError('');setDraft(null);}setNotice(config===draft?'设置已保存':enabled?'高光录制已开启':'高光录制已关闭');setVersion(v=>v+1);onChange?.();}catch(e){setNotice('');if(config===draft)setSaveError(e.message);else setError(e.message);}finally{setBusy(false);}}
 const playable=h=>['已完成','已中断'].includes(h.status)&&Number(h.bytes)>0;
 const playQueue=(data?.items||[]).filter(playable),playIndex=selected?playQueue.findIndex(h=>h.id===selected.id):-1;
 async function mark(item,patch){setActionBusy(true);setError('');try{const r=await fetch('/api/content/highlight/'+item.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)});const result=await r.json();if(!r.ok)throw Error(result.error||'操作失败');setData(d=>({...d,items:d.items.map(h=>h.id===item.id?{...h,...patch}:h)}));setSelected(h=>h?.id===item.id?{...h,...patch}:h);setNotice(patch.favorite?'已收藏':'已取消收藏');setVersion(v=>v+1);}catch(e){setError(e.message);}finally{setActionBusy(false);}}
 return <section className="md-section model-highlights">
  <header className="highlights-heading"><div><h2>高光时刻</h2><p>回看精彩片段，留下值得保留的瞬间。</p></div><label className="highlight-toggle"><input type="checkbox" checked={!!data?.enabled} disabled={!data||busy} onChange={e=>save(e.target.checked)}/>高光录制</label></header>
  <div className="highlights-toolbar"><nav aria-label="高光视图"><button aria-pressed={view==='clips'} onClick={()=>setView('clips')}><Play size={16}/>高光片段</button><button aria-pressed={view==='settings'} onClick={()=>setView('settings')}><Settings2 size={16}/>录制设置{draft?' · 未保存':''}</button></nav><span className="highlight-status">{data?(data.enabled?data.state?.status||'监测中':'录制已关闭'):'读取中…'}</span></div>
  {data?.enabled&&data.state?.error&&<p className="error-banner" role="alert">{data.state.error}</p>}
  {error&&<p className="error-banner" role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  {view==='settings'&&data&&<section className="highlights-settings-panel"><h3>录制规则与触发条件</h3><p className="footnote">仅对此主播生效。所有规则修改后统一保存；顶部录制总开关即时生效。</p><HighlightSettings model={model} data={data} busy={busy} save={save} saveError={saveError} undo={()=>{setDraft(null);setSaveError('');}} draft={draft} setDraft={setDraft}/></section>}
  {data?.triggers?.filter(t=>['pending','starting','failed'].includes(t.status)).map(t=><p className="highlight-explainer" role="status" key={t.id}>{t.reasons.map(r=>r.text).join(' · ')} · {t.status==='failed'?'启动失败，已停止重试':t.status==='starting'?'正在启动录制':'等待重试'} · 已尝试 {t.attempts}/5 次{t.error?' · '+t.error:''}</p>)}

  {deleting&&<DeleteMediaDialog item={{...deleting,kind:'highlight',name:model.name}} onClose={()=>setDeleting(null)} onDeleted={result=>{setData(d=>({...d,items:d.items.filter(h=>h.id!==deleting.id)}));setSelected(null);setDeleting(null);setNotice(result.warning||'高光已删除');setVersion(v=>v+1);onChange?.();}}/>}
  {selected&&<ImmersivePlayer title={model.name+' · 高光'} className="highlight-player-dialog library-player-dialog" onClose={()=>setSelected(null)}><p className="library-player-details">{selected.reasons.map(r=>r.text).join(' · ')} · {when(selected.triggered_at)}</p><BrowseVideo hasPrevious={playIndex>0} hasNext={playIndex>=0&&playIndex<playQueue.length-1} onPrevious={()=>setSelected(playQueue[playIndex-1])} onNext={()=>setSelected(playQueue[playIndex+1])} disabled={actionBusy||!!deleting} autoPlay src={'/api/highlights/'+selected.id+'/file'} onError={()=>setError('片段暂不可播放，请检查文件是否可用。')}/><div className="library-player-controls"><button disabled={playIndex<=0} onClick={()=>setSelected(playQueue[playIndex-1])}>上一条</button><span>本页 {playIndex+1} / {playQueue.length}</span><button disabled={playIndex<0||playIndex>=playQueue.length-1} onClick={()=>setSelected(playQueue[playIndex+1])}>下一条</button><button disabled={actionBusy} aria-pressed={!!selected.favorite} onClick={()=>mark(selected,{favorite:!selected.favorite})}>{selected.favorite?'已收藏':'收藏'}</button><a href={'/api/highlights/'+selected.id+'/file?download=1'} download>下载原视频</a></div>{error&&<p role="alert">{error}</p>}</ImmersivePlayer>}  {view==='clips'&&<><div className="highlights-list-heading"><div><h3>已捕捉的片段</h3><span>{data?`本页 ${data.items.length} 条 · ${playQueue.length} 条可播放`:'正在读取…'}</span></div><a href={`#detail/${model.id}/content/highlight`}>筛选与批量整理 →</a><GalleryLayout value={layout} onChange={setLayout}/></div>
  {layout==='grid'?<div className="video-gallery highlight-gallery">{data?.items.map(h=><VideoCard key={h.id} className="highlight-item" item={{...h,kind:'highlight',name:model.name}} playLabel={`播放高光 · ${when(h.triggered_at)}`} onPlay={()=>{setError('');setSelected(h);}} actions={<><CardFavorite active={h.favorite} busy={actionBusy} label={h.favorite?'取消收藏高光':'收藏高光'} onClick={()=>mark(h,{favorite:!h.favorite})}/><CardMore label="更多高光操作">{playable(h)&&<a aria-label="下载高光" href={`/api/highlights/${h.id}/file?download=1`} download>下载原视频</a>}{h.error&&<p>{h.error}</p>}<button className="danger-action" aria-label="删除高光" disabled={['录制中','归档中'].includes(h.status)||h.favorite||actionBusy} title={h.favorite?'取消收藏后可删除':'删除高光'} onClick={()=>setDeleting(h)}>删除高光</button></CardMore></>}/>)}</div>:<div className="highlight-list">{data?.items.map(h=><article key={h.id} className="highlight-item"><button className="highlight-play" aria-label={`播放高光 · ${when(h.triggered_at)}`} disabled={!playable(h)} onClick={()=>{setError('');setSelected(h);}}><Play size={22}/><span>{h.duration_seconds>0?`${Math.floor(h.duration_seconds/60)}:${String(Math.floor(h.duration_seconds%60)).padStart(2,'0')}`:'待归档'}</span></button><div className="highlight-item-info"><div className="highlight-item-meta"><time>{when(h.triggered_at)}</time><span className={playable(h)?'clip-ready':'clip-status'}>{h.status}</span></div><h3>{h.reasons.map(r=>r.text).join(' · ')||'高光时刻'}</h3>{h.error&&<details><summary>查看失败原因</summary><p>{h.error}</p></details>}</div><div className="highlight-actions"><button disabled={actionBusy} aria-pressed={!!h.favorite} aria-label={h.favorite?'取消收藏高光':'收藏高光'} onClick={()=>mark(h,{favorite:!h.favorite})}><Star size={16} fill={h.favorite?'currentColor':'none'}/>{h.favorite?'已收藏':'收藏'}</button>{playable(h)&&<a aria-label="下载高光" href={`/api/highlights/${h.id}/file?download=1`} download><Download size={16}/></a>}<button className="danger-action" aria-label="删除高光" disabled={['录制中','归档中'].includes(h.status)||h.favorite||actionBusy} title={h.favorite?'取消收藏后可删除':'删除高光'} onClick={()=>setDeleting(h)}><Trash2 size={16}/></button></div></article>)}</div>}

  {!data&&!error&&<div className="empty">正在读取高光…</div>}{data&&!data.items.length&&<div className="empty"><h3>尚无高光片段。</h3><p>{data.enabled?'监测到满足规则的事件后，片段会出现在这里。':'开启高光录制，自动保留满足规则的精彩片段。'}</p><button onClick={()=>setView('settings')}>设置触发规则</button></div>}
  {data&&<nav className="highlight-pagination" aria-label="高光分页"><button disabled={!before} onClick={()=>{const next=[...pages];setBefore(next.pop()||null);setPages(next);setSelected(null);}}>上一页</button><span>第 {pages.length+1} 页</span><button disabled={!data.nextBefore} onClick={()=>{setPages(p=>[...p,before]);setBefore(data.nextBefore);setSelected(null);}}>更早高光</button></nav>}
  </>}
 </section>;
}
