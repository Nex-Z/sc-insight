import test from 'node:test';
import assert from 'node:assert/strict';
import {collectTracked,currentTrackedModel,trackedInterval,trackedSnapshot,validatePolling} from './polling.js';
import {inspectRoomGoal,inspectRoomState} from './room-state.js';
import {inspectAutomaticRoom} from './live-watch.js';
import {pool} from './db.js';
import {snapshotHint} from './snapshot-hints.js';
const model={name:'fixture',source_id:'1'};
test('confirmed offline, unavailable and failed room checks skip the viewer search',async()=>{
 let calls=0;
 const search=async()=>{calls++;return {models:[{...model,viewers:999}]};};
 for(const status of ['offline','accountUnavailable']){
  const result=await trackedSnapshot(model,{search,inspect:async()=>({modelId:'1',status,online:false})});
  assert.equal(result.viewers,status==='offline'?null:0);
 }
 await assert.rejects(trackedSnapshot(model,{search,inspect:async()=>{throw Error('timeout');}}),/timeout/);
 await assert.rejects(trackedSnapshot(model,{search,inspect:async()=>({modelId:'2'})}),/身份/);
 assert.equal(calls,0);
});
test('use validated room viewer counts including zero, search only for missing or invalid counts',async()=>{
 let calls=0;
 const search=async()=>{calls++;return {models:[{...model,viewers:17}]};};
 for(const viewersCount of [52,0,undefined,null,-1,0.5,'2']){
  const user={id:1,username:'fixture',status:'public',viewersCount,snapshotTimestamp:1234};
  const fetcher=async()=>Response.json({user:{user},cam:{isCamAvailable:true}});
  const result=await trackedSnapshot(model,{search,inspect:m=>inspectRoomState(m,{fetcher})});
  assert.equal(result.viewers,[52,0].includes(viewersCount)?viewersCount:17);
  assert.equal(result.room_details.viewersCount,undefined);
  assert.equal(snapshotHint('1'),'https://img.doppiocdn.net/thumbs/1234/1');
 }
 assert.equal(calls,5);
});
test('room inspection overrides misleading search offline state for a ticket show',async()=>{
 const result=await trackedSnapshot(model,{search:async()=>({models:[{...model,viewers:10,room_status:'offline',online:false}]}),inspect:async()=>({modelId:'1',status:'ticketShow',online:true,recordable:false})});
 assert.equal(result.online,true);assert.equal(result.room_status,'ticketShow');assert.equal(result.room_details.recordable,false);
});
test('when the previous live room needed search, overlap both reads and discard speculative counts on disconnect',async()=>{
 const hint={},live={...model,online:true};
 let room={modelId:'1',status:'public',online:true},finished=false;
 const overlapped=[];
 const options={hint,inspect:async()=>{await Promise.resolve();finished=true;return room;},
  search:async()=>{overlapped.push(!finished);return {models:[{...model,viewers:41}]};}};
 const poll=async()=>{finished=false;return (await trackedSnapshot(live,options)).viewers;};
 assert.equal(await poll(),41);
 assert.equal(await poll(),41);
 room={modelId:'1',status:'offline',online:false};
 assert.equal(await poll(),null);
 assert.equal(await poll(),null);
 assert.deepEqual(overlapped,[false,true,true]);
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
test('offline to live keeps unknown history and alerts, sharing checks with recording and goal monitoring',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1000000});
 const row={...model,id:80,source_id:'80',monitored:true,online:true,viewers:500,last_seen_at:new Date()};
 const samples=[],alerts=[],requests=[];
 const query=async(sql,args)=>{
  if(sql.includes('FROM models m WHERE favorite')||sql.startsWith('SELECT * FROM models'))return {rows:[row]};
  if(sql.includes('FROM monitor_rules'))return {rows:[{condition:'观众数 ≥ 200',name:'threshold'}]};
  if(sql.startsWith('UPDATE models SET viewers'))Object.assign(row,{viewers:args[1],online:args[2]});
  if(sql.startsWith('INSERT INTO broadcast_observations'))samples.push(args[5]);
  if(sql.startsWith('INSERT INTO events'))alerts.push(args[1]);
  if(sql.startsWith('INSERT INTO broadcast_sessions'))return {rows:[{id:7}]};
  return {rows:[]};
 };
 t.mock.method(pool,'query',query);
 t.mock.method(pool,'connect',async()=>({query,release(){}}));
 let live=false;
 t.mock.method(globalThis,'fetch',async url=>{
  requests.push(String(url));
  const user={id:80,username:row.name,status:live?'public':'off',viewersCount:live?300:undefined};
  return Response.json({user:{user},cam:{isCamAvailable:live,goal:{isEnabled:true,goal:40,spent:10}}});
 });
 await collectTracked();
 assert.equal(row.viewers,0);
 assert.equal(currentTrackedModel(row).viewers,null);
 live=true;t.mock.timers.tick(300000);
 await collectTracked();
 assert.equal((await inspectAutomaticRoom(row)).live,true);
 t.mock.timers.tick(2500);
 assert.equal((await inspectRoomGoal(row)).goal.spent,10);
 assert.deepEqual(samples,[null,300]);
 assert.deepEqual(alerts,['threshold']);
 assert.deepEqual(requests,Array(2).fill('https://stripchat.com/api/front/v2/models/80/cam'));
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
