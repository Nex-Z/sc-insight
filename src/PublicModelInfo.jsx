import React,{useEffect,useRef,useState} from 'react';
import {startVisiblePoll} from './visible-poll.js';
export function usePublicInfo(id,route,interval){
 const [state,setState]=useState({data:null,error:''}),[retry,setRetry]=useState(0);
 const cached=useRef(null);
 useEffect(()=>{
  const controller=new AbortController();
  const {signal}=controller;
  setState({data:null,error:''});
  async function load(manual){
   const previous=cached.current;
   if(!manual&&previous?.id===id&&previous.retry===retry&&Date.now()-previous.time<300000&&
      (previous.route===route||route==='public-profile?view=background'&&previous.route==='public-profile')){
    setState({data:previous.data,error:'',id,route});
    return;
   }
   try{
    const r=await fetch(`/api/models/${id}/${route}`,{signal});
    const data=await r.json();
    if(!r.ok)throw new Error(data.error||'读取失败');
    if(!signal.aborted){
     if(route.startsWith('public-profile'))cached.current={data,id,route,time:Date.now(),retry};
     setState({data,error:'',id,route});
    }
   }catch(e){if(!signal.aborted)setState(s=>({...s,error:e.message}));}
  }
  const stop=startVisiblePoll(load,interval);
  return()=>{stop();controller.abort();};
 },[id,route,interval,retry]);
 return {...state,data:state.id===id&&state.route===route?state.data:null,retry:()=>setRetry(v=>v+1)};
}
const n=v=>v==null?'—':v.toLocaleString('zh-CN');
function ErrorState({error,retry}){return error?<p className="public-info-error" role="status">{error} <button onClick={retry}>重试</button></p>:null;}
export function LiveRoomInfo({model}){
 const {data,error,retry}=usePublicInfo(model.id,'room-info',30000);
 return <section className="public-room-info" aria-label="直播目标与在线成员"><div className="md-section"><div className="md-section-title"><h2>直播目标</h2>{data?.goal&&<span>TK</span>}</div><ErrorState error={error} retry={retry}/>{data?.goal?<><p className="room-goal-title">{data.goal.description||'本轮目标'}</p><div className="room-goal-numbers"><strong>{n(data.goal.spent)} <small>/ {n(data.goal.target)}</small></strong><span>{data.goal.percent==null?'进度未知':`${data.goal.percent.toFixed(1)}%`}</span></div><progress aria-label="直播目标进度" max={data.goal.target} value={data.goal.spent??undefined}/></>:<p className="muted">{!data?'正在读取…':data.live?'主播未开启目标':'当前没有公开直播目标'}</p>}</div><div className="md-section"><div className="md-section-title"><h2>在线成员</h2>{data?.audience&&<span>可见 {data.audience.members.length}{data.audience.truncated?'+':''} · 游客 {n(data.audience.guests)}</span>}</div><div className="room-members">{data?.audience?.members.map(m=><span key={m.id} className={m.isModel?'room-member is-model':'room-member'}>{m.isModel&&<b>主播</b>}{m.level!=null&&<small>Lv.{m.level}</small>}{m.name}</span>)}{!data?.audience?.members.length&&<p className="muted">{!data?'正在读取…':data.audienceError||(!data.live?'当前不在公开直播':'暂无公开可见成员')}</p>}</div></div></section>;
}
const labels={female:'女',male:'男',couple:'双人',trans:'跨性别',bodyTypeAverage:'匀称',bodyTypeSlim:'纤细',bodyTypeAthletic:'健美',bodyTypeCurvy:'丰满',hairColorBrown:'棕色',hairColorBlack:'黑色',hairColorBlond:'金色',hairColorRed:'红色',eyeColorBlack:'黑色',eyeColorBrown:'棕色',eyeColorBlue:'蓝色',eyeColorGreen:'绿色'};
const languageNames=new Intl.DisplayNames(['zh-CN'],{type:'language'}),regionNames=new Intl.DisplayNames(['zh-CN'],{type:'region'});
function display(names,value){try{return names.of(value)||value;}catch{return value;}}
export function PublicModelProfile({model,profile,onImage}){
 const {data,error,retry}=profile;
 return <section className="public-model-profile" aria-label="官网主播资料"><div className="md-section-title"><h2>官网资料</h2><a href={`https://stripchat.com/${encodeURIComponent(model.name)}/profile`} target="_blank" rel="noreferrer">官网主页 ↗</a></div><ErrorState error={error} retry={retry}/>{!data?<p className="muted">{error?'资料暂未加载':'正在读取公开资料…'}</p>:<><div className="public-profile-summary"><dl><div><dt>官方等级</dt><dd>{data.level==null?'未公开':`Lv.${data.level}`}</dd></div><div><dt>官网关注人数</dt><dd>{n(data.followers)}</dd></div><div><dt>用户评分</dt><dd>{data.ratingCount>0?`${n(data.rating)} / 5`:'暂无评分'}<small>{data.ratingCount>0?`${n(data.ratingCount)} 人评分`:''}</small></dd></div>{data.age!=null&&<div><dt>年龄</dt><dd>{data.age}</dd></div>}{[['性别',data.gender],['体型',data.bodyType],['发色',data.hairColor],['眼睛',data.eyeColor]].filter(([,v])=>labels[v]).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{labels[v]}</dd></div>)}{data.country&&<div><dt>地区</dt><dd>{display(regionNames,data.country.toUpperCase())}{data.city?' · '+data.city:''}</dd></div>}{data.languages.length>0&&<div><dt>语言</dt><dd>{data.languages.map(l=>display(languageNames,l==='zt'?'zh-Hant':l)).join('、')}</dd></div>}</dl>{(data.name||data.bio||data.statusText)&&<div className="public-profile-bio">{data.name&&<h3>{data.name}</h3>}{data.bio&&<p>{data.bio}</p>}{data.statusText&&<p className="muted">{data.statusText}</p>}</div>}</div><div className="public-profile-columns"><section className="md-section"><div className="md-section-title"><h3>小费菜单</h3><span>{data.menu.enabled?'TK':'未开启'}</span></div>{data.unavailable.includes('menu')?<p className="muted">菜单暂不可用</p>:data.menu.items.length?<div className="public-tip-menu">{data.menu.items.map((m,i)=><div key={i}><span>{m.activity}</span><b>{n(m.price)}</b></div>)}</div>:<p className="muted">暂无公开菜单</p>}</section><section className="md-section"><div className="md-section-title"><h3>用户评价</h3><span>{data.reviews?`${n(data.reviews.total)} 条 · 最近 20 条`:''}</span></div><div className="public-reviews">{data.reviews?.items.map(r=><article key={r.id}><header><strong>{r.author}</strong><span>{n(r.score)} / 5</span></header><p>{r.text||'仅评分'}</p><time>{r.at?new Date(r.at).toLocaleDateString('zh-CN'):''}</time></article>)}{!data.reviews?.items.length&&<p className="muted">{data.reviews?'暂无公开评价':'评价暂不可用'}</p>}</div></section></div><section className="md-section public-albums"><div className="md-section-title"><h3>公开相册</h3></div>{data.albums?.items.map(a=><section key={a.id}><h4>{a.name==='Public'?'公开相册':a.name} <small>{n(a.count)} 张</small></h4><div className="public-photo-grid">{a.photos.map(p=><button key={p.id} className="photo-open" aria-label="查看相册大图" onClick={()=>onImage({url:p.fullUrl||p.url,alt:a.name})}><img src={p.url} alt={a.name==='Public'?'公开相册照片':a.name} loading="lazy" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.style.visibility='hidden';}}/></button>)}</div></section>)}{!data.albums?.items.length&&<p className="muted">{data.albums?'暂无公开免费相册':'相册暂不可用'}</p>}</section></>}</section>;
}
