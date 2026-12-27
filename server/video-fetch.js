import {Agent} from 'undici';
import {proxyEnabled} from './proxy.js';
import {getVideoRouteMode} from './video-route-settings.js';

// An explicit dispatcher bypasses both the application's global proxy and
// Node's environment proxy. It is used only by the public HLS pipeline.
const directAgent=new Agent({keepAliveTimeout:30000,connect:{timeout:4000}});
const activeStreams=new WeakMap();
const isCdn=u=>u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
 (u.hostname.endsWith('.doppiocdn.net')||u.hostname.endsWith('.strpst.com'));
const routeError=()=>Object.assign(new Error('视频清单或分片响应无效'),{code:'INVALID_VIDEO_RESPONSE'});

// Read small playlists before committing to a route, so a truncated manifest
// or an HTTP 200 error page can still fall back. Video chunks stay streaming.
async function playlist(response){
 const reader=response.body?.getReader();
 if(!reader)throw routeError();
 const chunks=[];let length=0;
 try{
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   length+=value.length;
   if(length>512*1024)throw routeError();
   chunks.push(value);
  }
 }finally{await reader.cancel().catch(()=>{});}
 const body=Buffer.concat(chunks);
 if(!body.subarray(0,64).toString().trimStart().startsWith('#EXTM3U'))throw routeError();
 const buffered=new Response(body,{status:response.status,headers:response.headers});
 // Relative playlist paths must resolve against the final redirect location.
 Object.defineProperty(buffered,'url',{value:response.url});
 return buffered;
}

// The relay cannot splice two responses after sending the first bytes.
// On an interrupted transfer switch the next request, never a client cancel.
export function videoStreamFailed(response){
 activeStreams.get(response)?.();
 activeStreams.delete(response);
}

export function createVideoFetcher({
 request=(url,options)=>fetch(url,options),mode=getVideoRouteMode,enabled=proxyEnabled,
 now=Date.now,dispatcher=directAgent,timeout=5000,cooldown=30000
}={}){
 const retryAt=new Map();
 let previous;
 const fallbackAllowed=()=>mode()==='direct-fallback'&&enabled();
 function mark(origin){
  if(!fallbackAllowed())return;
  if(retryAt.size>=32)retryAt.delete(retryAt.keys().next().value);
  retryAt.set(origin,now()+cooldown);
 }
 return async function fetchVideo(url,{manifest=false,...options}={}){
  const setting=mode(),signal=options.signal;
  signal?.throwIfAborted();
  if(previous!==setting||!enabled())retryAt.clear();
  previous=setting;
  const normal=()=>request(url,options);
  if(setting==='proxy')return normal();
  let target=new URL(url);
  const origin=target.origin;
  const canRetry=setting==='direct-fallback'&&enabled();
  if(!isCdn(target)){
   if(canRetry)return normal();
   throw new Error('未识别的公开直播视频域名，已停止直连');
  }
  if(canRetry&&retryAt.get(origin)>now())return normal();
  const deadline=new AbortController();
  const timer=setTimeout(()=>deadline.abort(new DOMException('视频直连超时','TimeoutError')),timeout);
  const directSignal=signal?AbortSignal.any([signal,deadline.signal]):deadline.signal;
  try{
   for(let redirects=0;redirects<=4;redirects++){
    if(!isCdn(target))throw routeError();
    const r=await request(target.href,{...options,dispatcher,redirect:'manual',signal:directSignal});
    if([301,302,303,307,308].includes(r.status)&&r.headers.has('location')){
     await r.body?.cancel();
     target=new URL(r.headers.get('location'),target);
     continue;
    }
    // Authentication, expiry and rate limiting keep their normal handling.
    if(!r.ok){
     if(!canRetry||!(r.status===408||r.status>=500))return r;
     await r.body?.cancel();
     throw routeError();
    }
    if(!r.body||/^text\/html/i.test(r.headers.get('content-type')||'')){
     await r.body?.cancel();
     throw routeError();
    }
    if(manifest)return await playlist(r);
    if(canRetry)activeStreams.set(r,()=>{
     if(!signal?.aborted||signal.reason?.name==='TimeoutError')mark(origin);
    });
    return r;
   }
   throw routeError();
  }catch(error){
   signal?.throwIfAborted();
   if(!canRetry||!fallbackAllowed())throw error;
   mark(origin);
   return normal();
  }finally{clearTimeout(timer);}
 };
}

export const fetchVideo=createVideoFetcher();
