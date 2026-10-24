function pause(ms,signal){
 return new Promise((resolve,reject)=>{
  signal?.throwIfAborted();
  const done=()=>{signal?.removeEventListener('abort',abort);resolve();};
  const timer=setTimeout(done,ms);
  const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(signal.reason);};
  signal?.addEventListener('abort',abort,{once:true});
 });
}
// Initial connection failures must recover too, before an HLS player exists.
export async function connectLive(modelId,{signal,onStatus=()=>{},fetcher=fetch,wait=pause}={}){
 for(let attempt=1;attempt<=5;attempt++){
  signal?.throwIfAborted();onStatus(`正在连接直播（${attempt}/5）…`);
  let failure;
  try{
   const response=await fetcher('/api/live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model_id:modelId}),signal});
   const data=await response.json();
   if(response.ok)return data;
   failure=new Error(data.error||'直播连接失败，请重试');
   failure.retryable=data.retryable??(response.status>=500);
  }catch(e){if(signal?.aborted)throw signal.reason;failure=e;failure.retryable=true;}
  if(!failure.retryable||attempt===5)throw failure;
  onStatus(`${failure.message}，即将自动重试（${attempt}/5）…`);
  await wait(Math.min(attempt*1000,3000),signal);
 }
}
