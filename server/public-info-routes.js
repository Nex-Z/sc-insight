import express from 'express';
import {pool} from './db.js';
import {createPublicInfo} from './public-info.js';
import {sendJson} from './json-response.js';
export function createPublicInfoRoutes({db=pool,info=createPublicInfo(),log=entry=>console.warn('公开资料:',JSON.stringify(entry))}={}){
 const router=express.Router();
 for(const [path,method] of [['public-profile','profile'],['room-info','room'],['snapshot','snapshot']])router.get('/models/:id/'+path,async(req,res)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'无效主播 ID'});
  let stage='database';const started=Date.now();
  try{
   const {rows}=await db.query('SELECT name,source_id FROM models WHERE id=$1',[id]);
   if(!rows.length)return res.status(404).json({error:'主播不存在'});
   stage='upstream';
   const read=method==='profile'&&req.query.view==='background'?'background':method;
   return await sendJson(res.set('Cache-Control','no-store'),await info[read](rows[0]));
  }
  catch(e){log({modelId:id,route:path,stage,databaseStage:e.databaseStage,ms:Date.now()-started,code:e.code||e.cause?.code||e.name,status:e.status});res.status(e.code==='ACCOUNT_UNAVAILABLE'?410:stage==='database'?503:502).json({code:e.code==='ACCOUNT_UNAVAILABLE'?e.code:undefined,error:e.code==='ACCOUNT_UNAVAILABLE'?'官网已将该账号标记为屏蔽或删除，公开资料不可用':stage==='database'?'数据库暂时繁忙，请稍后重试':'官网公开资料请求失败，请稍后重试'});}
 });
 return router;
}
export const publicInfoRoutes=createPublicInfoRoutes();
