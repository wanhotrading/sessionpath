import {Converter} from '../vendor/opencc-1.4.2/cn2t.mjs';
const convert=Converter({from:'cn',to:'t'});
// Keep original strings for matching private classifications and story IDs.
const converted=new Map();
window.newsText=s=>{
 if(typeof s!=='string'||!/[\u3400-\u9fff]/u.test(s))return s;
 if(!converted.has(s)){
  if(converted.size>1500)converted.clear();
  converted.set(s,convert(s));
 }
 return converted.get(s);
};
import {pairedKey,localOrigin,connectLocalNews} from '../news-local.mjs?v=brief-20261215';
import {webSources as NEWS_SOURCES,loadNewsSource,expandedNames} from '../news-expanded.mjs?v=network1';
import {createNewsPoller} from '../news-poller.mjs?v=juice-paused-20261022';
window.expandedNames=expandedNames;
let key='',popup;
const sample=location.search.includes('sample');
if(!sample){
 try{key=sessionStorage.getItem(pairedKey)||localStorage.getItem(pairedKey)||''}catch{}
 const pair=document.createElement('button');
 pair.textContent=key?'Disconnect this PC':'Connect this PC';
 pair.id='pair';
 pair.onclick=()=>{
  if(key){
   try{sessionStorage.removeItem(pairedKey);localStorage.removeItem(pairedKey)}catch{}
   location.reload();return;
  }
  popup=window.open(localOrigin+'/pair','_blank','popup,width=460,height=400');
  if(!popup)pair.textContent='Allow popups and retry';
 };
 window.addEventListener('message',event=>{
  const d=event.data;
  if(!popup||event.source!==popup||event.origin!==localOrigin||d?.type!=='sessionpath-news-pair'||!/^spn_[\w-]{43}$/.test(d.token))return;
  popup=null;
  try{(d.remember?localStorage:sessionStorage).setItem(pairedKey,d.token);location.reload()}
  catch{pair.textContent='Allow site storage and retry'}
 });
 window.addEventListener('storage',e=>{if(e.key===pairedKey||e.key===null)location.reload()});
 window.wirePair=pair;
 document.getElementById('report')?.append(pair);
}
window.sessionFetch=(path,opts={})=>{
 if(!key||!/^\/(?:codex|coverage\/[A-Z]{2}\/(?:local|us)|excerpts\/(?:abcnews|cnbc))$/.test(path))return Promise.reject(Error('Pair this PC'));
 return fetch(localOrigin+'/v1/news'+path,{...opts,headers:{Authorization:'Bearer '+key},credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
};
window.sessionWire=()=>{
 const stream=new EventTarget();
 const push=(name,data)=>stream.dispatchEvent(new MessageEvent(name,{data:JSON.stringify(data)}));
 const poll=createNewsPoller({sources:NEWS_SOURCES.filter(s=>!s.paused).map(s=>({...s,pollMs:60000})),loadSource:loadNewsSource,onResult:result=>push('source',result)});
 let stop,heartbeat,pending;
 async function brief(data){
  pending?.abort();
  if(data.hour?.version!==1){push('brief',data);return}
  const request=pending=new AbortController();
  while(!request.signal.aborted){
   try{
    const response=await window.sessionFetch('/codex',{signal:AbortSignal.any([request.signal,AbortSignal.timeout(12000)])});
    if(response.ok){
     const full=await response.json();
     if(!request.signal.aborted)push('brief',full);
     return;
    }
   }catch{}
   await new Promise(resolve=>setTimeout(resolve,5000));
  }
 }
 function usePublic(){
  if(heartbeat)return;
  window.publicWire=true;
  const beat=()=>push('heartbeat',{discord:key?'reconnecting':'not paired'});
  heartbeat=setInterval(beat,15000);beat();poll.start();
 }
 queueMicrotask(()=>{
  if(!key){usePublic();return}
  stop=connectLocalNews(key,{
   onSource:data=>push('source',data),onBrief:brief,
   onState(ok,discord){
    if(!ok){usePublic();return}
    window.publicWire=false;
    if(heartbeat){clearInterval(heartbeat);heartbeat=null;poll.stop()}
    push('heartbeat',{discord});
   }
  });
 });
 stream.close=()=>{pending?.abort();stop?.();poll.stop();clearInterval(heartbeat)};
 return stream;
};
