import {highlightWake,enqueueTriggers,attemptTriggers,failTriggers,confirmTriggers} from './highlight-triggers.js';
import {getHighlightLimit,loadHighlightCapacity,idleHighlightsToRelease} from './highlight-capacity.js';
import {currentGoalObservation} from './goal-monitor.js';
import {currentChatCoverage} from './chat-monitor.js';
import {recentTrackedObservations,currentTrackedModel} from './polling.js';
import path from 'node:path';
import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {highlightFilename} from './recording-name.js';
import {pool,lockPool,backgroundQuery} from './db.js';
import {getStorage} from './storage.js';
import {resolveModelInput} from './model-source.js';
import {redact,safeFile,probe} from './media.js';
import {recoverArchive} from './media-archive.js';
import {workerState} from './recorder.js';
import {highlightSchema} from './highlight-schema.js';
import {detectHighlight,validateHighlightSettings} from './highlight-detection.js';
import {startBuffer,readBuffer,pruneBuffer,stopBuffer,exportBuffer,cleanBuffer} from './highlight-buffer.js';
import {mergeHighlightWindow} from './goal-detection.js';
import {recordingInterruption} from '../src/room-state.js';
import {inspectRoomState} from './room-state.js';
import {isThrottled} from './throttle.js';

const jobs=new Map(),states=new Map(),retry=new Map();let timer,lock,inflight,stopped=true;
const mediaJobs=()=>new Map([...jobs].filter(([,j])=>j.buffer));
export function highlightCapacity(){return {concurrency:getHighlightLimit(),active:mediaJobs().size,waiting:[...states.values()].filter(s=>s.waiting).length};}
export function highlightState(id){return states.get(Number(id))||{status:'等待公开直播'};}
export async function archiveHighlight(job,error=null){
 const h=job.highlight;if(!h)return;
 if(Object.keys(h.pendingGoals||{}).length)h.end=Math.max(h.end,Date.now());
 job.retainBuffer=true;
 await pool.query("UPDATE highlights SET status='归档中',recovery_state=$2 WHERE id=$1",[h.id,JSON.stringify({start:h.start,end:h.end,anchor:job.buffer.anchor,segments:job.buffer.segments})]);
 try{
  const media=await exportBuffer(job.buffer,{start:h.start,end:h.end,output:safeFile(h)});
  const interrupted=error||h.interruption||(media.recovered?'媒体尾片异常，已恢复可播放片段':null);
  await pool.query('UPDATE highlights SET status=$2,started_at=$3,finished_at=$4,duration_seconds=$5,bytes=$6,error=$7,filename=$8 WHERE id=$1',[h.id,interrupted?'已中断':'已完成',new Date(media.start),new Date(media.end),media.duration,media.bytes,interrupted,h.filename]);
  job.recordedThrough=media.end;
  if(media.recovered)job.keepRecoveredCache=true;
  job.retainBuffer=false;
 }catch(e){await pool.query("UPDATE highlights SET status='失败',finished_at=now(),error=$2 WHERE id=$1",[h.id,redact(e.message)+' · 已保留缓存片段，等待恢复']);}
 job.highlight=null;
}
export async function recoverHighlight(h){
 try{
  const media=await recoverArchive(safeFile(h));
  await pool.query("UPDATE highlights SET status='已中断',duration_seconds=$2,bytes=$3,filename=$4,error=$5 WHERE id=$1",[h.id,media.duration,media.bytes,path.basename(media.file),'已恢复可播放片段；'+(h.error||'原录制中断')]);
  return;
 }catch{/* If the final file is missing, retry from retained segments. */}
 if(!h.cache_directory)throw new Error('没有可恢复的高光缓存');
 const state=h.recovery_state;
 const buffer={directory:h.cache_directory,closed:true,segments:state?.segments||[],anchor:state?.anchor??null};
 await readBuffer(buffer);
 if(!buffer.segments.length)throw new Error('没有可恢复的高光片段');
 const start=state?.start??buffer.anchor+buffer.segments[0].start*1000;
 const end=state?.end??buffer.anchor+buffer.segments.at(-1).end*1000;
 // A failed MP4 is left untouched. Export to a new name for recovery.
 const filename=path.basename(h.filename,'.mp4')+'-recovered-'+randomUUID()+'.mp4';
 const job={buffer,highlight:{...h,filename,start,end}};
 await archiveHighlight(job,'已从保留的缓存恢复中断高光');
 if(job.retainBuffer)throw new Error('高光恢复未完成，继续保留缓存');
}
async function ensureMedia(job){
 if(isThrottled())return false;
 if(job.buffer)return true;
 if(!workerState().ready){job.mediaBlocked=true;states.set(job.modelId,{status:'录制服务未就绪'});return false;}
 if(mediaJobs().size>=getHighlightLimit()){job.mediaBlocked=true;states.set(job.modelId,{status:`等待高光录制名额（最多 ${getHighlightLimit()} 路）`,waiting:true});return false;}
 const storage=await getStorage();if(!storage.space||storage.space.available<1024*1024*1024)throw new Error('需要至少 1 GB 可用磁盘空间');
 const input=await resolveModelInput(job.model);
 try{
  if(stopped||isThrottled()){input.close();return false;}
  job.buffer=await startBuffer(path.join(storage.directory,'.highlight-cache',randomUUID()),input);
 }catch(e){input.close();throw e;}
 job.input=input;job.storage=storage.directory;return true;
}
async function releaseMedia(job){
 if(!job.buffer)return;
 await stopBuffer(job.buffer);job.input.close();
 if(!job.retainBuffer&&!job.keepRecoveredCache)await cleanBuffer(job.buffer);
 job.buffer=null;job.input=null;job.keepRecoveredCache=false;
}
async function stopJob(id,reason,ending){
 const job=jobs.get(id);if(!job)return;
 if(job.highlight&&ending)await pool.query('UPDATE highlights SET end_reason=$2,end_room_status=$3 WHERE id=$1',[job.highlight.id,ending.code,ending.status||null]);
 if(job.buffer){await stopBuffer(job.buffer);job.input.close();if(job.buffer.segments.length)await confirmTriggers(pool,job.triggerIds);else await failTriggers(pool,job.triggerIds,reason);await archiveHighlight(job,reason);await releaseMedia(job);}jobs.delete(id);
}
export async function captureHighlight(job,reasons,now){
 if(job.highlight){
  const h=job.highlight=mergeHighlightWindow(job.highlight,reasons,now,job.settings);
  await pool.query('UPDATE highlights SET last_trigger_at=$2,reasons=$3 WHERE id=$1',[h.id,new Date(now),JSON.stringify(h.reasons)]);return;
 }
 if(now<(job.cooldown||0)&&!reasons.some(r=>r.kind.startsWith('goal')||r.eventKey))return;
 if(!job.buffer){if(!await job.ensureMedia())return;now=Date.now();}
 const directory=path.join(job.storage,'highlights',String(job.modelId));await fs.mkdir(directory,{recursive:true});
 const name=job.model?.name||(await pool.query('SELECT name FROM models WHERE id=$1',[job.modelId])).rows[0]?.name;
 const filename=highlightFilename(name,new Date(now),randomUUID());
 const {rows:[h]}=await pool.query('INSERT INTO highlights(model_id,triggered_at,last_trigger_at,directory,filename,reasons,cache_directory) VALUES($1,$2,$2,$3,$4,$5,$6) RETURNING *',[job.modelId,new Date(now),directory,filename,JSON.stringify(reasons),job.buffer.directory]);
 job.highlight={...h,...mergeHighlightWindow(null,reasons,now,{...job.settings,recordedThrough:job.recordedThrough,bufferStart:job.buffer.anchor||job.buffer.created||0,prebufferSeconds:job.settings?.prebufferSeconds??0})};
}
export async function sample(job,config){
 const now=Date.now();const settings=job.settings=validateHighlightSettings(config);job.mediaBlocked=false;
 if(job.buffer){await readBuffer(job.buffer);
 if(job.buffer.segments.length)await confirmTriggers(pool,job.triggerIds);
 if(job.buffer.closed||now-job.buffer.lastMedia>45000)throw new Error('视频流中断，等待重连');
 const stat=await fs.statfs(job.storage);if(stat.bavail*stat.bsize<512*1024*1024)throw new Error('磁盘可用空间不足 512 MB');}
 const [observations,tips,coverage,goalState,goalSignals]=await Promise.all([
  backgroundQuery("SELECT observed_at,viewers,online,room_status,error FROM broadcast_observations WHERE model_id=$1 AND observed_at>now()-interval '7 minutes' ORDER BY observed_at",[job.modelId]),
  backgroundQuery("SELECT message_id,message_at,received_at,amount,source,tip_menu FROM chat_events WHERE model_id=$1 AND kind='tip' AND message_at>now()-interval '6 minutes'",[job.modelId]),
  backgroundQuery("SELECT id,started_at,ended_at,last_seen FROM chat_coverage WHERE model_id=$1 AND ended_at IS NULL",[job.modelId]),
  backgroundQuery('SELECT state,error FROM goal_monitor_state WHERE model_id=$1',[job.modelId]),
  backgroundQuery("SELECT id,payload FROM goal_signals WHERE model_id=$1 AND highlight_id IS NULL AND observed_at>now()-interval '30 seconds' ORDER BY id",[job.modelId])]);
 const decision=detectHighlight({now,since:job.enabledSince??job.since,observations:recentTrackedObservations(job.modelId,observations.rows),tips:tips.rows,coverage:currentChatCoverage(job.modelId,coverage.rows),settings});
 const current=currentGoalObservation(job.modelId)||goalState.rows[0],gs=current?.state,fresh=gs&&now-gs.at<=30000&&!current.error;
 if(job.highlight&&Object.keys(job.highlight.pendingGoals||{}).length)job.highlight.end=Math.max(job.highlight.end,now);
 if(job.highlight)for(const [cycle,pending] of Object.entries(job.highlight.pendingGoals||{})){
  if(!settings.goalRecord||!fresh||!gs.available||String(gs.cycle)!==cycle||gs.key!==pending.key||gs.completed){
   delete job.highlight.pendingGoals[cycle];
   if(!fresh||!gs.available)job.highlight.interruption='目标观察中断，无法确认完成时间';
   else if(gs.completed&&gs.completionAt==null)job.highlight.interruption='目标在采集缺口内结束，无法确认完成时间';
  }
 }
 if(fresh)await pool.query("UPDATE highlight_triggers SET status='cancelled',error='目标已结束或更换' WHERE model_id=$1 AND status='pending' AND reasons->0->>'kind'='goalNear' AND (reasons->0->>'goalKey' IS DISTINCT FROM $2 OR $3)",[job.modelId,gs.key||null,!gs.available||gs.completed]);
 const signals=settings.goalRecord?goalSignals.rows:[];
 const goalReasons=signals.map(s=>s.payload);
 if(settings.goalRecord&&fresh&&gs.available&&gs.near&&!gs.completed&&gs.remaining<=settings.goalNearPercent&&!job.highlight?.pendingGoals?.[gs.cycle])goalReasons.push({kind:'goalNear',cycle:gs.cycle,goalKey:gs.key,at:now,text:`目标仅剩 ${Number(gs.remaining.toFixed(2))}%：${gs.goal.description||'当前目标'}`});
 // Goal events do not need the audience warmup; they have their own progress baseline.
 await enqueueTriggers(pool,job.modelId,[...goalReasons,...decision.reasons],now);
 await attemptTriggers(pool,job,(reasons,at)=>captureHighlight(job,reasons,at),now);
 // A ten-second segment must close before exporting its tail.
 if(job.highlight&&!Object.keys(job.highlight.pendingGoals||{}).length&&now>=job.highlight.end+15000){await archiveHighlight(job);job.cooldown=now+30000;}
 if(job.retainBuffer)throw new Error('高光归档失败，已保留缓存片段供恢复');
 if(job.keepRecoveredCache&&!job.highlight)await releaseMedia(job);
 if(mediaJobs().size>getHighlightLimit()&&!job.highlight)return;
 if(job.highlight&&signals.length)await pool.query('UPDATE goal_signals SET highlight_id=$2 WHERE id=ANY($1::bigint[])',[signals.map(s=>s.id),job.highlight.id]);
 if(!job.highlight&&settings.prebufferSeconds===0)await releaseMedia(job);
 if(!job.highlight&&settings.prebufferSeconds>0)await ensureMedia(job);
 if(job.mediaBlocked&&!job.buffer)return;
 states.set(job.modelId,{status:job.highlight?Object.keys(job.highlight.pendingGoals||{}).length?'目标高光录制中 · 等待目标完成':job.highlight.goalTail>now?`目标已完成 · 保留后续 ${settings.goalDurationSeconds/60} 分钟`:'高光录制中':decision.ready?(job.buffer?`监测中 · 提前缓存 ${settings.prebufferSeconds} 秒`:'监测中 · 触发后拉流（无提前缓存）'):'单笔 / 目标监控已就绪 · 趋势预热中',activeId:job.highlight?.id||null});
 if(job.buffer)await pruneBuffer(job.buffer,job.highlight?job.highlight.start:now-(settings.prebufferSeconds+20)*1000);
}
async function tick(){
 if(isThrottled()){
  for(const id of jobs.keys())await stopJob(id,'全局节流，已保留现有片段');
  states.clear();retry.clear();
  return;
 }
 const result=await pool.query('SELECT m.*,h.config,h.updated_at AS enabled_since FROM highlight_settings h JOIN models m ON m.id=h.model_id WHERE h.enabled ORDER BY h.updated_at');
 await pool.query("UPDATE highlight_triggers t SET status='cancelled',error='高光录制或对应条件已关闭' FROM highlight_settings h WHERE t.model_id=h.model_id AND t.status='pending' AND (NOT h.enabled OR CASE t.reasons->0->>'kind' WHEN 'menuTip' THEN NOT coalesce((h.config->>'menuTipRecord')::boolean,false) WHEN 'plainTip' THEN NOT coalesce((h.config->>'plainTipRecord')::boolean,false) WHEN 'goalNear' THEN NOT coalesce((h.config->>'goalRecord')::boolean,true) WHEN 'goalComplete' THEN NOT coalesce((h.config->>'goalRecord')::boolean,true) ELSE false END)");
 const rows=result.rows.map(model=>currentTrackedModel(model));
 const wanted=new Map(rows.map(m=>[m.id,m]));
 for(const [id,job] of jobs){const m=wanted.get(id);
  if(!m||!m.monitored||!m.online||m.room_status!=='public'||m.room_details?.recordable===false||Date.now()-new Date(m.last_seen_at)>180000){const ending=m?{...recordingInterruption(m),status:m.room_status}:null;await stopJob(id,ending?.reason||'高光录制已关闭，已保留现有片段',ending);states.set(id,{status:ending?.reason||'已关闭'});}
 }
 // Let active clips finish; idle buffers yield immediately when the limit is lowered.
 for(const id of idleHighlightsToRelease(mediaJobs(),getHighlightLimit())){await stopJob(id,'高光容量已调整');states.set(id,{status:'等待高光录制名额',waiting:true});}
 for(const id of states.keys())if(!wanted.has(id))states.delete(id);
 for(const model of rows){
  if(stopped||isThrottled())break;
  try{
   if(!model.monitored||!model.online||model.room_status!=='public'||model.room_details?.recordable===false||Date.now()-new Date(model.last_seen_at)>180000){states.set(model.id,{status:recordingInterruption(model).reason});continue;}
   if(!jobs.has(model.id)){
    const job={modelId:model.id,since:Date.now(),buffer:null};job.ensureMedia=()=>ensureMedia(job);jobs.set(model.id,job);
   }
   const job=jobs.get(model.id);job.enabledSince=+new Date(model.enabled_since);job.model=model;job.settings=validateHighlightSettings(model.config);
   if((retry.get(model.id)||0)>Date.now())continue;
   // Release idle media when switching to zero; let active clips finish.
   if(!job.highlight&&job.settings.prebufferSeconds===0)await releaseMedia(job);
   await sample(jobs.get(model.id),model.config);
  }catch(e){let error=redact(e.message),ending;try{if(jobs.has(model.id)){const room=await inspectRoomState(model);if(!room.recordable){ending={...recordingInterruption({room_status:room.status,room_details:room}),status:room.status};error=ending.reason;}}}catch{}states.set(model.id,{status:'重试等待',error});retry.set(model.id,Date.now()+5000);const triggerIds=jobs.get(model.id)?.triggerIds;await stopJob(model.id,error,ending);await failTriggers(pool,triggerIds,error);}
 }
}
export function syncHighlights(){
 if(stopped)return Promise.resolve();
 if(!inflight)inflight=tick().catch(async e=>{
  console.error('高光录制:',redact(e.message));
  // Stop media on database/storage errors so temporary files cannot grow unbounded.
  for(const [id,j] of jobs){if(j.buffer){await stopBuffer(j.buffer).catch(()=>{});j.input.close();}states.set(id,{status:'高光录制错误',error:redact(e.message)});}
 }).finally(()=>{inflight=null;});return inflight;
}
export async function startHighlights(){
 await pool.query(highlightSchema);
 await loadHighlightCapacity();
 lock=await lockPool.connect();const {rows:[r]}=await lock.query('SELECT pg_try_advisory_lock(73190513) AS locked');if(!r.locked){lock.release();lock=null;return;}
 const interrupted=await pool.query("UPDATE highlights SET status='已中断',error='服务重启，保留已有文件和临时片段',finished_at=now() WHERE status IN ('录制中','归档中') RETURNING *");
 const failed=await pool.query("SELECT * FROM highlights WHERE status='失败' AND cache_directory IS NOT NULL");
 for(const h of [...interrupted.rows,...failed.rows]){try{await recoverHighlight(h);}catch(e){console.warn('高光恢复未完成，保留文件与缓存:',h.id,redact(e.message));}}
 await pool.query("UPDATE highlight_triggers t SET status=CASE WHEN h.bytes>0 THEN 'recorded' WHEN t.attempts>=5 THEN 'failed' ELSE 'pending' END,error=CASE WHEN h.bytes>0 THEN NULL ELSE '服务重启，继续未完成的尝试' END FROM highlights h WHERE t.highlight_id=h.id AND t.status='starting'");
 await pool.query("UPDATE highlight_triggers SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END WHERE status='starting'");
 stopped=false;highlightWake.on('tip',wakeHighlights);timer=setInterval(()=>void syncHighlights(),5000);void syncHighlights();
}
function wakeHighlights(){void syncHighlights().then(()=>{if(!stopped)setTimeout(()=>void syncHighlights(),0);});}
export async function stopHighlights(){
 stopped=true;highlightWake.off('tip',wakeHighlights);clearInterval(timer);await inflight;
 for(const id of jobs.keys())await stopJob(id,'服务停止，已保留现有片段');
 if(lock){await lock.query('SELECT pg_advisory_unlock(73190513)');lock.release();lock=null;}
}
