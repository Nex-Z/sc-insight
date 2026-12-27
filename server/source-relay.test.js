import test from 'node:test';
import assert from 'node:assert/strict';
import {createSourceRelay} from './source-relay.js';

test('expired playlist resolves again; segments and ranges use refreshed headers',async()=>{
 const calls=[];let refreshed=0;
 const relay=await createSourceRelay({url:'https://cdn.example/expired.m3u8',pageUrl:'https://example/old'},{
  refresh:async()=>{refreshed++;return {url:'https://cdn.example/current.m3u8',pageUrl:'https://example/current'};},
  fetcher:async(url,options)=>{calls.push({url,options});
   if(url.endsWith('expired.m3u8'))return new Response('',{status:403});
   if(url.endsWith('current.m3u8'))return new Response('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:20\n#EXTINF:2,\nhttps://cdn.example/chunk.ts?existing=value\n');
   return new Response('abc',{status:206,headers:{'Content-Range':'bytes 0-2/10','Content-Type':'video/mp2t'}});
  }
 });
 try{
  const body=await(await fetch(relay.url)).text();const url=body.split('\n').find(l=>l.startsWith('http'));
  assert.ok(url.startsWith('http://127.0.0.1:'));assert.equal(refreshed,1);
  const response=await fetch(url,{headers:{Range:'bytes=0-2'}});assert.equal(response.status,206);assert.equal(await response.text(),'abc');
  assert.equal(calls.at(-1).url,'https://cdn.example/chunk.ts?existing=value');
  assert.equal(calls.at(-1).options.headers.Referer,'https://example/current');assert.equal(calls.at(-1).options.headers.Range,'bytes=0-2');
  await fetch(relay.url);assert.equal(refreshed,1);
 }finally{relay.close();}
 assert.equal((await fetch(relay.url)).status,404);
});

test('closing during refresh prevents renewed requests and releases resources',async()=>{
 let resolveRefresh,started;const ready=new Promise(r=>started=r);let reads=0;
 const relay=await createSourceRelay({url:'https://cdn.example/expired.m3u8'},{fetcher:async()=>{reads++;return new Response('',{status:403});},refresh:()=>{started();return new Promise(r=>resolveRefresh=r);}});
 const response=fetch(relay.url);await ready;relay.close();resolveRefresh({url:'https://cdn.example/new.m3u8'});
 assert.equal((await response).status,502);assert.equal(reads,1);assert.deepEqual(relay.stats(),{resources:0,closed:true});
});

test('transient playlist and segment failures retry without changing range or credentials',async()=>{
 let playlists=0,segments=0;
 const relay=await createSourceRelay({url:'https://cdn.example/live.m3u8',pageUrl:'https://example/Alice'},{fetcher:async(url,options)=>{
 if(url.endsWith('m3u8')){if(++playlists===1)return new Response('',{status:503});return new Response('#EXTM3U\n#EXTINF:2,\nchunk.ts\n');}
 assert.equal(options.headers.Range,'bytes=0-2');if(++segments===1)throw new TypeError('connection reset');return new Response('abc',{status:206});
 }});
 try{const body=await(await fetch(relay.url)).text();const segment=body.split('\n').find(l=>l.startsWith('http'));assert.equal(await(await fetch(segment,{headers:{Range:'bytes=0-2'}})).text(),'abc');assert.equal(playlists,2);assert.equal(segments,2);}finally{relay.close();}
});
test('authorization failures are not retried as transient segment failures',async()=>{
 let calls=0;const relay=await createSourceRelay({url:'https://cdn.example/live.m3u8'},{fetcher:async()=>{calls++;return new Response('',{status:403});}});
 try{assert.equal((await fetch(relay.url)).status,502);assert.equal(calls,1);}finally{relay.close();}
});

const source={url:'https://cdn.example/stream.m3u8',pageUrl:'https://example/room',modelId:'11'};
const playlist=(seq=1)=>`#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:${seq}\n#EXTINF:2,\nsegment.ts?id=1\n`;
async function fixture(t,fetcher,override={}){
 const relay=await createSourceRelay({...source,...override},{fetcher});
 t.after(()=>relay.close());
 const body=await (await fetch(relay.url)).text();
 return body.match(/http:\/\/127\.0\.0\.1:[^"\n]+/g);
}
const read=async(url,Range)=>{const response=await fetch(url,{headers:Range?{Range}:{}});return response.text();};

test('probe and recorder reuse finished segments across relays only for the same source, sequence and range',async t=>{
 let calls=0,seq=1,query=1;
 const fetcher=async(url,{headers})=>{
  if(url.endsWith('m3u8'))return new Response(playlist(seq).replace('id=1','id='+query));
  calls++;
  const slice=headers.Range==='bytes=1-';
  return new Response(slice?'bc':'abc',{status:headers.Range?206:200,headers:{
   'Content-Type':'video/mp2t','Content-Length':slice?'2':'3',
   ...(headers.Range?{'Content-Range':slice?'bytes 1-2/3':'bytes 0-2/3'}:{})
  }});
 };
 const [probe]=await fixture(t,fetcher),[recorder]=await fixture(t,fetcher);
 assert.equal(await read(probe,'bytes=0-'),'abc');
 const hit=await fetch(recorder,{headers:{Range:'bytes=0-'}});
 assert.equal(hit.status,206);assert.equal(hit.headers.get('content-range'),'bytes 0-2/3');
 assert.equal(hit.headers.get('cache-control'),'no-store');assert.equal(await hit.text(),'abc');
 assert.equal(calls,1);
 assert.equal(await read(recorder,'bytes=1-'),'bc');
 assert.equal(await read(recorder),'abc');assert.equal(await read(probe),'abc');assert.equal(calls,3);
 for(const other of [{modelId:'12'},{pageUrl:'https://example/other'},{url:'https://cdn.example/other.m3u8'}]){
  await read((await fixture(t,fetcher,other))[0]);
 }
 assert.equal(calls,6);
 seq++;await read((await fixture(t,fetcher))[0]);
 query++;await read((await fixture(t,fetcher))[0]);
 await read((await fixture(t,(...args)=>fetcher(...args)))[0]);
 assert.equal(calls,9);
});

test('numbered media with a reused URL stays distinct and expires after five seconds',async t=>{
 let calls=0;
 const fetcher=async url=>{
  if(url.endsWith('m3u8'))return new Response(playlist()+'#EXTINF:2,\nsegment.ts?id=1\n');
  return new Response(String(++calls),{headers:{'Content-Length':'1'}});
 };
 const [first,second]=await fixture(t,fetcher);
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 assert.equal(await read(first),'1');assert.equal(await read(second),'2');
 assert.equal(await read(first),'1');
 t.mock.timers.tick(5001);assert.equal(await read(first),'3');
});

test('never reuse URI attributes, unnumbered segments, nonpublic or unverified responses',async t=>{
 let calls=0,body=playlist().replace('#EXTINF','#EXT-X-KEY:METHOD=AES-128,URI="key.key"\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF');
 let headers={'Content-Length':'3'};
 const fetcher=async url=>{
  if(url.endsWith('m3u8'))return new Response(body);
  calls++;return new Response('abc',{headers});
 };
 const [key,init,media]=await fixture(t,fetcher);
 const twice=async url=>{const before=calls;await read(url);await read(url);assert.equal(calls,before+2);};
 await twice(key);await twice(init);
 for(const control of ['no-store','public, private','max-age=0','no-cache','s-maxage=0, max-age=60']){
  headers={'Content-Length':'3','Cache-Control':control};await twice(media);
 }
 headers={'Content-Length':'3',Expires:new Date(0).toUTCString()};await twice(media);
 headers={'Content-Length':'3','Cache-Control':'max-age=10',Age:'10'};await twice(media);
 headers={'Content-Length':'3','Set-Cookie':'example=value'};await twice(media);
 headers={'Content-Length':'3'};body=playlist().replace('#EXT-X-MEDIA-SEQUENCE:1\n','');
 await twice((await fixture(t,fetcher))[0]);
 body=playlist().replace('segment.ts','segment.key');
 await twice((await fixture(t,fetcher))[0]);
});

test('the first download streams immediately and a cancelled partial response is never reused',async t=>{
 let calls=0;
 const aborted=Promise.withResolvers();
 const fetcher=async(url,{signal})=>{
  if(url.endsWith('m3u8'))return new Response(playlist());
  const headers={'Content-Length':'3'};
  if(++calls>1)return new Response('abc',{headers});
  return new Response(new ReadableStream({start(controller){
   controller.enqueue(Buffer.from('a'));
   signal.addEventListener('abort',()=>{controller.error(signal.reason);aborted.resolve();});
  }}),{headers});
 };
 const [url]=await fixture(t,fetcher);
 const response=await fetch(url,{signal:AbortSignal.timeout(3000)}),reader=response.body.getReader();
 assert.equal(Buffer.from((await reader.read()).value).toString(),'a');
 await reader.cancel();await aborted.promise;
 assert.equal(await read(url),'abc');assert.equal(await read(url),'abc');assert.equal(calls,2);
});
