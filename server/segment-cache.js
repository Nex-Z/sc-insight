// Short replay window for the probe, recorder and player. Charge in-flight
// copies against the same budget as finished segments. Never queue a reader.
const ttl=5000,maxSegment=4*1024*1024,budget=32*1024*1024;
const entries=new Map();
let used=0;
function evict(key){
 const item=entries.get(key);
 if(!item)return;
 clearTimeout(item.timer);used-=item.body.length;entries.delete(key);
}

export function replaySegment(key,fetcher,res){
 const item=entries.get(key);
 if(!item||item.fetcher!==fetcher)return false;
 if(Date.now()>=item.expires){evict(key);return false;}
 res.writeHead(item.status,item.headers);res.end(item.body);
 return true;
}

export function rememberSegment(key,fetcher,upstream,stream,res){
 const {headers,status}=upstream;
 const size=Number(headers.get('content-length'));
 if(!Number.isInteger(size)||size<=0||size>maxSegment)return;
 if(headers.has('set-cookie')||headers.has('content-encoding')||headers.get('vary')==='*')return;
 const policy=headers.get('cache-control')||'';
 if(/\b(?:private|no-store|no-cache)\b/i.test(policy))return;
 const now=Date.now();
 let expires=now+ttl;
 if(headers.has('expires'))expires=Math.min(expires,Date.parse(headers.get('expires')));
 for(const [,seconds] of policy.matchAll(/\b(?:max-age|s-maxage)\s*=\s*"?(\d+)/gi)){
  const age=Math.max(0,Number(headers.get('age')));
  expires=Math.min(expires,now+(Number(seconds)-age)*1000);
 }
 if(!(expires>now))return;
 if(status===206){
  const range=headers.get('content-range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
  const requested=res.req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  if(!range||!requested)return;
  const [,start,end,total]=range.map(Number);
  const last=requested[2]?Math.min(Number(requested[2]),total-1):total-1;
  if(start!==Number(requested[1])||end!==last||end-start+1!==size)return;
 }else if(status!==200||headers.has('content-range'))return;

 while(entries.size&&used+size>budget)evict(entries.keys().next().value);
 if(used+size>budget)return;
 const body=Buffer.allocUnsafeSlow(size);used+=size;
 let offset=0;
 stream.on('data',chunk=>{
  if(offset+chunk.length<=size)body.set(chunk,offset);
  offset+=chunk.length;
 });
 res.once('close',()=>{
  const remaining=expires-Date.now();
  if(remaining<=0||!res.writableFinished||!stream.readableEnded||stream.errored||offset!==size){used-=size;return;}
  evict(key);
  if(entries.size>=128)evict(entries.keys().next().value);
  entries.set(key,{fetcher,status,headers:res.getHeaders(),body,expires,
   timer:setTimeout(evict,remaining,key).unref()});
 });
}
