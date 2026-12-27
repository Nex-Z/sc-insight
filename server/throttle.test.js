import test from 'node:test';
import assert from 'node:assert/strict';
import {pool,lockPool} from './db.js';
import {loadThrottle,saveThrottle} from './throttle.js';
import {startGoalMonitor,syncGoalMonitor,stopGoalMonitor} from './goal-monitor.js';
import {startHighlights,syncHighlights,stopHighlights} from './highlights.js';

test('persisted throttle blocks goal and highlight workers at startup and on subsequent ticks',async t=>{
 let goals=0,highlights=0,requests=0;
 t.mock.method(lockPool,'connect',async()=>({query:async()=>({rows:[{locked:true}]}),release(){}}));
 t.mock.method(pool,'query',async sql=>{
  if(sql.includes("key='throttle'"))return {rows:[{value:{enabled:true}}]};
  if(sql.includes('AS highlight_enabled')){
   goals++;
   return {rows:[{id:90,source_id:'90',name:'demo',online:true}]};
  }
  if(sql.includes('AS enabled_since'))highlights++;
  return {rows:[]};
 });
 t.mock.method(globalThis,'fetch',async()=>{requests++;return new Response('',{status:503});});
 const tick=()=>Promise.all([syncGoalMonitor(),syncHighlights()]);
 await loadThrottle();
 try{
  await startGoalMonitor();await startHighlights();await tick();await tick();
  assert.deepEqual([goals,highlights,requests],[0,0,0]);
  await saveThrottle(false);await tick();
  assert.deepEqual([goals,highlights,requests],[1,1,1]);
  await saveThrottle(true);await tick();
  assert.deepEqual([goals,highlights,requests],[1,1,1]);
 }finally{
  await stopGoalMonitor();await stopHighlights();
 }
});
