export const highlightDefaults={viewerRecord:true,tipRecord:true,plainTipRecord:false,menuTipRecord:false,plainTipMinimum:500,menuTipMinimum:500,viewerRatio:0.3,viewerIncrease:50,tipMinimum:100,tipRatio:3,singleTip:500,goalRecord:true,goalNotify:false,goalNearPercent:1,prebufferSeconds:0,menuDurationSeconds:180,goalDurationSeconds:900};
export function validateHighlightSettings(value={}){
 const out={...highlightDefaults};
 for(const [key,min,max] of [['menuDurationSeconds',30,21600],['goalDurationSeconds',30,21600],['prebufferSeconds',0,300],['viewerRatio',0.1,10],['viewerIncrease',1,1000000],['tipMinimum',1,10000000],['tipRatio',1,100],['singleTip',1,10000000],['plainTipMinimum',1,10000000],['menuTipMinimum',1,10000000]]){
  const n=value[key]??out[key];if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max||(!['viewerRatio','tipRatio'].includes(key)&&!Number.isInteger(n)))throw new Error('高光阈值无效');out[key]=n;
 }
 for(const key of ['viewerRecord','tipRecord','goalRecord','goalNotify','plainTipRecord','menuTipRecord']){const v=value[key]??out[key];if(typeof v!=='boolean')throw new Error('高光选项必须是布尔值');out[key]=v;}
 const p=value.goalNearPercent??1;if(typeof p!=='number'||!Number.isFinite(p)||p<0.1||p>20)throw new Error('目标剩余比例须为 0.1–20%');out.goalNearPercent=p;
 return out;
}
// Robust prior trend: isolated bad counts must not manufacture acceleration.
function viewerTrend(samples,origin){
 const median=values=>{const a=values.sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
 const slopes=[];
 for(let i=0;i<samples.length;i++)for(let j=i+1;j<samples.length;j++){
  const minutes=(samples[j].t-samples[i].t)/60000;
  if(minutes>=0.5)slopes.push((samples[j].viewers-samples[i].viewers)/minutes);
 }
 const slope=Math.max(0,slopes.length?median(slopes):0);
 const level=median(samples.map(o=>o.viewers-slope*(o.t-origin)/60000));
 return {slope,at:t=>Math.max(0,level+slope*(t-origin)/60000)};
}
// Require continuous observations from this buffer's lifetime, never pre-monitor history.
export function detectHighlight({now,since,observations,tips=[],coverage=[],settings=highlightDefaults}){
 // A classified live payment is an event, not a statistical trend.
 const reasons=[];
 const live=tips.filter(t=>t.source==='live'&&Number.isSafeInteger(Number(t.amount))&&Number(t.amount)>0&&Math.abs(new Date(t.received_at)-new Date(t.message_at))<30000&&+new Date(t.message_at)>=since&&+new Date(t.message_at)>now-30000&&+new Date(t.message_at)<=now);
 for(const [enabled,minimum,isMenu,kind,label] of [[settings.plainTipRecord,settings.plainTipMinimum,false,'plainTip','普通小费'],[settings.menuTipRecord,settings.menuTipMinimum,true,'menuTip','菜单打赏']]){
  if(!enabled)continue;
  for(const t of live.filter(t=>t.tip_menu===isMenu&&Number(t.amount)>=minimum))reasons.push({kind,text:label+' · 单笔 '+t.amount+' TK',value:Number(t.amount),threshold:minimum,eventKey:'tip:'+(t.message_id??[+new Date(t.message_at),t.amount,isMenu].join(':')),at:+new Date(t.message_at)});
 }
 const samples=observations.map(o=>({...o,t:new Date(o.observed_at).getTime()})).filter(o=>o.t>=since&&o.t<=now).sort((a,b)=>a.t-b.t);
 const last=samples.at(-1);if(!last||now-last.t>20000)return {ready:false,reasons};
 let start=0;for(let i=0;i<samples.length;i++)if(samples[i].error||samples[i].viewers==null||!samples[i].online||samples[i].room_status!=='public'||(i&&samples[i].t-samples[i-1].t>20000))start=i+(samples[i].error||samples[i].viewers==null||!samples[i].online||samples[i].room_status!=='public'?1:0);
 const valid=samples.slice(start);if(!valid.length||now-valid[0].t<300000)return {ready:false,reasons};
 const baseline=valid.filter(o=>o.t>=now-360000&&o.t<now-60000),recent=valid.filter(o=>o.t>=now-60000);
 const mean=a=>a.reduce((n,o)=>n+Number(o.viewers),0)/a.length;
 if(settings.viewerRecord!==false&&baseline.length&&recent.length){
  const trend=viewerTrend(baseline,now-60000),current=mean(recent),expected=recent.reduce((sum,o)=>sum+trend.at(o.t),0)/recent.length;
  const threshold=expected=>Math.max(expected*(1+settings.viewerRatio),expected+settings.viewerIncrease);
  const sustained=valid.filter(o=>o.t>=now-25000);
  if(current>=threshold(expected)&&sustained.length>=3&&sustained.at(-1).t-sustained[0].t>=20000&&sustained.every(o=>o.viewers>=threshold(trend.at(o.t))))reasons.push({kind:'viewers',text:`人数加速上涨 · 预计 ${Math.round(expected)} → 实际 ${Math.round(current)}`,baseline:expected,value:current,priorRate:trend.slope});
 }
 const covered=coverage.some(c=>new Date(c.started_at).getTime()<=now-330000&&new Date(c.ended_at||c.last_seen).getTime()>=now-10000&&!c.ended_at);
 if(covered){
  // Historical replays received on reconnect must not manufacture a live spike.
  const events=tips.filter(t=>t.source==='live'&&Number.isSafeInteger(Number(t.amount))&&Number(t.amount)>0&&Math.abs(new Date(t.received_at)-new Date(t.message_at))<30000);
  const latest=events.filter(t=>new Date(t.message_at).getTime()>now-30000&&new Date(t.message_at).getTime()<=now);
  const total=latest.reduce((n,t)=>n+Number(t.amount),0),prior=events.filter(t=>new Date(t.message_at).getTime()>now-330000&&new Date(t.message_at).getTime()<=now-30000).reduce((n,t)=>n+Number(t.amount),0)/10;
  if(settings.tipRecord!==false&&total>=settings.tipMinimum&&total>=prior*settings.tipRatio)reasons.push({kind:'tips',text:`30 秒内 ${total} TK`,value:total,baseline:prior});
  const largest=Math.max(0,...latest.map(t=>Number(t.amount)));if(settings.tipRecord!==false&&largest>=settings.singleTip)reasons.push({kind:'singleTip',text:`单笔 ${largest} TK`,value:largest});

 }
 return {ready:true,reasons};
}
