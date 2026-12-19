import test from 'node:test';
import assert from 'node:assert/strict';
import {trackedInterval,trackedSnapshot,validatePolling} from './polling.js';
const model={name:'fixture',source_id:'1'};
test('room inspection overrides misleading search offline state for a ticket show',async()=>{
 const result=await trackedSnapshot(model,{search:async()=>({models:[{...model,viewers:10,room_status:'offline',online:false}]}),inspect:async()=>({modelId:'1',status:'ticketShow',online:true,recordable:false})});
 assert.equal(result.online,true);assert.equal(result.room_status,'ticketShow');assert.equal(result.room_details.recordable,false);
});
test('polling intervals accept defaults and reject unsafe values',()=>{
 assert.deepEqual(validatePolling({trackedSeconds:5,generalSeconds:60}),{trackedSeconds:5,generalSeconds:60});
 for(const n of [0,4,3601,5.5,'5'])assert.throws(()=>validatePolling({trackedSeconds:n,generalSeconds:60}));
});
test('room HTTP failure never becomes offline; missing search does not hide confirmed status',async()=>{
 await assert.rejects(trackedSnapshot(model,{search:async()=>({models:[]}),inspect:async()=>{throw Error('HTTP 429');}}),/429/);
 const result=await trackedSnapshot(model,{search:async()=>{throw Error('search unavailable');},inspect:async()=>({modelId:'1',status:'offline',online:false})});assert.equal(result.online,false);assert.equal(result.viewers,null);
 await assert.rejects(trackedSnapshot(model,{search:async()=>({models:[]}),inspect:async()=>({modelId:'2',status:'offline',online:false})}),/身份/);
});

test('highlight sampling automatically accelerates only enabled models and restores configured cadence',()=>{
 const m={highlight_active:true};assert.equal(trackedInterval(m,60),5);assert.equal(trackedInterval(m,3600),5);m.highlight_active=false;assert.equal(trackedInterval(m,60),60);assert.equal(trackedInterval({},15),15);
});

test('offline sampling backs off even for highlights, unknown and online stay responsive',()=>{
 assert.equal(trackedInterval({online:false,highlight_active:true},5),300);
 assert.equal(trackedInterval({online:false},600),600);
 assert.equal(trackedInterval({online:true,highlight_active:true},5),5);
 assert.equal(trackedInterval({online:null,highlight_active:true},5),5);
});
import {makeRoomFetcher} from './shared-room.js';
test('public cam reads share bytes, expire, and never retain errors or non-cam requests',async()=>{
 const url='https://stripchat.com/api/front/v2/models/7/cam';
 let calls=0;
 const get=makeRoomFetcher(async()=>new Response(String(++calls),{status:calls===1?503:200}),100);
 assert.equal((await get(url)).status,503);
 const a=await Promise.all([get(url),get(url)]);
 assert.deepEqual(await Promise.all(a.map(r=>r.text())),['2','2']);
 assert.equal(await (await get(url+'/extra')).text(),'3');
 assert.equal(await (await get(url+'/extra')).text(),'4');
 await new Promise(resolve=>setTimeout(resolve,120));
 assert.equal(await (await get(url)).text(),'5');
});
