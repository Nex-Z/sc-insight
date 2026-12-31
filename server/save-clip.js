import {randomUUID} from 'node:crypto';
import {unlink} from 'node:fs/promises';
import path from 'node:path';
import {pool} from './db.js';
import {checkedMediaFile} from './content-delete.js';
import {getStorage} from './storage.js';
import {FFMPEG,probe,runProcess,humanDuration} from './media.js';

let encoding=false;
export async function saveClip(res,kind,id,start,end,source){
 if(encoding)return res.status(409).json({error:'正在裁剪其他视频，请稍后重试'});
 encoding=true;
 let output;
 try{
  const table=kind==='recording'?'recordings':'highlights';
  const {rows:[item]}=await pool.query('SELECT * FROM '+table+' WHERE id=$1',[id]);
  if(!item)return res.status(404).json({error:'原视频不存在'});
  if(source&&item.filename!==source)return res.status(409).json({error:'视频已更新，请刷新后重新选择'});
  if(!['已完成','已中断'].includes(item.status)||Number(item.bytes)<=0)return res.status(409).json({error:'视频尚未归档'});
  const input=await checkedMediaFile(item,(await getStorage()).directory);
  if(!input)return res.status(404).json({error:'找不到原视频文件'});
  const duration=Number((await probe(input)).format.duration);
  if(!Number.isFinite(duration)||start>=duration||end>duration+0.05)return res.status(400).json({error:'选区超出视频时长'});
  const filename='clip-'+randomUUID()+'.mp4';
  output=path.join(item.directory,filename);
  await runProcess(FFMPEG,['-nostdin','-v','error','-n','-ss',String(start),'-i',input,'-t',String(end-start),
   '-map','0:v:0','-map','0:a:0?','-c:v','libx264','-preset','veryfast','-crf','18','-threads','2','-c:a','aac','-movflags','+faststart',output],{timeout:1800000});
  const {format,streams}=await probe(output);
  if(!streams.some(s=>s.codec_type==='video')||!(Number(format.duration)>0)||Math.abs(Number(format.duration)-(end-start))>0.5)throw Error('Incomplete clip');
  const base=new Date(item.started_at||item.created_at||item.triggered_at).getTime();
  if(source){
   const db=await pool.connect();
   let updated;
   try{
    await db.query('BEGIN');
    const length=Number(format.duration);
    const result=await db.query(`UPDATE ${table} SET filename=$1,duration_seconds=$2,bytes=$3,started_at=$4,finished_at=$5
     WHERE id=$6 AND filename=$7 AND directory=$8 AND status=$9 AND bytes=$10
     RETURNING id,filename,duration_seconds,bytes,started_at,finished_at`,
     [filename,length,format.size,new Date(base+start*1000),new Date(base+end*1000),id,source,item.directory,item.status,item.bytes]);
    updated=result.rows[0];
    if(!updated)throw Object.assign(Error('视频已变化，请刷新后重试'),{status:409});
    const {rows:[meta]}=await db.query('SELECT marks FROM content_metadata WHERE kind=$1 AND item_id=$2 FOR UPDATE',[kind,id]);
    if(meta){
     updated.marks=trimMarks(meta.marks,start,Math.min(end,start+length));
     await db.query('UPDATE content_metadata SET marks=$3,updated_at=now() WHERE kind=$1 AND item_id=$2',[kind,id,JSON.stringify(updated.marks)]);
    }
    // A lost COMMIT response can mean the new file is already referenced.
    output=null;
    await db.query('COMMIT');
   }catch(e){
    await db.query('ROLLBACK').catch(()=>{});
    throw e;
   }finally{db.release();}
   let warning;
   try{await unlink(input);}catch(e){
    console.error('Original clip cleanup failed',e);
    warning='已替换，但旧文件清理失败，尚未释放空间';
   }
   return res.json({...updated,kind,replaced:true,warning});
  }
  const title=`裁剪 · ${kind==='recording'?'录像':'高光'} #${id} · ${humanDuration(start)}–${humanDuration(end)}`;
  const {rows:[clip]}=await pool.query(`WITH saved AS (
   INSERT INTO highlights(model_id,directory,filename,status,duration_seconds,bytes,started_at,finished_at,triggered_at,last_trigger_at,reasons)
   VALUES($1,$2,$3,'已完成',$4,$5,$6,$7,$6,$7,$8) RETURNING id)
   INSERT INTO content_metadata(kind,item_id,title) SELECT 'highlight',id,$9 FROM saved RETURNING kind,item_id AS id,title`,
   [item.model_id,item.directory,filename,format.duration,format.size,new Date(base+start*1000),new Date(base+end*1000),JSON.stringify([{kind:'manual',text:title}]),title]);
  output=null;
  res.status(201).json(clip);
 }catch(e){
  if(output)await unlink(output).catch(err=>{if(err.code!=='ENOENT')console.error(err);});
  if(e.status===409)return res.status(409).json({error:'视频已变化或无法访问，请刷新后重试'});
  console.error('Clip export failed',e);
  res.status(500).json({error:'裁剪失败，请检查视频文件、FFmpeg 和剩余空间'});
 }finally{encoding=false;}
}

function trimMarks(marks,start,end){
 return marks.filter(m=>m.start<end&&(m.end==null?m.start>=start:m.end>start))
  .map(m=>({...m,start:Math.max(0,m.start-start),end:m.end==null?null:Math.min(end,m.end)-start}));
}
