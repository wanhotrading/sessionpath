// Inlined immediately after the cover in index.html, before module loading starts.
(()=>{
 const root=document.documentElement,cover=document.getElementById('sessionpath-loading');
 const note=document.getElementById('loading-note'),retry=document.getElementById('loading-retry');
 const title=document.getElementById('loading-title'),typed=document.getElementById('loading-typed');
 const transferKey='sessionpath-loading-transition';
 const markets={CL:{name:'Crude oil'},NQ:{name:'Nasdaq 100'},ES:{name:'S&P 500'},GC:{name:'Gold'}};
 const art=cover.querySelector('.loading-artwork');
 const requestedMarket=new URL(location.href).searchParams.get('instrument');
 const entryMarket=cover.dataset.entryMarket||(Object.hasOwn(markets,requestedMarket)?requestedMarket:null);
 function syncArtwork(){
  cover.toggleAttribute('data-art-ready',art.complete&&art.naturalWidth>0&&art.currentSrc===art.src);
 }
 art.addEventListener('load',syncArtwork);
 art.addEventListener('error',syncArtwork);
 function setArtwork(market){
  const file=(market||'center').toLowerCase()+'-v1.webp';
  const source=art.dataset.folder+file;
  if(art.getAttribute('src')!==source){
   cover.removeAttribute('data-art-ready');
   art.src=source;
  }
  syncArtwork();
 }
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||root.classList.contains('motion-paused')||document.body.classList.contains('motion-paused');
 const typingDuration = 815;
 const fadeOutDuration = 550;
 let began=performance.now(),generation=0,delay,finish,watchdog,navigating=false,typeTimer,audioContext,keyTap;
 function enableTypingAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return false;
  try {
   audioContext ??= new AudioContext();
   if (audioContext.state === 'suspended') void audioContext.resume().catch(() => {});
   return true;
  } catch {
   return false;
  }
 }

 function playKeyTap() {
  if (audioContext?.state !== 'running') return;
  try {
   if (!keyTap) {
    const rate = audioContext.sampleRate;
    keyTap = audioContext.createBuffer(1, Math.ceil(rate * .035), rate);
    const samples = keyTap.getChannelData(0);
    let body = 0;
    for (let i = 0; i < samples.length; i++) {
     const time = i / rate;
     const noise = Math.random() * 2 - 1;
     body += (noise - body) * .14;
     const press = Math.exp(-time / .0035);
     const release = time < .008 ? 0 : Math.exp(-((time - .008) / .0025)) * .42;
     samples[i] = (noise * .14 + body * .56) * (press + release) * Math.min(1, i / 6);
    }
   }
   const tap = audioContext.createBufferSource();
   tap.buffer = keyTap;
   tap.playbackRate.value = .92 + Math.random() * .16;
   tap.connect(audioContext.destination);
   tap.onended = () => tap.disconnect();
   tap.start();
  } catch {
   // Audio may be blocked by the browser. The transition can still finish.
  }
 }

 function playBootChime() {
  const chime = document.getElementById('loading-chime');
  if (!chime) return Promise.resolve();
  return new Promise(resolve => {
   const finish = () => {
    clearTimeout(startDeadline);
    clearTimeout(playbackDeadline);
    chime.removeEventListener('playing', onPlaying);
    chime.removeEventListener('ended', finish);
    chime.removeEventListener('error', stop);
    chime.removeEventListener('abort', stop);
    resolve();
   };
   const stop = () => {
    chime.pause();
    finish();
   };
   const onPlaying = () => clearTimeout(startDeadline);
   const startDeadline = setTimeout(stop, 1800);
   const playbackDeadline = setTimeout(stop, 10000);
   chime.addEventListener('playing', onPlaying, {once:true});
   chime.addEventListener('ended', finish, {once:true});
   chime.addEventListener('error', stop, {once:true});
   chime.addEventListener('abort', stop, {once:true});
   try {
    chime.currentTime = 0;
    chime.volume = .85;
    void chime.play().catch(stop);
   } catch {
    stop();
   }
  });
 }

 function present(market, elapsed = 0, sound = false) {
  clearTimeout(typeTimer);
  setArtwork(market);
  const info = markets[market];
  const text = info?.name || 'SessionPath center';
  title.setAttribute('aria-label', text);
  title.dataset.fullTitle = text;

  if (reduced()) {
   typed.textContent = text;
   return Promise.resolve();
  }

  const playTyping = sound && enableTypingAudio();
  const chimeFinished = sound ? playBootChime() : Promise.resolve();
  let shown = 0;
  function tick() {
   const elapsedNow = performance.now() - began;
   const count = Math.min(text.length, Math.floor(text.length * elapsedNow / typingDuration));
   typed.textContent = text.slice(0, count);
   if (playTyping && count > shown && text.slice(shown, count).trim()) {
    playKeyTap();
   }
   shown = count;
   if (elapsedNow < typingDuration) typeTimer = setTimeout(tick, Math.min(16, typingDuration - elapsedNow));
  }
  tick();
  // Keep the outgoing cover visible until both typing and the final ding have finished.
  const keyTapTail = playTyping ? 40 : 0;
  const typingFinished = new Promise(resolve => setTimeout(resolve, Math.max(0, typingDuration - elapsed) + keyTapTail));
  return Promise.all([typingFinished, chimeFinished]);
 }
 const locked=new Map();
 function lock(){for(const el of document.body.children){if(el===cover||['SCRIPT','STYLE','NOSCRIPT'].includes(el.tagName))continue;if(!locked.has(el))locked.set(el,el.inert);el.inert=true;}}
 function unlock(){for(const [el,value] of locked)el.inert=value;locked.clear();}
 function clear(){clearTimeout(delay);clearTimeout(finish);clearTimeout(watchdog);}
 function show(market=null,elapsed=0,sound=false){
  clear();
  const run=++generation;
  began=performance.now()-elapsed;
  cover.hidden=false;
  cover.style.removeProperty('opacity');
  if(market)cover.dataset.marketSwitch='true';
  else delete cover.dataset.marketSwitch;
  const fadeIn=sound&&!reduced();
  root.dataset.loadingCover=sound?(fadeIn?'switch-enter':'switch-hold'):'loading';
  cover.setAttribute('aria-busy','true');
  note.hidden=true;
  retry.hidden=true;
  lock();
  const presentation=present(market,elapsed,sound);
  if(fadeIn)requestAnimationFrame(()=>requestAnimationFrame(()=>{
   if(run===generation)root.dataset.loadingCover='switch-hold';
  }));
  watchdog=setTimeout(()=>failure('Loading is taking longer than usual. You can retry.'),30000);
  return presentation;
 }
 function failure(message){
  if(cover.hidden)return;
  clear();clearTimeout(typeTimer);typed.textContent=title.dataset.fullTitle;generation++;root.dataset.loadingCover='error';cover.setAttribute('aria-busy','false');
  note.textContent=message;note.hidden=false;retry.hidden=false;lock();
 }
 function dismiss(){
  if(cover.hidden||navigating||root.dataset.loadingCover==='fading')return;
  clear();const run=++generation;
  const quiet=reduced();
  delay=setTimeout(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
   if(run!==generation||navigating)return;
   // The ready panels have completed layout before they become visible behind the fade.
   root.dataset.loadingCover='fading';cover.setAttribute('aria-busy','false');
   finish=setTimeout(()=>{if(run!==generation)return;cover.hidden=true;delete root.dataset.loadingCover;unlock();},quiet?0:fadeOutDuration);
  })),quiet?0:Math.max(0,typingDuration-(performance.now()-began)));
 }
 function state(){
  if(navigating)return;
  if(root.dataset.startup==='ready')dismiss();
  else if(root.dataset.startup==='failed')failure('SessionPath could not finish loading. Please retry.');
 }
 retry.addEventListener('click',()=>location.reload());
 document.addEventListener('sessionpath:instrument-change',event=>{
  const market=event.detail?.instrument;if(!markets[market])return;
  navigating=true;try{sessionStorage.setItem(transferKey,JSON.stringify({market,at:Date.now()}));}catch{}
  event.detail.finished=show(market,0,true);
 });
 document.addEventListener('DOMContentLoaded',()=>{lock();state();},{once:true});
 new MutationObserver(state).observe(root,{attributes:true,attributeFilter:['data-startup']});
 // A history-restored page must not retain the outgoing market's black cover.
 window.addEventListener('pageshow',event=>{if(event.persisted){navigating=false;show(entryMarket);state();}});
 let transfer=null;try{transfer=JSON.parse(sessionStorage.getItem(transferKey)||'null');sessionStorage.removeItem(transferKey);}catch{}
 const age=transfer?Date.now()-transfer.at:Infinity;
 if(transfer&&markets[transfer.market]&&age>=0&&age<15000&&new URL(location.href).searchParams.get('instrument')===transfer.market)show(transfer.market,age);
 else show(entryMarket);
 state();
})();
