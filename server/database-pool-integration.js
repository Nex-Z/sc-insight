import assert from 'node:assert/strict';
import {pool,lockPool,closeDatabase} from './db.js';
import {createDatabasePool} from './database-pool.js';
const logs=[],locks=[];
const small=createDatabasePool({max:2,connectionTimeoutMillis:40,retryDelay:10,slowMs:20,log:e=>logs.push(e),application_name:'sc-insight-test'});
let a,b,releaseTimer;
try{
 for(let i=0;i<4;i++){const client=await lockPool.connect();locks.push(client);assert.equal((await client.query('SELECT pg_try_advisory_lock($1) locked',[91000000+process.pid*4+i])).rows[0].locked,true);}
 assert.equal(pool.state().total,0,'lock sessions must not consume business connections');
 await Promise.all(Array.from({length:16},()=>pool.query('SELECT pg_sleep(0.03)')));
 assert.equal(pool.state().max,16);assert.equal(pool.state().total,16);assert.equal(lockPool.totalCount,4);
 a=await small.connect();b=await small.connect();
 releaseTimer=setTimeout(()=>{a.release();a=null;},65);
 assert.equal((await small.query('SELECT 42 AS value')).rows[0].value,42);
 assert.equal(small.state().acquireRetries,1,'queued acquisition retries once and recovers');
 await small.query('SELECT pg_sleep(0.04)');assert.ok(logs.some(e=>e.event==='slow_query'));assert.ok(logs.some(e=>e.event==='slow_acquire'));
 a=await small.connect();await assert.rejects(small.query('SELECT 1'),/timeout exceeded/);assert.equal(small.state().acquireFailures,1);
 a.release();a=null;b.release();b=null;
 const client=await small.connect();try{
  await client.query('CREATE TEMP TABLE pool_test(id int PRIMARY KEY)');await client.query('INSERT INTO pool_test VALUES(1)');
  const retries=small.state().acquireRetries;await assert.rejects(client.query('INSERT INTO pool_test VALUES(1)'),e=>e.code==='23505');assert.equal(small.state().acquireRetries,retries);
  assert.equal((await client.query('SELECT count(*)::int n FROM pool_test')).rows[0].n,1);
 }finally{client.release();}
 console.log(JSON.stringify({passed:true,lockConnections:4,businessConnections:16,acquisitionRetry:true,boundedTimeout:true,slowDiagnostics:true,noWriteReplay:true}));
}finally{clearTimeout(releaseTimer);a?.release();b?.release();for(const client of locks){await client.query('SELECT pg_advisory_unlock_all()');client.release();}await small.end();await closeDatabase();}
