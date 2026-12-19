import './sc-count.mjs';
import {exportHistorySchema} from './favorite-export-history.js';
import {startFavoriteExport} from './favorite-export-worker.js';
import {startGoalMonitor,stopGoalMonitor} from './goal-monitor.js';
import {highlightSchema} from './highlight-schema.js';
import {insightSchema} from './insight-schema.js';
import {insightRoutes} from './insight-routes.js';
import {startProfileMonitor,stopProfileMonitor} from './profile-monitor.js';
import {highlightRoutes} from './highlight-routes.js';
import {startHighlights,stopHighlights} from './highlights.js';
import {snapshotHint} from './snapshot-hints.js';
import {publicInfoRoutes} from './public-info-routes.js';
import {proxyRoutes,loadProxy} from './proxy.js';
import {engagementRoutes} from './engagement-routes.js';
import {chatSchema,startChatMonitor,stopChatMonitor} from './chat-monitor.js';
import {broadcastRoutes} from './broadcast-routes.js';
import {getPolling,loadPolling,savePolling,collectTracked,currentTrackedModel,stopTracked} from './polling.js';
import {liveRoutes} from './live-routes.js';
import {modelSearchRoutes} from './model-search-routes.js';
import express from 'express';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pool,databaseState,closeDatabase} from './db.js';
import {loadDashboard} from './dashboard.js';
import {collect} from './collector.js';
import {validateRule} from './validation.js';
import {getStorage,saveStorage} from './storage.js';
import {recordingRoutes} from './recording-routes.js';
import {startWorker,shutdownWorker,autoRecord,workerState} from './recorder.js';
import {browserRoutes} from './browser-routes.js';
import {browserCapture} from './browser-capture.js';
const app=express();app.use(express.json({limit:'64kb'}));
app.use('/api',(req,res,next)=>{if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin){const origin=new URL(req.headers.origin);if(origin.host!==req.headers.host)return res.status(403).json({error:'不允许跨站写入'});}next();});
app.get('/api/favorite-export-history',async(req,res)=>{
 const before=req.query.before||'9223372036854775807';
 if(!/^[1-9][0-9]{0,18}$/.test(before)||BigInt(before)>9223372036854775807n)return res.status(400).json({error:'无效分页参数'});
 const {rows}=await pool.query('SELECT id,time,name,filename,status,reason FROM favorite_export_history WHERE id<$1 ORDER BY id DESC LIMIT 26',[before]);
 res.json({items:rows.slice(0,25),more:rows.length>25});
});
app.get('/api/health',async(req,res)=>{try{await pool.query('SELECT 1');res.json({ok:true,worker:workerState(),database:databaseState()});}catch{res.status(503).json({ok:false});}});
app.use('/api/browser-capture',browserRoutes);
app.use('/api',proxyRoutes);
app.use('/api',recordingRoutes);
app.use('/api',highlightRoutes);
app.use('/api',modelSearchRoutes);
app.use('/api',liveRoutes);
app.use('/api',publicInfoRoutes);
app.use('/api',broadcastRoutes);
app.use('/api',engagementRoutes);
app.use('/api',insightRoutes);
app.get('/api/polling',(req,res)=>res.json(getPolling()));
app.put('/api/polling',async(req,res)=>{try{res.json(await savePolling(req.body));}catch(e){res.status(400).json({error:e.message});}});
app.get('/api/storage',async(req,res)=>res.json(await getStorage()));
app.put('/api/storage',async(req,res)=>{try{res.json(await saveStorage(req.body.directory));}catch(e){res.status(400).json({error:e.message});}});
app.get('/api/dashboard',async(req,res)=>res.json(await loadDashboard()));
app.get('/api/state',async(req,res)=>{
 const [models,rules,recordings,events,runs,unread,contentCounts]=await Promise.all([
 pool.query("SELECT m.*, m.last_seen_at > now()-make_interval(secs => CASE WHEN m.favorite OR m.monitored THEN $1::double precision ELSE $2::double precision END) AS fresh, s.model_id IS NOT NULL AS has_source, (s.auto_record AND s.paused_at IS NOT NULL) AS paused_this_session, coalesce(s.auto_record,false) AS auto_record, coalesce(s.until_offline,false) AS until_offline FROM models m LEFT JOIN recording_sources s ON s.model_id=m.id ORDER BY m.viewers DESC",[Math.max(20,getPolling().trackedSeconds*3),Math.max(180,getPolling().generalSeconds*3)]),pool.query('SELECT * FROM monitor_rules ORDER BY id'),pool.query('SELECT r.id,r.model_id,r.filename,r.status,r.duration,r.size,r.created_at,r.directory,r.bytes,r.duration_seconds,r.max_seconds,r.until_offline,r.started_at,r.finished_at,r.error,m.name FROM recordings r LEFT JOIN models m ON m.id=r.model_id WHERE NOT r.preflight_failed ORDER BY r.created_at DESC'),pool.query('SELECT e.*,m.name FROM events e LEFT JOIN models m ON m.id=e.model_id ORDER BY e.created_at DESC LIMIT 50'),pool.query('SELECT * FROM collection_runs ORDER BY id DESC LIMIT 1'),
 pool.query("SELECT count(*)::int AS count FROM events WHERE read_at IS NULL"),
 pool.query("SELECT model_id,count(*)::int AS content_count,count(*) FILTER (WHERE kind='recording')::int AS recording_count,count(*) FILTER (WHERE kind='highlight')::int AS highlight_count FROM (SELECT model_id,'recording' AS kind FROM recordings WHERE NOT preflight_failed UNION ALL SELECT model_id,'highlight' FROM highlights) c WHERE model_id IS NOT NULL GROUP BY model_id")]);
 const counts=new Map(contentCounts.rows.map(c=>[c.model_id,c]));
 const charts=req.query.charts==='0'?{}:await loadDashboard();
 res.json({...charts,unread:unread.rows[0].count,polling:getPolling(),worker:workerState(),models:models.rows.map(currentTrackedModel).map(m=>({...m,content_count:0,recording_count:0,highlight_count:0,...counts.get(m.id),snapshot_url:m.online&&m.room_status==='public'?snapshotHint(m.source_id):null})),rules:rules.rows,recordings:recordings.rows,events:events.rows,collector:runs.rows[0]||null,mode:'live',scope:`公开列表抽样 · 每 ${getPolling().generalSeconds} 秒采集 · 非全站统计`});
});
app.post('/api/collect',async(req,res)=>{res.json(await collect());});
app.patch('/api/models/:id',async(req,res)=>{
 const allowed=['favorite','monitored','note'];const keys=Object.keys(req.body);
 if(!keys.length||keys.some(k=>!allowed.includes(k))||keys.some(k=>k==='note'?(typeof req.body[k]!=='string'||req.body[k].length>500):typeof req.body[k]!=='boolean'))return res.status(400).json({error:'无效更新'});
 const values=keys.map(k=>req.body[k]);values.push(req.params.id);
 const result=await pool.query(`UPDATE models SET ${keys.map((k,i)=>`${k}=$${i+1}`).join(',')} WHERE id=$${values.length} RETURNING *`,values);
 if(!result.rowCount)return res.status(404).json({error:'主播不存在'});res.json(result.rows[0]);
});
app.get('/api/models/:id/history',async(req,res)=>{
 const days=Number(req.query.days||7);if(![7,30,90].includes(days))return res.status(400).json({error:'无效时间范围'});
 const {rows}=await pool.query("SELECT date_trunc('minute',sampled_at) AS time,avg(viewers)::float AS value FROM model_snapshots WHERE model_id=$1 AND sampled_at>now()-make_interval(days=>$2) GROUP BY 1 ORDER BY 1",[req.params.id,days]);res.json(rows);
});
app.post('/api/rules',async(req,res)=>{const value=validateRule(req.body);if(!value || !/^(主播上线时|观众数 ≥ [1-9]\d{0,7})$/.test(value.condition))return res.status(400).json({error:'请填写名称及有效触发条件'});res.status(201).json((await pool.query('INSERT INTO monitor_rules(name,condition) VALUES($1,$2) RETURNING *',[value.name,value.condition])).rows[0]);});
app.patch('/api/rules/:id',async(req,res)=>{if(typeof req.body.enabled!=='boolean')return res.status(400).json({error:'enabled 必须是布尔值'});const r=await pool.query('UPDATE monitor_rules SET enabled=$2 WHERE id=$1 RETURNING *',[req.params.id,req.body.enabled]);if(!r.rowCount)return res.status(404).json({error:'规则不存在'});res.json(r.rows[0]);});
app.delete('/api/rules/:id',async(req,res)=>{const r=await pool.query('DELETE FROM monitor_rules WHERE id=$1',[req.params.id]);if(!r.rowCount)return res.status(404).json({error:'规则不存在'});res.json({ok:true});});

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');app.use(express.static(path.join(root,'dist')));app.get('/{*path}',(req,res)=>res.sendFile(path.join(root,'dist/index.html')));
app.use((err,req,res,next)=>{console.error(err.message);res.status(500).json({error:'操作失败，请检查数据库或采集服务。',detail:err.message});});
await pool.query(chatSchema);await pool.query(highlightSchema);await pool.query(insightSchema);await loadProxy();await startWorker();
await pool.query(exportHistorySchema);
const stopFavoriteExport=startFavoriteExport(process.env.FAVORITE_EXPORT_DIR);
const server=app.listen(Number(process.env.PORT||3010),process.env.HOST||'127.0.0.1',()=>console.log('SC Insight http://127.0.0.1:3010'));
await loadPolling();await startChatMonitor();await startHighlights();await startGoalMonitor();await startProfileMonitor();let lastGeneral=0,lastTracked=0,lastAuto=0;const tick=()=>{const now=Date.now(),c=getPolling();if(now-lastGeneral>=c.generalSeconds*1000){lastGeneral=now;void collect().catch(e=>console.error('Collector:',e.message));}if(now-lastTracked>=5000){lastTracked=now;void collectTracked();}if(now-lastAuto>=60000){lastAuto=now;void autoRecord().catch(e=>console.error('Auto recorder:',e.message));}};tick();const timer=setInterval(tick,1000);
let shuttingDown=false;async function shutdown(){if(shuttingDown)return;shuttingDown=true;clearInterval(timer);server.close();await stopTracked();await stopProfileMonitor();await stopGoalMonitor();await stopHighlights();await stopChatMonitor();await browserCapture.disconnect();await shutdownWorker();await stopFavoriteExport();await closeDatabase();process.exit();}process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
