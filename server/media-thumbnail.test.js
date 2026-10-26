import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createThumbnailCache} from './media-thumbnail.js';
test('thumbnail cache deduplicates requests, caps workers, and invalidates changed sources',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'thumbnail-test-'));let running=0,max=0,calls=0;
 try{
  const files=await Promise.all([0,1,2,3].map(async i=>{const f=path.join(root,i+'.mp4');await fs.writeFile(f,'source');return f;}));
  const thumbnail=createThumbnailCache({root:path.join(root,'cache'),run:async(binary,args)=>{calls++;running++;max=Math.max(max,running);await new Promise(r=>setTimeout(r,15));await fs.writeFile(args.at(-1),'jpeg');running--;}});
  const results=await Promise.all([thumbnail(files[0]),thumbnail(files[0]),...files.slice(1).map(f=>thumbnail(f))]);assert.equal(results[0],results[1]);assert.equal(calls,4);assert.equal(max,2);
  await thumbnail(files[0]);assert.equal(calls,4);await fs.appendFile(files[0],'changed');assert.notEqual(await thumbnail(files[0]),results[0]);assert.equal(calls,5);assert.equal(await fs.readFile(files[0],'utf8'),'sourcechanged');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('failed thumbnail extraction can retry without poisoning the cache',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'thumbnail-test-'));let fail=true;
 try{const file=path.join(root,'video.mp4');await fs.writeFile(file,'source');const thumbnail=createThumbnailCache({root:path.join(root,'cache'),run:async(binary,args)=>{if(fail)throw Error('decode failed');await fs.writeFile(args.at(-1),'jpeg');}});await assert.rejects(thumbnail(file));fail=false;await fs.access(await thumbnail(file));}finally{await fs.rm(root,{recursive:true,force:true});}
});
