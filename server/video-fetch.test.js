import test from 'node:test';
import assert from 'node:assert/strict';
import {createVideoFetcher,videoStreamFailed} from './video-fetch.js';
import {resolvePublicSource} from './public-source.js';
import {createSourceRelay} from './source-relay.js';

const origin='https://media-hls.doppiocdn.net';
const chunk=origin+'/one.mp4?q=2';
const headers={Range:'bytes=3-5',Referer:'https://stripchat.com/fixture'};
const media='#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:10\n#EXTINF:2,\none.mp4?q=2\n';
function fixture(fn,options={}){
 const log=[],dispatcher={};
 const state={time:100,mode:'direct-fallback',enabled:true};
 const read=createVideoFetcher({
  now:()=>state.time,mode:()=>state.mode,enabled:()=>state.enabled,dispatcher,
  request:async(url,init)=>{
   const route=init.dispatcher===dispatcher?'direct':'normal';
   log.push(route);
   return fn({url,init,route,state});
  },...options
 });
 return {state,log,read};
}

test('video uses its own dispatcher and carries the original Range through failover, then recovers',async()=>{
 const controller=new AbortController();
 const {state,read,log}=fixture(({route,url,init,state})=>{
  if(url===chunk){
   assert.deepEqual(init.headers,headers);
   if(route==='normal')assert.equal(init.signal,controller.signal);
   if(state.time===100&&route==='direct')throw new TypeError('connect timeout');
  }
  return new Response('abc',{status:206});
 });
 const get=()=>read(chunk,{headers,signal:controller.signal});
 assert.equal(await (await get()).text(),'abc');
 state.time+=20000;
 assert.equal((await get()).status,206);
 await read('https://edge-hls.doppiocdn.net/a');
 state.time+=10000;
 await get();
 assert.deepEqual(log,['direct','normal','normal','direct','direct']);
});

test('saving direct-only supersedes cooldown and a disabled proxy cannot be used on failure',async()=>{
 const {state,log,read}=fixture(({route})=>{
  if(route==='direct')throw Error('offline');
  return new Response('ok');
 });
 await read(chunk);
 state.mode='direct-only';
 await assert.rejects(read(chunk),/offline/);
 state.mode='direct-fallback';state.enabled=false;
 await assert.rejects(read(chunk),/offline/);
 state.mode='proxy';state.enabled=true;
 await read(chunk);
 assert.deepEqual(log,['direct','normal','direct','direct','normal']);
});

test('client cancel, changed user preference and terminal HTTP failures never initiate a proxy request',async()=>{
 const abort=new AbortController();
 const {read,log}=fixture(({state})=>{
  if(!abort.signal.aborted)abort.abort();
  else state.mode='direct-only';
  throw Error('network');
 });
 await assert.rejects(read(chunk,{signal:abort.signal}),{name:'AbortError'});
 await assert.rejects(read(chunk),/network/);
 assert.deepEqual(log,['direct','direct']);
 for(const status of [400,401,403,404,410,429]){
  const t=fixture(()=>new Response('',{status}));
  assert.equal((await t.read(chunk)).status,status);
  assert.deepEqual(t.log,['direct']);
 }
});

test('a stalled direct request leaves the caller signal usable for the proxy',async()=>{
 const abort=new AbortController();
 const {read,log}=fixture(({route,init})=>route==='normal'?new Response('backup'):
  new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true})),{timeout:15});
 assert.equal(await (await read(chunk,{signal:abort.signal})).text(),'backup');
 assert.equal(abort.signal.aborted,false);
 assert.deepEqual(log,['direct','normal']);
});

test('bad gateway, HTML and truncated manifests are discarded before fallback',async()=>{
 for(const direct of [
  ()=>new Response('error',{status:503}),
  ()=>new Response('<html>',{headers:{'content-type':'text/html'}}),
  ()=>new Response('broken'),
  ()=>new Response(new ReadableStream({start(c){c.error(Error('lost'));}}))
 ]){
  const {read,log}=fixture(({route})=>route==='direct'?direct():new Response(media));
  assert.equal(await (await read(origin+'/index.m3u8',{manifest:true})).text(),media);
  assert.deepEqual(log,['direct','normal']);
 }
});

test('an interrupted body switches the next fetch, except when the caller cancelled it',async()=>{
 for(const cancelled of [false,true]){
  const ctrl=new AbortController();
  const {read,log}=fixture(()=>new Response('body'));
  const response=await read(chunk,{signal:ctrl.signal});
  if(cancelled)ctrl.abort();
  videoStreamFailed(response);
  await read(chunk);
  assert.deepEqual(log,['direct',cancelled?'direct':'normal']);
 }
});

test('the public page stays on the normal route, playlists and relayed segments use the video route',async t=>{
 const master='https://edge-hls.doppiocdn.net/hls/master.m3u8';
 const variant=origin+'/high.m3u8',pageUrl='https://stripchat.com/fixture';
 const data={
  viewCamBase:{model:{username:'fixture',id:11,status:'public',streamName:'11'}},
  viewCam:{isCamAvailable:true},
  configV3:{initialCommon:{hlsStreamHost:'doppiocdn.net',hlsStreamUrlTemplate:master}}
 };
 const calls=[];
 const {read,log}=fixture(({route,url,init})=>{
  calls.push(url);
  assert.equal(init.headers.Referer,pageUrl);
  if(url===master)return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=200\n'+variant);
  if(url===variant)return new Response(media);
  assert.equal(url,chunk);assert.equal(init.headers.Range,headers.Range);
  if(route==='direct')return new Response('',{status:502});
  return new Response('abc',{status:206,headers:{'Content-Range':'bytes 3-5/8','Content-Length':'3'}});
 });
 const source=await resolvePublicSource('fixture',{mediaFetcher:read,fetcher:async url=>{
  assert.equal(url,pageUrl);
  return new Response('window.__PRELOADED_STATE__ = '+JSON.stringify(data));
 }});
 assert.equal(source.url,variant);
 const relay=await createSourceRelay(source,{fetcher:read});t.after(()=>relay.close());
 const manifest=await (await fetch(relay.url)).text();
 const path=manifest.split('\n').find(s=>s.startsWith('http://127.0.0.1:'));
 const result=await fetch(path,{headers:{Range:headers.Range}});
 assert.equal(result.status,206);assert.equal(result.headers.get('content-range'),'bytes 3-5/8');
 assert.equal(await result.text(),'abc');
 assert.deepEqual(calls,[master,variant,variant,chunk,chunk]);
 assert.deepEqual(log,['direct','direct','direct','direct','normal']);
});

test('direct-only never sends unrecognized URLs or redirects to the default dispatcher',async()=>{
 const {state,read,log}=fixture(()=>Response.redirect('https://other.invalid/file.mp4'));
 state.mode='direct-only';
 await assert.rejects(read('https://doppiocdn.net.other.invalid/file.mp4'));
 await assert.rejects(read('http://127.0.0.1/private'));
 await assert.rejects(read(chunk));
 assert.deepEqual(log,['direct']);
});
