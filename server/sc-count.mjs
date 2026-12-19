import {channel} from 'node:diagnostics_channel';
import {writeFileSync,renameSync} from 'node:fs';
const rows={},keys=new WeakMap(),since=Date.now();
channel('undici:request:create').subscribe(({request:r})=>{
 try{
 if(!String(r.origin).endsWith('stripchat.com'))return;
 const p=r.path.split('?')[0];
 const key=p.endsWith('/group/all')?(/&limit=1&/.test(r.path)?'short':'full'):p.endsWith('/cam')?'cam':p.endsWith('/chat')?'chat':p.endsWith('/models')?'list':p.endsWith('/initial-dynamic')?'init':'other';
 const row=rows[key]??={calls:0,bytes:0,errors:0};row.calls++;keys.set(r,row)
 }catch{}
});
channel('undici:request:bodyChunkReceived').subscribe(({request,chunk})=>{let r=keys.get(request);if(r)r.bytes+=chunk.length});
channel('undici:request:headers').subscribe(({request,response})=>{let r=keys.get(request);if(r&&response.statusCode>=400)r.errors++});
setInterval(()=>{try{writeFileSync('/tmp/sc-count.tmp',JSON.stringify({seconds:Math.round((Date.now()-since)/1000),rows}),{mode:0o600});renameSync('/tmp/sc-count.tmp','/tmp/sc-count.json')}catch{}},15000).unref();
