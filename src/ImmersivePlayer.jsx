import React,{Children,cloneElement,isValidElement,useEffect,useRef,useState} from 'react';
import ClipPanel from './ClipPanel';
import {Scissors,ChevronLeft,ChevronRight,Heart,Maximize,CheckCheck,Trash2,Download,SlidersHorizontal} from 'lucide-react';
import {Modal} from './MediaDialog';
import BrowseVideo from './BrowseVideo';
import './immersive-player.css';
export default function ImmersivePlayer({children,clipItem,onClipSaved,className='',...props}){
 const [trim,setTrim]=useState(false),[saving,setSaving]=useState(false);
 const [ratio,setRatio]=useState(16/9),[fullscreenError,setFullscreenError]=useState(''),stage=useRef(null);
 const nodes=Children.toArray(children),video=nodes.find(n=>isValidElement(n)&&n.type===BrowseVideo),controls=nodes.find(n=>isValidElement(n)&&n.props.className==='library-player-controls');
 const information=nodes.filter(n=>isValidElement(n)&&n.props.className==='library-player-details'),feedback=nodes.filter(n=>n!==video&&n!==controls&&!information.includes(n));
 const actions=Children.toArray(controls?.props.children),navigation=actions.slice(0,3),secondary=actions.slice(3);
 const favorite=secondary.find(n=>n.props?.['aria-pressed']!=null),others=secondary.filter(n=>n!==favorite);
 const text=n=>typeof n.props.children==='string'?n.props.children:'';
 const watched=others.find(n=>/已看|未看/.test(text(n))),remove=others.find(n=>n.props.className==='danger-action'),download=others.find(n=>n.type==='a'&&n.props.download!=null),editor=others.filter(n=>n!==watched&&n!==remove&&n!==download);
 useEffect(()=>setFullscreenError(''),[video?.props.src]);
 async function fullscreen(){try{const v=stage.current?.querySelector('video');if(v?.requestFullscreen)await v.requestFullscreen();else if(v?.webkitEnterFullscreen)v.webkitEnterFullscreen();else throw Error();}catch{setFullscreenError('无法进入全屏，请使用视频进度条上的全屏按钮。');}}
 const iconAction=(node,Icon,label)=>node&&cloneElement(node,{title:text(node)||label,'aria-label':text(node)||label,children:<><Icon size={18}/><span>{label}</span></>});
 return <Modal {...props} busy={saving||props.busy} titleHint={information.map(n=>Children.toArray(n.props.children).join('')).join(' · ')} style={{'--player-ratio':ratio}} className={`${className} immersive-player ${trim?'trimming':''} player-${ratio<1?'portrait':'landscape'}`}>
  <div className="immersive-layout"><div ref={stage} className="immersive-stage">{video?cloneElement(video,{disabled:trim||video.props.disabled,showFullscreenButton:false,onLoadedMetadata:e=>{const v=e.currentTarget;setRatio(v.videoWidth&&v.videoHeight?v.videoWidth/v.videoHeight:16/9);video.props.onLoadedMetadata?.(e);}}):<p className="empty">暂无可播放视频</p>}</div>
   {trim?<ClipPanel player={video.props.videoRef} item={clipItem} busy={saving} setBusy={setSaving} onSaved={onClipSaved} onClose={()=>setTrim(false)}/>:<div className="player-bottom-bar" aria-label="视频操作"><div className="library-player-controls"><div className="player-navigation">{navigation.map((n,i)=>n.type==='button'?iconAction(n,i===0?ChevronLeft:ChevronRight,i===0?'上一条':'下一条'):n)}{clipItem&&video&&<button disabled={video.props.disabled} aria-label="裁剪" title="裁剪" onClick={()=>setTrim(true)}><Scissors size={18}/><span>裁剪</span></button>}{favorite&&cloneElement(favorite,{'aria-label':favorite.props['aria-pressed']?'已收藏':'收藏',title:favorite.props['aria-pressed']?'取消收藏':'收藏',className:'player-favorite',children:<><Heart size={18} fill={favorite.props['aria-pressed']?'currentColor':'none'}/><span>{favorite.props['aria-pressed']?'已收藏':'收藏'}</span></>})}{editor.map(n=>iconAction(n,SlidersHorizontal,'整理'))}</div>
    <div className="player-quick-actions" aria-label="常用视频操作">{iconAction(watched,CheckCheck,text(watched||{props:{children:''}}).startsWith('已看')?'已看':'标记已看')}{iconAction(remove,Trash2,'删除')}{iconAction(download,Download,'下载')}{video&&<button type="button" title="全屏播放" aria-label="全屏播放" onClick={fullscreen}><Maximize size={18}/><span>全屏</span></button>}</div>
   </div></div>}
   {(feedback.length>0||fullscreenError)&&<div className="player-feedback">{feedback}{fullscreenError&&<p role="alert">{fullscreenError}</p>}</div>}
  </div>
 </Modal>;
}
