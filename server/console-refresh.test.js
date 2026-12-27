import test from 'node:test';
import assert from 'node:assert/strict';
import {consolePath,refreshDelay} from '../src/console-refresh.js';

test('a page requests only its own state and never includes dashboard charts',()=>{
 assert.equal(consolePath('dashboard',2,'8'),'/state?charts=0&view=dashboard');
 assert.equal(consolePath('detail',2,'8'),'/state?charts=0&view=detail&id=2');
 assert.equal(consolePath('library',2,'8'),'/state?charts=0&view=library&id=8');
 assert.equal(consolePath('library',2,null),'/state?charts=0&view=library');
});

test('the UI is independent of collection cadence and only tracks progress if needed',()=>{
 for(const trackedSeconds of [5,60,3600]){
  const normal={polling:{trackedSeconds},recordings:[]};
  const paused={...normal,throttle:{enabled:true}};
  for(const page of ['dashboard','models','detail','live','monitor']){
   assert.equal(refreshDelay(page,normal),30000);
   assert.equal(refreshDelay(page,paused),0);
  }
  for(const page of ['settings','discover','alerts','library'])assert.equal(refreshDelay(page,normal),0);
  assert.equal(refreshDelay('recordings',normal),60000);
  for(const page of ['dashboard','detail','recordings']){
   for(const status of ['排队中','连接中','录制中','归档中']){
    assert.equal(refreshDelay(page,{...paused,recordings:[{status}]}),10000);
   }
   assert.equal(refreshDelay(page,{...paused,recordings:[{status:'已完成'}]}),0);
  }
 }
});
