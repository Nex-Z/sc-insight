import assert from 'node:assert/strict';
import {pool} from './db.js';
import {highlightSchema} from './highlight-schema.js';
import {enqueueTriggers,enqueueLiveTips,attemptTriggers,confirmTriggers,failTriggers} from './highlight-triggers.js';
const db=await pool.connect();
try{
 await db.query('BEGIN');
 const schema='trigger_check_'+Date.now();await db.query(`CREATE SCHEMA ${schema}`);await db.query(`SET LOCAL search_path TO ${schema}`);
 await db.query('CREATE TABLE models(id INTEGER PRIMARY KEY); INSERT INTO models VALUES(1),(2)');
 await db.query(highlightSchema);await db.query(highlightSchema);
 await db.query("INSERT INTO highlight_settings(model_id,enabled,config,updated_at) VALUES(1,true,'{\"menuTipRecord\":true,\"menuTipMinimum\":66}',now()-interval '1 minute'),(2,true,'{\"menuTipRecord\":true,\"menuTipMinimum\":300}',now()-interval '1 minute')");
 const now=Date.now(),msg={id:'real-menu',type:'tip',amount:168,tipMenu:true,source:'live',time:new Date(now).toISOString(),receivedAt:new Date(now).toISOString()};
 await enqueueLiveTips(db,1,[msg],now);await enqueueLiveTips(db,1,[msg],now);await enqueueLiveTips(db,2,[msg],now);
 assert.equal((await db.query('SELECT * FROM highlight_triggers')).rowCount,1,'duplicate event and other creator threshold');
 let launches=0;
 for(let i=1;i<=6;i++){
  // A new in-memory job simulates failed job disposal/restart; attempts stay in PostgreSQL.
  const job={modelId:1};
  const run=()=>attemptTriggers(db,job,async()=>{launches++;throw new Error('synthetic source failure');});
  if(i<=5)await assert.rejects(run,/synthetic source failure/);else assert.equal(await run(),false);
  const row=(await db.query('SELECT * FROM highlight_triggers')).rows[0];
  assert.equal(row.attempts,Math.min(i,5));assert.equal(row.status,i<5?'pending':'failed');
  assert.equal(await attemptTriggers(db,job,async()=>assert.fail('retry fired too early')),false);
  await db.query("UPDATE highlight_triggers SET next_attempt_at=now()-interval '1 second'");
 }
 assert.equal(launches,5);
 await enqueueTriggers(db,1,[{kind:'menuTip',eventKey:'tip:success',text:'success'}],now);
 const h=(await db.query("INSERT INTO highlights(model_id,directory,filename) VALUES(1,'fixture','fixture.mp4') RETURNING id")).rows[0];
 const job={modelId:1};await attemptTriggers(db,job,async()=>{job.highlight=h;job.buffer={segments:[]};});
 assert.equal((await db.query("SELECT status FROM highlight_triggers WHERE event_key='tip:success'")).rows[0].status,'starting','spawn alone is not success');
 await failTriggers(db,job.triggerIds,'FFmpeg exited before first segment');
 await db.query("UPDATE highlight_triggers SET next_attempt_at=now()-interval '1 second'");
 await attemptTriggers(db,{modelId:1},async()=>{throw new Error('later failure');}).catch(()=>{});
 const retryJob={modelId:1};await db.query("UPDATE highlight_triggers SET next_attempt_at=now()-interval '1 second'");
 await attemptTriggers(db,retryJob,async()=>{retryJob.highlight=h;retryJob.buffer={segments:[{}]};});
 await confirmTriggers(db,retryJob.triggerIds);
 assert.deepEqual((await db.query("SELECT status,attempts FROM highlight_triggers WHERE event_key='tip:success'")).rows[0],{status:'recorded',attempts:3});
 assert.equal(await attemptTriggers(db,{modelId:1},async()=>assert.fail('recorded event replayed')),false);
 console.log('PASS transactional trigger migration, per-creator thresholds, deduplication, exactly five attempts, retry delay, persisted attempts, early FFmpeg failure, media confirmation and successful retry');
}finally{await db.query('ROLLBACK');db.release();await pool.end();}
