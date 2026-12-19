// Only public room lookups use this helper. Never cache credentials or media.
export function makeRoomFetcher(request,ttl=2000){
 const recent=new Map();
 return async function roomFetch(url,options){
  if(!/^https:\/\/stripchat\.com\/api\/front\/v2\/models\/\d+\/cam$/.test(url))return request(url,options);
  const key=String(url);
  let pending=recent.get(key);
  if(!pending){
   pending=request(url,options);
   recent.set(key,pending);
   const drop=()=>{if(recent.get(key)===pending)recent.delete(key);};
   setTimeout(drop,ttl).unref();
   pending.then(r=>{if(!r.ok)drop();},drop);
  }
  const response=await pending;
  return response.clone();
 };
}
export const roomFetch=makeRoomFetcher((...args)=>fetch(...args));
