import {classifyRoom} from '../src/room-state.js';
import {rememberSnapshot} from './snapshot-hints.js';
const prefixHints=new Map();
const validCount=n=>Number.isSafeInteger(n)&&n>=0;
function trackedIndex(group,id,name){
 if(!Array.isArray(group?.models)||!validCount(group.totalCount))return -1;
 return group.models.findIndex(m=>String(m?.id)===String(id)&&typeof m?.username==='string'&&
  m.username.toLowerCase()===name.toLowerCase()&&validCount(m.viewersCount));
}
export function publicImageUrl(value){
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}
}
export async function searchOfficialModels(query,{fetcher=fetch,trackedId}={}){
 if(typeof query!=='string'||!query.trim()||query.trim().length>80)throw new Error('请输入 1–80 个字符的搜索词');
 query=query.trim();
 async function request(term,limit='100'){
 const url=new URL('https://stripchat.com/api/front/v5/models/search/group/all');
 url.search=new URLSearchParams({query:term,limit,primaryTag:'girls'});
 const response=await fetcher(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
 if(!response.ok){
  await response.body?.cancel().catch(()=>{});
  throw Object.assign(new Error(`官网搜索失败（HTTP ${response.status}）`),{status:response.status});
 }
 const reader=response.body.getReader();let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4*1024*1024)throw new Error('官网搜索响应过大');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 // Remember where a forwarded name was found, never its viewer count. A miss
 // (including a changed rank or identity) falls back to full discovery.
 const hint=trackedId&&prefixHints.get(trackedId);
 let data;
 if(hint&&hint.name===query&&Date.now()<hint.expires){
  let page;
  try{page=await request(hint.prefix,hint.limit);}
  catch(error){
   if(hint.limit==='100'||![400,422].includes(error.status))throw error;
   hint.limit='100';
   page=await request(hint.prefix);
  }
  const group=page?.groups?.username,index=trackedIndex(group,trackedId,query);
  if(index>=0)data={groups:{username:{models:[group.models[index]],totalCount:1}}};
 }
 if(hint&&!data)prefixHints.delete(trackedId);
 data??=await request(query,trackedId?'1':'100');
 if(trackedId && !(data?.groups===null && data.fw===true)){
  if(trackedIndex(data?.groups?.username,trackedId,query)<0)data=await request(query);
 }
 let group=data?.groups?.username;
 // Exact-name searches may return a forwarding response without result groups.
 if(data?.groups===null&&data.fw===true){
  group={models:[],totalCount:0};
  if(/^[-\w]{4,80}$/.test(query)){
   let prefix=query;
   while(prefix.length>3){
    prefix=prefix.slice(0,Math.max(3,Math.floor(prefix.length*2/3)));
    const fallback=await request(prefix);
    if(fallback?.groups===null&&fallback.fw===true)continue;
    const names=fallback?.groups?.username;
    if(!Array.isArray(names?.models)||!Number.isInteger(names.totalCount)||names.totalCount<0)throw new Error('官网搜索响应结构变化');
    const index=trackedId?trackedIndex(names,trackedId,query):-1;
    if(index>=0&&index<100){
     if(prefixHints.size>=2000)prefixHints.delete(prefixHints.keys().next().value);
     prefixHints.set(trackedId,{name:query,prefix,limit:String(index+1),expires:Date.now()+300000});
    }
    const matches=names.models.filter(m=>typeof m?.username==='string'&&m.username.toLowerCase().includes(query.toLowerCase()));
    group={models:matches,totalCount:new Set(matches.map(m=>String(m.id))).size};
    break;
   }
  }
 }
 if(!Array.isArray(group?.models)||!Number.isInteger(group.totalCount)||group.totalCount<0)throw new Error('官网搜索响应结构变化');
 const unique=new Map();let skipped=0;
 for(const m of group.models){
  if(!m||! /^[1-9]\d*$/.test(String(m.id))||(typeof m.id==='number'&&!Number.isSafeInteger(m.id))||typeof m.username!=='string'||!/^[-\w]{1,80}$/.test(m.username)){skipped++;continue;}
  const viewers=validCount(m.viewersCount)?m.viewersCount:(trackedId?null:0);
  unique.set(String(m.id),{source_id:String(m.id),snapshot_url:rememberSnapshot(m),name:m.username,country:m.country||'未知',viewers,room_status:classifyRoom(m).status,online:classifyRoom(m).online,fresh:Boolean(m.status),cover_url:publicImageUrl(m.previewUrlThumbBig)||publicImageUrl(m.previewUrl),avatar_url:publicImageUrl(m.avatarUrl)});
 }
 return {models:[...unique.values()],total:group.totalCount,skipped,scope:'官网用户名搜索 · 女主播分类'};
}
