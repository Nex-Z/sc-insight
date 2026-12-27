import React,{useState} from 'react';
export default function PollingSettings({polling,onChange}){
 const [draft,setConfig]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const config=draft??polling??{trackedSeconds:5,generalSeconds:60};

 return <section className="panel"><h2>数据采集频率</h2><form className="directory-filters" onSubmit={async e=>{e.preventDefault();setBusy(true);try{const r=await fetch('/api/polling',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({trackedSeconds:Number(config.trackedSeconds),generalSeconds:Number(config.generalSeconds)})});const j=await r.json();if(!r.ok)throw new Error(j.error);await onChange?.();setConfig(null);setMessage('已保存，调度自动生效');}catch(e){setMessage(e.message);}finally{setBusy(false);}}}>
 <label>关注 / 监控主播（秒）<input type="number" min="5" max="3600" required value={config.trackedSeconds} onChange={e=>setConfig({...config,trackedSeconds:e.target.value})}/></label><label>其他主播抽样（秒）<input type="number" min="5" max="3600" required value={config.generalSeconds} onChange={e=>setConfig({...config,generalSeconds:e.target.value})}/></label><button className="primary" disabled={busy}>保存采集频率</button></form><p role="status">{message}</p><p className="footnote">此设置仅控制后台采集。控制台按页面需要刷新，切到后台时暂停自动刷新。关注与监控名单独立查询。每轮最多同时请求 4 位，不叠加未完成的轮次；实际间隔可能受人数、网络和官网限流影响。其他主播仍为公开列表抽样。普通历史曲线约每分钟记录一次，开播、下播等变化立即记录；高光检测仍使用实时采样。</p></section>;
}
