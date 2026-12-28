import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {makeExportHistoryHandler} from './favorite-export-history.js';

function fixture(t){
 const store=new DatabaseSync(':memory:');
 t.after(()=>store.close());
 store.exec('CREATE TABLE favorite_export_history(id INTEGER PRIMARY KEY,time,name,filename,status,reason)');
 const insert=store.prepare("INSERT INTO favorite_export_history VALUES (?, '2026-01-01', 'Example', 'clip.mp4', ?, ?)");
 for(let id=1;id<=78;id++){
  const status=['成功','失败','重名跳过'][id%3];
  insert.run(id,status,status==='失败'?'写入失败':'');
 }
 const get=makeExportHistoryHandler({async query(sql,values){
  const params=Object.fromEntries(values.map((v,i)=>['$'+(i+1),v]));
  return {rows:store.prepare(sql).all(params)};
 }});
 return query=>get({query},{json:body=>body});
}

test('export history keeps the latest 25 records when status is omitted or empty',async t=>{
 const read=fixture(t);
 const page=await read({});
 assert.deepEqual(await read({status:''}),page);
 assert.equal(page.more,true);
 assert.deepEqual(page.items.map(row=>row.id),Array.from({length:25},(_,i)=>78-i));
});

test('export status filters the whole history before pagination and persists across cursors',async t=>{
 const read=fixture(t);
 for(const status of ['成功','失败','重名跳过']){
  const first=await read({status});
  assert.equal(first.more,true);
  assert.equal(first.items.length,25);
  const last=await read({status,before:String(first.items.at(-1).id)});
  assert.equal(last.more,false);
  assert.equal(last.items.length,1);
  const rows=[...first.items,...last.items];
  assert.ok(rows.every(row=>row.status===status));
  assert.equal(new Set(rows.map(row=>row.id)).size,26);
  if(status==='失败')assert.deepEqual({...last.items[0]},
   {id:1,time:'2026-01-01',name:'Example',filename:'clip.mp4',status,reason:'写入失败'});
 }
});

test('export history rejects unknown or repeated status and invalid cursors before querying',async()=>{
 const get=makeExportHistoryHandler({query:()=>assert.fail('unexpected history query')});
 for(const query of [{status:'全部'},{status:['失败','成功']},{before:'0'},{before:'9223372036854775808',status:'失败'}]){
  const code=await get({query},{status:value=>({json:()=>value})});
  assert.equal(code,400);
 }
});
