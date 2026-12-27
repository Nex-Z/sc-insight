import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import express from 'express';
import {pool} from './db.js';
import {broadcastRoutes} from './broadcast-routes.js';

async function fixture(t){
 const queries=[];
 const sessions=Array.from({length:100},(_,i)=>({id:100-i,observed_seconds:3600,messages:i}));
 t.mock.method(pool,'query',async(sql,params)=>{
  queries.push({sql,params});
  if(sql.includes('FROM broadcast_sessions s'))return {rows:sessions.slice(0,params[1]??100)};
  if(sql.includes('WITH days'))return {rows:[{day:'2026-01-05',observed_seconds:120}]};
  if(sql.includes('peak_viewers'))return {rows:[sql.includes('broadcast_observations')?{peak_viewers:95,samples:7}:{peak_viewers:95}]};
  if(sql.includes('previous_status'))return {rows:[{room_status:'public'}]};
  throw Error('unexpected query');
 });
 const app=express();
 app.use('/api',broadcastRoutes);
 const server=app.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const read=async query=>{
  queries.length=0;
  const response=await fetch(`http://127.0.0.1:${server.address().port}/api/models/3/broadcasts${query}`);
  assert.equal(response.status,200);
  return response.json();
 };
 return {read,queries,sessions};
}

test('current broadcast reads one session without historical queries',async t=>{
 const {read,queries,sessions}=await fixture(t);
 const current=await read('?view=current');
 assert.equal(queries.length,1);
 assert.match(queries[0].sql,/ORDER BY first_seen DESC LIMIT \$2/);
 assert.deepEqual(queries[0].params,[3,1]);
 assert.deepEqual(current,{sessions:sessions.slice(0,1)});
});

test('recent and detail views omit unused queries and preserve full broadcast API',async t=>{
 const {read,queries,sessions}=await fixture(t);
 const full=await read('?days=7');
 assert.equal(queries.length,4);
 assert.deepEqual(full.sessions,sessions);
 assert.equal(full.changes.length,1);
 const {changes,sessions:all,...summary}=full;
 const recent=await read('?view=recent&days=7');
 assert.equal(queries.length,2);
 assert.deepEqual(recent,{...summary,quality:{peak_viewers:95}});
 const stats=await read('?view=stats&days=7');
 assert.equal(queries.length,3);
 assert.deepEqual(stats,{...summary,sessions:all});
 assert.equal(stats.quality.samples,7);
});
