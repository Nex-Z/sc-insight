import test from 'node:test';
import assert from 'node:assert/strict';
import {concurrencyLimit,acquisitionTransient} from './database-pool.js';
import {createPublicInfoRoutes} from './public-info-routes.js';
import express from 'express';
test('background work yields permits on errors and never exceeds its limit',async()=>{
 const limit=concurrencyLimit(4);let active=0,peak=0;
 const results=await Promise.allSettled(Array.from({length:20},(_,i)=>limit(async()=>{peak=Math.max(peak,++active);await new Promise(r=>setTimeout(r,5));active--;if(i===2)throw new Error('fixture');return i;})));
 assert.equal(peak,4);assert.equal(results.filter(r=>r.status==='rejected').length,1);assert.deepEqual(limit.state(),{active:0,waiting:0,max:4});
});
test('only transient connection acquisition errors qualify for retry',()=>{
 assert.ok(acquisitionTransient(new Error('timeout exceeded when trying to connect')));
 assert.ok(acquisitionTransient({code:'ECONNRESET',message:''}));
 for(const code of ['28P01','23505','42601'])assert.equal(acquisitionTransient({code,message:'fixture'}),false);
});
test('profile route diagnoses database and upstream failures separately without leaking secrets',async()=>{
 const events=[];let mode='db',calls=0;
 const app=express();app.use(createPublicInfoRoutes({db:{query:async()=>{if(mode==='db')throw Object.assign(new Error('secret SQL'),{databaseStage:'acquire'});return {rows:[{name:'fixture',source_id:'1'}]};}},info:{profile:async()=>{calls++;if(mode==='upstream')throw Object.assign(new Error('secret URL'),{name:'TimeoutError'});return {ok:true};}},log:e=>events.push(e)}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{const url=`http://127.0.0.1:${server.address().port}/models/1/public-profile`;
  let r=await fetch(url);assert.equal(r.status,503);assert.match((await r.json()).error,/数据库/);assert.equal(calls,0);
  mode='upstream';r=await fetch(url);assert.equal(r.status,502);assert.match((await r.json()).error,/官网/);
  mode='ok';r=await fetch(url);assert.equal(r.status,200);
  assert.deepEqual(events.map(e=>e.stage),['database','upstream']);assert.equal(events[1].code,'TimeoutError');assert.ok(!JSON.stringify(events).includes('secret'));
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
