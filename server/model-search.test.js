import test from 'node:test';
import assert from 'node:assert/strict';
import {searchOfficialModels} from './model-search.js';
test('forwarded full-name searches use a prefix and exclude unrelated names',async()=>{
 const queries=[];
 const result=await searchOfficialModels('su456711',{fetcher:async url=>{
  const query=url.searchParams.get('query');queries.push(query);
  return Response.json(query==='su456711'?{groups:null,fw:true}:{groups:{username:{totalCount:3,models:[{id:278233305,username:'su456711',status:'public'},{id:2,username:'su456_other'},{id:278233305,username:'su456711'}]}}});
 }});
 assert.deepEqual(queries,['su456711','su456']);
 assert.equal(result.total,1);assert.equal(result.models.length,1);
 assert.equal(result.models[0].source_id,'278233305');
});
test('null forwarding results can be empty, but malformed fallback responses still fail',async()=>{
 let calls=0;
 const result=await searchOfficialModels('missing',{fetcher:async()=>{calls++;return Response.json({groups:null,fw:true});}});
 assert.equal(result.total,0);assert.deepEqual(result.models,[]);assert.equal(calls,3);
 await assert.rejects(searchOfficialModels('missing',{fetcher:async url=>Response.json(url.searchParams.get('query')==='missing'?{groups:null,fw:true}:{})}),/结构/);
 await assert.rejects(searchOfficialModels('missing',{fetcher:async()=>Response.json({groups:null})}),/结构/);
});
test('malformed individual identities do not discard valid search results',async()=>{
 const result=await searchOfficialModels('fixture',{fetcher:async()=>Response.json({groups:{username:{totalCount:6,models:[null,{id:0,username:'invalid'},{id:123,username:'valid_name'},{id:456,username:'../bad'},{id:789},{id:123,username:'valid_name'}]}}})});
 assert.equal(result.models.length,1);assert.equal(result.models[0].source_id,'123');assert.equal(result.skipped,4);assert.equal(result.total,6);
});
test('official username group supports offline names and ignores unrelated recommendations',async()=>{
 const result=await searchOfficialModels(' a&b ',{fetcher:async url=>{
  assert.equal(url.searchParams.get('query'),'a&b');assert.equal(url.searchParams.get('primaryTag'),'girls');
  return Response.json({groups:{username:{totalCount:7,models:[{id:123,username:'Offline_Name',status:'',isOnline:false}]},topic:{models:[{id:5,username:'Unrelated'}]}}});
 }});
 assert.equal(result.total,7);assert.equal(result.models.length,1);assert.equal(result.models[0].source_id,'123');assert.equal(result.models[0].fresh,false);
});
test('empty results are distinct from HTTP or schema errors; blank queries never fetch',async()=>{
 assert.deepEqual((await searchOfficialModels('missing',{fetcher:async()=>Response.json({groups:{username:{models:[],totalCount:0}}})})).models,[]);
 await assert.rejects(searchOfficialModels('x',{fetcher:async()=>new Response('',{status:429})}),/429/);
 await assert.rejects(searchOfficialModels('x',{fetcher:async()=>Response.json({})}),/结构/);
 await assert.rejects(searchOfficialModels(' ',{fetcher:()=>assert.fail('must not fetch')}));
});

test('tracked searches use one exact match and retain the full manual search',async()=>{
 const limits=[];
 const fetcher=async url=>{
  limits.push(url.searchParams.get('limit'));
  return Response.json({groups:{username:{totalCount:2,models:[{id:42,username:'Alice',viewersCount:31}]}}});
 };
 const result=await searchOfficialModels('alice',{fetcher,trackedId:'42'});
 assert.equal(result.models[0].viewers,31);
 await searchOfficialModels('alice',{fetcher});
 assert.deepEqual(limits,['1','100']);
});
test('wrong identity or missing viewer count retries with full search',async()=>{
 for(const first of [{id:17,username:'alice',viewersCount:5},{id:42,username:'other',viewersCount:5},{id:42,username:'alice'}]){
  const limits=[];
  const fetcher=async url=>{
   limits.push(url.searchParams.get('limit'));
   return Response.json({groups:{username:{totalCount:2,models:[limits.length===1?first:{id:42,username:'alice',viewersCount:12}]}}});
  };
  const result=await searchOfficialModels('alice',{fetcher,trackedId:'42'});
  assert.equal(result.models[0].viewers,12);
  assert.deepEqual(limits,['1','100']);
 }
});
test('forwarded tracked search uses full prefix results',async()=>{
 const limits=[];
 await searchOfficialModels('alice',{trackedId:'42',fetcher:async url=>{
  limits.push(url.searchParams.get('limit'));
  return Response.json(limits.length===1?{groups:null,fw:true}:{groups:{username:{totalCount:0,models:[]}}});
 }});
 assert.deepEqual(limits,['1','100']);
});
test('forwarded polls remember only the query window, never the viewer count or another identity',async t=>{
 t.mock.timers.enable({apis:['Date']});
 const requests=[];
 let rank=0,viewers=12;
 const fetcher=async url=>{
  const query=url.searchParams.get('query'),limit=Number(url.searchParams.get('limit'));
  requests.push([query,limit]);
  if(query==='fixture')return Response.json({groups:null,fw:true});
  const models=[{id:9,username:'fixture',viewersCount:900}];
  models.splice(rank,0,{id:7,username:'Fixture',viewersCount:viewers});
  return Response.json({groups:{username:{totalCount:2,models:models.slice(0,limit)}}});
 };
 const poll=async()=> (await searchOfficialModels('fixture',{fetcher,trackedId:'7'})).models.find(m=>m.source_id==='7')?.viewers;
 assert.equal(await poll(),12);
 viewers=23;assert.equal(await poll(),23);
 assert.deepEqual(requests.splice(0),[['fixture',1],['fixt',100],['fixt',1]]);
 rank=1;viewers=34;
 assert.equal(await poll(),34);
 assert.ok(requests.some(([q,n])=>q==='fixt'&&n===100));
 requests.length=0;
 await searchOfficialModels('fixture',{fetcher});
 assert.deepEqual(requests.splice(0),[['fixture',100],['fixt',100]]);
 t.mock.timers.tick(300000);
 assert.equal(await poll(),34);
 assert.equal(requests[0][0],'fixture');
});
test('missing tracked viewer counts stay unknown after fallback',async()=>{
 const fetcher=async()=>Response.json({groups:{username:{totalCount:1,models:[{id:71,username:'demo'}]}}});
 const result=await searchOfficialModels('demo',{fetcher,trackedId:'71'});
 assert.equal(result.models[0].viewers,null);
});
test('unsupported prefix page sizes fall back once, without retrying rate limits',async()=>{
 const limits=[];
 let status=400;
 const fetcher=async url=>{
  const limit=url.searchParams.get('limit');limits.push(limit);
  if(url.searchParams.get('query')==='fixture')return Response.json({groups:null,fw:true});
  if(limit==='2'||status===429)return new Response('',{status});
  return Response.json({groups:{username:{totalCount:2,models:[{id:2,username:'other'},{id:33,username:'fixture',viewersCount:15}]}}});
 };
 const poll=()=>searchOfficialModels('fixture',{fetcher,trackedId:'33'});
 for(let i=0;i<3;i++)assert.equal((await poll()).models[0].viewers,15);
 assert.deepEqual(limits.splice(0),['1','100','2','100','100']);
 status=429;
 await assert.rejects(poll(),/429/);
 assert.deepEqual(limits,['100']);
});
