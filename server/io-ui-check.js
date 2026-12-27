import assert from 'node:assert/strict';
import express from 'express';
import {chromium} from '@playwright/test';

const app=express();app.use(express.static('dist'));
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage();await page.clock.install();
 let states=0,charts=0,held,release;const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const views=[],throttleChanges=[];let storage=0,saves=0;
 const state={models:[],rules:[],recordings:[],events:[],collector:null,unread:0,throttle:{enabled:false},polling:{trackedSeconds:5,generalSeconds:600,tracked:{running:false}},worker:{ready:true},scope:'test'};
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url());let body={};
  if(url.pathname==='/api/state'){states++;views.push(url.searchParams.get('view'));assert.equal(url.searchParams.get('charts'),'0');if(held)await new Promise(resolve=>{release=resolve;});body=state;}
  else if(url.pathname==='/api/dashboard'){charts++;body={history:[{time:new Date().toISOString(),value:30}],heatmap:[{day:1,hour:0,value:30}]};}
  else if(url.pathname==='/api/storage'){storage++;body={directory:'/fixture'};}
  else if(url.pathname==='/api/throttle'&&route.request().method()==='PUT'){
   const change=route.request().postDataJSON();
   throttleChanges.push(change);state.throttle={enabled:change.enabled};body=state.throttle;
  }
  else if(url.pathname==='/api/proxy')body=route.request().method()==='PUT'?route.request().postDataJSON():{enabled:false,url:''};
  else if(url.pathname==='/api/video-route')body={mode:'direct-fallback',proxyEnabled:false};
  else if(url.pathname==='/api/highlights/capacity')body={active:0,waiting:0,concurrency:2};
  else if(url.pathname==='/api/polling'&&route.request().method()==='PUT'){
   saves++;Object.assign(state.polling,route.request().postDataJSON());body=state.polling;
  }
  else body={items:[],total:0,unread:0};
  await route.fulfill({json:body});
 });
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.getByText('采样在线主播',{exact:true}).waitFor({timeout:10000}).catch(e=>{console.log(errors);throw e;});await page.waitForFunction(()=>document.querySelector('.chart-caption'));
 const banner=page.locator('.global-throttle-banner');
 const refresh=page.locator('.topbar').getByRole('button',{name:'刷新当前页',exact:true});
 async function checkNormalMode(){
  assert.equal(await banner.count(),0);
  assert.equal(await page.getByText('正常模式',{exact:true}).count(),0);
  assert.ok(await refresh.isVisible());
 }
 await checkNormalMode();
 assert.equal(charts,1);
 await page.clock.fastForward(15000);await page.waitForTimeout(100);
 assert.equal(states,1,'a 5 second collector interval must not reload the whole console');
 assert.deepEqual(views,['dashboard']);
 held=true;await page.clock.fastForward(30000);await page.waitForTimeout(50);const before=states;
 await page.clock.fastForward(60000);await page.waitForTimeout(50);assert.equal(states,before,'state requests must not overlap');
 held=false;release();await page.waitForTimeout(50);
 await page.evaluate(()=>{window.__hidden=true;Object.defineProperty(document,'hidden',{configurable:true,get:()=>window.__hidden});document.dispatchEvent(new Event('visibilitychange'));});
 const hiddenStates=states;await page.clock.fastForward(180000);await page.waitForTimeout(50);assert.equal(states,hiddenStates);assert.equal(charts,1);
 await page.evaluate(()=>{window.__hidden=false;document.dispatchEvent(new Event('visibilitychange'));});await page.waitForTimeout(100);assert.equal(charts,2);
 state.throttle.enabled=true;
 await page.evaluate(()=>{location.hash='#models';});
 await page.getByText('全局节流中',{exact:true}).waitFor();
 const paused=states;
 await page.clock.fastForward(180000);await page.waitForTimeout(100);assert.equal(charts,2,'other pages must not load charts');
 assert.equal(states,paused,'throttled directory should remain idle');
 assert.equal(views.at(-1),'models');
 await page.getByRole('button',{name:'刷新当前页'}).click();await page.waitForTimeout(100);
 assert.equal(states,paused+1);
 assert.equal(storage,0,'only settings should read storage');
 await page.evaluate(()=>{location.hash='#settings';});
 const interval=page.getByLabel('关注 / 监控主播（秒）');
 await page.getByRole('radio',{name:'优先直连，失败走代理'}).waitFor();
 assert.equal(await page.locator('input[name=video-route]:checked').inputValue(),'direct-fallback');
 await page.getByLabel('启用 HTTP / HTTPS 代理').check();
 await page.getByLabel('代理地址').fill('http://localhost:4567');
 await page.getByRole('button',{name:'保存代理'}).click();
 await page.getByText('网络代理已启用，直连失败时可切换到代理。').waitFor();
 await interval.fill('17');
 await page.getByRole('button',{name:'刷新当前页'}).click();await page.waitForTimeout(100);
 assert.equal(await interval.inputValue(),'17','manual refresh must preserve unsaved edits');
 assert.equal(storage,2);
 await page.getByRole('button',{name:'保存采集频率'}).click();
 await page.getByText('已保存，调度自动生效').waitFor();
 assert.equal(saves,1);assert.equal(state.polling.trackedSeconds,17);
 const saved=states;await page.clock.fastForward(180000);await page.waitForTimeout(100);
 assert.equal(states,saved,'saving settings must not start a new refresh loop');
 state.recordings=[{id:1,status:'录制中',name:'fixture'}];
 await page.evaluate(()=>{location.hash='#recordings';});
 await page.locator('.recording-task').waitFor();
 const active=states;await page.clock.fastForward(11000);await page.waitForTimeout(100);
 assert.equal(states,active+1,'active recording progress should keep updating while throttled');
 state.recordings=[];await page.clock.fastForward(11000);await page.waitForTimeout(100);
 await page.clock.fastForward(90000);await page.waitForTimeout(100);
 assert.equal(states,active+2,'polling stops after the last recording');
 await page.evaluate(()=>{location.hash='#dashboard';});
 await page.getByText('采样在线主播',{exact:true}).waitFor();await page.waitForTimeout(100);
 const baseline=charts;
 await page.getByRole('button',{name:'刷新当前页'}).click();await page.waitForTimeout(100);
 assert.equal(charts,baseline+1,'manual refresh includes dashboard charts');
 await banner.getByText('全局节流中',{exact:true}).waitFor();
 await banner.getByRole('button',{name:'关闭节流',exact:true}).click();
 await banner.waitFor({state:'detached'});
 await checkNormalMode();
 const refreshed=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/state');
 await refresh.click();
 await refreshed;
 await page.evaluate(()=>{location.hash='#settings';});
 const enable=page.getByRole('button',{name:'开启节流模式',exact:true});
 await enable.waitFor();
 await checkNormalMode();
 await enable.click();
 await banner.getByText('全局节流中',{exact:true}).waitFor();
 await banner.getByRole('button',{name:'关闭节流',exact:true}).waitFor();
 assert.deepEqual(throttleChanges,[{enabled:false},{enabled:true}]);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,states,charts,checks:['no overlap','hidden tab pauses','charts only on dashboard','manual refresh','settings draft and save','recording progress','throttle banner and topbar refresh']}));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
