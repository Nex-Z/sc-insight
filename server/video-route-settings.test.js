import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import {pool} from './db.js';
import {proxyEnabled} from './proxy.js';
import {getVideoRouteMode,loadVideoRoute,videoRouteRoutes} from './video-route-settings.js';

test('video route settings use a separate key and only change after a successful write',async t=>{
 let saved,fail=false;
 const writes=[];
 t.mock.method(pool,'query',async(sql,params)=>{
  if(sql.startsWith('SELECT')){
   assert.match(sql,/WHERE key='video_route'/);
   return {rows:saved?[{value:saved}]:[]};
  }
  assert.match(sql,/INSERT INTO settings\(key,value\) VALUES\('video_route',\$1\)/);
  assert.match(sql,/ON CONFLICT\(key\) DO UPDATE/);
  writes.push(params);
  assert.equal(getVideoRouteMode(),saved?.mode||'direct-fallback');
  if(fail)throw Error('mock database failure');
  [saved]=params;
 });
 const app=express();
 app.use(express.json());
 app.use('/api',videoRouteRoutes);
 const server=app.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url=`http://127.0.0.1:${server.address().port}/api/video-route`;
 const put=body=>fetch(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const enabled=proxyEnabled();
 const expected=mode=>({mode,proxyEnabled:enabled});
 assert.equal(typeof enabled,'boolean');
 await loadVideoRoute();
 assert.equal(getVideoRouteMode(),'direct-fallback');
 assert.deepEqual(await (await fetch(url)).json(),expected('direct-fallback'));
 for(const body of [{},[],{mode:null},{mode:['proxy']},{mode:'invalid'},{mode:'proxy',proxyEnabled:true}]){
  const r=await put(body);
  assert.equal(r.status,400);
  assert.ok((await r.json()).error);
 }
 assert.equal(writes.length,0);
 for(const mode of ['proxy','direct-fallback','direct-only']){
  const r=await put({mode});
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),expected(mode));
  assert.deepEqual(writes.at(-1),[{mode}]);
  assert.equal(getVideoRouteMode(),mode);
 }
 fail=true;
 const failure=await put({mode:'proxy'});
 assert.equal(failure.status,503);
 assert.doesNotMatch(await failure.text(),/mock database failure/);
 assert.equal(getVideoRouteMode(),'direct-only');
 assert.deepEqual(await (await fetch(url)).json(),expected('direct-only'));
 assert.equal(proxyEnabled(),enabled);
 saved={mode:'proxy'};await loadVideoRoute();
 assert.equal(getVideoRouteMode(),'proxy');
 saved=undefined;await loadVideoRoute();
 assert.equal(getVideoRouteMode(),'direct-fallback');
});
