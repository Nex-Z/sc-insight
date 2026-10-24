import test from 'node:test';
import assert from 'node:assert/strict';
import {publicIdentity} from './public-info.js';
import {inspectRoomState} from './room-state.js';
import {roomLabel,recordingInterruption} from '../src/room-state.js';
import {trackedSnapshot} from './polling.js';
import {recordBroadcast} from './broadcast-history.js';
import {createPublicInfoRoutes} from './public-info-routes.js';
import express from 'express';
const model={name:'Serena-511',source_id:'278763537'};
const response=(overrides={})=>({user:{user:{id:278763537,username:'',status:'off',isBlocked:true,isDeleted:true,...overrides}},cam:{isCamAvailable:false}});
test('explicit unavailable account with matching immutable ID is a usable room observation',async()=>{
 const room=await inspectRoomState(model,{fetcher:async()=>Response.json(response())});
 assert.equal(room.status,'accountUnavailable');assert.equal(room.online,false);assert.equal(room.recordable,false);assert.equal(room.name,model.name);
 assert.equal(roomLabel(room.status),'账号不可用');assert.equal(room.account_deleted,true);
 assert.equal(recordingInterruption({room_status:room.status}).code,'account_unavailable');
 const snapshot=await trackedSnapshot(model,{inspect:async()=>room,search:async()=>({models:[{...model,viewers:991}]})});assert.equal(snapshot.viewers,0);assert.equal(snapshot.online,false);
 assert.throws(()=>publicIdentity(response(),model),e=>e.code==='ACCOUNT_UNAVAILABLE');
});
test('wrong IDs, missing users, renamed users and access restrictions never become deleted accounts',async()=>{
 for(const data of [response({id:999}),{user:{}},response({isBlocked:false,isDeleted:false}),{user:{user:{id:278763537,username:model.name,status:'public'},isGeoBanned:true}}]){
  await assert.rejects(inspectRoomState(model,{fetcher:async()=>Response.json(data)}));
 }
 await assert.rejects(inspectRoomState(model,{fetcher:async()=>new Response('',{status:503})}),/503/);
 const restored=await inspectRoomState(model,{fetcher:async()=>Response.json({user:{user:{id:278763537,username:model.name,status:'public',isDeleted:false,isBlocked:false}},cam:{isCamAvailable:true}})});
 assert.equal(restored.status,'public');assert.equal(restored.recordable,true);
});
test('unavailable account closes incomplete sessions without inventing a normal offline notification',async()=>{
 const writes=[];await recordBroadcast({query:async(sql,args)=>{writes.push({sql,args});return {rows:[]};}},1084,{room_status:'accountUnavailable',room_details:{account_deleted:true}},5);
 assert.equal(writes.length,2);assert.match(writes[0].sql,/ended_at=last_seen/);assert.match(writes[0].sql,/end_known=false/);assert.match(writes[0].sql,/account_unavailable/);
 assert.match(writes[1].sql,/INSERT INTO broadcast_observations/);assert.ok(writes.every(w=>!w.sql.includes('INSERT INTO events')));
});
test('public profile endpoint explains unavailable account instead of suggesting a transient outage',async()=>{
 const app=express();app.use(createPublicInfoRoutes({db:{query:async()=>({rows:[model]})},info:{profile:async()=>publicIdentity(response(),model)},log:()=>{}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{const r=await fetch(`http://127.0.0.1:${server.address().port}/models/1084/public-profile`);assert.equal(r.status,410);const body=await r.json();assert.equal(body.code,'ACCOUNT_UNAVAILABLE');assert.match(body.error,/屏蔽或删除/);assert.doesNotMatch(body.error,/稍后重试/);}
 finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
