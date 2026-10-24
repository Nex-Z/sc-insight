import {redact} from './media.js';
import {EventEmitter} from 'node:events';
import {detectHighlight,validateHighlightSettings} from './highlight-detection.js';
export const highlightWake=new EventEmitter();
export const MAX_ATTEMPTS=5;
export const RETRY_MS=5000;
export const triggerSchema=`
CREATE TABLE IF NOT EXISTS highlight_triggers (
 id BIGSERIAL PRIMARY KEY,model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
 event_key TEXT NOT NULL,reasons JSONB NOT NULL,status TEXT NOT NULL DEFAULT 'pending',
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 highlight_id BIGINT REFERENCES highlights(id) ON DELETE SET NULL,error TEXT,
 UNIQUE(model_id,event_key));
CREATE INDEX IF NOT EXISTS highlight_trigger_pending ON highlight_triggers(model_id,next_attempt_at) WHERE status='pending';
`;
export async function enqueueTriggers(db,modelId,reasons,now){
 for(const r of reasons){
  const key=r.eventKey||(r.kind.startsWith('goal')?`${r.kind}:${r.cycle}:${r.goalKey}`:`${r.kind}:${Math.floor(now/30000)}`);
  await db.query('INSERT INTO highlight_triggers(model_id,event_key,reasons) VALUES($1,$2,$3) ON CONFLICT(model_id,event_key) DO NOTHING',[modelId,key,JSON.stringify([r])]);
 }
}
export async function enqueueLiveTips(db,modelId,messages,now=Date.now()){
 if(!messages.some(m=>m.type==='tip'&&m.source==='live'))return;
 const {rows:[setting]}=await db.query('SELECT enabled,config,updated_at FROM highlight_settings WHERE model_id=$1',[modelId]);
 if(!setting?.enabled)return;
 const tips=messages.filter(m=>m.type==='tip'&&m.id&&Number.isFinite(Date.parse(m.time))).map(m=>({message_id:m.id,message_at:m.time,received_at:m.receivedAt||new Date(now),amount:m.amount,source:m.source,tip_menu:m.tipMenu}));
 const {reasons}=detectHighlight({now,since:+new Date(setting.updated_at),observations:[],tips,settings:validateHighlightSettings(setting.config)});
 await enqueueTriggers(db,modelId,reasons,now);
}
export async function failTriggers(db,ids,error){
 if(!ids?.length)return;
 await db.query("UPDATE highlight_triggers SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,next_attempt_at=now()+interval '5 seconds',error=$2 WHERE id=ANY($1::bigint[]) AND status='starting'",[ids,redact(error)]);
}
export async function confirmTriggers(db,ids){
 if(ids?.length)await db.query("UPDATE highlight_triggers SET status='recorded',error=NULL WHERE id=ANY($1::bigint[]) AND status='starting'",[ids]);
}
// A claim is persisted before touching the source, including blocked-capacity attempts.
export async function attemptTriggers(db,job,capture,now=Date.now()){
 const {rows}=await db.query("UPDATE highlight_triggers SET attempts=attempts+1,status='starting' WHERE model_id=$1 AND status='pending' AND attempts<5 AND next_attempt_at<=now() RETURNING *",[job.modelId]);
 if(!rows.length)return false;
 const ids=rows.map(r=>r.id);job.triggerIds=[...new Set([...(job.triggerIds||[]),...ids])];
 try{
  await capture(rows.flatMap(r=>r.reasons),now);
  if(!job.highlight)throw new Error(job.mediaBlocked?'录制服务或名额暂不可用':'未能启动高光录制');
  await db.query('UPDATE highlight_triggers SET highlight_id=$2 WHERE id=ANY($1::bigint[])',[ids,job.highlight.id]);
  if(job.buffer?.segments.length)await confirmTriggers(db,ids);
 }catch(e){await failTriggers(db,ids,e.message);throw e;}
 return true;
}
