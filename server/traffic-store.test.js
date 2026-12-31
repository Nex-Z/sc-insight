import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initTraffic,addTraffic,readTraffic,makeTrafficRoutes} from './traffic-store.js';

// Exercise the upsert and aggregation SQL in memory, with PostgreSQL date
// formatting and numeric results emulated at the query boundary.
function fixture(t){
 const store=new DatabaseSync(':memory:');
 t.after(()=>store.close());
 store.function('to_char',(day,pattern)=>day.slice(0,pattern.length));
 store.function('least',(a,b)=>a<b?a:b);
 store.function('greatest',(a,b)=>a>b?a:b);
 return {async query(sql,values=[]){
  if(sql.startsWith('ALTER TABLE')){
   for(const [,name] of sql.matchAll(/IF NOT EXISTS (biz_\w+)/g)){
    if(!store.prepare('PRAGMA table_info(traffic_daily)').all().some(c=>c.name===name))
     store.exec('ALTER TABLE traffic_daily ADD COLUMN '+name+' BIGINT NOT NULL DEFAULT 0');
   }
   return;
  }
  const params=Object.fromEntries(values.map((v,i)=>['$'+(i+1),v]));
  const rows=store.prepare(sql).all(params);
  for(const row of rows)for(const k in row)if(typeof row[k]==='number')row[k]=String(row[k]);
  return {rows};
 }};
}
const runId='00000000-0000-4000-8000-000000000001';
const zero={directRx:0,directTx:0,proxyRx:0,proxyTx:0};
const sample={runId,sequence:1,at:new Date('2026-12-31T15:59:59Z'),...zero};
const midnight=new Date('2026-12-31T16:00:00Z');

test('traffic starts empty and a first zero sample marks the Shanghai reporting day',async t=>{
 const db=fixture(t);
 await initTraffic(db);await initTraffic(db);
 const empty=await readTraffic(db,undefined,midnight);
 assert.deepEqual(empty,{today:'2027-01-01',month:'2027-01',firstSeen:null,asOf:null,days:[],months:[]});
 await addTraffic(db,sample);
 const first=await readTraffic(db,undefined,sample.at);
 assert.deepEqual(first,{today:'2026-12-31',month:'2026-12',firstSeen:sample.at.toISOString(),asOf:sample.at.toISOString(),
  days:[{date:'2026-12-31',...zero}],months:[{month:'2026-12',...zero}]});
});

test('traffic retries count once per process and day, including across midnight',async t=>{
 const db=fixture(t);
 await initTraffic(db);
 const a={...sample,directRx:5000000000,directTx:30};
 const b={...a,sequence:2,directRx:2,proxyRx:10};
 const c={...sample,sequence:3,at:midnight,proxyTx:1};
 const d={...sample,at:midnight,runId:'00000000-0000-4000-8000-000000000002',directTx:3};
 const e={...sample,sequence:4,at:new Date('2027-01-12T10:00:00Z'),proxyRx:42};
 for(const item of [a,a,b,c,c,b,a,d,e,d])await addTraffic(db,item);
 const months=[
  {month:'2026-12',directRx:5000000002,directTx:60,proxyRx:10,proxyTx:0},
  {month:'2027-01',directRx:0,directTx:3,proxyRx:42,proxyTx:1}
 ];
 const current=await readTraffic(db,undefined,e.at);
 assert.deepEqual(current,{today:'2027-01-12',month:'2027-01',firstSeen:a.at.toISOString(),asOf:e.at.toISOString(),
  days:[{date:'2027-01-01',...zero,directTx:3,proxyTx:1},{date:'2027-01-12',...zero,proxyRx:42}],months});
 const past=await readTraffic(db,'2026-12',e.at);
 assert.deepEqual(past.days,[{date:'2026-12-31',directRx:5000000002,directTx:60,proxyRx:10,proxyTx:0}]);
 assert.deepEqual(await readTraffic(db,'2099-01',e.at),{...current,month:'2099-01',days:[]});
});

test('invalid deltas and month arguments never reach the database',async()=>{
 const db={query:()=>assert.fail('unexpected traffic query')};
 for(const bad of [{directRx:-1},{proxyTx:1.5},{directTx:NaN},{proxyRx:2**53},{sequence:0},{at:new Date(NaN)}])
  await assert.rejects(addTraffic(db,{...sample,...bad}),RangeError);
 for(const month of ['',null,'0000-01','2026-13','2026-00','2026-2','2026-12-01',['2026-12']])
  await assert.rejects(readTraffic(db,month),RangeError);
});

test('traffic route disables caching and rejects malformed or repeated months',async t=>{
 const db=fixture(t);await initTraffic(db);await addTraffic(db,sample);
 const router=makeTrafficRoutes(db);
 const get=query=>new Promise((resolve,reject)=>{
  const result={code:200};
  const res={
   status(code){result.code=code;return this;},
   set(key,value){result[key]=value;return this;},
   json(body){resolve({...result,body});}
  };
  router({method:'GET',url:'/traffic',query},res,err=>reject(err||Error('missing route')));
 });
 const response=await get({month:'2026-12'});
 assert.equal(response.code,200);
 assert.equal(response['Cache-Control'],'no-store');
 assert.deepEqual(response.body.days,[{date:'2026-12-31',...zero}]);
 assert.equal((await get({})).code,200);
 for(const month of ['','2026-13',['2026-01','2026-02']]){
  const bad=await get({month});
  assert.equal(bad.code,400);
  assert.equal(bad['Cache-Control'],'no-store');
 }
});

test('proxy categories survive retries and roll up by month',async t=>{
 const db=fixture(t);await initTraffic(db);
 for(const sequence of [1,1,2])await addTraffic(db,{...sample,sequence,proxyRx:30,chatApi:10,room:20});
 const result=await readTraffic(db,'2026-12');
 for(const row of [result.days[0],result.months[0]])assert.deepEqual(row.breakdown,{chatApi:20,room:40});
});
