'use strict';
const $ = id => document.getElementById(id);
const displayURL = new URL('slideshow-display.html', location.href).href;
let files = [], fileMap = new Map(), active = [], draft = [], presets = {};
let connected = false, ready = false, busy = false, uploading = false, isPlaying = false;
let removing = false, editModeOn = false, displayWin = null, previewId = null;
let mediaKey, presetKey, queueKey, overlayKey, settingsKey, toastTimer, ovTimer, setTimer;
const marked = new Set(), cards = new Map(), queueThumbs=new Map();
const icons = {
  screen:'M4 3h16q2 0 2 2v11q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM8 21h8M10 7l5.5 3.5L10 14Z',
  external:'M14 4h6v6m0-6-9 9M9 5H5q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-4',
  settings:'M4 6h6m6 0h4M4 18h2m6 0h8M4 12h9m5 0h2M10 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M6 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  plus:'M12 5v14M5 12h14', search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  trash:'M3 6h18M9 6V3h6v3M5 6l1.5 15h11L19 6M10 10v7m4-7v7',
  images:'M4 3h16q1 0 1 1v16q0 1-1 1H4q-1 0-1-1V4q0-1 1-1ZM3 17l6-6 4 4 3-3 5 5M14 8a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0',
  close:'m6 6 12 12M6 18 18 6',folder:'M3 5h7l2 2h9v12H3Z',
  save:'M6 3h12v18l-6-4-6 4Z',list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
  up:'m5 15 7-7 7 7',down:'m5 9 7 7 7-7',play:'M6 4l13 8-13 8Z',
  zoom:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',
  grab:'M8 5h.5M15.5 5h.5M8 12h.5m7 0h.5M8 19h.5m7 0h.5',
  refresh:'M20 11a8 8 0 0 0-14-4L4 9m0-5v5h5M4 13a8 8 0 0 0 14 4l2-2m0 5v-5h-5',
  compact:'M3 3h18v18H3ZM9 3v18M15 3v18M3 9h18M3 15h18',
  large:'M3 3h18v18H3ZM12 3v18M3 12h18',
  check:'M4 12l5 5L20 6'
};
function el(tag,cls,text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function icon(name) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',icons[name]); path.setAttribute('stroke','currentColor');
  path.setAttribute('stroke-width',name==='grab'?3:1.9);
  path.setAttribute('stroke-linejoin','round'); path.setAttribute('stroke-linecap','round');
  path.setAttribute('fill',name==='play'?'currentColor':'none');
  svg.append(path); return svg;
}
function button(cls,title,action,symbol) {
  const btn=el('button',cls);
  btn.setAttribute('aria-label',title); btn.title=title; btn.onclick=action;
  if (symbol) btn.append(icon(symbol));
  return btn;
}
document.querySelectorAll('[data-icon]').forEach(n=>n.append(icon(n.dataset.icon)));
document.querySelectorAll('[data-close]').forEach(n=>n.onclick=()=>n.closest('dialog').close());
const prefsKey='select.slides.compact';
function setDensity(compact) {
  $('grid').classList.toggle('compact',compact);
  $('density').setAttribute('aria-pressed',String(compact));
  $('density').replaceChildren(icon(compact?'large':'compact'));
}
let savedDensity=false;
try { savedDensity=localStorage.getItem(prefsKey)==='yes'; } catch {}
setDensity(savedDensity);
$('density').onclick=()=>{
  const compact=!$('grid').classList.contains('compact');
  setDensity(compact);
  try { localStorage.setItem(prefsKey,compact?'yes':'no'); } catch {}
};
document.querySelectorAll('#caption-tabs button').forEach(b=>b.onclick=()=>{
  for (const tab of $('caption-tabs').children) tab.setAttribute('aria-pressed',String(tab===b));
  document.querySelectorAll('.caption-block').forEach(sec=>sec.classList.toggle('chosen',sec.dataset.section===b.dataset.caption));
});
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent=message; $('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,3200);
}
function warn(message) {
  $('alert').textContent=message; $('alert').hidden=!message;
  if (message) toast(message);
}
function nameOf(item) { return item.name || (item.isVideo?'동영상':'이미지'); }
function randomKey() { return STATE_REF.push().key; } // push without a value only creates a local key
const canWrite=()=>ready && connected && !busy;
function fileTitle(file) { return nameOf(file).toLocaleLowerCase('ko').normalize(); }
function visibleFiles() {
  const term=$('search').value.trim().toLocaleLowerCase('ko').normalize();
  const selected=new Set(draft), live=new Set(active);
  return files.filter(f=>{
    if (term && !fileTitle(f).includes(term)) return false;
    switch ($('filter').value) {
      case 'selected': return selected.has(f.id);
      case 'live': return live.has(f.id);
      case 'image': return !f.isVideo;
      case 'video': return !!f.isVideo;
      default: return true;
    }
  });
}
function thumbnail(file) {
  const art=el('span','art');
  const fallback=()=>art.replaceChildren(icon(file.isVideo?'play':'images'));
  let src=SlideList.safeURL(file);
  if (!src) {fallback();return art;}
  const uri=new URL(src);
  if (uri.hostname==='res.cloudinary.com' && uri.pathname.includes('/upload/')) {
    const resize=file.isVideo?'so_0,w_400,c_limit,f_jpg,q_auto':'w_440,c_limit,f_auto,q_auto';
    uri.pathname=uri.pathname.replace('/upload/','/upload/'+resize+'/');
    if (file.isVideo) uri.pathname=uri.pathname.replace(/\.\w+$/,'.jpg');
    src=uri.href;
  } else if (file.isVideo) {fallback();return art;}
  const img=el('img'); img.alt=''; img.loading='lazy'; img.decoding='async'; img.draggable=false;
  img.onerror=()=>{
    if (!file.isVideo && img.src!==SlideList.safeURL(file)) img.src=SlideList.safeURL(file);
    else fallback();
  };
  img.src=src; art.append(img); return art;
}
function makeCard(file) {
  const root=el('article','card'), name=nameOf(file);
  const pick=button('pick',name,()=>toggleFile(file.id));
  const art=thumbnail(file);
  if (file.isVideo) art.append(el('span','kind','동영상'));
  const badge=el('span','check');badge.setAttribute('aria-hidden','true');
  const caption=el('span','caption');caption.append(el('span','label',name));
  pick.append(art,caption,badge);
  const zoom=button('zoom',name+' 미리보기',()=>openPreview(file.id),'zoom');
  root.append(pick,zoom);
  return {root,pick,badge,zoom};
}
function buildLibrary() {
  const fragment=document.createDocumentFragment();
  cards.clear();queueThumbs.clear();
  for (const file of files) {
    const c=makeCard(file);
    cards.set(file.id,c); fragment.append(c.root);
  }
  $('grid').replaceChildren(fragment);
  $('media-count').textContent=files.length;
}
function renderCards() {
  const numbers=new Map(draft.map((id,i)=>[id,i+1])), live=new Set(active);
  const visible=new Set(visibleFiles().map(f=>f.id));
  const filtered=$('filter').value!=='all'||!!$('search').value.trim();
  for (const [id,c] of cards) {
    const on=removing?marked.has(id):numbers.has(id);
    c.root.hidden=!visible.has(id);
    c.root.classList.toggle('picked',on);
    c.root.classList.toggle('in-program',live.has(id));
    c.pick.setAttribute('aria-pressed',String(on));
    c.pick.disabled=busy;
    c.zoom.hidden=removing;
    c.badge.textContent=on?(removing?'✓':numbers.get(id)):'';
    c.pick.title=(live.has(id)?'송출 목록에 포함 · ':'')+nameOf(fileMap.get(id));
  }
  $('empty').hidden=visible.size>0;
  if (ready && !visible.size) {
    $('empty-title').textContent=files.length?'일치하는 파일이 없어요':'아직 보관한 파일이 없어요';
    $('empty-hint').textContent=files.length?'검색어나 필터를 변경해 보세요.':'파일 추가를 눌러 이미지나 동영상을 올려 주세요.';
  }
  document.body.classList.toggle('danger-mode',removing);
  if (removing) $('guide').textContent='삭제할 파일을 고르세요. 재생에서만 빼려면 취소 후 선택을 해제하세요.';
  else $('guide').replaceChildren('선택한 순서대로 재생됩니다.',el('span','live-key','송출 목록에 포함'));
  $('all').textContent=filtered?'결과 선택':'전체 선택';
  $('all').disabled=busy||!visible.size;
  $('none').textContent=filtered?'결과 해제':'전체 해제';
  $('none').disabled=busy||!Array.from(visible).some(id=>removing?marked.has(id):numbers.has(id));
  $('manage').replaceChildren(icon(removing?'close':'trash'),removing?'취소':'파일 삭제');
  $('delete').hidden=!removing; $('delete').textContent=marked.size+'개 삭제';
}
function setDraft(ids) {
  draft=SlideList.idsOf(SlideList.resolve(ids,files));
  render();
}
function toggleFile(id) {
  if (busy || !fileMap.has(id)) return;
  if (removing) {
    if (marked.has(id)) marked.delete(id); else marked.add(id);
    render();return;
  }
  setDraft(draft.includes(id)?draft.filter(x=>x!==id):draft.concat(id));
}
function selectVisible(add) {
  const ids=visibleFiles().map(f=>f.id);
  const selection=new Set(removing?marked:draft);
  for (const id of ids) { if (add) selection.add(id); else selection.delete(id); }
  if (removing) {marked.clear();selection.forEach(id=>marked.add(id));render();}
  else setDraft(Array.from(selection));
}
function reorder(from,to,focus) {
  if (busy || removing || from===to || from<0 || to<0 || to>=draft.length || from>=draft.length) return;
  const ids=draft.slice();
  ids.splice(to,0,ids.splice(from,1)[0]); setDraft(ids);
  if (focus) {
    const row=$('queue').children[to];
    (row.querySelector('.'+focus+':not(:disabled)')||row.querySelector('.qlabel')).focus({preventScroll:true});
    row.scrollIntoView({block:'nearest'});
  }
}
function renderQueue() {
  $('mobile-count').textContent=$('q-count').textContent=draft.length;
  // On phones the closed sheet only needs the count, not a second set of thumbnails.
  if (innerWidth<=900 && !$('playlist').classList.contains('expanded')) return;
  const key=JSON.stringify([draft,busy,removing]);
  if (queueKey===key) return;
  queueKey=key;
  const fragment=document.createDocumentFragment(), lastScroll=$('queue').scrollTop;
  draft.forEach((id,i)=>{
    const file=fileMap.get(id), name=nameOf(file);
    const row=el('li','entry');
    const grip=el('span','grip');grip.append(icon('grab'),String(i+1));
    const text=button('qlabel',name+' 미리보기',()=>openPreview(id));
    text.append(el('span','label',name));
    const moves=el('div','qmoves');
    const up=button('icon up',name+' 위로',()=>reorder(i,i-1,'up'),'up');
    const down=button('icon down',name+' 아래로',()=>reorder(i,i+1,'down'),'down');
    const remove=button('icon',name+' 목록에서 빼기',()=>toggleFile(id),'close');
    up.disabled=busy||removing||!i;down.disabled=busy||removing||i===draft.length-1;
    text.disabled=remove.disabled=busy||removing;
    if(!queueThumbs.has(id))queueThumbs.set(id,thumbnail(file));
    moves.append(up,down,remove);row.append(grip,queueThumbs.get(id),text,moves);fragment.append(row);
  });
  $('queue').replaceChildren(fragment);$('queue').scrollTop=lastScroll;
  $('q-empty').hidden=!!draft.length;
}
function renderStatus() {
  const changed=!SlideList.equal(active,draft), on=active.length>0 && isPlaying;
  const live=$('status-text');
  live.dataset.status=!connected?'offline':on?'playing':'paused';
  live.textContent=!connected?'연결 대기':!ready?'불러오는 중':!active.length?'송출 대기':(on?'재생 중 · ':'일시정지 · ')+active.length+'개';
  $('pause').disabled=!canWrite()||!active.length||removing||uploading;
  $('pause').textContent=on?'일시정지':'계속 재생';
  $('btn-play').disabled=$('save-preset').disabled=!canWrite()||!draft.length||removing||uploading;
  $('play-label').textContent=draft.length?draft.length+'개 선택 재생':'선택 재생';
  $('pending').classList.toggle('dirty',changed);
  $('pending').textContent=busy?'저장 중…':removing?'파일 삭제 모드':!ready?'보관함 연결 중':!connected?'연결이 끊겼습니다. 재연결을 기다리는 중입니다.':
    !draft.length?'재생할 파일을 선택하세요':changed?'편집 중 · 선택 재생을 눌러야 반영됩니다':'송출 목록과 동일합니다';
  $('reset').disabled=busy||!changed||removing;
  $('upload').disabled=!canWrite()||uploading||removing;
  $('manage').disabled=busy||(!removing&&(!files.length||uploading||!canWrite()));
  $('delete').disabled=!canWrite()||!marked.size;
  $('quick-presets').disabled=$('load-preset').disabled=busy||removing||!ready||uploading;
  $('options').disabled=!ready||!connected||busy;
  $('refresh-display').disabled=$('refresh-minutes').disabled=!canWrite()||refreshSaving;
  $('solo').disabled=!canWrite()||!fileMap.has(previewId)||uploading;
  $('preview-add').disabled=busy||!fileMap.has(previewId);
  $('length').textContent='이미지당 '+$('interval').value+'초';
}
function render() { renderCards();renderQueue();renderStatus(); }
function expandQueue(yes) {
  const wasOpen=$('playlist').classList.contains('expanded');
  $('playlist').classList.toggle('expanded',yes);
  if (yes || innerWidth>900) renderQueue();
  $('toggle-queue').setAttribute('aria-expanded',String(yes));$('scrim').hidden=!yes;
  for (const n of document.querySelectorAll('header.topbar,main')) n.inert=yes;
  if (yes) {
    $('playlist').setAttribute('role','dialog');
    $('playlist').setAttribute('aria-modal','true');
    $('hide-queue').focus({preventScroll:true});
  } else {
    $('playlist').removeAttribute('role');
    $('playlist').removeAttribute('aria-modal');
    if (wasOpen && innerWidth<=900) $('toggle-queue').focus({preventScroll:true});
  }
}
function openPreview(id) {
  const file=fileMap.get(id);
  if (!file) return;
  previewId=id;
  const m=el(file.isVideo?'video':'img');
  if(file.isVideo){m.controls=true;m.playsInline=true;m.muted=true;}
  else m.alt=nameOf(file);
  m.onerror=()=>$('viewer').textContent='파일을 불러올 수 없습니다.';
  $('viewer').replaceChildren(m);m.src=SlideList.safeURL(file);
  $('preview-title').textContent=nameOf(file);
  $('preview-add').textContent=draft.includes(id)?'목록에서 빼기':'목록에 추가';
  renderStatus();$('preview').showModal();
}
$('preview').onclose=()=>{const v=$('viewer').querySelector('video');if(v)v.pause();$('viewer').replaceChildren();previewId=null;};
$('preview-add').onclick=()=>{toggleFile(previewId);$('preview').close();};
$('solo').onclick=()=>{const id=previewId;$('preview').close();play([id]);};
$('all').onclick=()=>selectVisible(true);
$('none').onclick=()=>selectVisible(false);
$('filter').onchange=$('search').oninput=renderCards;
$('search').onkeydown=e=>{if(e.key==='Enter')e.target.blur();};
$('reset').onclick=()=>setDraft(active);
$('toggle-queue').onclick=()=>expandQueue(!$('playlist').classList.contains('expanded'));
$('sheet-grip').onclick=$('hide-queue').onclick=$('scrim').onclick=()=>expandQueue(false);
let downY;
$('sheet-grip').onpointerdown=e=>{
  downY=e.clientY;
  e.currentTarget.setPointerCapture(e.pointerId);
};
$('sheet-grip').onpointerup=e=>{if(e.clientY-downY>32) expandQueue(false);};
document.addEventListener('keydown',e=>{
  if (e.key==='Escape'&&!document.querySelector('dialog[open]')) expandQueue(false);
});
window.addEventListener('resize',()=>{if(innerWidth>900)expandQueue(false);});
window.addEventListener('load',()=>{
  if (!window.Sortable) return;
  new Sortable($('queue'),{handle:'.grip',animation:140,delay:100,delayOnTouchOnly:true,touchStartThreshold:5,onEnd:e=>{
    queueKey=null;reorder(e.oldIndex,e.newIndex);renderQueue();
  }});
});

// Keep unsent edits separate from the shared program. Overlay changes never rebuild thumbnails.
function sync(state) {
  const wasClean=!ready||SlideList.equal(active,draft);
  const nextMediaKey=JSON.stringify(state.images||null), nextPresets=JSON.stringify(state.presets||{});
  const mediaChanged=mediaKey!==nextMediaKey;
  if (mediaChanged) {
    mediaKey=nextMediaKey;files=SlideList.library(state);
    fileMap=new Map(files.map(file=>[file.id,file]));
    for (const id of marked) if (!fileMap.has(id)) marked.delete(id);
    if (previewId && !fileMap.has(previewId)) $('preview').close();
    buildLibrary();queueKey=null;
  }
  const published=SlideList.idsOf(SlideList.active(state,files));
  const changed=!SlideList.equal(active,published);
  if (changed && !wasClean && !busy && ready) toast('다른 기기에서 송출 목록을 바꿨어요. 편집 내용은 유지됩니다.');
  active=published;
  draft=wasClean ? active.slice() : draft.filter(id=>fileMap.has(id));
  isPlaying=state.isPlaying!==false;
  if (presetKey!==nextPresets){
    presetKey=nextPresets;presets=state.presets||{};
    if ($('saved').open) renderPresets();
  }
  const sk=JSON.stringify(state.settings||{}), ok=JSON.stringify(state.overlay||{});
  if (settingsKey!==sk) {settingsKey=sk;applySettings(state.settings||{});}
  if (overlayKey!==ok) {overlayKey=ok;applyOverlayUI(state.overlay||{});}
  ready=true;
  if (changed || mediaChanged) render(); else renderStatus();
}
async function mutate(change,success) {
  if (!canWrite()) {warn('연결 또는 저장 상태를 확인한 뒤 다시 시도해 주세요.');return false;}
  busy=true;warn('');render();
  try {
    const result=await STATE_REF.transaction(data=>change(data||{}),undefined,false);
    if (!result.committed) {warn('다른 기기에서 파일이나 목록을 바꿨어요. 목록을 확인한 뒤 다시 시도해 주세요.');return false;}
    if (success) toast(success);
    return true;
  } catch(e) {
    warn('변경 사항을 저장하지 못했습니다. 연결과 편집 권한을 확인해 주세요.');
    return false;
  } finally {busy=false;render();}
}
async function play(ids) {
  if (!ids.length||removing) return;
  const run=randomKey();
  if (await mutate(state=>SlideList.start(state,ids,run),ids.length+'개 파일 재생을 시작했어요.')) {
    setDraft(ids);expandQueue(false);
  }
}
$('btn-play').onclick=()=>play(draft.slice());
$('pause').onclick=async()=>{
  const target=!isPlaying;
  await mutate(state=>SlideList.active(state).length?{...state,isPlaying:target}:undefined,
    target?'재생을 이어갑니다.':'일시정지했습니다.');
};
$('manage').onclick=()=>{removing=!removing;marked.clear();render();};
$('delete').onclick=async()=>{
  const toRemove=new Set(marked);
  if(!toRemove.size)return;
  const onAir=active.filter(id=>toRemove.has(id)).length;
  let message=toRemove.size+'개 파일을 보관함에서 삭제할까요? 저장한 목록에서도 빠집니다.';
  if(onAir)message+='\n현재 송출 중인 목록에 '+onAir+'개가 포함되어 있습니다.';
  if(!confirm(message))return;
  if(await mutate(state=>SlideList.remove(state,toRemove),'보관함에서 삭제했습니다.')){
    removing=false;marked.clear();render();
  }
};
function renderPresets() {
  const list=$('preset-list');list.replaceChildren();
  for(const [key,preset] of Object.entries(presets).reverse()) {
    const ids=SlideList.idsOf(SlideList.resolve(preset.ids,files));
    const row=el('div','row');
    const load=button('preset',preset.name+' 불러오기',()=>{
      setDraft(ids);$('saved').close();toast('목록을 불러왔어요. 선택 재생으로 적용하세요.');
    });
    load.disabled=!ids.length||busy;
    load.append(el('b','',preset.name),el('span','',ids.length+'개'));
    const remove=button('icon',preset.name+' 목록 삭제',async()=>{
      if(!confirm('‘'+preset.name+'’ 목록만 삭제할까요? 보관한 파일은 유지됩니다.'))return;
      $('saved').close();
      await mutate(state=>{
        const rest={...state.presets};delete rest[key];
        return {...state,presets:rest};
      },'저장 목록을 삭제했습니다.');
    },'trash');
    row.append(load,remove);list.append(row);
  }
  if (!list.childElementCount) list.append(el('p','empty','저장한 목록이 없습니다. 파일을 선택하고 목록 저장을 눌러 주세요.'));
}
$('quick-presets').onclick=$('load-preset').onclick=()=>{renderPresets();$('saved').showModal();};
$('save-preset').onclick=async()=>{
  const ids=draft.slice();
  const name=prompt('목록 이름을 입력하세요. 예) 평소 매장, 크리스마스 행사')?.trim();
  if (!name||!ids.length)return;
  if (name.length>48){toast('이름은 48자 이내로 입력해 주세요.');return;}
  const oldKey=Object.keys(presets).find(k=>presets[k].name===name);
  if (oldKey&&!confirm('‘'+name+'’ 목록을 현재 선택으로 바꿀까요?'))return;
  const key=oldKey||randomKey();
  await mutate(state=>{
    if (SlideList.resolve(ids,SlideList.library(state)).length!==ids.length) return;
    return {...state,presets:{...state.presets,[key]:{name,ids}}};
  },'‘'+name+'’ 목록을 저장했어요.');
};

async function uploadFiles(list) {
  const batch=Array.from(list);
  if(!canWrite() || uploading || removing || !batch.length)return;
  const rejected=[], added=[];
  uploading=true;renderStatus();warn('');$('upload-progress').hidden=false;
  const bar=$('upload-progress').querySelector('progress');
  try{
    for(const [i,f] of batch.entries()){
      $('progress-msg').textContent='업로드 중 '+(i+1)+' / '+batch.length+' · '+f.name;
      bar.value=100*i/batch.length;
      try {
        const isVideo=f.type.startsWith('video/')||/\.(mov|mp4|webm|mkv|m4v)$/i.test(f.name);
        if(!isVideo && !f.type.startsWith('image/'))throw new Error('지원하지 않는 형식');
        const url=await uploadToCloudinary(f,p=>bar.value=100*(i+p)/batch.length,isVideo);
        added.push({id:randomKey(), name:f.name, isVideo, url});
      } catch(e){ rejected.push(f.name+' ('+e.message+')'); }
    }
    if(added.length){
      $('progress-msg').textContent='보관함에 저장 중…';
      const ok=await mutate(state=>SlideList.append(state,added));
      if(ok){
        $('filter').value='all';$('search').value='';
        setDraft(draft.concat(SlideList.idsOf(added)));
        toast(added.length+'개 추가 · 선택 재생을 누르면 송출에 반영됩니다.');
      }
    }
    if(rejected.length)warn('업로드 실패 · '+rejected.join(', '));
  } finally{
    uploading=false;$('upload-progress').hidden=true;bar.value=0;renderStatus();
  }
}
$('upload').onclick=()=>$('file-input').click();
$('file-input').onchange=e=>{uploadFiles(e.target.files);e.target.value='';};
document.addEventListener('dragover',e=>{
  if (!Array.from(e.dataTransfer.types).includes('Files'))return;
  e.preventDefault();
  if (!$('upload').disabled && !document.querySelector('dialog[open]'))$('drop').hidden=false;
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').hidden=true;});
document.addEventListener('drop',e=>{
  if(!e.dataTransfer.files.length)return;
  e.preventDefault();$('drop').hidden=true;
  if(!document.querySelector('dialog[open]'))uploadFiles(e.dataTransfer.files);
});
$('options').onclick=()=>{
  $('refresh-note').textContent='연결된 모든 송출 화면에 적용됩니다.';
  $('settings').showModal();
  $('settings').scrollTop=0;
};
$('open').onclick=()=>{
  if(displayWin&&!displayWin.closed){displayWin.focus();return;}
  displayWin=window.open(displayURL,'slideshow-display','width=1080,height=1920');
  if (!displayWin)warn('팝업을 허용하거나 설정에서 송출 주소를 복사해 주세요.');
};
$('close-display').onclick=()=>{
  if(displayWin&&!displayWin.closed){displayWin.close();displayWin=null;}
  else alert('이 창에서 연 송출 화면이 없습니다.');
};
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(displayURL);$('copy').textContent='복사 완료';}
  catch{prompt('송출 화면 주소',displayURL);}
};
$('display-url').textContent=$('display-url').href=displayURL;
$('end-edit').onclick=toggleEditMode;
let refreshSaving=false, savedMinutes=360;
async function updateRefresh(manual) {
  const note=$('refresh-note');
  if (!canWrite()||refreshSaving) return;
  const minutes=Number($('refresh-minutes').value);
  if (manual && !confirm('연결된 모든 송출 화면을 지금 새로고침할까요? 현재 재생 목록은 유지됩니다.')) return;
  const previous=savedMinutes;
  refreshSaving=true;
  renderStatus();
  note.textContent=manual?'새로고침을 요청하고 있어요.':'간격을 저장하고 있어요.';
  try {
    await STATE_REF.child('settings').update(manual?{refreshId:randomKey()}:{refreshMinutes:minutes});
    if (!manual) savedMinutes=minutes;
    note.textContent=manual?'연결된 송출 화면에 새로고침을 요청했어요.':'모든 송출 화면에 적용할 간격을 저장했어요.';
  } catch {
    if (!manual) $('refresh-minutes').value=String(savedMinutes=previous);
    note.textContent='요청이 실패했어요. 연결과 편집 권한을 확인해 주세요.';
  } finally {
    refreshSaving=false;
    renderStatus();
  }
}
$('refresh-minutes').onchange=()=>updateRefresh(false);
$('refresh-display').onclick=()=>updateRefresh(true);
function saveOption(path,data){
  STATE_REF.child(path).update(data).catch(()=>alert('설정을 저장하지 못했습니다. 연결과 편집 권한을 확인해 주세요.'));
}
function toggleEditMode(){
  EDIT_REF.set(!editModeOn).catch(()=>alert('배치 편집 모드를 변경할 수 없습니다.'));
}
function syncEdit(value){
  editModeOn=!!value;
  $('btn-edit-mode').textContent=editModeOn?'문구 배치 편집 종료':'문구 배치 편집';
  $('edit-hint').hidden=!editModeOn;
  $('options').classList.toggle('warn',editModeOn);
  $('end-edit').hidden=!editModeOn;
}

const sizeMap   = {main:42, sub:26, desc:16};
const alignMap  = {main:'left', sub:'left', desc:'left'};
const weightMap = {main:'900', sub:'700', desc:'400'};
const colorMap  = {main:'#ffffff', sub:'#e0e0e0', desc:'#aaaaaa'};
const fontMap   = {main:'system', sub:'system', desc:'system'};
const bgColorMap   = {main:'#080814', sub:'#080814', desc:'#04040e'};
const bgOpacityMap = {main:0.80, sub:0.75, desc:0.85};

// ── 시스템 폰트 ───────────────────────────────────
let systemFonts=[];
async function loadSystemFonts(request=false) {
  if (request && window.queryLocalFonts) {
    try { const fonts=await window.queryLocalFonts(); const s=new Set(); fonts.forEach(f=>s.add(f.family)); systemFonts=Array.from(s).sort((a,b)=>a.localeCompare(b,'ko')); }
    catch(e) { systemFonts=getFallbackFonts(); }
  } else { systemFonts=getFallbackFonts(); }
  populateFontSelects();
}
function getFallbackFonts() {
  const candidates=['Arial','Helvetica','Verdana','Tahoma','Georgia','Times New Roman','Courier New','Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic','NanumGothic','나눔고딕','NanumMyeongjo','나눔명조','Segoe UI','Roboto','Open Sans','Montserrat','Oswald','Poppins'];
  const canvas=document.createElement('canvas'); const ctx=canvas.getContext('2d');
  const testStr='mmmmmmmmmmlli가나다'; ctx.font='72px monospace'; const dW=ctx.measureText(testStr).width;
  return candidates.filter(name=>{ctx.font=`72px '${name}', monospace`; return ctx.measureText(testStr).width!==dW;});
}
function populateFontSelects() {
  ['main','sub','desc'].forEach(key=>{
    const sel=document.getElementById(key+'-font'); if(!sel) return;
    while(sel.options.length>1) sel.remove(1);
    systemFonts.forEach(name=>{const opt=document.createElement('option');opt.value=name;opt.textContent=name;opt.style.fontFamily=`'${name}'`;sel.appendChild(opt);});
    setFontUI(key,fontMap[key]);
  });
}
window.addEventListener('load',()=>{ loadSystemFonts(); });

// ── Cloudinary 업로드 ─────────────────────────────
/* 이미지 자동 압축 (8MB 초과 시) */
async function compressImage(file) {
  const MAX_SIZE = 8 * 1024 * 1024; // 8MB
  if (file.type === 'image/gif' || file.size <= MAX_SIZE || file.type.startsWith('video/')) return file;
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('이미지 형식 오류')); };
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      let { width, height } = img;
      // 최대 2400px로 축소
      const MAX_DIM = 2400;
      if (width > MAX_DIM || height > MAX_DIM) {
        if (width > height) { height = Math.round(height * MAX_DIM / width); width = MAX_DIM; }
        else { width = Math.round(width * MAX_DIM / height); height = MAX_DIM; }
      }
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      // 품질 0.85로 압축
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('압축 실패'));
        resolve(new File([blob], file.name, { type: 'image/jpeg' }));
      }, 'image/jpeg', 0.85);
    };
    img.src = url;
  });
}

async function uploadToCloudinary(file, onProgress, isVideo) {
  // 이미지 자동 압축
  if (!isVideo) {
    file = await compressImage(file);
  }
  const resourceType = isVideo ? 'video' : 'image';
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fd  = new FormData();
    fd.append('file', file);
    fd.append('upload_preset', CLOUDINARY_PRESET);
    xhr.timeout = 180000;
    xhr.ontimeout = () => reject(new Error('업로드 시간 초과'));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded/e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const url = JSON.parse(xhr.responseText).secure_url;
          if (!SlideList.safeURL({url})) throw new Error();
          resolve(url);
        } catch { reject(new Error('업로드 응답 오류')); }
      }
      else reject(new Error('업로드 실패: ' + xhr.status));
    };
    xhr.onerror = () => reject(new Error('네트워크 오류'));
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/${resourceType}/upload`);
    xhr.send(fd);
  });
}

// ── 오버레이 push ──────────────────────────────────
function pushOverlay() {
  clearTimeout(ovTimer);
  ovTimer=setTimeout(()=>{
    const ov={
      boxOn:           document.getElementById('ov-box-on').checked,
      mainTitle:       document.getElementById('ov-main-title').value,
      mainTitleOn:     document.getElementById('ov-main-on').checked,
      mainTitleSize:   sizeMap.main, mainTitleAlign:alignMap.main,
      mainTitleMarquee:document.getElementById('ov-main-marquee').checked,
      mainTitleColor:  colorMap.main, mainTitleWeight:weightMap.main, mainTitleFont:fontMap.main,
      subTitle:        document.getElementById('ov-sub-title').value,
      subTitleOn:      document.getElementById('ov-sub-on').checked,
      subTitleSize:    sizeMap.sub, subTitleAlign:alignMap.sub,
      subTitleMarquee: document.getElementById('ov-sub-marquee').checked,
      subTitleColor:   colorMap.sub, subTitleWeight:weightMap.sub, subTitleFont:fontMap.sub,
      description:     document.getElementById('ov-description').value,
      descOn:          document.getElementById('ov-desc-on').checked,
      descSize:        sizeMap.desc, descAlign:alignMap.desc,
      descColor:       colorMap.desc, descWeight:weightMap.desc, descFont:fontMap.desc,
      marqueeSpeed:    parseInt(document.getElementById('marquee-speed').value),
      mainBgColor:bgColorMap.main, mainBgOpacity:bgOpacityMap.main,
      subBgColor:bgColorMap.sub,   subBgOpacity:bgOpacityMap.sub,
      descBgColor:bgColorMap.desc, descBgOpacity:bgOpacityMap.desc,
    };
    saveOption('overlay', ov);
  },300);
}
function pushSettings() {
  clearTimeout(setTimer);
  setTimer=setTimeout(()=>{
    const s={interval:parseInt(document.getElementById('interval').value),transition:document.getElementById('transition').value,transitionSpeed:parseInt(document.getElementById('trans-speed').value)};
    saveOption('settings', s);
  },400);
}

function applySettings(d) {
  const minutes=Number(d.refreshMinutes);
  savedMinutes=[0,30,60,180,360,720].includes(minutes)?minutes:360;
  $('refresh-minutes').value=String(savedMinutes);
  document.getElementById('interval').value=d.interval||5;
  document.getElementById('interval-val').textContent=(d.interval||5)+'초';
  if (d.transition) document.getElementById('transition').value=d.transition;
  if (d.transitionSpeed!==undefined) {
    document.getElementById('trans-speed').value=d.transitionSpeed;
    document.getElementById('trans-speed-val').textContent=d.transitionSpeed+'ms';
  }
}
function applyOverlayUI(ov) {
  document.getElementById('ov-box-on').checked=ov.boxOn!==false;
  document.getElementById('ov-main-on').checked=ov.mainTitleOn!==false;
  document.getElementById('ov-sub-on').checked=ov.subTitleOn!==false;
  document.getElementById('ov-desc-on').checked=ov.descOn!==false;
  document.getElementById('ov-main-marquee').checked=ov.mainTitleMarquee===true;
  document.getElementById('ov-sub-marquee').checked=ov.subTitleMarquee===true;
  document.getElementById('ov-main-title').value=ov.mainTitle||'';
  document.getElementById('ov-sub-title').value=ov.subTitle||'';
  document.getElementById('ov-description').value=ov.description||'';
  setSizeUI('main',ov.mainTitleSize||42); setSizeUI('sub',ov.subTitleSize||26); setSizeUI('desc',ov.descSize||16);
  setAlignUI('main',ov.mainTitleAlign||'left'); alignMap.main=ov.mainTitleAlign||'left';
  setAlignUI('sub',ov.subTitleAlign||'left');   alignMap.sub=ov.subTitleAlign||'left';
  setAlignUI('desc',ov.descAlign||'left');      alignMap.desc=ov.descAlign||'left';
  colorMap.main=ov.mainTitleColor||'#ffffff'; document.getElementById('main-color').value=colorMap.main;
  colorMap.sub=ov.subTitleColor||'#e0e0e0';   document.getElementById('sub-color').value=colorMap.sub;
  colorMap.desc=ov.descColor||'#aaaaaa';       document.getElementById('desc-color').value=colorMap.desc;
  weightMap.main=ov.mainTitleWeight||'900'; setWeightUI('main',weightMap.main);
  weightMap.sub=ov.subTitleWeight||'700';   setWeightUI('sub',weightMap.sub);
  weightMap.desc=ov.descWeight||'400';      setWeightUI('desc',weightMap.desc);
  fontMap.main=ov.mainTitleFont||'system'; setFontUI('main',fontMap.main);
  fontMap.sub=ov.subTitleFont||'system';   setFontUI('sub',fontMap.sub);
  fontMap.desc=ov.descFont||'system';      setFontUI('desc',fontMap.desc);
  const msp=ov.marqueeSpeed||60; document.getElementById('marquee-speed').value=msp; document.getElementById('marquee-speed-val').textContent=msp;
  bgColorMap.main=ov.mainBgColor||'#080814'; bgColorMap.sub=ov.subBgColor||'#080814'; bgColorMap.desc=ov.descBgColor||'#04040e';
  bgOpacityMap.main=ov.mainBgOpacity!==undefined?ov.mainBgOpacity:0.80;
  bgOpacityMap.sub=ov.subBgOpacity!==undefined?ov.subBgOpacity:0.75;
  bgOpacityMap.desc=ov.descBgOpacity!==undefined?ov.descBgOpacity:0.85;
  setBgUI('main'); setBgUI('sub'); setBgUI('desc');
}
function setSizeUI(k,v){sizeMap[k]=v;document.getElementById(k+'-size-num').value=v;document.getElementById(k+'-size-range').value=v;}
function setFontUI(k,v){
  fontMap[k]=v;
  const sel=document.getElementById(k+'-font');
  if (!sel) return;
  if(!Array.from(sel.options).some(opt=>opt.value===v))sel.add(new Option(v,v));
  sel.value=v;
}
function setBgUI(k){document.getElementById(k+'-bg-color').value=bgColorMap[k];const pct=Math.round(bgOpacityMap[k]*100);document.getElementById(k+'-bg-opacity').value=pct;document.getElementById(k+'-bg-opacity-val').textContent=pct+'%';}
function setAlignUI(k,a){const g=document.getElementById('align-'+k);if(g) g.querySelectorAll('.align-btn').forEach(b=>b.classList.toggle('active',b.dataset.align===a));}
function setWeightUI(k,w){const idx={main:0,sub:1,desc:2}[k];const gs=document.querySelectorAll('.weight-group');if(gs[idx])gs[idx].querySelectorAll('.weight-btn').forEach(b=>b.classList.toggle('active',b.dataset.w===w));}

// ── 컨트롤 함수들 ──────────────────────────────────
function changeSize(k,d){const v=Math.min(200,Math.max(10,sizeMap[k]+d));setSizeUI(k,v);pushOverlay();}
function rangeSizeSync(k,v){setSizeUI(k,parseInt(v));pushOverlay();}
function numSizeSync(k,v){const n=Math.min(200,Math.max(10,parseInt(v)||10));sizeMap[k]=n;document.getElementById(k+'-size-range').value=n;pushOverlay();}
function setAlign(k,a){alignMap[k]=a;setAlignUI(k,a);pushOverlay();}
function setWeight(k,w){weightMap[k]=w;setWeightUI(k,w);pushOverlay();}
function colorSync(k,v){colorMap[k]=v;pushOverlay();}
function fontSync(k,v){fontMap[k]=v;pushOverlay();}
function bgSync(k){
  bgColorMap[k]=document.getElementById(k+'-bg-color').value;
  const pct=parseInt(document.getElementById(k+'-bg-opacity').value);
  bgOpacityMap[k]=pct/100; document.getElementById(k+'-bg-opacity-val').textContent=pct+'%';
  pushOverlay();
}
function intervalSync(v){document.getElementById('interval-val').textContent=v+'초';pushSettings();}
function transSpeedSync(v){document.getElementById('trans-speed-val').textContent=v+'ms';pushSettings();}
function marqSpeedSync(v){document.getElementById('marquee-speed-val').textContent=v;pushOverlay();}
function switchTab(tab){
  document.querySelectorAll('.tab-btn').forEach((b,i)=>b.classList.toggle('active',['settings','overlay'][i]===tab));
  document.querySelectorAll('.tab-panel').forEach(p=>p.classList.toggle('active',p.id==='tab-'+tab));
  $('settings').scrollTop=0;
}


// Ask for local font access only on an explicit request.
if (window.queryLocalFonts) {
  const loadFonts=button('line-btn','이 기기의 글꼴 불러오기',()=>loadSystemFonts(true));
  loadFonts.textContent='이 기기의 글꼴 불러오기';
  $('tab-overlay').append(loadFonts);
}
document.querySelectorAll('.toggle input').forEach(input=>{
  input.setAttribute('aria-label',input.closest('.toggle-row,.ov-head')?.textContent.trim()||'표시');
});
for(const b of document.querySelectorAll('.align-btn')){
  b.setAttribute('aria-label',({left:'왼쪽 정렬',center:'가운데 정렬',right:'오른쪽 정렬'})[b.dataset.align]);
}
function connectionFailure(){
  connected=false;renderStatus();
  $('empty-title').textContent='보관함에 연결하지 못했습니다.';
  warn('네트워크와 접근 권한을 확인한 뒤 새로고침해 주세요.');
}
render();
if(!window.firebase || !window.firebase.apps.length || !window.firebase.database)connectionFailure();
else {
  db.ref('.info/connected').on('value',snap=>{connected=snap.val()===true;renderStatus();});
  STATE_REF.on('value',snap=>sync(snap.val()||{}),connectionFailure);
  EDIT_REF.on('value',snap=>syncEdit(snap.val()));
  setTimeout(()=>{if(!ready)$('empty-title').textContent='연결을 기다리는 중입니다. 인터넷 연결을 확인하세요.';},12000);
}
