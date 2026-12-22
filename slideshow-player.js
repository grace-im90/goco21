// The display only reads the published order. An empty explicit playlist never falls back to all files.
const SlideshowPlayer = (() => {
  const get = id => document.getElementById(id);
  const layers = ['a','b'].map(key => ({
    frame:get('slide-'+key), image:get('img-'+key), video:get('vid-'+key), bg:get('bg-'+key+'-layer')
  }));
  let front=layers[0], back=layers[1], current=null, list=[], index=0;
  let generation=0, nextTimer, loadTimer, swapTimer, stallTimer, loading=false, signature;
  let settings={interval:5,transitionSpeed:800,transition:'fade'}, running=true;
  const empty=get('no-image');
  function message(text) {
    empty.classList.toggle('show',!!text);
    if (text) empty.querySelector('p').textContent=text;
    get('stage').classList.toggle('without-media',!!text);
  }
  function clearTimers() {
    clearTimeout(nextTimer);clearTimeout(loadTimer);clearTimeout(swapTimer);clearTimeout(stallTimer);
  }
  function clear(layer) {
    const {frame,image,video,bg}=layer;
    image.onload=image.onerror=video.onloadeddata=video.oncanplay=video.onended=null;
    video.onerror=video.onplaying=video.onwaiting=video.onstalled=video.onloadedmetadata=null;
    video.pause();
    if(video.hasAttribute('src')) {video.removeAttribute('src');video.load();}
    image.removeAttribute('src');
    image.style.display=video.style.display='none';
    frame.style.transition=bg.style.transition='none';
    frame.style.transform='';frame.style.opacity=bg.style.opacity='0';frame.style.zIndex='1';
    bg.style.backgroundImage='none';
  }
  function reset() {
    ++generation;clearTimers();clear(front);clear(back);current=null;index=0;loading=false;
  }
  function schedule() {
    clearTimeout(nextTimer);
    if (!running || loading || !list.length) return;
    if (!current) {load(index);return;}
    if (current.isVideo) {
      const token=generation;
      if (front.video.ended)front.video.currentTime=0;
      front.video.loop=list.length===1;
      front.video.play().catch(()=>{
        if (generation===token && running) skip(index,token);
      });
    } else if (list.length>1) {
      nextTimer=setTimeout(()=>load(index+1),settings.interval*1000);
    }
  }
  // Leave the last good frame visible, and back off if every file is unavailable.
  function skip(at,token,failed=0) {
    if (generation!==token)return;
    ++generation;clearTimers();clear(back);loading=false;
    if(current && current.isVideo)front.video.pause();
    const exhausted=failed+1>=list.length;
    if(!current)message(exhausted?'파일을 불러오지 못했습니다. 다시 연결하고 있습니다.':'다음 파일을 불러오는 중입니다.');
    index=(at+1)%list.length;
    if(running)nextTimer=setTimeout(()=>load(index,exhausted?0:failed+1),exhausted?12000:400);
  }
  function load(at,failed=0,resumeTime=0) {
    if(!list.length)return;
    const token=++generation;
    clearTimers();clear(back);loading=true;
    const targetIndex=at%list.length, file=list[targetIndex], url=SlideList.safeURL(file);
    const layer=back, old=front;
    const bad=()=>skip(targetIndex,token,failed);
    if(!url){bad();return;}
    let started=false;
    function show() {
      if(started||generation!==token)return;
      started=true;clearTimeout(loadTimer);
      const speed=current && running ? settings.transitionSpeed:0;
      const slide=settings.transition==='slide';
      const finish=()=>{
        if(generation!==token)return;
        front=layer;back=old;clear(old);
        layer.frame.style.transition=layer.bg.style.transition='none';
        layer.frame.style.transform='';layer.frame.style.opacity='1';layer.frame.style.zIndex='2';
        layer.bg.style.opacity=file.isVideo?'0':'1';
        current=file;index=targetIndex;loading=false;
        if (file.isVideo) {
          const v=layer.video;
          v.onended=()=>{ if (running && generation===token)load(index+1); };
          v.onwaiting=v.onstalled=()=>{
            clearTimeout(stallTimer);
            if(running && v.readyState<3)stallTimer=setTimeout(()=>{if(running && v.readyState<3)bad();},15000);
          };
          v.onplaying=()=>clearTimeout(stallTimer);
        }
        schedule();
        window.dispatchEvent(new Event('slide-ready'));
      };
      message('');
      if(!file.isVideo)layer.bg.style.backgroundImage='url('+JSON.stringify(url)+')';
      if(!speed){finish();return;}
      layer.frame.style.zIndex='3';
      layer.frame.style.opacity=slide?'1':'0';
      layer.frame.style.transform=slide?'translateX(100%)':'';
      // Flush once before starting the animation. A new playlist can cancel it synchronously.
      void layer.frame.offsetWidth;
      layer.bg.style.transition=old.bg.style.transition='opacity '+speed+'ms ease';
      layer.bg.style.opacity=file.isVideo?'0':'1';old.bg.style.opacity='0';
      if(slide) {
        layer.frame.style.transition=old.frame.style.transition='transform '+speed+'ms ease';
        layer.frame.style.transform='translateX(0)';old.frame.style.transform='translateX(-100%)';
      }else{
        layer.frame.style.transition=old.frame.style.transition='opacity '+speed+'ms ease';
        layer.frame.style.opacity='1';old.frame.style.opacity='0';
      }
      swapTimer=setTimeout(finish,speed+35);
    }
    loadTimer=setTimeout(bad,18000);
    if(file.isVideo) {
      const video=layer.video;
      video.loop=false;video.muted=true;video.playsInline=true;video.preload='auto';
      if (resumeTime>0) video.onloadedmetadata=()=>{
        if (generation!==token || !(video.duration>resumeTime)) return;
        try {video.currentTime=resumeTime;} catch { /* Unseekable source */ }
      };
      video.onloadeddata=video.oncanplay=show;video.onerror=bad;
      video.style.display='block';video.src=url;video.load();
    }else{
      // A fresh element isolates late events from superseded image requests.
      const img=new Image();img.className='slide-img';img.alt='';img.id=layer.image.id;
      layer.image.replaceWith(img);layer.image=img;
      img.onload=show;img.onerror=bad;img.style.display='block';img.src=url;
    }
  }
  function snapshot() {
    return current ? {signature,index,time:current.isVideo?front.video.currentTime:0} : null;
  }
  function update(state,resume) {
    const next=SlideList.active(state);
    const id=JSON.stringify([state.playlist?.run || 'legacy',next.map(f=>[f.id,f.url,!!f.isVideo])]);
    const before=running, oldInterval=settings.interval, opts=state.settings||{};
    settings={
      interval:Math.min(60,Math.max(1,Number(opts.interval)||5)),
      transitionSpeed:Math.min(3000,Math.max(100,Number(opts.transitionSpeed)||800)),
      transition:opts.transition==='slide'?'slide':'fade'
    };
    running=state.isPlaying!==false;
    get('stage').classList.toggle('paused',!running);
    if (signature!==id) {
      signature=id;reset();list=next;
      if (!list.length){
        message('재생할 파일을 기다리고 있습니다.');
        window.dispatchEvent(new Event('slide-ready'));
        return;
      }
      const restore=resume?.signature===id && list[resume.index];
      message('');load(restore?resume.index:0,0,restore?resume.time:0);
    } else if (!running && before) {
      clearTimeout(nextTimer);clearTimeout(stallTimer);front.video.pause();
    } else if (running && (!before || (oldInterval!==settings.interval && !current?.isVideo)))schedule();
  }
  return {update,snapshot};
})();
