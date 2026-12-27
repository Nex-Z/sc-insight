import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

// Bundle only this settings panel in memory. All requests are intercepted.
const entry=`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import './src/style.css';
 import './src/ui-system.css';
 import VideoRouteSettings from './src/VideoRouteSettings.jsx';
 const root=createRoot(document.getElementById('root'));
 window.renderPanel=()=>root.render(<VideoRouteSettings/>);
 window.renderPanel();
`;
const {outputFiles}=await build({
 stdin:{contents:entry,loader:'jsx',resolveDir:process.cwd()},
 bundle:true,write:false,outdir:'memory',define:{'process.env.NODE_ENV':'"production"'}
});
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage();
 page.setDefaultTimeout(5000);
 await page.clock.install();
 let reads=0,release;
 const puts=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const request=route.request();
  if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
  if(request.url()!=='http://127.0.0.1/api/video-route')return route.abort();
  if(request.method()==='GET'){
   reads++;
   if(reads===1)return route.fulfill({status:503,json:{error:'读取失败'}});
   return route.fulfill({json:{mode:'direct-fallback',proxyEnabled:false}});
  }
  puts.push([request.method(),request.postDataJSON()]);
  if(puts.length===1)return route.fulfill({status:400,json:{error:'保存失败，请重试'}});
  if(puts.length===2)await new Promise(resolve=>{release=resolve;});
  return route.fulfill({json:{mode:request.postDataJSON().mode,proxyEnabled:true}});
 });
 await page.goto('http://127.0.0.1/');
 await page.addStyleTag({content:outputFiles.find(f=>f.path.endsWith('.css')).text});
 await page.addScriptTag({content:outputFiles.find(f=>f.path.endsWith('.js')).text});
 const radio=name=>page.getByRole('radio',{name,exact:true});
 const save=page.getByRole('button',{name:'保存视频线路'});
 const change=enabled=>page.evaluate(enabled=>{
  document.dispatchEvent(new CustomEvent('sc:proxy-change',{detail:{enabled}}));
 },enabled);
 await page.getByText('读取失败',{exact:true}).waitFor();
 await page.getByRole('button',{name:'重新读取'}).click();
 await page.getByText(/未启用代理/).waitFor();
 assert.equal(await radio('优先直连，失败走代理').isChecked(),true);
 assert.equal(await save.isDisabled(),true);
 await radio('使用现有代理设置').check();
 await change(true);
 await page.getByText('视频将使用已启用的网络代理。').waitFor();
 await page.evaluate(()=>window.renderPanel());
 await page.clock.fastForward(360000);
 assert.equal(reads,2);
 assert.equal(await radio('使用现有代理设置').isChecked(),true);
 await save.click();
 await page.getByText('保存失败，请重试').waitFor();
 assert.equal(await radio('使用现有代理设置').isChecked(),true);
 await save.click();
 await page.getByText('保存中…').waitFor();
 await change(false);
 await page.getByText(/未启用代理/).waitFor();
 release();
 await page.getByText('视频线路已保存').waitFor();
 assert.equal(await page.getByText(/未启用代理/).isVisible(),true);
 assert.equal(await save.isDisabled(),true);
 await page.setViewportSize({width:320,height:640});
 await radio('仅直连，失败停止').check();
 await save.click();
 await page.getByText('视频线路已保存').waitFor();
 assert.deepEqual(puts,['proxy','proxy','direct-only'].map(mode=>['PUT',{mode}]));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(errors,[]);
 console.log('PASS video route settings, load retry, draft, save failure, proxy changes, no polling, mobile layout');
}finally{await browser.close();}
