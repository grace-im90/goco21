'use strict';
// The outer page owns fullscreen. Each same-origin player reports its first usable
// frame, so a lost network connection cannot replace a working screen with an error.
window.SlideshowHost = (() => {
  const stage = 'slideshow-stage.html';
  const minute = 60000;
  let current, pending, request = false, revision, checking = false;
  let lastCheck = -Infinity, retryAt = 0;
  const now = () => Date.now();
  const online = () => navigator.onLine !== false;
  const due = item => item.minutes > 0 && now() - item.started >= item.minutes * minute;

  function mount(previous) {
    const frame=document.createElement('iframe');
    const item={frame,started:now(),ready:false,minutes:360,connectedAt:now(),configSeen:false};
    frame.title='매장 슬라이드쇼';
    frame.allow='autoplay; fullscreen';
    frame.src=stage+'?refresh='+item.started;
    if (previous) {
      pending=item;
      frame.className='pending';
      frame.setAttribute('aria-hidden','true');
      frame.inert=true;
    } else current=item;
    document.body.append(frame);
  }
  function refresh() {
    request=true;
    if (!online() || pending || now()<retryAt) return;
    request=false;
    mount(current);
  }
  function ready(item) {
    if (item.ready || (item!==current && item!==pending)) return;
    item.ready=true;
    document.getElementById('loading').hidden=true;
    if (item!==pending) return;
    const old=current;
    current=item;
    pending=null;
    item.started=now();
    item.frame.className='';
    item.frame.removeAttribute('aria-hidden');
    item.frame.inert=false;
    old.frame.remove();
    retryAt=0;
  }
  function connect(frame, snapshot) {
    const item=frame===current.frame?current:frame===pending?.frame?pending:null;
    if (!item) return;
    item.snapshot=snapshot;
    return {
      resume:item===pending?current.snapshot?.():null,
      ready:()=>ready(item),
      connected(value) {
        if (value) item.connectedAt=0;
        else if (!item.connectedAt) item.connectedAt=now();
      },
      settings(s) {
        const interval=Number(s.refreshMinutes);
        item.minutes=[0,30,60,180,360,720].includes(interval)?interval:360;
        const changed=item.configSeen && s.refreshId && s.refreshId!==item.id;
        item.configSeen=true;
        item.id=s.refreshId;
        if (changed && item===current && !pending) refresh();
      }
    };
  }
  async function checkVersion() {
    if (checking || !online()) return;
    checking=true;
    lastCheck=now();
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      // Pages supplies an ETag and/or Last-Modified. Only fetch headers, never media.
      const r=await fetch(stage+'?check='+lastCheck,{method:'HEAD',cache:'no-store',signal:controller.signal});
      if (!r.ok || r.redirected || !r.headers.get('content-type')?.includes('text/html')) return;
      const mark=r.headers.get('last-modified') || r.headers.get('etag')?.replace(/^W\//,'');
      if (!mark) return;
      const changed=revision && mark!==revision;
      revision=mark;
      if (changed && !pending) refresh();
    } catch { /* Retain the last frame and try at the next check. */ }
    finally { checking=false;clearTimeout(timeout); }
  }
  function tick() {
    const t=now();
    if (pending && t-pending.started>=45000) {
      pending.frame.remove();
      pending=null;
      request=true;
      retryAt=t+minute;
    }
    if (!online()) return;
    if (t-lastCheck>=minute) checkVersion();
    const stalled=!current.ready && t-current.started>=45000;
    const disconnected=current.connectedAt && t-current.connectedAt>=90000;
    if (!pending && (request || stalled || disconnected || due(current))) refresh();
  }
  async function fullscreen() {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      const root=document.documentElement;
      await (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
    }
  }
  addEventListener('keydown',e=>{if (!e.repeat && /^(f|F)$/.test(e.key)) fullscreen().catch(()=>{});});
  addEventListener('online',()=>{lastCheck=-Infinity;retryAt=0;tick();});
  addEventListener('pageshow',tick);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
  mount();
  checkVersion();
  setInterval(tick,15000);
  return {connect,fullscreen};
})();
