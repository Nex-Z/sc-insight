import ImmersivePlayer from './ImmersivePlayer';
import {Download} from 'lucide-react';
import {VideoCard,GalleryLayout,useGalleryLayout,mediaPlayable} from './VideoGallery';
import BrowseVideo from './BrowseVideo';
import {Modal} from './MediaDialog';
import React,{useEffect,useState} from 'react';
export function AutoRecordToggle({model,onChange}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function toggle(){setBusy(true);setError('');try{const r=await fetch(model.auto_record?`/api/recording-sources/${model.id}`:'/api/recordings/by-target',{method:model.auto_record?'PATCH':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(model.auto_record?{auto_record:false}:{target:model.name,auto_record:true,until_offline:true,max_seconds:3600})});const j=await r.json();if(!r.ok)throw Error(j.error||'保存失败');await onChange();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <div className="md-auto-record" title="最高画质 · 录到下线 · 关闭开关不停止当前录制"><label className="auto-record-choice" aria-busy={busy}><input type="checkbox" aria-label="上线自动录制" checked={!!model.auto_record} disabled={busy} onChange={toggle}/><span>{busy?'保存中…':'上线自动录制'}</span></label>{error&&<p role="alert">{error}</p>}</div>;
}
export default function ModelRecordings({model,recordings=[]}){
 const [layout,setLayout]=useGalleryLayout();
 const [limit,setLimit]=useState(8),[selected,setSelected]=useState(null);
 useEffect(()=>{setLimit(8);},[model.id]);
 const rows=recordings.filter(r=>String(r.model_id)===String(model.id)).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));

 const queue=rows.slice(0,limit).filter(mediaPlayable),index=selected?queue.findIndex(r=>r.id===selected.id):-1;
 return <section className="md-section md-recordings"><div className="md-section-title"><h2>录制档案 <small>{rows.length}</small></h2><a href={`#detail/${model.id}/content/recording`}>筛选、收藏与批量清理</a><GalleryLayout value={layout} onChange={setLayout}/></div>{layout==='grid'?<div className="video-gallery">{rows.slice(0,limit).map(r=><VideoCard key={r.id} item={{...r,kind:'recording',name:model.name}} onPlay={()=>setSelected(r)} playLabel="播放" actions={mediaPlayable(r)?<a href={`/api/recordings/${r.id}/file?download=1`} download><Download size={18}/><span>下载</span></a>:<span>{r.status}</span>}/>)}</div>:<div className="md-table"><table><thead><tr><th>开始时间 / 文件</th><th>时长</th><th>大小</th><th>状态</th><th>操作</th></tr></thead><tbody>{rows.slice(0,limit).map(r=><tr key={r.id}><td>{new Date(r.started_at||r.created_at).toLocaleString('zh-CN',{timeZone:'Asia/Hong_Kong'})}<small className="block">{r.filename||`任务 #${r.id}`}</small></td><td>{r.duration||'—'}</td><td>{r.size||'—'}</td><td title={r.error||''}>{r.status}</td><td>{['已完成','已中断'].includes(r.status)&&Number(r.bytes)>0?<><button className="primary" onClick={()=>setSelected(r)}>播放</button><a href={`/api/recordings/${r.id}/file?download=1`}>下载</a></>:'—'}</td></tr>)}</tbody></table></div>}{!rows.length&&<div className="empty">暂无录制记录</div>}{rows.length>limit&&<button onClick={()=>setLimit(n=>n+12)}>显示更多</button>}{selected&&<ImmersivePlayer title={model.name+' · 录像'} className="library-player-dialog" onClose={()=>setSelected(null)}><BrowseVideo autoPlay src={'/api/recordings/'+selected.id+'/file'} hasPrevious={index>0} hasNext={index>=0&&index<queue.length-1} onPrevious={()=>setSelected(queue[index-1])} onNext={()=>setSelected(queue[index+1])}/><div className="library-player-controls"><button disabled={index<=0} onClick={()=>setSelected(queue[index-1])}>上一条</button><span>本组 {index+1} / {queue.length}</span><button disabled={index<0||index>=queue.length-1} onClick={()=>setSelected(queue[index+1])}>下一条</button><a href={'/api/recordings/'+selected.id+'/file?download=1'} download>下载原视频</a></div></ImmersivePlayer>}</section>;
}
