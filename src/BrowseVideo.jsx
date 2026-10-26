import React,{useEffect,useRef} from 'react';
import {MediaVideo} from './MediaDialog';
export default function BrowseVideo({onPrevious,onNext,hasPrevious,hasNext,disabled=false,...props}){
 const ref=useRef(null),navigation=useRef(null);
 navigation.current={onPrevious,onNext,hasPrevious,hasNext,disabled};
 useEffect(()=>{
  const node=ref.current;if(!node)return;let total=0,last=0,locked=false,touch=null;
  const allowed=(target,y)=>{const video=node.querySelector('video'),rect=video?.getBoundingClientRect();return !!rect&&!document.fullscreenElement&&!navigation.current.disabled&&target===video&&y<rect.bottom-64&&y>rect.top+16;};
  const move=direction=>{const n=navigation.current;if(n.disabled)return;if(direction>0&&n.hasNext)n.onNext();else if(direction<0&&n.hasPrevious)n.onPrevious();};
  const wheel=e=>{if(e.ctrlKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)||!allowed(e.target,e.clientY))return;e.preventDefault();const now=Date.now();if(now-last>240){locked=false;total=0;}last=now;if(locked)return;const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?300:1);if(Math.sign(dy)!==Math.sign(total))total=0;total+=dy;if(Math.abs(total)>=100){locked=true;move(Math.sign(total));}};
  const start=e=>{const t=e.touches[0];touch=e.touches.length===1&&allowed(e.target,t.clientY)?{x:t.clientX,y:t.clientY}:null;};
  const drag=e=>{if(!touch)return;const t=e.touches[0];if(e.touches.length!==1){touch=null;return;}if(Math.abs(t.clientY-touch.y)>16&&Math.abs(t.clientY-touch.y)>Math.abs(t.clientX-touch.x))e.preventDefault();};
  const end=e=>{if(!touch)return;const t=e.changedTouches[0],dy=touch.y-t.clientY,dx=touch.x-t.clientX;touch=null;if(Math.abs(dy)>64&&Math.abs(dy)>Math.abs(dx)*1.5)move(Math.sign(dy));};
  const cancel=()=>{touch=null;};
  node.addEventListener('wheel',wheel,{passive:false});node.addEventListener('touchstart',start,{passive:true});node.addEventListener('touchmove',drag,{passive:false});node.addEventListener('touchend',end);node.addEventListener('touchcancel',cancel);
  return()=>{node.removeEventListener('wheel',wheel);node.removeEventListener('touchstart',start);node.removeEventListener('touchmove',drag);node.removeEventListener('touchend',end);node.removeEventListener('touchcancel',cancel);};
 },[]);
 return <div className="browse-video"><div ref={ref}><MediaVideo key={props.src} {...props}/></div></div>;
}
