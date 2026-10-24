export function observeGoal(previous,goal,now,nearPercent=1){
 const old=previous||{cycle:0};
 if(!goal||!Number.isFinite(goal.target)||goal.target<=0||!Number.isFinite(goal.spent)||goal.spent<0)return {state:{...old,at:now,available:false},signals:[]};
 const key=JSON.stringify([goal.id??null,goal.description,goal.target]);
 const reset=old.key!==key||goal.spent<old.spent&&goal.spent<goal.target*(1-nearPercent/100);
 const state=reset?{key,cycle:(old.cycle||0)+1,near:false,completed:false}: {...old};
 const continuous=!reset&&old.available!==false&&now-old.at<=30000;
 const remaining=Math.max(0,(goal.target-goal.spent)/goal.target*100),signals=[];
 const base={cycle:state.cycle,goalKey:key,description:goal.description,target:goal.target,spent:goal.spent,at:now};
 // A jump straight over the near threshold is one completion event, not two alerts.
 if(goal.spent>=goal.target){
  if(!state.completed&&continuous&&old.spent<goal.target){state.completionAt=now;signals.push({...base,kind:'goalComplete',text:`目标已完成：${goal.description||'当前目标'}（${old.spent} → ${goal.spent} / ${goal.target} TK）`});}
  state.completed=true;
 }else if(remaining<=nearPercent&&!state.near){state.near=true;signals.push({...base,kind:'goalNear',text:`目标仅剩 ${Number(remaining.toFixed(2))}%：${goal.description||'当前目标'}`});}
 return {state:{...state,at:now,available:true,spent:goal.spent,goal,remaining},signals};
}

export function mergeHighlightWindow(current,reasons,now,{recordedThrough=0,bufferStart=0,prebufferSeconds=0,menuDurationSeconds=180,goalDurationSeconds=900}={}){
 const duration=Math.max(...reasons.map(r=>r.kind==='menuTip'?menuDurationSeconds*1000:r.kind==='goalComplete'?goalDurationSeconds*1000:180000),reasons.length?0:180000);
 const h=current?{...current,reasons:[...current.reasons],pendingGoals:{...current.pendingGoals}}:{start:Math.max(now-prebufferSeconds*1000,recordedThrough,bufferStart),end:now,normalTail:now,reasons:[],pendingGoals:{},goalTail:0};
 const merged=new Map(h.reasons.map(r=>[r.kind+(r.cycle??''),r]));
 const completed=new Set([...h.reasons,...reasons].filter(r=>r.kind==='goalComplete').map(r=>r.cycle));
 for(const r of reasons){merged.set(r.kind+(r.cycle??''),r);
  if(r.kind==='goalNear'&&!completed.has(r.cycle))h.pendingGoals[r.cycle]={key:r.goalKey,at:r.at};
  if(r.kind==='goalComplete'){delete h.pendingGoals[r.cycle];h.goalTail=Math.max(h.goalTail||0,Math.max(r.at,now)+goalDurationSeconds*1000);}
 }
 h.reasons=[...merged.values()];
 if(!reasons.length||reasons.some(r=>!r.kind.startsWith('goal')))h.normalTail=Math.max(h.normalTail||0,reasons.some(r=>['menuTip','plainTip'].includes(r.kind))?now+duration:Math.min(now+duration,h.start+900000));
 h.end=Math.max(h.normalTail||h.start,h.goalTail||0);
 return h;
}
