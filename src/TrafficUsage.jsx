import React,{useEffect,useState} from 'react';
import {ArrowDown,ArrowUp,ChevronRight} from 'lucide-react';
import {startVisiblePoll} from './visible-poll.js';
import './traffic-usage.css';

const units=['B','KB','MB','GB','TB','PB'];
const decimals=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const timestamp=new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
 hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
const direct=row=>row.directRx+row.directTx;
const proxy=row=>row.proxyRx+row.proxyTx;
const total=row=>direct(row)+proxy(row);
function bytes(value){
 let i=0;
 while(value>=1000&&i<units.length-1){value/=1000;i++;}
 return decimals.format(value)+' '+units[i];
}
function Amount({value}){
 return <span className="traffic-value" title={decimals.format(value)+' B'}>{bytes(value)}</span>;
}

// A historical request never replaces the current-day summary.
function useReport(month,paused=false){
 const [result,setResult]=useState(null),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(month===null||paused)return;
  const controller=new AbortController(),{signal}=controller;
  const stop=startVisiblePoll(async()=>{
   setResult(old=>({month,data:old?.month===month?old.data:null,busy:true}));
   try{
    const r=await fetch('/api/traffic'+(month?'?month='+encodeURIComponent(month):''),{signal});
    const data=await r.json();
    if(!r.ok)throw Error(data.error||'流量统计读取失败');
    if(!signal.aborted)setResult({month,data});
   }catch(e){
    if(!signal.aborted)setResult(old=>({...old,busy:false,error:e.message}));
   }
  },month?0:60000);
  return()=>{stop();controller.abort();};
 },[month,attempt,paused]);
 const state=result?.month===month?result:{busy:true};
 return {...state,retry:()=>setAttempt(n=>n+1)};
}

function ReportError({report}){
 if(!report.error)return null;
 return <div className="traffic-error" role="alert">
  <span>{report.error}{report.data&&'，下方保留上次结果。'}</span>
  <button type="button" onClick={report.retry}>重试</button>
 </div>;
}

function VolumeBar({row,max}){
 const width=value=>max?100*value/max+'%':'0%';
 return <div className="traffic-bar" aria-hidden="true">
  <i style={{width:width(direct(row))}}/><i style={{width:width(proxy(row))}}/>
 </div>;
}
function RouteName({via}){
 return <span className={'traffic-route traffic-'+via}>{via==='direct'?'直连':'代理'}</span>;
}
function Summary({title,period,row}){
 return <section className="panel traffic-summary" aria-label={title}>
  <header><h2>{title}</h2><time dateTime={period}>{period}</time></header>
  {row?<><strong><Amount value={total(row)}/></strong>
   <VolumeBar row={row} max={total(row)}/>
   <table aria-label={title+'线路明细'}>
    <thead><tr><th>线路</th><th>下行</th><th>上行</th><th>合计</th></tr></thead>
    <tbody>{['direct','proxy'].map(via=><tr key={via}>
     <th scope="row"><RouteName via={via}/></th>
     <td><Amount value={row[via+'Rx']}/></td>
     <td><Amount value={row[via+'Tx']}/></td>
     <td><Amount value={via==='direct'?direct(row):proxy(row)}/></td>
    </tr>)}</tbody>
   </table>
  </>:<p className="traffic-blank">暂无记录</p>}
 </section>;
}

const businessLabels={collection:'列表采集',search:'主播搜索',status:'状态检测',profile:'公开资料',room:'直播间网页',chatApi:'聊天配置与历史',chatLive:'实时聊天',video:'视频 CDN',other:'其他及升级前流量'};
function ProxyDetails({row}){
 const entries=Object.entries(row.breakdown||{});
 const rest=proxy(row)-entries.reduce((sum,[,bytes])=>sum+bytes,0);
 if(rest>0)entries.push(['other',rest]);
 if(!entries.length)return null;
 return <details className="traffic-business">
  <summary>代理明细</summary>
  {entries.sort((a,b)=>b[1]-a[1]).map(([key,bytes])=><div key={key}>
   <span>{businessLabels[key]||key}</span> <Amount value={bytes}/>
  </div>)}
 </details>;
}

function HistoryTable({rows,monthly,firstDay,onMonth}){
 const key=monthly?'month':'date';
 const ordered=[...rows].sort((a,b)=>b[key].localeCompare(a[key]));
 const max=rows.reduce((peak,row)=>Math.max(peak,total(row)),0);
 return <table className="traffic-table" aria-label={monthly?'月度流量':'每日流量'}>
  <thead><tr>
   <th>{monthly?'月份':'日期'}</th>
   <th>合计</th>
   <th><RouteName via="direct"/>合计</th>
   <th><RouteName via="proxy"/>合计</th>
  </tr></thead>
  <tbody>{ordered.map(row=><tr key={row[key]}>
   <th scope="row">
    {monthly?<button type="button" aria-label={'查看 '+row.month+' 每日流量'} onClick={()=>onMonth(row.month)}>
     {row.month}<ChevronRight size={15} aria-hidden="true"/>
    </button>:<time dateTime={row.date}>{row.date}</time>}
    {!monthly&&row.date===firstDay&&<small>首日</small>}
   </th>
   <td className="traffic-total"><Amount value={total(row)}/><VolumeBar row={row} max={max}/></td>
   {['direct','proxy'].map(via=><td className="traffic-pair" key={via}>
    <RouteName via={via}/>
    <strong><Amount value={via==='direct'?direct(row):proxy(row)}/></strong>
    <small className="traffic-directions">
     <span><ArrowDown size={13} aria-label="下行"/><Amount value={row[via+'Rx']}/></span>
     <span><ArrowUp size={13} aria-label="上行"/><Amount value={row[via+'Tx']}/></span>
    </small>
    {via==='proxy'&&<ProxyDetails row={row}/>}
   </td>)}
  </tr>)}</tbody>
 </table>;
}

function Details({current,selected,monthly,choose,setMonthly,firstDay}){
 const historical=useReport(monthly?null:selected);
 const data=current.data;
 const month=selected||data.month;
 const report=monthly||!selected?current:historical;
 const rows=monthly?data.months:report.data?.days;
 const options=[...new Set([data.month,month,...data.months.map(m=>m.month)])].sort().reverse();
 return <section className="panel traffic-history">
  <header>
   <div className="traffic-tabs" role="group" aria-label="统计周期">
    <button type="button" aria-pressed={!monthly} onClick={()=>setMonthly(false)}>按日</button>
    <button type="button" aria-pressed={monthly} onClick={()=>setMonthly(true)}>按月</button>
   </div>
   {!monthly&&<div className="traffic-month">
    <select aria-label="查看月份" value={month} onChange={e=>choose(e.target.value)}>
     {options.map(value=><option key={value} value={value}>{value}</option>)}
    </select>
    {selected&&<button type="button" onClick={()=>choose(data.month)}>返回本月</button>}
   </div>}
  </header>
  {selected&&!monthly&&<ReportError report={historical}/>}
  {rows?.length?<HistoryTable rows={rows} monthly={monthly} firstDay={firstDay} onMonth={choose}/>
   :report.busy?<p className="traffic-blank" role="status">正在读取流量记录…</p>
   :!report.error&&<p className="traffic-blank">{monthly?'暂无月度记录':month+' 暂无流量记录'}</p>}
 </section>;
}

export default function TrafficUsage(){
 const [selected,setSelected]=useState(null),[monthly,setMonthly]=useState(false);
 const current=useReport('',!!selected&&!monthly);
 const {data}=current;
 const first=data?.firstSeen?timestamp.format(new Date(data.firstSeen)):null;
 function choose(month){
  setSelected(month===data.month?null:month);
  setMonthly(false);
 }
 return <div className="traffic-usage">
  {(!selected||monthly)&&<ReportError report={current}/>}
  {!data?current.busy&&<p role="status" className="panel traffic-blank">正在读取流量统计…</p>
   :!data.months.length&&!data.days.length?<section className="panel empty">
    <strong>暂无流量记录</strong><span>有对外流量后，这里会显示直连与代理的收发量。</span>
   </section>:<>
    <div className="traffic-overview">
     <Summary title="今日合计" period={data.today} row={data.days.find(d=>d.date===data.today)}/>
     <Summary title="本月合计" period={data.month} row={data.months.find(m=>m.month===data.month)}/>
    </div>
    <div className="traffic-meta">
     <span>{first&&<>从 {first} 开始统计，首日仅含开始后的流量。</>}只列出有记录的日期。</span>
     {data.asOf&&<span>汇总截至 {timestamp.format(new Date(data.asOf))}（北京时间）</span>}
    </div>
    <Details current={current} selected={selected} monthly={monthly} choose={choose} setMonthly={setMonthly} firstDay={first?.slice(0,10)}/>
   </>}
  <footer>
   <p>按北京时间统计 SC 服务对外连接的收发字节，含直播、采集和聊天。控制台访问、数据库、本地转发、浏览器自行下载及 FFmpeg 拉取手填外链产生的流量均不计入。统计结果与服务商账单可能有差异。</p>
   <p>展开每日或每月的「代理明细」查看业务用量。升级前的流量无法追溯分类。每 15 秒写入一次。下行为接收，上行为发送，合计包含两者。按十进制换算，1 GB = 1,000 MB。</p>
  </footer>
 </div>;
}
