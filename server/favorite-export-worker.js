import {ACTIVE} from './media.js';
import {pool} from './db.js';
import {exportFavorite} from './favorite-export.js';
import {recordResult} from './favorite-export-history.js';
const query = `
 SELECT f.kind,f.item_id AS id,h.status AS last_status,h.reason AS last_reason,c.directory,c.filename,m.name
 FROM content_metadata f
 JOIN (
  SELECT 'recording' AS kind,id,model_id,directory,filename,status,bytes FROM recordings
  UNION ALL
  SELECT 'highlight',id,model_id,directory,filename,status,bytes FROM highlights
 ) c ON c.kind=f.kind AND c.id=f.item_id
 JOIN models m ON m.id=c.model_id
 LEFT JOIN LATERAL (SELECT status,reason FROM favorite_export_history
  WHERE kind=f.kind AND item_id=f.item_id AND name=m.name AND filename=c.filename
  ORDER BY id DESC LIMIT 1) h ON true
 WHERE f.favorite AND c.status <> ALL($1::text[])
 ORDER BY f.kind,f.item_id`;
export function startFavoriteExport(root) {
 let stopped=false,timer,active;
 async function scan(){
  try {
   const {rows}=await pool.query(query,[ACTIVE]);
   for(const item of rows){
    if(stopped) break;
    let status,reason='';
    try { status=await exportFavorite(root,item)?'成功':'重名跳过'; }
    catch(error){status='失败';reason=error.message;}
    await recordResult(pool,item,status,reason);
   }
  }catch(error){console.error('收藏导出任务失败',error.message);}
  if(!stopped)timer=setTimeout(()=>{active=scan();},60000);
 }
 if(root)active=scan();
 return async()=>{stopped=true;clearTimeout(timer);await active;};
}
