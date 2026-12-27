import express from 'express';
import {pool} from './db.js';
import {proxyEnabled} from './proxy.js';

const defaultMode='direct-fallback';
const modes=new Set([defaultMode,'direct-only','proxy']);
let mode=defaultMode;
export const getVideoRouteMode=()=>mode;
const state=()=>({mode,proxyEnabled:proxyEnabled()});

export async function loadVideoRoute(){
 const {rows}=await pool.query("SELECT value FROM settings WHERE key='video_route'");
 const saved=rows[0]?.value?.mode;
 mode=modes.has(saved)?saved:defaultMode;
}

export const videoRouteRoutes=express.Router();
videoRouteRoutes.get('/video-route',(req,res)=>res.set('Cache-Control','no-store').json(state()));
videoRouteRoutes.put('/video-route',async(req,res)=>{
 const next=req.body?.mode;
 if(!modes.has(next)||Object.keys(req.body).length!==1||!Object.hasOwn(req.body,'mode'))
  return res.status(400).json({error:'请选择有效的视频线路'});
 try{
  await pool.query("INSERT INTO settings(key,value) VALUES('video_route',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[{mode:next}]);
 }catch{
  return res.status(503).json({error:'视频线路保存失败，请稍后重试'});
 }
 mode=next;
 res.json(state());
});
