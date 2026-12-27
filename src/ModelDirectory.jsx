import useRouteValues from './use-route-values.js';
const results=new Map();
import useViewportList from './use-viewport-list.js';
import React,{useState,useRef,useEffect} from 'react';
import {filterDirectory} from './directory-filters.js';
const regionNames=new Intl.DisplayNames(['zh-CN'],{type:'region'});
function regionLabel(code){try{return code==='未知'?code:regionNames.of(code.toUpperCase())||code;}catch{return code;}}
export default function ModelDirectory({mode,models,countries:knownCountries,Card,cardProps,onResults,initialQuery='',onDiscover}){
 const discover=mode==='discover';
 const [filters,setFilters]=useRouteValues({q:'',online:'all',sort:'viewers',region:'all',group:'all',min:'',max:''});
 const {q:query,online,sort,region,group,min,max}=filters;
 const setter=key=>value=>setFilters(f=>({...f,[key]:value}));
 const setQuery=setter('q'),setOnline=setter('online'),setSort=setter('sort'),setRegion=setter('region'),setGroup=setter('group'),setMin=setter('min'),setMax=setter('max');
 const [result,setResult]=useState(()=>results.get(mode)||null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{results.set(mode,result);},[mode,result]);
 const request=useRef(null);
 useEffect(()=>()=>request.current?.abort(),[]);

 async function search(e){
  e.preventDefault();if(min!==''&&max!==''&&Number(min)>Number(max)){setError('最少观看人数不能大于最多观看人数');return;}request.current?.abort();const controller=new AbortController();request.current=controller;
  setBusy(true);setError('');
  try{const r=await fetch('/api/models/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:query.trim()}),signal:controller.signal});const data=await r.json();if(!r.ok)throw new Error(data.error);if(controller.signal.aborted)return;
   setResult({...data,online,sort,region,group,min,max});onResults(data);
  }catch(e){if(!controller.signal.aborted)setError(e.message);}finally{if(!controller.signal.aborted)setBusy(false);}
 }
 const options={online,sort,region,group,min,max};
 const rows=filterDirectory((discover?(result?.models||[]).map(m=>{const local=models.find(x=>x.id===m.id);return {...m,favorite:local?.favorite??(knownCountries?false:m.favorite),monitored:local?.monitored??(knownCountries?false:m.monitored)};}):models.filter(m=>m.favorite&&m.name.toLowerCase().includes(query.trim().toLowerCase()))),options||{});
 const countries=[...new Set([...(discover&&knownCountries?knownCountries:models.filter(m=>discover||m.favorite).map(m=>m.country)),...(result?.models||[]).map(m=>m.country)].filter(Boolean))].sort();
 function reset(){request.current?.abort();setBusy(false);setError('');setQuery('');setOnline('all');setSort('viewers');setRegion('all');setGroup('all');setMin('');setMax('');if(discover)setResult(null);}
 const resetKey=JSON.stringify([mode,discover?result:null,...(!discover?[query,online,sort,region,group,min,max]:[])]);
 const viewport=useViewportList(rows.length,resetKey);
 return <section className="model-directory">
  <form className="panel directory-filters" onSubmit={discover?search:e=>e.preventDefault()}>
   <label>{discover?'官网用户名搜索':'搜索我的关注'}<input aria-label={discover?'官网用户名搜索':'搜索我的关注'} maxLength={80} required={discover} value={query} onChange={e=>{setQuery(e.target.value);}} placeholder="输入主播用户名"/></label>
   <label>在线状态<select aria-label="在线状态" value={online} onChange={e=>setOnline(e.target.value)}><option value="all">全部状态</option><option value="online">在线</option><option value="offline">离线</option><option value="unknown">待更新</option></select></label>
   <label>排序<select aria-label="排序" value={sort} onChange={e=>setSort(e.target.value)}><option value="viewers">观看人数</option><option value="growth">采样变化</option>{!discover&&<><option value="content">内容数量 · 从多到少</option><option value="contentAsc">内容数量 · 从少到多</option></>}<option value="name">用户名</option></select></label>
   <details className="directory-advanced"><summary>更多筛选{[region,group].some(v=>v!=='all')||min||max?' · 已启用':''}</summary><div>   <label>国家 / 地区<select aria-label="筛选地区" value={region} onChange={e=>setRegion(e.target.value)}><option value="all">全部地区</option>{countries.map(c=><option key={c} value={c}>{regionLabel(c)}</option>)}</select></label>
   <label>列表分组<select aria-label="列表分组" value={group} onChange={e=>setGroup(e.target.value)}><option value="all">全部</option>{discover&&<option value="favorite">我的关注</option>}<option value="monitored">监控名单</option></select></label>
   <label>最少观看人数<input aria-label="最少观看人数" type="number" min="0" step="1" value={min} onChange={e=>setMin(e.target.value)} placeholder="不限"/></label>
   <label>最多观看人数<input aria-label="最多观看人数" type="number" min="0" step="1" value={max} onChange={e=>setMax(e.target.value)} placeholder="不限"/></label>
</div></details>
   <button type="button" onClick={reset}>重置</button>
   {discover?<button className="primary" type="submit" disabled={busy||!query.trim()}>{busy?'搜索中…':'搜索官网'}</button>:<button type="button" onClick={onDiscover}>去发现主播</button>}
  </form>
  {discover&&<p className="footnote">条件筛选作用于本次官网返回的结果，即时生效；未提供地区或采样变化的资料不会补造数值。</p>}
  <p role="status" className="footnote">{error|| (discover?busy?'正在搜索官网…':result?`官网用户名搜索 · 女主播分类 · 返回 ${result.models.length} / ${result.total} 位 · 筛选后 ${rows.length} 位${result.skipped?` · 已略过 ${result.skipped} 条无法识别的资料`:``}`:'输入用户名并点击搜索；筛选条件即时生效。':`我的关注 ${models.filter(m=>m.favorite).length} 位 · 在线 ${models.filter(m=>m.favorite&&m.online&&m.fresh).length} 位 · 状态和人数为最近采样，过期显示待更新`)}</p>
  <div className="model-grid" ref={viewport.grid}>{rows.slice(0,viewport.count).map(m=><Card key={m.id} m={m} showContent={!discover} {...cardProps}/>)}</div>
  {!rows.length&&!busy&&<div className="empty"><strong>{discover?result?'没有符合条件的主播':'搜索官网，发现主播':'暂无符合条件的关注主播'}</strong><span>{discover?'可按完整用户名搜索，在结果中点击关注。':'在发现主播中点击关注后，会出现在这里。'}</span></div>}
  <div ref={viewport.sentinel} className="directory-load-status" role="status">{rows.length>0&&(viewport.count<rows.length?"继续滚动，自动加载更多":"已显示全部 "+rows.length+" 位")}</div>
 </section>;
}
