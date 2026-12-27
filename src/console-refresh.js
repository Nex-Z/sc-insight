export function consolePath(page,selected,libraryId){
 const params=new URLSearchParams({charts:'0',view:page});
 const id=page==='library'?libraryId:['detail','live'].includes(page)?selected:null;
 if(id)params.set('id',id);
 return '/state?'+params;
}

export function refreshDelay(page,state){
 if(!state)return 30000;
 // Progress is the only reason to poll quickly. A manually started recording
 // can still run while background collection is paused.
 if(['dashboard','detail','recordings'].includes(page)&&state.recordings?.some(
  r=>['排队中','连接中','录制中','归档中'].includes(r.status)))return 10000;
 if(state.throttle?.enabled)return 0;
 if(['models','monitor','detail','live','dashboard'].includes(page))return 30000;
 if(page==='recordings')return 60000;
 return 0;
}
