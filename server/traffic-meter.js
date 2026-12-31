import {business,categories} from './business.js';
import {channel} from 'node:diagnostics_channel';

const normalize=host=>String(host||'').toLowerCase().replace(/^\[|\]$|\.$/g,'').replace(/^::ffff:/,'');
const platform=/(^|\.)(stripchat\.com|strpst\.com|doppiocdn\.net|doppiocdn\.com)$/;
const empty=()=>({directRx:0,directTx:0,proxyRx:0,proxyTx:0});

function proxyEndpoints(env){
 const urls=new Set([env.HTTPS_PROXY||env.https_proxy,env.HTTP_PROXY||env.http_proxy]);
 const endpoints=[];
 for(const value of urls){
  if(!value||!URL.canParse(value))continue;
  const url=new URL(value);
  endpoints.push({host:normalize(url.hostname),port:Number(url.port||(url.protocol==='https:'?443:80))});
 }
 return endpoints;
}

// Observe the outer connection only. A CONNECT tunnel and its inner TLS stream
// carry the same bytes. Do not add HTTP body sizes or the local relay again.
export function createTrafficMeter({env=process.env,source=channel('net.client.socket')}={}){
 const active=new Set();
 let totals=empty(),stopped=false;
 function observe({socket}){
  const category=business.getStore();
  const proxies=proxyEndpoints(env);
  let hostname;
  socket.once('lookup',(_error,_address,_family,host)=>{hostname=normalize(host);});
  socket.once('connect',()=>{
   if(stopped)return;
   const host=hostname||normalize(socket.servername);
   const address=normalize(socket.remoteAddress);
   const proxied=proxies.some(p=>p.port===socket.remotePort&&(p.host===host||p.host===address));
   if(!proxied&&!platform.test(host))return;
   const route=proxied?'proxy':'direct';
   // Node 24's TCP handle includes TLS handshakes and record framing. Retain
   // it for the final read on close, with public socket counters as fallback.
   const raw=socket._handle?._parent??socket._handle;
   const counter=Number.isFinite(raw?.bytesRead)&&Number.isFinite(raw?.bytesWritten)?raw:socket;
   let rx=0,tx=0;
   function capture(){
    const read=counter.bytesRead,written=counter.bytesWritten;
    if(proxied&&categories.includes(category)){
     const delta=Math.max(0,read-rx)+Math.max(0,written-tx);
     if(delta)totals[category]=(totals[category]||0)+delta;
    }
    if(read>rx){totals[route+'Rx']+=read-rx;rx=read;}
    if(written>tx){totals[route+'Tx']+=written-tx;tx=written;}
   }
   active.add(capture);
   socket.once('close',()=>{if(active.delete(capture))capture();});
  });
 }
 source.subscribe(observe);
 function sample(){
  for(const capture of active)capture();
  const delta=totals;
  totals=empty();
  return delta;
 }
 return {sample,stop(){
  if(!stopped)source.unsubscribe(observe);
  stopped=true;
  const last=sample();
  active.clear();
  return last;
 }};
}
