import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {FFMPEG,runProcess} from './media.js';

export function createThumbnailCache({root=path.join(os.tmpdir(),'sc-insight-thumbnails'),run=runProcess}={}){
 const pending=new Map();let active=0;const waiting=[];let cleanedAt=0;
 async function acquire(){if(active>=2)await new Promise(resolve=>waiting.push(resolve));else active++;}
 function release(){const next=waiting.shift();if(next)next();else active--;}
 async function clean(){
  if(Date.now()-cleanedAt<3600000)return;cleanedAt=Date.now();
  const entries=await fs.readdir(root);const files=await Promise.all(entries.filter(n=>n.endsWith('.jpg')).map(async n=>{const file=path.join(root,n),s=await fs.stat(file).catch(()=>null);return s&&{file,...s};}));
  const ordered=files.filter(Boolean).sort((a,b)=>a.mtimeMs-b.mtimeMs);let bytes=ordered.reduce((n,f)=>n+f.size,0);
  for(const f of ordered)if(Date.now()-f.mtimeMs>7*86400000||bytes>256*1024**2){await fs.unlink(f.file).catch(()=>{});bytes-=f.size;}
 }
 return async function thumbnail(file,duration=0){
  const stat=await fs.stat(file),key=createHash('sha256').update(`${file}:${stat.size}:${stat.mtimeMs}`).digest('hex');
  const output=path.join(root,key+'.jpg');
  if(await fs.stat(output).then(s=>s.size>0).catch(()=>false))return output;
  if(pending.has(key))return pending.get(key);
  if(pending.size>=48)throw Error('封面生成繁忙，请稍后重试');
  const task=(async()=>{
   await acquire();const temp=path.join(root,key+'-'+randomUUID()+'.tmp.jpg');
   try{
    await fs.mkdir(root,{recursive:true});await clean();
    const seek=Math.min(5,Math.max(0,Number(duration)||0)*.1);
    async function extract(at){await run(FFMPEG,['-hide_banner','-loglevel','error','-y','-threads','1','-ss',String(at),'-i',file,'-map','0:v:0','-frames:v','1','-vf','scale=640:360:force_original_aspect_ratio=decrease','-q:v','4','-threads','1',temp],{timeout:25000});if(!(await fs.stat(temp)).size)throw Error('没有可用画面');}
    try{await extract(seek);}catch(e){if(!seek)throw e;await extract(0);}
    const latest=await fs.stat(file);if(latest.size!==stat.size||latest.mtimeMs!==stat.mtimeMs)throw Error('视频文件已变化');
    await fs.rename(temp,output);return output;
   }finally{await fs.unlink(temp).catch(()=>{});release();}
  })();pending.set(key,task);try{return await task;}finally{pending.delete(key);}
 };
}
export const mediaThumbnail=createThumbnailCache();
