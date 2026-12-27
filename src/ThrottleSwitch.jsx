import React from 'react';
export default function ThrottleSwitch({enabled,busy,onToggle}){
 return <section className={`panel throttle-panel ${enabled?'throttle-on':''}`}>
  <div><h2>全局节流模式</h2><p>{enabled?'已开启：暂停高光、自动录制和后台采集':'已关闭：系统按正常频率采集'}</p></div>
  <button className={enabled?'danger':'primary'} disabled={busy} onClick={onToggle}>{busy?'切换中…':enabled?'关闭节流模式':'开启节流模式'}</button>
 </section>;
}
