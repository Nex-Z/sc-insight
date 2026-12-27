import {currentTrackedModel} from './polling.js';
import {snapshotHint} from './snapshot-hints.js';

// Only fixed, server-owned filters are interpolated. The legacy endpoint
// without a view still returns the full snapshot for API consumers.
const modelFilters={
 all:'TRUE',
 dashboard:`m.favorite OR m.monitored OR
  (m.online AND m.last_seen_at>now()-make_interval(secs=>$2::double precision)) OR
  m.id IN (SELECT id FROM models WHERE last_seen_at IS NOT NULL ORDER BY last_seen_at DESC,id LIMIT 5)`,
 models:'m.favorite',
 monitor:'m.monitored',
 recordings:'s.auto_record',
 detail:'m.id=$3',live:'m.id=$3',library:'m.id=$3',
 discover:'m.favorite OR m.monitored',
 alerts:null,traffic:null,settings:null
};
const countSql=`SELECT model_id,count(*)::int AS content_count,
 count(*) FILTER (WHERE kind='recording')::int AS recording_count,
 count(*) FILTER (WHERE kind='highlight')::int AS highlight_count FROM (
 SELECT model_id,'recording' AS kind FROM recordings WHERE NOT preflight_failed
 UNION ALL SELECT model_id,'highlight' FROM highlights
) c WHERE model_id IS NOT NULL GROUP BY model_id`;
const recordingSql=`SELECT r.id,r.model_id,r.filename,r.status,r.duration,r.size,r.created_at,r.directory,
 r.bytes,r.duration_seconds,r.max_seconds,r.until_offline,r.started_at,r.finished_at,r.error,m.name
 FROM recordings r LEFT JOIN models m ON m.id=r.model_id WHERE NOT r.preflight_failed`;

export function dashboardModels(models,added,countries){
 const current=models.filter(m=>m.fresh&&m.online);
 const total=current.reduce((sum,m)=>sum+m.viewers,0);
 const recent=models.filter(m=>m.last_seen_at).sort((a,b)=>new Date(b.last_seen_at)-new Date(a.last_seen_at)).slice(0,5);
 const top=current.sort((a,b)=>b.viewers-a.viewers).slice(0,5);
 return {
  summary:{online:current.length,total,added,countries,favorites:models.filter(m=>m.favorite).length,
   favoriteOnline:current.filter(m=>m.favorite).length},
  models:[...new Set([...top,...recent])].map(({id,name,color,viewers,growth,last_seen_at,online,fresh,room_status})=>
   ({id,name,color,viewers,growth,last_seen_at,online,fresh,room_status}))
 };
}

export async function consoleState(db,{view='all',id},polling){
 if(typeof view!=='string'||!Object.hasOwn(modelFilters,view))return null;
 const single=['detail','live','library'].includes(view);
 if(single&&(view!=='library'||id!=null)&&
    (typeof id!=='string'||!/^\d{1,10}$/.test(id)||Number(id)<1||Number(id)>2147483647))return null;
 const all=view==='all',dashboard=view==='dashboard',monitor=all||view==='monitor';
 const rows=async(sql,args)=>(await db.query(sql,args)).rows;
 const args=[Math.max(20,polling.trackedSeconds*3),Math.max(180,polling.generalSeconds*3)];
 if(single)args.push(Number(id));
 const filter=modelFilters[view];
 const modelSql=`SELECT m.*,m.last_seen_at>now()-make_interval(secs=>CASE WHEN m.favorite OR m.monitored
   THEN $1::double precision ELSE $2::double precision END) AS fresh,
   s.model_id IS NOT NULL AS has_source,(s.auto_record AND s.paused_at IS NOT NULL) AS paused_this_session,
   coalesce(s.auto_record,false) AS auto_record,coalesce(s.until_offline,false) AS until_offline
   FROM models m LEFT JOIN recording_sources s ON s.model_id=m.id WHERE ${filter} ORDER BY m.viewers DESC`;
 const extra=dashboard?" AND r.status IN ('排队中','连接中','录制中','归档中')":view==='detail'?' AND r.model_id=$1':'';
 const [models,rules,recordings,events,[collector],[unread],counts,[added],countries]=await Promise.all([
  filter&&(!single||id)?rows(modelSql,args):[],
  monitor?rows('SELECT * FROM monitor_rules ORDER BY id'):[],
  all||dashboard||view==='recordings'||view==='detail'
   ?rows(recordingSql+extra+' ORDER BY r.created_at DESC',view==='detail'?[Number(id)]:[]):[],
  monitor?rows('SELECT e.*,m.name FROM events e LEFT JOIN models m ON m.id=e.model_id ORDER BY e.created_at DESC LIMIT 50'):[],
  rows('SELECT * FROM collection_runs ORDER BY id DESC LIMIT 1'),
  rows('SELECT count(*)::int AS count FROM events WHERE read_at IS NULL'),
  all||view==='models'?rows(countSql):[],
  dashboard?rows("SELECT count(*) FILTER (WHERE created_at>now()-interval '24 hours')::int AS count,count(DISTINCT country)::int AS countries FROM models"):[],
  view==='discover'?rows('SELECT DISTINCT country FROM models'):[]
 ]);
 const common={rules,recordings,events,collector:collector||null,unread:unread.count};
 if(dashboard)return {...common,...dashboardModels(models.map(currentTrackedModel),added.count,added.countries)};
 if(view==='discover')return {...common,countries:countries.map(c=>c.country),
  models:models.map(({id,favorite,monitored})=>({id,favorite,monitored}))};
 const byId=new Map(counts.map(c=>[c.model_id,c]));
 return {...common,models:models.map(currentTrackedModel).map(m=>({...m,
  content_count:0,recording_count:0,highlight_count:0,...byId.get(m.id),
  snapshot_url:m.online&&m.room_status==='public'?snapshotHint(m.source_id):null
 }))};
}
