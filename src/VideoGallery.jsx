import React,{useEffect,useRef,useState} from 'react';
import {Play,ImageOff,LayoutGrid,List,Heart,MoreHorizontal} from 'lucide-react';
import './video-gallery.css';
export const mediaPlayable=item=>['已完成','已中断'].includes(item.status)&&Number(item.bytes)>0;
export function useGalleryLayout(){const [layout,setLayout]=useState(()=>{try{return localStorage.getItem('media-layout')==='list'?'list':'grid';}catch{return 'grid';}});return [layout,value=>{setLayout(value);try{localStorage.setItem('media-layout',value);}catch{}}];}
export function GalleryLayout({value,onChange}){return <div className="gallery-layout" aria-label="展示方式"><button type="button" aria-label="宫格视图" aria-pressed={value==='grid'} onClick={()=>onChange('grid')}><LayoutGrid size={16}/></button><button type="button" aria-label="列表视图" aria-pressed={value==='list'} onClick={()=>onChange('list')}><List size={16}/></button></div>;}
export function VideoThumbnail({item,onPlay,className='',label='播放视频',title}){
 const ref=useRef(null),[visible,setVisible]=useState(false),[failed,setFailed]=useState(false),[loaded,setLoaded]=useState(false);
 const playable=mediaPlayable(item),src=`/api/content/${item.kind}/${item.id}/thumbnail?v=${item.bytes||0}`;
 useEffect(()=>{setFailed(false);setLoaded(false);},[src]);
 useEffect(()=>{const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'200px'});if(ref.current)observer.observe(ref.current);return()=>observer.disconnect();},[]);
 const seconds=Math.floor(Number(item.duration_seconds)||0),duration=seconds?`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`:item.duration||'';
 return <button type="button" ref={ref} className={`video-thumbnail ${className}`} aria-label={label} onClick={onPlay} disabled={!playable}>
  {playable&&visible&&!failed&&<img src={src} alt="" loading="lazy" decoding="async" onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)}/>}
  {(!playable||failed||!loaded)&&<span className="thumbnail-placeholder"><ImageOff size={24}/><span>{!playable?item.status:failed?'封面暂不可用':'正在读取封面'}</span></span>}
  {playable&&<span className="thumbnail-play"><Play size={22} fill="currentColor"/></span>}
  {title&&<strong className="thumbnail-title">{title}</strong>}<span className="thumbnail-kind">{item.kind==='highlight'?'高光':'录像'}</span>{duration&&<span className="thumbnail-duration">{duration}</span>}
 </button>;
}
export function VideoCard({item,onPlay,actions,children,className='',playLabel='播放视频'}){const title=item.title||item.reasons?.map(r=>r.text).join(' · ')||item.name||item.filename||'视频片段';return <article className={`video-card ${className}`}>
 <div className="video-card-cover"><VideoThumbnail item={item} onPlay={onPlay} label={playLabel} title={title}/>{children}</div>
 <div className="video-card-info"><span className="video-card-owner" title={item.name||''}>{item.name||'归档视频'}</span><div className="video-card-tags"><span>{item.status}</span><time>{item.triggered_at||item.started_at||item.created_at?new Date(item.triggered_at||item.started_at||item.created_at).toLocaleDateString('zh-CN'):''}</time></div></div>
 <div className="video-card-actions card-action-strip"><button type="button" className="card-play-action" aria-label="播放视频" disabled={!mediaPlayable(item)} onClick={onPlay}><Play size={18}/><span>播放</span></button>{actions}</div>
 </article>;}

export function CardFavorite({active,busy,onClick,label}){return <button type="button" className="card-favorite" aria-label={label||(active?'已收藏':'收藏')} aria-pressed={!!active} disabled={busy} onClick={onClick}><Heart size={18} fill={active?'currentColor':'none'}/><span>{active?'已收藏':'收藏'}</span></button>;}
export function CardMore({label='更多视频操作',children}){
 const ref=useRef(null);
 useEffect(()=>{const outside=e=>{if(ref.current?.open&&!ref.current.contains(e.target))ref.current.open=false;};const escape=e=>{if(e.key==='Escape'&&ref.current?.open){ref.current.open=false;ref.current.querySelector('summary').focus();e.stopPropagation();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};},[]);
 return <details ref={ref} className="video-card-more" name="video-card-actions"><summary aria-label={label} title={label}><MoreHorizontal size={18}/><span>更多</span></summary><div onClick={e=>{if(e.target.closest('button:not(:disabled),a'))ref.current.open=false;}}>{children}</div></details>;
}
