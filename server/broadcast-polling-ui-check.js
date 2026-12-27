import {chromium} from 'playwright';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
const entry=`
import React from 'react';
import {createRoot} from 'react-dom/client';
import ModelDashboard from './src/ModelDashboard.jsx';
import LiveSessionStats from './src/LiveSessionStats.jsx';
import LiveRecentStats from './src/LiveRecentStats.jsx';
const model={id:3,name:'Fixture',source_id:'3',fresh:true,online:true,favorite:true};
const root=createRoot(document.getElementById('root'));
const blank=()=>null;
window.demo=screen=>root.render(screen==='detail'?<ModelDashboard model={model} history={[]} days={7} Chart={blank} recordings={[]}/>:<><LiveSessionStats model={{...model,online:screen==='live'}}/><LiveRecentStats model={model}/></>);
window.demo('detail');
`;
const {outputFiles}=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'jsx'},define:{'process.env.NODE_ENV':'"production"'},bundle:true,write:false,loader:{'.css':'empty'}});
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage();
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log('error',e.message)});
 await page.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<div id="root"></div>'}):r.abort());
 await page.clock.install();
 await page.goto('http://127.0.0.1/#detail/3/profile');
 await page.evaluate(()=>{
  window.calls=[];
  window.hide=hidden=>{
   Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
   Object.defineProperty(document,'visibilityState',{value:hidden?'hidden':'visible',configurable:true});
   document.dispatchEvent(new Event('visibilitychange'));
  };
  window.fetch=async path=>{
   const url=new URL(path,location.href),route=url.pathname.split('/').at(-1);
   window.calls.push(route==='broadcasts'?url.searchParams.get('view')||'all':route);
   const data={
    'public-profile':{languages:[],menu:{items:[]},reviews:{items:[]},albums:{items:[]},unavailable:[]},
    activity:{daily:[{day:'2026-01-05',seconds:0,starts:0,samples:1}],hours:[{hour:0,weekday:0,seconds:0,starts:0}]},
    comparison:{current:{},previous:{},messageRates:[0,0],tokenRates:[0,0]},
    broadcasts:{sessions:[{id:1,first_seen:new Date(),last_seen:new Date(),observed_seconds:30}],daily:[{day:'2026-01-05',observed_seconds:30}],quality:{peak_viewers:95}},
    engagement:{coverage:[],daily:[],states:[],counts:[],totals:{}}
   };
   return Response.json(data[route]||{});
  };
 });
 await page.addScriptTag({content:outputFiles[0].text});
 const calls=async label=>{
  await page.waitForTimeout(80);
  const list=await page.evaluate(()=>window.calls.splice(0));
  console.log(label,list);return list;
 };
 await page.locator('.public-profile-summary').waitFor({timeout:4000});
 assert.deepEqual(await calls('profile'),['public-profile']);
 await page.locator('#model-tab-stats').click();
 await page.locator('.md-table tbody tr').first().waitFor({timeout:4000});
 assert.deepEqual((await calls('stats')).sort(),['activity','comparison','engagement','stats']);
 await page.clock.fastForward(10000);
 assert.deepEqual(await calls('stats+10s'),[]);
 await page.clock.fastForward(51000);
 assert.ok((await calls('stats+61s')).includes('stats'));
 await page.locator('#model-tab-profile').click();
 await page.clock.fastForward(66000);
 assert.deepEqual(await calls('profile+66s'),[]);
 await page.evaluate(()=>demo('live'));
 await page.locator('.live-session-metrics').waitFor({timeout:4000});
 assert.deepEqual((await calls('live')).sort(),['activity','current','recent']);
 await page.clock.fastForward(10000);
 assert.deepEqual(await calls('live+10s'),[]);
 await page.clock.fastForward(5500);
 assert.deepEqual(await calls('live+15s'),['current']);
 await page.evaluate(()=>hide(true));
 await page.clock.fastForward(65000);
 assert.deepEqual(await calls('background'),[]);
 await page.evaluate(()=>hide(false));
 assert.deepEqual((await calls('resume')).filter(x=>['current','recent'].includes(x)).sort(),['current','recent']);
 await page.evaluate(()=>demo('offline'));
 await page.waitForTimeout(80);await page.clock.fastForward(16000);
 assert.ok(!(await calls('offline')).includes('current'));
 assert.deepEqual(errors,[]);
}finally{await browser.close()}
