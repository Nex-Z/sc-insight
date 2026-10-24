export const broadcastSchema=`
CREATE TABLE IF NOT EXISTS broadcast_sessions (
 id BIGSERIAL PRIMARY KEY,model_id INTEGER NOT NULL REFERENCES models(id),
 first_seen TIMESTAMPTZ NOT NULL,last_seen TIMESTAMPTZ NOT NULL,ended_at TIMESTAMPTZ,
 start_known BOOLEAN NOT NULL, end_known BOOLEAN NOT NULL DEFAULT false,
 incomplete BOOLEAN NOT NULL DEFAULT false, end_reason TEXT,
 observed_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,samples INTEGER NOT NULL DEFAULT 0,
 viewer_sum DOUBLE PRECISION NOT NULL DEFAULT 0,peak_viewers INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS broadcast_active_model ON broadcast_sessions(model_id) WHERE ended_at IS NULL;
CREATE TABLE IF NOT EXISTS broadcast_observations (
 id BIGSERIAL PRIMARY KEY,model_id INTEGER NOT NULL REFERENCES models(id),session_id BIGINT REFERENCES broadcast_sessions(id),
 observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),online BOOLEAN,room_status TEXT,viewers INTEGER,
 interval_seconds INTEGER NOT NULL,error TEXT,source TEXT NOT NULL DEFAULT 'official-search');
CREATE INDEX IF NOT EXISTS broadcast_observation_model_time ON broadcast_observations(model_id,observed_at DESC);
CREATE TABLE IF NOT EXISTS broadcast_intervals (
 id BIGSERIAL PRIMARY KEY,model_id INTEGER NOT NULL REFERENCES models(id),session_id BIGINT NOT NULL REFERENCES broadcast_sessions(id),
 started_at TIMESTAMPTZ NOT NULL,ended_at TIMESTAMPTZ NOT NULL,viewer_average DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS broadcast_interval_model_time ON broadcast_intervals(model_id,started_at);
ALTER TABLE models ADD COLUMN IF NOT EXISTS room_details JSONB;
ALTER TABLE broadcast_observations ADD COLUMN IF NOT EXISTS room_details JSONB;
ALTER TABLE broadcast_observations ALTER COLUMN viewers DROP NOT NULL;
ALTER TABLE broadcast_intervals ALTER COLUMN viewer_average DROP NOT NULL;
ALTER TABLE broadcast_sessions ADD COLUMN IF NOT EXISTS viewer_samples INTEGER;
UPDATE broadcast_sessions SET viewer_samples=samples WHERE viewer_samples IS NULL;
`;
export function classifyObservation(previous,current,intervalSeconds){
 const seconds=previous?(new Date(current.time)-new Date(previous.observed_at))/1000:0;
 const continuous=!!previous&&seconds>=0&&seconds<=Math.max(20,intervalSeconds*3);
 return {seconds:continuous&&previous.online&&current.online?seconds:0,gap:!!previous&&!continuous,startKnown:continuous&&previous.online===false&&current.online===true};
}
// Caller holds the model row lock and commits the sample and session together.
export async function recordBroadcast(db,modelId,sample,intervalSeconds,time=new Date(),summary){
 if(sample.room_status==='accountUnavailable'){
  await db.query("UPDATE broadcast_sessions SET ended_at=last_seen,end_known=false,incomplete=true,end_reason='account_unavailable' WHERE model_id=$1 AND ended_at IS NULL",[modelId]);
  await db.query('INSERT INTO broadcast_observations(model_id,observed_at,online,room_status,viewers,interval_seconds,room_details) VALUES($1,$2,false,$3,0,$4,$5)',[modelId,time,sample.room_status,intervalSeconds,sample.room_details]);
  return;
 }

 const previous=(await db.query('SELECT * FROM broadcast_observations WHERE model_id=$1 AND error IS NULL ORDER BY observed_at DESC,id DESC LIMIT 1',[modelId])).rows[0];
 let active=(await db.query('SELECT * FROM broadcast_sessions WHERE model_id=$1 AND ended_at IS NULL',[modelId])).rows[0];
 const firstTime=summary?new Date(summary.firstTime):time;
 const decision=classifyObservation(previous,{time:firstTime,online:sample.online},intervalSeconds);
 if(summary?.forceGap&&previous){decision.gap=true;decision.seconds=0;decision.startKnown=false;}
 let failedSince=false;
 if(previous){const failed=await db.query('SELECT 1 FROM broadcast_observations WHERE model_id=$1 AND error IS NOT NULL AND observed_at>$2 LIMIT 1',[modelId,previous.observed_at]);if(failed.rowCount){failedSince=true;decision.seconds=0;decision.startKnown=false;}}
 if(active&&decision.gap){await db.query("UPDATE broadcast_sessions SET ended_at=last_seen,end_reason='observation_gap',incomplete=true WHERE id=$1",[active.id]);active=null;}
 if(sample.online&&!active){active=(await db.query('INSERT INTO broadcast_sessions(model_id,first_seen,last_seen,start_known,incomplete) VALUES($1,$2,$2,$3,$4) RETURNING *',[modelId,firstTime,decision.startKnown,!decision.startKnown])).rows[0];}
 if(active&&sample.online){
  const seconds=previous?.session_id===active.id?decision.seconds:0;
  await db.query('UPDATE broadcast_sessions SET last_seen=$2,observed_seconds=observed_seconds+$3,samples=samples+$5,viewer_samples=coalesce(viewer_samples,0)+$6,viewer_sum=viewer_sum+coalesce($4,0),peak_viewers=greatest(peak_viewers,$7) WHERE id=$1',[active.id,time,seconds+(summary?.internalSeconds||0),summary?.viewerSum??sample.viewers,summary?.count??1,summary?.viewerCount??(sample.viewers==null?0:1),summary?.peak??sample.viewers]);
  const firstViewers=summary?summary.firstViewers:sample.viewers;
  if(seconds>0)await db.query('INSERT INTO broadcast_intervals(model_id,session_id,started_at,ended_at,viewer_average,room_status) VALUES($1,$2,$3,$4,$5,$6)',[modelId,active.id,previous.observed_at,firstTime,previous.viewers!=null&&firstViewers!=null?(previous.viewers+firstViewers)/2:null,previous.room_status===sample.room_status?sample.room_status:null]);
  if(summary?.internalSeconds>0)await db.query('INSERT INTO broadcast_intervals(model_id,session_id,started_at,ended_at,viewer_average,room_status) VALUES($1,$2,$3,$4,$5,$6)',[modelId,active.id,firstTime,time,summary.internalAverage,sample.room_status]);
 }else if(active&&sample.online===false){await db.query("UPDATE broadcast_sessions SET ended_at=$2,end_known=true,end_reason='offline_observed' WHERE id=$1",[active.id,time]);}
 else if(active){await db.query('UPDATE broadcast_sessions SET incomplete=true WHERE id=$1',[active.id]);}
 if(previous&&!decision.gap&&!failedSince&&typeof previous.online==='boolean'&&typeof sample.online==='boolean'&&previous.online!==sample.online){
  await db.query(`INSERT INTO events(model_id,title,detail,kind,payload,created_at) SELECT id,name||$2,$3,$4,$5,$6 FROM models WHERE id=$1 AND (favorite OR monitored)`,[modelId,sample.online?' 上线了':' 下线了',sample.online?'已观察到上线，点击查看本场数据':'已观察到下线，点击回顾本场数据',sample.online?'online':'offline',{sessionId:active?.id||null},time]);
 }
 await db.query('INSERT INTO broadcast_observations(model_id,session_id,observed_at,online,room_status,viewers,interval_seconds,room_details) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[modelId,active?.id||null,time,sample.online,sample.room_status,sample.viewers,intervalSeconds,sample.room_details||null]);
}
