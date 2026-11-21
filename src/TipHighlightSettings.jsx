import React from 'react';
import {Modal} from './MediaDialog';
import {usePublicInfo} from './PublicModelInfo';
export default function MenuReference({model,onClose,onPick}){
 const {data,error,retry}=usePublicInfo(model.id,'public-profile',300000);
 const unavailable=data?.unavailable?.includes('menu');
 return <Modal title={`${model.name} · 小费菜单参考`} onClose={onClose} className="highlight-menu-dialog"><p>按 TK 价格从低到高排列，点击价格可填入当前门槛；保存后生效。</p>{error||unavailable?<p role="alert">{error||'菜单暂不可用'} <button onClick={retry}>重试</button></p>:!data?<p>正在读取主播菜单…</p>:!data.menu?.enabled?<p>主播未开启公开菜单</p>:!data.menu.items?.length?<p>暂无公开菜单项目</p>:<div className="highlight-menu-items">{[...data.menu.items].sort((a,b)=>a.price-b.price).map((item,i)=><div key={i}><span>{item.activity}</span><button type="button" disabled={!Number.isInteger(item.price)||item.price<1||item.price>10000000} onClick={()=>onPick(item.price)}>{item.price} TK</button></div>)}</div>}<p className="highlight-explainer">价格仅供参考。菜单打赏以平台标记为准，不按金额匹配项目；数据可能有约 5 分钟缓存。</p></Modal>;
}
