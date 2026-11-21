import express from 'express';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {highlightDefaults} from './highlight-detection.js';
const app=express();app.use(express.static('dist'));app.use('/fixture',express.static('artifacts'));
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});let failSave=false;let enabled=false,config={...highlightDefaults},deleted=false,deleteCalls=0;
 const item={id:'1',triggered_at:new Date().toISOString(),started_at:new Date(Date.now()-120000).toISOString(),reasons:[{kind:'viewers',text:'人数 180 → 310'},{kind:'tips',text:'30 秒内 800 TK'}],status:'已完成',duration_seconds:150,bytes:1000};
 const model={id:1,name:'HighlightTest',source_id:'1',fresh:true,online:true,favorite:true,room_status:'public'};
 await page.route('**/api/**',async route=>{const url=new URL(route.request().url()),p=url.pathname;let data={};
  if(p==='/api/state')data={models:[model],recordings:[],rules:[],events:[],history:[],heatmap:[]};
  else if(['/api/highlights/1/file','/api/highlights/2/file'].includes(p))return route.continue({url:`http://127.0.0.1:${server.address().port}/fixture/highlight-fixture.mp4`});
  else if(p==='/api/content/highlight/1'&&route.request().method()==='DELETE'){deleteCalls++;assert.equal(route.request().postDataJSON().confirm,true);deleted=true;data={ok:true};}
  else if(p==='/api/content/highlight/1'&&route.request().method()==='PATCH'){Object.assign(item,route.request().postDataJSON());data=item;}
  else if(p.endsWith('/highlights')){if(route.request().method()==='PUT'){if(failSave)return route.fulfill({status:500,json:{error:'测试保存失败'}});const body=route.request().postDataJSON();enabled=body.enabled;config=body.config;data={ok:true,enabled,config};}else data={enabled,config,state:{status:'监测中 · 已缓存'},items:url.search?[]:enabled&&!deleted?[item,{...item,id:'2',favorite:false}]:[],nextBefore:null};}
  else if(p.endsWith('/broadcasts'))data={sessions:[],daily:[],quality:{},changes:[]};
  else if(p.endsWith('/engagement'))data={coverage:[],totals:{},daily:[],counts:[],states:[]};
  else if(p.endsWith('/public-profile'))data={menu:{enabled:true,items:[{activity:'点歌',price:300},{activity:'问候',price:50}]},reviews:{items:[]},albums:{items:[]},languages:[],unavailable:[]};
  else if(p.endsWith('/activity'))data={daily:[{day:'2026-09-13',seconds:0,samples:0,starts:0,partial:0}],hours:Array.from({length:168},(_,i)=>({weekday:Math.floor(i/24),hour:i%24,seconds:0,starts:0,samples:0}))};
  else if(p.endsWith('/comparison'))data={current:{},previous:{},messageRates:[null,null],tokenRates:[null,null]};
  else if(p.endsWith('/history'))data=[];
  await route.fulfill({json:data});
 });
 await page.goto(`http://127.0.0.1:${server.address().port}/#detail/1`);await page.getByRole('tab',{name:'高光时刻',exact:true}).click();await page.getByText('尚无高光片段。',{exact:true}).waitFor();
 await page.getByRole('button',{name:'列表视图',exact:true}).click();await page.getByRole('checkbox',{name:'高光录制',exact:true}).click();await page.locator('.highlight-play').first().waitFor();assert.equal(enabled,true);
 await page.getByRole('button',{name:'收藏高光',exact:true}).first().click();await page.getByRole('button',{name:'取消收藏高光'}).waitFor();assert.equal(item.favorite,true);assert.equal(await page.getByRole('button',{name:'删除高光',exact:true}).first().isDisabled(),true);
 await page.waitForTimeout(5200);assert.equal(await page.getByRole('button',{name:'取消收藏高光'}).count(),1);
 await page.screenshot({path:'artifacts/highlights-clips-desktop.png',fullPage:true});
 await page.locator('.highlight-play').first().click();await page.waitForFunction(()=>document.querySelector('dialog video')?.readyState>=2);await page.evaluate(()=>{const v=document.querySelector('dialog video');v.muted=true;return v.play();});await page.waitForFunction(()=>document.querySelector('dialog video').currentTime>0.2);
 await page.getByRole('button',{name:'下一条',exact:true}).click();await page.waitForFunction(()=>document.querySelector('dialog video')?.src.includes('/2/file'));assert.equal(await page.getByRole('button',{name:'下一条',exact:true}).isDisabled(),true);await page.getByRole('button',{name:'上一条',exact:true}).click();
 const video=await page.locator('dialog video').boundingBox(),next=await page.getByRole('button',{name:'下一条',exact:true}).boundingBox();assert.ok(next.x>=video.x+video.width||next.y>=video.y+video.height);
 await page.getByRole('button',{name:'全屏播放'}).click();await page.waitForFunction(()=>!!document.fullscreenElement);await page.evaluate(()=>document.exitFullscreen());await page.getByRole('button',{name:'关闭播放'}).click();
 await page.getByRole('button',{name:'录制设置',exact:true}).click();
 await page.getByRole('checkbox',{name:'人数变多',exact:true}).uncheck();assert.equal(config.viewerRecord,true);
 await page.getByRole('checkbox',{name:'普通小费',exact:true}).check();await page.getByLabel('普通小费单笔至少（TK）').fill('200');await page.getByRole('checkbox',{name:'菜单打赏',exact:true}).check();
 await page.getByRole('button',{name:'查看主播菜单',exact:true}).nth(1).click();await page.getByRole('button',{name:'300 TK',exact:true}).click();assert.equal(await page.getByLabel('菜单打赏单笔至少（TK）').inputValue(),'300');
 await page.getByLabel('菜单触发后录制（分钟）').fill('4');await page.getByLabel('目标完成后录制（分钟）').fill('12');await page.getByRole('button',{name:'高级设置',exact:true}).click();await page.getByLabel('提前缓存秒数（0–300）').fill('60');await page.getByLabel('人数增幅（%）').fill('45');
 await page.waitForTimeout(5200);assert.equal(await page.getByLabel('普通小费单笔至少（TK）').inputValue(),'200');assert.equal(config.plainTipMinimum,500);
 failSave=true;await page.getByRole('button',{name:'保存全部规则'}).click();await page.getByText('测试保存失败',{exact:true}).waitFor();assert.equal(await page.getByLabel('普通小费单笔至少（TK）').inputValue(),'200');await page.waitForTimeout(5200);await page.getByText('测试保存失败',{exact:true}).waitFor();failSave=false;
 await page.getByRole('button',{name:'保存全部规则'}).click();await page.waitForFunction(()=>document.querySelector('.highlight-save-bar button.primary')?.disabled);assert.equal(config.viewerRecord,false);assert.equal(config.plainTipMinimum,200);assert.equal(config.menuTipMinimum,300);assert.equal(config.menuDurationSeconds,240);assert.equal(config.goalDurationSeconds,720);assert.equal(config.viewerRatio,.45);assert.equal(config.prebufferSeconds,60);
 await page.getByLabel('普通小费单笔至少（TK）').fill('999');await page.getByRole('button',{name:'撤销修改'}).click();assert.equal(await page.getByLabel('普通小费单笔至少（TK）').inputValue(),'200');
 await page.screenshot({path:'artifacts/highlights-settings-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:'artifacts/highlights-settings-mobile.png',fullPage:true});
 await page.getByRole('button',{name:'高光片段',exact:true}).click();await page.screenshot({path:'artifacts/highlights-clips-mobile.png',fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.getByRole('button',{name:'取消收藏高光'}).click();await page.getByRole('button',{name:'删除高光',exact:true}).first().click();await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal(deleteCalls,0);await page.getByRole('button',{name:'删除高光',exact:true}).first().click();await page.getByRole('button',{name:'确认永久删除'}).click();await page.getByText('高光已删除',{exact:true}).waitFor();assert.equal(deleteCalls,1);
 assert.deepEqual(errors,[]);console.log('PASS favorite persistence/protection, real playback/seek controls/fullscreen, unified save, polling preserves draft, failed save retry, undo, deletion confirmation, desktop/mobile layout');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
