import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {build} from 'esbuild';

const entry=`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import './src/style.css';
 import './src/ui-system.css';
 import TrafficUsage from './src/TrafficUsage.jsx';
 import {refreshVisible} from './src/visible-poll.js';
 createRoot(document.getElementById('root')).render(
  <div className="app"><main><button onClick={refreshVisible}>刷新当前页</button><h1>流量统计</h1><TrafficUsage/></main></div>
 );
`;
const {outputFiles}=await build({
 stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd()},bundle:true,write:false,outdir:'memory',
 define:{'process.env.NODE_ENV':'"production"'}
});
const amounts=(directRx,directTx,proxyRx,proxyTx)=>({directRx,directTx,proxyRx,proxyTx});
const reports={
 '2026-11':[{date:'2026-11-01',...amounts(2214000000,4500000,7124000000,77130000)},
  {date:'2026-11-03',breakdown:{chatLive:1000000},...amounts(900000000,50000000,40000000,10000000)}],
 '2026-10':[{date:'2026-10-07',...amounts(888880000000,888880000000,888880000000,888880000000)}],
 '2026-09':[{date:'2026-09-30',...amounts(1000,0,0,0)}]
};
const months=[
 {month:'2026-11',...amounts(3114000000,54500000,7164000000,87130000)},
 {month:'2026-10',...amounts(888880000000,888880000000,888880000000,888880000000)},
 {month:'2026-09',...amounts(1000,0,0,0)}
];
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1366,height:920},timezoneId:'America/New_York'});
 page.setDefaultTimeout(5000);
 await page.clock.install();
 const calls=[],errors=[];
 let release,hold=false,broken=false,empty=false,missingToday=false;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(route.request().isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
  if(url.pathname!=='/api/traffic')return route.abort();
  const month=url.searchParams.get('month')||'2026-11';
  calls.push(month);
  if(hold)await new Promise(resolve=>{release=resolve;});
  if(broken)return route.fulfill({status:503,json:{error:'暂时无法读取流量统计'}});
  return route.fulfill({json:{
   today:'2026-11-03',month,firstSeen:empty?null:'2026-09-29T17:30:00Z',asOf:empty?null:'2026-11-03T04:13:52Z',
   days:empty?[]:reports[month].filter(row=>!missingToday||row.date!=='2026-11-03'),months:empty?[]:months
  }});
 });
 await page.goto('http://127.0.0.1/');
 await page.addStyleTag({content:outputFiles.find(f=>f.path.endsWith('.css')).text});
 await page.addScriptTag({content:outputFiles.find(f=>f.path.endsWith('.js')).text});
 const button=name=>page.getByRole('button',{name,exact:true});
 const month=page.getByLabel('查看月份'),rows=page.locator('.traffic-table tbody tr');
 await page.getByText('1 GB',{exact:true}).first().waitFor();
 assert.equal(await rows.count(),2);
 await rows.first().locator('summary').click();
 await rows.first().getByText('实时聊天').waitFor();
 await rows.first().getByText('其他及升级前流量').waitFor();
 assert.match(await rows.first().innerText(),/2026-11-03/);
 const routeTotals=()=>rows.first().locator('.traffic-pair strong').allTextContents();
 assert.deepEqual(await routeTotals(),['950 MB','50 MB']);
 assert.deepEqual(await rows.first().locator('.traffic-directions .traffic-value').allTextContents(),['900 MB','50 MB','40 MB','10 MB']);
 assert.match(await page.locator('.traffic-usage footer').innerText(),/浏览器自行下载.*FFmpeg.*手填外链/);
 assert.match(await page.locator('.traffic-meta').innerText(),/2026-09-30 01:30:00/);
 assert.equal(await page.locator('.traffic-summary strong').first().innerText(),'1 GB');
 await page.clock.fastForward(61000);
 await page.waitForTimeout(100);
 assert.equal(calls.length,2);
 const hide=value=>page.evaluate(hidden=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
  document.dispatchEvent(new Event('visibilitychange'));
 },value);
 await hide(true);
 await page.clock.fastForward(125000);
 await page.waitForTimeout(100);
 assert.equal(calls.length,2);
 await hide(false);
 await page.waitForTimeout(100);
 assert.equal(calls.length,3);
 const checkFit=async()=>assert.deepEqual(await page.evaluate(()=>
  [...document.querySelectorAll('.traffic-usage, .traffic-usage .panel, .traffic-usage td')]
   .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className)),[]);
 await checkFit();
 await button('按月').click();
 assert.equal(await rows.count(),3);
 assert.deepEqual(await routeTotals(),['3.17 GB','7.25 GB']);
 assert.deepEqual(await rows.first().locator('.traffic-directions .traffic-value').allTextContents(),['3.11 GB','54.5 MB','7.16 GB','87.13 MB']);
 await button('查看 2026-09 每日流量').click();
 await page.getByText('首日',{exact:true}).waitFor();
 assert.equal(await month.inputValue(),'2026-09');
 assert.equal(await page.locator('.traffic-summary strong').first().innerText(),'1 GB');
 const count=calls.length;
 await page.clock.fastForward(125000);
 await page.waitForTimeout(100);
 assert.equal(calls.length,count);
 await button('刷新当前页').click();
 await page.waitForTimeout(100);
 assert.equal(calls.length,count+1);
 assert.equal(calls.at(-1),'2026-09');
 hold=true;
 const pending=page.waitForRequest('**/api/traffic?month=2026-10');
 await month.selectOption('2026-10');
 await pending;
 await page.getByText('正在读取流量记录…').waitFor();
 assert.equal(await rows.count(),0);
 hold=false;
 await button('返回本月').click();
 await page.getByText('2026-11-03',{exact:true}).last().waitFor();
 release();
 await page.waitForTimeout(100);
 assert.equal(await month.inputValue(),'2026-11');
 assert.equal(await rows.count(),2);
 broken=true;
 await month.selectOption('2026-10');
 await page.getByRole('alert').waitFor();
 assert.equal(await rows.count(),0);
 broken=false;
 await button('重试').click();
 await page.getByText('2026-10-07',{exact:true}).waitFor();
 for(const width of [1100,800,390,320]){
  await page.setViewportSize({width,height:850});
  await checkFit();
  assert.deepEqual(await routeTotals(),['1.78 TB','1.78 TB']);
  assert.ok(await rows.first().locator('.traffic-pair').evaluateAll(cells=>cells.every(cell=>{
   const amount=cell.querySelector('strong'),details=cell.querySelector('.traffic-directions');
   return details.getBoundingClientRect().top>=amount.getBoundingClientRect().bottom
    &&parseFloat(getComputedStyle(amount).fontSize)>parseFloat(getComputedStyle(details).fontSize);
  })));
 }
 await button('返回本月').click();
 await page.waitForTimeout(100);
 missingToday=true;
 await button('刷新当前页').click();
 await page.getByText('暂无记录',{exact:true}).waitFor();
 assert.equal(await rows.count(),1);
 assert.equal(await page.locator('.traffic-summary').first().locator('.traffic-value').count(),0);
 empty=true;
 await button('刷新当前页').click();
 await page.getByText('暂无流量记录',{exact:true}).waitFor();
 assert.doesNotMatch(await page.locator('.traffic-usage').innerText(),/\b0 B\b/);
 assert.deepEqual(errors,[]);
 console.log('PASS traffic overview, decimal units, Beijing dates, history, refresh, stale requests, retry, empty state and responsive layout');
}finally{await browser.close();}
