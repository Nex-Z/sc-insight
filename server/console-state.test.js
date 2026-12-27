import test from 'node:test';
import assert from 'node:assert/strict';
import {consoleState,dashboardModels} from './console-state.js';
import {rememberSnapshot} from './snapshot-hints.js';

const polling={trackedSeconds:5,generalSeconds:120};
const model={id:37,source_id:'123',name:'Fixture',favorite:true,monitored:true,
 online:true,fresh:true,room_status:'public',viewers:50,auto_record:true,note:'long note'};

// Check the query selection as well as the response. Discarding full tables
// after reading them would hide the cost of loading the wrong page.
function fixture(models=[model]){
 const queries=new Map();
 const results=[
  ['models',/FROM models m LEFT JOIN recording_sources/,models],
  ['recordings',/FROM recordings r LEFT JOIN models/,[{id:9,model_id:37,status:'录制中'}]],
  ['counts',/AS content_count/,[{model_id:37,content_count:3,recording_count:2,highlight_count:1}]],
  ['events',/FROM events e /,[{id:8}]],
  ['unread',/FROM events WHERE read_at IS NULL/,[{count:3}]],
  ['rules',/FROM monitor_rules/,[{id:6}]],
  ['runs',/FROM collection_runs/,[{id:5}]],
  ['countries',/SELECT DISTINCT country FROM models/,[{country:'US'},{country:'DE'}]],
  ['added',/FROM models\b/,[{count:17,countries:11}]]
 ];
 const db={async query(sql,args){
  const result=results.find(([,pattern])=>pattern.test(sql));
  assert.ok(result,'Unexpected query: '+sql);
  const [name,,rows]=result;
  assert.ok(!queries.has(name),'Repeated query: '+name);
  queries.set(name,{sql,args});
  return {rows};
 }};
 async function read(params,expected){
  queries.clear();
  const state=await consoleState(db,params,polling);
  assert.deepEqual([...queries.keys()].sort(),['runs','unread',...expected].sort(),params.view);
  assert.equal(state.unread,3);
  assert.deepEqual(state.collector,{id:5});
  return state;
 }
 return {read,queries};
}

test('dashboard counts the full sample and returns the ordered union of top five and latest five',()=>{
 const rows=[10,50,100,40,80,60,70,30,999,888,20,0].map((viewers,i)=>({
  ...model,id:i+1,viewers,online:i!==8&&i!==11,fresh:i!==9,favorite:[0,2,8,9].includes(i),
  last_seen_at:i===11?null:new Date(Date.UTC(2026,0,i+1))
 }));
 const {models,summary}=dashboardModels(rows,17,11);
 assert.deepEqual(summary,{online:9,total:460,added:17,countries:11,favorites:4,favoriteOnline:2});
 assert.deepEqual(models.map(m=>m.id),[3,5,7,6,2,11,10,9,8]);
 assert.equal(models[0].room_status,'public');
 assert.ok(models.every(m=>!('note' in m)));
});

test('dashboard limits recording tasks and computes additions and country counts without sending the full directory',async()=>{
 const {read,queries}=fixture();
 const state=await read({view:'dashboard'},['models','recordings','added']);
 assert.equal(state.summary.added,17);
 assert.equal(state.summary.countries,11);
 assert.match(queries.get('models').sql,/ORDER BY last_seen_at DESC,id LIMIT 5/);
 assert.match(queries.get('recordings').sql,/r\.status IN \('排队中','连接中','录制中','归档中'\)/);
 assert.match(queries.get('added').sql,/24 hours/);
 assert.match(queries.get('added').sql,/count\(distinct country\)/i);
});

test('page views only read their required tables and filter the model query',async()=>{
 const {read,queries}=fixture();
 for(const [view,filter,extra] of [
  ['models','m.favorite',['counts']],
  ['monitor','m.monitored',['rules','events']],
  ['recordings','s.auto_record',['recordings']],
  ['discover','m.favorite OR m.monitored',['countries']]
 ]){
  const state=await read({view},['models',...extra]);
  assert.ok(queries.get('models').sql.includes('WHERE '+filter+' ORDER BY'),view);
  assert.deepEqual(queries.get('models').args,[20,360]);
  if(view==='models')assert.equal(state.models[0].content_count,3);
  if(view==='discover'){
   assert.deepEqual(state.countries,['US','DE']);
   assert.deepEqual(state.models,[{id:37,favorite:true,monitored:true}]);
  }
 }
 for(const view of ['library','alerts','traffic','settings']){
  const state=await read({view},[]);
  for(const collection of ['models','events','rules','recordings'])assert.deepEqual(state[collection],[]);
 }
});

test('only detail fetches recordings, and both queries bind the selected model ID',async()=>{
 const {read,queries}=fixture();
 for(const view of ['detail','live','library']){
  const detail=view==='detail';
  const state=await read({view,id:'37'},detail?['models','recordings']:['models']);
  assert.match(queries.get('models').sql,/WHERE m\.id=\$3/);
  assert.deepEqual(queries.get('models').args,[20,360,37]);
  assert.equal(state.recordings.length,detail?1:0);
  if(detail){
   assert.match(queries.get('recordings').sql,/AND r\.model_id=\$1/);
   assert.deepEqual(queries.get('recordings').args,[37]);
  }
 }
});

test('missing view preserves legacy collections, content counts and public-only snapshot hints',async()=>{
 const {read,queries}=fixture([model,{...model,id:38,source_id:'124',room_status:'private'}]);
 const hint=rememberSnapshot({id:123,status:'public',snapshotTimestamp:456});
 rememberSnapshot({id:124,status:'public',snapshotTimestamp:456});
 const tables=['models','rules','recordings','events','counts'];
 const full=await read({},tables);
 assert.match(queries.get('models').sql,/WHERE TRUE ORDER BY/);
 assert.deepEqual(full.rules,[{id:6}]);assert.deepEqual(full.events,[{id:8}]);
 assert.equal(full.recordings[0].id,9);
 const [live,privateRoom]=full.models;
 assert.equal(live.snapshot_url,hint);assert.equal(privateRoom.snapshot_url,null);
 for(const [field,value] of Object.entries({content_count:3,recording_count:2,highlight_count:1})){
  assert.equal(live[field],value);assert.equal(privateRoom[field],0);
 }
 assert.deepEqual(await read({view:'all'},tables),full);
});

test('unknown pages and malformed or out-of-range IDs are rejected before querying',async()=>{
 const db={query(){assert.fail('invalid request reached database');}};
 for(const view of ['',null,'unknown','constructor','__proto__',['models']]){
  assert.equal(await consoleState(db,{view},polling),null);
 }
 for(const view of ['detail','live','library']){
  if(view!=='library')assert.equal(await consoleState(db,{view},polling),null);
  for(const id of ['','0','-1','1.2',' 1','1e2','2147483648','10000000000',1,['1']]){
   assert.equal(await consoleState(db,{view,id},polling),null);
  }
 }
});
