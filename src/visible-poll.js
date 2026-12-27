const refreshEvent='sc:refresh';
export function refreshVisible(){document.dispatchEvent(new Event(refreshEvent));}

// One request per visible panel. Schedule from completion so a slow network
// never queues a second poll. A delay of zero waits for the next foreground event.
export function startVisiblePoll(callback,delayMs){
 let stopped=false,running=false,timer;
 async function poll(event){
  clearTimeout(timer);
  if(stopped||document.hidden||running)return;
  running=true;
  try{await callback(event?.type===refreshEvent);}
  finally{
   running=false;
   if(!stopped&&!document.hidden){
    const delay=typeof delayMs==='function'?delayMs():delayMs;
    if(delay>0)timer=setTimeout(poll,delay);
   }
  }
 }
 document.addEventListener('visibilitychange',poll);
 document.addEventListener(refreshEvent,poll);
 void poll();
 return ()=>{
  stopped=true;
  clearTimeout(timer);
  document.removeEventListener('visibilitychange',poll);
  document.removeEventListener(refreshEvent,poll);
 };
}
