import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useUser } from '@/lib/AuthContext';
import axiosInstance from '@/lib/axiosinstance';
import playerUtils from '@/lib/playerUtils';
import { Maximize, Pause, Play, Volume2, VolumeX, PictureInPicture, Captions, RotateCcw, RotateCw } from 'lucide-react';

interface VideoPlayerProps { video:{_id:string;videotitle:string;mediaUrl:string;captions?:Array<{src:string;label:string;language:string}>}; nextVideoId?:string; }
const fmt=(n:number)=>`${Math.floor((n||0)/60)}:${String(Math.floor((n||0)%60)).padStart(2,'0')}`;
export default function VideoPlayer({video,nextVideoId}:VideoPlayerProps){
 const router=useRouter();
 const ref=useRef<HTMLVideoElement>(null);const previewVideo=useRef<HTMLVideoElement>(null);const previewCanvas=useRef<HTMLCanvasElement>(null);const previewTimer=useRef<ReturnType<typeof setTimeout>|null>(null);const previewRequest=useRef(0);const previewSeekListener=useRef<(()=>void)|null>(null);const controlsTimer=useRef<ReturnType<typeof setTimeout>|null>(null);const wrap=useRef<HTMLDivElement>(null);const {user}=useUser();
 const [playing,setPlaying]=useState(false),[muted,setMuted]=useState(false),[volume,setVolume]=useState(1),[current,setCurrent]=useState(0),[duration,setDuration]=useState(0),[speed,setSpeed]=useState(1),[theater,setTheater]=useState(false),[captions,setCaptions]=useState(false),[selectedCaption,setSelectedCaption]=useState(-1),[loading,setLoading]=useState(true),[show,setShow]=useState(true),[countdown,setCountdown]=useState<number|null>(null),[mediaError,setMediaError]=useState(''),[progressError,setProgressError]=useState('');
 const baseUrl=process.env.NEXT_PUBLIC_BACKEND_URL||process.env.BACKEND_URL||'http://localhost:5050';
 const src=video?.mediaUrl?new URL(video.mediaUrl,baseUrl).toString():'';
 const [mediaSrc,setMediaSrc]=useState(src);
 const [captionTracks,setCaptionTracks]=useState(video?.captions||[]);
 const refreshAttempts=useRef(0);
 const refreshingMedia=useRef(false);
 const resumeAfterRefresh=useRef<{time:number;playing:boolean}|null>(null);
 useEffect(()=>{setMediaSrc(src);setCaptionTracks(video?.captions||[]);setSelectedCaption(-1);setCaptions(false);refreshAttempts.current=0;},[src,video?._id,video?.captions]);
 const [preview,setPreview]=useState(''),[previewTime,setPreviewTime]=useState<number|null>(null),[previewPosition,setPreviewPosition]=useState(0);
 useEffect(()=>{let active=true;(async()=>{if(!user?._id)return;try{const r=await axiosInstance.get(`/api/features/progress/${video._id}`,{params:{userId:user._id}});if(active&&r.data?.seconds&&ref.current)ref.current.currentTime=r.data.seconds;}catch(error){if(active){console.error('Could not load playback progress:',error);setProgressError('Watch progress could not be loaded.');}}})();return()=>{active=false};},[video._id,user?._id]);
 const save=useCallback(async()=>{const v=ref.current;if(v&&user?._id){try{await axiosInstance.post('/api/features/progress',{userId:user._id,videoId:video._id,seconds:v.currentTime,duration:v.duration||0});setProgressError('');}catch(error){console.error('Could not save playback progress:',error);setProgressError('Watch progress could not be saved.');}}},[user?._id,video._id]);
 useEffect(()=>{const v=ref.current;if(!v)return;const time=()=>{setCurrent(v.currentTime);setDuration(v.duration||0);};const waiting=()=>setLoading(true);const canPlay=()=>setLoading(false);const ended=()=>{setPlaying(false);void save();if(nextVideoId)setCountdown(5);};v.addEventListener('timeupdate',time);v.addEventListener('loadedmetadata',time);v.addEventListener('waiting',waiting);v.addEventListener('canplay',canPlay);v.addEventListener('ended',ended);const interval=setInterval(()=>void save(),10000);return()=>{v.removeEventListener('timeupdate',time);v.removeEventListener('loadedmetadata',time);v.removeEventListener('waiting',waiting);v.removeEventListener('canplay',canPlay);v.removeEventListener('ended',ended);clearInterval(interval);void save();};},[save,nextVideoId]);
 useEffect(()=>{if(countdown===null)return;if(countdown<=0&&nextVideoId){router.push(`/watch/${nextVideoId}`);return;}const timer=setTimeout(()=>setCountdown(value=>value===null?null:value-1),1000);return()=>clearTimeout(timer)},[countdown,nextVideoId,router]);
 const revealControls=()=>{setShow(true);if(controlsTimer.current)clearTimeout(controlsTimer.current);controlsTimer.current=setTimeout(()=>setShow(false),3000)};
 useEffect(()=>{revealControls();return()=>{if(controlsTimer.current)clearTimeout(controlsTimer.current)}},[]);
 useEffect(()=>()=>{previewRequest.current+=1;if(previewTimer.current)clearTimeout(previewTimer.current);if(previewVideo.current&&previewSeekListener.current)previewVideo.current.removeEventListener('seeked',previewSeekListener.current);},[]);
 useEffect(()=>{const handler=(e:KeyboardEvent)=>{if(['INPUT','TEXTAREA','SELECT'].includes((e.target as HTMLElement)?.tagName))return;const v=ref.current;if(!v)return;if(e.code==='Space'){e.preventDefault();v.paused?v.play():v.pause();}if(e.key==='ArrowLeft')v.currentTime=Math.max(0,v.currentTime-(e.shiftKey?30:10));if(e.key==='ArrowRight')v.currentTime=Math.min(v.duration,v.currentTime+(e.shiftKey?30:10));if(e.key==='ArrowUp')v.volume=Math.min(1,v.volume+.05);if(e.key==='ArrowDown')v.volume=Math.max(0,v.volume-.05);if(e.key.toLowerCase()==='m'){v.muted=!v.muted;setMuted(v.muted);}if(e.key.toLowerCase()==='f')document.fullscreenElement?document.exitFullscreen():wrap.current?.requestFullscreen();if(e.key.toLowerCase()==='t')setTheater(x=>!x);if(e.key.toLowerCase()==='p'&&document.pictureInPictureEnabled)v.requestPictureInPicture().catch(()=>{});if(e.key.toLowerCase()==='c'){const tracks=Array.from(v.textTracks),showing=tracks.findIndex(track=>track.mode==='showing'),next=showing<0?0:-1;tracks.forEach((track,index)=>{track.mode=index===next?'showing':'disabled'});setSelectedCaption(next);setCaptions(next>=0);}if(e.key==='+'||e.key==='='){const rates=[.5,1,1.25,1.5,2];const next=rates[Math.min(rates.length-1,rates.indexOf(v.playbackRate)+1)];v.playbackRate=next;setSpeed(next);}if(e.key==='-'){const rates=[.5,1,1.25,1.5,2];const next=rates[Math.max(0,rates.indexOf(v.playbackRate)-1)];v.playbackRate=next;setSpeed(next);}if(e.key.toLowerCase()==='n'&&nextVideoId)router.push(`/watch/${nextVideoId}`);};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);},[]);
 const toggle=()=>{const v=ref.current;if(!v)return;if(v.paused)v.play();else v.pause();};
 const refreshMedia=async()=>{
  if(refreshingMedia.current||refreshAttempts.current>=1)return;
  const player=ref.current;if(!player)return;
  refreshingMedia.current=true;refreshAttempts.current+=1;resumeAfterRefresh.current={time:player.currentTime,playing:!player.paused};setLoading(true);
  try{
   const response=await axiosInstance.get(`/video/${video._id}/access`);
   setMediaSrc(new URL(response.data.mediaUrl,baseUrl).toString());
   setCaptionTracks(response.data.captions||[]);
  }catch(error){console.error("Unable to refresh video access:",error);setMediaError("Unable to refresh video access. Reload the page or sign in again.");setLoading(false);}
  finally{refreshingMedia.current=false;}
 };
 const selectCaption=(index:number)=>{const tracks=ref.current?.textTracks;if(!tracks)return;Array.from(tracks).forEach((track,i)=>{track.mode=i===index?'showing':'disabled'});setSelectedCaption(index);setCaptions(index>=0);};
 const updatePreview=(event:React.PointerEvent<HTMLInputElement>)=>{
  const target=previewVideo.current,rect=event.currentTarget.getBoundingClientRect();
  if(!target)return;
  const time=playerUtils.getPreviewTargetTime(event.clientX,rect.left,rect.width,target.duration);
  if(time===null)return;
  const requestId=++previewRequest.current;
  if(previewSeekListener.current){target.removeEventListener('seeked',previewSeekListener.current);previewSeekListener.current=null;}
  setPreviewTime(time);setPreviewPosition((time/target.duration)*100);
  if(previewTimer.current)clearTimeout(previewTimer.current);
  previewTimer.current=setTimeout(()=>{
   const canvas=previewCanvas.current,context=canvas?.getContext('2d');
   if(!canvas||!context)return;
   const capture=()=>{previewSeekListener.current=null;if(requestId!==previewRequest.current)return;try{canvas.width=160;canvas.height=90;context.drawImage(target,0,0,canvas.width,canvas.height);setPreview(canvas.toDataURL('image/jpeg',.65));}catch{setPreview('');}};
   if(Math.abs(target.currentTime-time)<0.2)capture();
   else{previewSeekListener.current=capture;target.addEventListener('seeked',capture,{once:true});target.currentTime=time;}
  },100);
 };
 return <div ref={wrap} onMouseMove={revealControls} onTouchStart={revealControls} className={`relative bg-black rounded-lg overflow-hidden group ${theater?'w-full':''}`}>
  <video ref={previewVideo} src={mediaSrc||undefined} crossOrigin="anonymous" muted preload="metadata" className="hidden" aria-hidden="true"/>
  <canvas ref={previewCanvas} className="hidden" aria-hidden="true"/>
  <video ref={ref} src={mediaSrc||undefined} crossOrigin="anonymous" className="w-full aspect-video" onPlay={e=>{setPlaying(true);document.querySelectorAll('video').forEach(other=>{if(other!==e.currentTarget)other.pause()})}} onPause={()=>setPlaying(false)} onError={()=>{if(refreshAttempts.current>=1)setMediaError('Video playback failed. Check your connection or sign in again.');else void refreshMedia();}} onLoadedMetadata={e=>{setMediaError('');if(resumeAfterRefresh.current){e.currentTarget.currentTime=resumeAfterRefresh.current.time;if(resumeAfterRefresh.current.playing)void e.currentTarget.play().catch(()=>{});resumeAfterRefresh.current=null;refreshAttempts.current=0;}}} onClick={toggle} onVolumeChange={e=>{setVolume(e.currentTarget.volume);setMuted(e.currentTarget.muted)}} playsInline preload="metadata">
   {captionTracks.map(track=><track key={track.src} kind="captions" src={track.src} srcLang={track.language} label={track.label}/>)}
  </video>
  {loading&&<div className="absolute inset-0 flex items-center justify-center pointer-events-none"><div className="w-9 h-9 border-4 border-white/30 border-t-white rounded-full animate-spin"/></div>}
  {mediaError&&<div role="alert" className="absolute top-3 left-3 right-3 rounded bg-black/85 p-3 text-sm text-white">{mediaError}</div>}
  {progressError&&<div role="status" className="absolute top-3 left-3 right-3 rounded bg-black/75 p-2 text-xs text-white">{progressError}</div>}
  {countdown!==null&&<div className="absolute top-3 right-3 bg-black/85 text-white rounded-lg p-3 text-sm z-10">Next video in {countdown}s <button className="ml-3 underline" onClick={()=>setCountdown(null)}>Cancel</button></div>}
  <div className={`absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/90 to-transparent p-3 transition-opacity ${show?'opacity-100':'opacity-0 group-hover:opacity-100'}`}>
   {preview&&previewTime!==null&&<div className="absolute bottom-20 -translate-x-1/2 pointer-events-none" style={{left:`${previewPosition}%`}}><img src={preview} alt="" className="w-40 aspect-video object-cover rounded border border-white/40"/><span className="block text-center text-xs text-white">{fmt(previewTime)}</span></div>}
   <input aria-label="Video timeline" type="range" min={0} max={duration||0} step="0.1" value={Math.min(current,duration||0)} onPointerMove={updatePreview} onPointerLeave={()=>{previewRequest.current+=1;if(previewTimer.current)clearTimeout(previewTimer.current);if(previewVideo.current&&previewSeekListener.current)previewVideo.current.removeEventListener('seeked',previewSeekListener.current);previewSeekListener.current=null;setPreview('');setPreviewTime(null);}} onChange={e=>{if(ref.current)ref.current.currentTime=Number(e.target.value)}} className="w-full accent-red-600 h-1" />
   <div className="flex flex-wrap items-center gap-2 text-white text-xs sm:text-sm">
    <button aria-label="Play or pause" onClick={toggle}>{playing?<Pause size={20}/>:<Play size={20}/>}</button><button aria-label="Back 10 seconds" onClick={()=>{if(ref.current)ref.current.currentTime=Math.max(0,current-10)}}><RotateCcw size={18}/></button><button aria-label="Forward 10 seconds" onClick={()=>{if(ref.current)ref.current.currentTime=Math.min(duration,current+10)}}><RotateCw size={18}/></button>
    <span>{fmt(current)} / {fmt(duration)} <span className="text-white/60">(-{fmt(Math.max(0,duration-current))})</span></span><span className="flex-1"/>
    <button aria-label="Mute" onClick={()=>{if(ref.current)ref.current.muted=!ref.current.muted;setMuted(x=>!x)}}>{muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</button><input aria-label="Volume" type="range" min="0" max="1" step="0.05" value={muted?0:volume} onChange={e=>{if(ref.current){ref.current.volume=Number(e.target.value);ref.current.muted=false;}setVolume(Number(e.target.value));setMuted(false)}} className="w-16 accent-white"/>
    <select aria-label="Playback speed" value={speed} onChange={e=>{const n=Number(e.target.value);setSpeed(n);if(ref.current)ref.current.playbackRate=n}} className="bg-black/70 rounded p-1">{[.5,1,1.25,1.5,2].map(x=><option key={x} value={x}>{x}×</option>)}</select>
    {captionTracks.length>0&&<select aria-label="Subtitle track" value={selectedCaption} onChange={event=>selectCaption(Number(event.target.value))} className="bg-black/70 rounded p-1"><option value={-1}>Captions off</option>{captionTracks.map((track,index)=><option key={track.src} value={index}>{track.label}</option>)}</select>}
    {captionTracks.length>0&&<button title="Captions" aria-label="Toggle captions" onClick={()=>selectCaption(captions?-1:(selectedCaption>=0?selectedCaption:0))}><Captions size={18}/></button>}
    <button title="Picture in Picture" onClick={()=>{const v=ref.current;if(v&&document.pictureInPictureEnabled)v.requestPictureInPicture().catch(()=>{})}}><PictureInPicture size={18}/></button><button title="Fullscreen" onClick={()=>document.fullscreenElement?document.exitFullscreen():wrap.current?.requestFullscreen()}><Maximize size={18}/></button>
   </div>
  </div>
 </div>;
}
