import express from 'express';
import {chromium,expect} from '@playwright/test';

const long='Example'.repeat(10);
const history=Array.from({length:28},(_,i)=>({
 id:String(28-i),name:i===2?long:`Sample-${28-i}`,
 time:new Date(Date.UTC(2026,11,27,16,1-i)).toISOString(),
 status:['成功','重名跳过'][i]||'失败',
 filename:`${long}-${i}.mp4`,reason:i===2?`源文件无效 ${long}`:i>2?'文件不存在':''
}));

async function check(browser,url,viewport){
 const page=await browser.newPage({viewport});
 page.setDefaultTimeout(5000);
 let query,mode='normal';
 await page.route('**/api/**',async route=>{
  const {pathname,searchParams}=new URL(route.request().url());
  let data={};
  if(pathname==='/api/state')data={models:[],recordings:[],rules:[],events:[],history:[],heatmap:[]};
  if(pathname==='/api/storage')data={directory:'/fixture'};
  if(pathname==='/api/content')data={items:[],nextOffset:null};
  if(pathname==='/api/favorite-export-history'){
   const status=searchParams.get('status')||'',before=searchParams.get('before');
   query={status,before};
   if(mode==='error')return route.fulfill({status:500,json:{error:'读取失败'}});
   const rows=mode==='empty'?[]:history.filter(row=>(!status||row.status===status)&&(!before||Number(row.id)<Number(before)));
   data={items:rows.slice(0,25),more:rows.length>25};
  }
  await route.fulfill({json:data});
 });
 await page.goto(url+'/#library');
 await page.getByRole('button',{name:'收藏导出记录',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'收藏导出记录'});
 const button=name=>dialog.getByRole('button',{name,exact:true});
 const rows=dialog.locator('article');
 async function verify(label,count,index,before=null){
  await expect(button(label)).toHaveAttribute('aria-pressed','true');
  await expect(rows).toHaveCount(count);
  await expect(rows.first()).toContainText(history[index].name);
  expect(query).toEqual({status:label==='全部'?'':label,before});
 }
 await verify('全部',25,0);
 await expect(dialog.getByRole('heading',{level:3})).toHaveText(['2026年12月28日','2026年12月27日']);
 await expect(rows.nth(1).locator('time')).toHaveText('00:00:00');
 const list=dialog.getByRole('region',{name:'导出记录'});
 await list.evaluate(el=>el.scrollTop=el.scrollHeight);
 expect(await list.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
 await expect(button('失败')).toBeInViewport();
 await expect(button('下一页')).toBeInViewport();
 await button('失败').click();
 await verify('失败',25,2);
 expect(await list.evaluate(el=>el.scrollTop)).toBe(0);
 await expect(rows.first()).toContainText('源文件无效');
 await rows.first().getByRole('button',{name:'展开文件名'}).click();
 await expect(rows.first().getByText(history[2].filename,{exact:true})).toHaveCSS('white-space','normal');
 const overflow=await dialog.evaluate(el=>[el,...el.querySelectorAll('*')]
  .filter(node=>node===el||node.matches('article')||['auto','scroll'].includes(getComputedStyle(node).overflowX))
  .filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.className));
 expect(overflow).toEqual([]);
 await rows.first().getByRole('button',{name:'收起文件名'}).click();
 await button('下一页').click();
 await verify('失败',1,27,'2');
 await button('上一页').click();
 await verify('失败',25,2);
 await button('下一页').click();
 await verify('失败',1,27,'2');
 for(const [label,count,index] of [['成功',1,0],['重名跳过',1,1],['全部',25,0]]){
  await button(label).click();
  await verify(label,count,index);
 }
 mode='empty';
 await button('成功').click();
 await expect(dialog.getByRole('status').filter({hasText:'暂无'})).toBeVisible();
 await expect(rows).toHaveCount(0);
 mode='error';
 await button('失败').click();
 await expect(dialog.getByRole('alert')).toContainText('无法读取收藏导出记录');
 mode='normal';
 await button('重试').click();
 await verify('失败',25,2);
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await page.close();
 console.log(`PASS ${viewport.width}x${viewport.height} 收藏导出记录筛选、翻页、布局及异常状态`);
}

const app=express();
app.use(express.static('dist'));
const server=app.listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});
 for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
  await check(browser,`http://127.0.0.1:${server.address().port}`,viewport);
 }
}finally{
 await browser?.close();
 await new Promise(resolve=>server.close(resolve));
}
