import React,{useState} from 'react';
import TipHighlightSettings from './TipHighlightSettings';
export default function HighlightSettings({model,data,busy,save,draft,setDraft}){
 const [advanced,setAdvanced]=useState(false);
 const c=draft||data.config;
 const change=patch=>setDraft(d=>({...data.config,...d,...patch}));
 const prebuffer=c.prebufferSeconds??0;
 const choices=[['viewerRecord','人数变多',`涨人突然加速并持续一段时间，提前缓存 ${prebuffer} 秒，触发后录制 3 分钟。`],['tipRecord','打赏变多',`短时间打赏激增，或收到大额打赏，提前缓存 ${prebuffer} 秒，触发后录制 3 分钟。`],['goalRecord','目标完成',`目标剩余 ≤ ${c.goalNearPercent}% 或突然完成，录到完成后 ${(c.goalDurationSeconds??900)/60} 分钟。`]];
 const field=(key,label,min,max,step=1,scale=1)=><label>{label}<input required type="number" min={min} max={max} step={step} disabled={busy} value={c[key]===''?'':Number((c[key]*scale).toFixed(6))} onChange={e=>change({[key]:e.target.value===''?'':Number(e.target.value)/scale})}/></label>;
 return <form className="highlight-rule-form" onSubmit={e=>{e.preventDefault();void save(data.enabled,c);}}>
  <p className="highlight-explainer">选中的任意一项触发就录制，同时触发也只录一份。</p>
  {data.capacity&&<p className="highlight-explainer">高光拉流占用 {data.capacity.active} / {data.capacity.concurrency} 路{!data.enabled&&data.capacity.active>=data.capacity.concurrency?' · 当前已满，拉流时需等待名额':''} · <a href="#settings">调整容量</a></p>}
  <div className="highlight-choices">{choices.map(([key,title,description])=><label className="highlight-choice" key={key}><input type="checkbox" aria-label={title} checked={c[key]!==false} disabled={busy} onChange={e=>change({[key]:e.target.checked})}/><span><strong>{title}</strong><small>{description}</small></span></label>)}</div>

  <TipHighlightSettings model={model} data={data} busy={busy} configDraft={c} onDraftChange={updater=>setDraft(d=>updater({...data.config,...d}))}/>
  <div className="goal-controls"><label className="highlight-toggle"><input type="checkbox" checked={c.goalNotify} disabled={busy} onChange={e=>change({goalNotify:e.target.checked})}/>目标即将完成提醒</label><span className="highlight-explainer">控制接近完成提醒；关注或监控后，目标完成自动生成站内通知。</span>{data.goal&&<p className="highlight-explainer">{data.goal.error||Date.now()-new Date(data.goal.updated_at)>30000?'目标数据待更新':data.goal.state?.available?`${data.goal.state.goal?.description||'当前目标'} · ${data.goal.state.completed?'已完成':`剩余 ${Number(data.goal.state.remaining?.toFixed(2))}%`}`:'当前未观察到公开目标'}</p>}</div>
  <p className="highlight-explainer">提前缓存：{prebuffer} 秒 · {prebuffer===0?'仅事件触发后拉流保存，不保留事件前画面，启动延迟可能漏掉开头。':'监控公开直播期间持续下载并写盘，即使没有高光事件也消耗流量。'} 在高级设置中按主播调整。</p>
  <div className="highlight-options"><button type="button" aria-expanded={advanced} disabled={busy} onClick={()=>setAdvanced(v=>!v)}>{advanced?'收起高级设置':'高级设置'}</button><details><summary>录制规则</summary><p className="highlight-explainer">开启后加快该主播的数据采集；提前缓存为 0 时仅触发后拉流，大于 0 时持续缓存视频。人数和打赏趋势先观察 5 分钟，避开刚接入时的上涨；单笔小费、菜单与目标独立触发，不等待趋势预热。前置画面以已有缓存为限。开票、私聊等无法获取画面时结束录制，已保留的片段仍可查看。</p></details></div>
  {advanced&&<div className="highlight-settings">
   <fieldset><legend>提前缓存 · 仅此主播</legend><div>{field('prebufferSeconds','提前缓存秒数（0–300）',0,300)}</div><p>默认 0：事件触发后才下载保存，不保留事件前画面，检测和拉流启动可能错过开头。</p><p>大于 0：公开直播监控期间持续拉流、写入滚动缓存；秒数只影响保留时长，不会按比例减少流量。以 4 Mbps 为例，每小时约下载 1.8 GB，缓存约 0.5 MB/秒；60 秒约 30 MB，另有分片余量。多主播叠加，归档还会额外读写，实际消耗取决于码率。与整场录制同时开启会分别拉流。</p></fieldset>
   <fieldset><legend>人数变多 · 同时满足</legend><p>先排除原有上涨趋势。人数超过按此前走势预计的人数，同时达到以下增幅和增加人数，并持续至少 20 秒。</p><div>{field('viewerRatio','人数增幅（%）',10,1000,0.1,100)}{field('viewerIncrease','人数至少增加',1,1000000)}</div></fieldset>
   <fieldset><legend>打赏变多 · 满足任一种</legend><p>30 秒内打赏同时达到以下金额和倍数：</p><div>{field('tipMinimum','30 秒打赏至少（TK）',1,10000000)}{field('tipRatio','达到平时的倍数',1,100,0.1)}</div><p>或者，收到一笔大额打赏：</p><div>{field('singleTip','单笔打赏至少（TK）',1,10000000)}</div></fieldset>
   <fieldset><legend>目标完成</legend><p>剩余比例达到设定值，或目标突然完成，即可触发录制或提醒。</p><div>{field('goalNearPercent','目标剩余比例（%）',0.1,20,0.1)}</div></fieldset>
  </div>}
  <div className="highlight-save-bar"><span>{draft?"有未保存的修改":"设置已保存"}</span><button type="button" disabled={busy||!draft} onClick={()=>setDraft(null)}>撤销修改</button><button className="primary" disabled={busy||!draft}>{busy?"保存中…":"保存全部规则"}</button></div>
 </form>;
}
