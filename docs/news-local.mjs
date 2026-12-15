import {readEvents} from './news-discord-client.mjs?v=brief-20261215';

export const localOrigin='http://127.0.0.1:4187';
export const pairedKey='sessionpath-private-news-v1';

export function connectLocalNews(key,{onSource,onBrief,onState}){
  let stopped=false,attempt=0,controller,timer;
  async function stream(){
    controller=new AbortController();
    const abort=()=>controller.abort();
    let timeout=setTimeout(abort,5000);
    try{
      const response=await fetch(localOrigin+'/v1/news/events',{headers:{Authorization:'Bearer '+key},
        signal:controller.signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error('Private service unavailable');
      for await(const {event,data} of readEvents(response.body)){
        if(stopped)return;
        clearTimeout(timeout);timeout=setTimeout(abort,42000);attempt=0;
        if(event==='hello'||event==='heartbeat')onState(true,data.discord);
        if(event==='source' && data.source && Array.isArray(data.items))onSource(data);
        if(event==='brief')onBrief(data);
      }
    }catch{}finally{
      clearTimeout(timeout);
      if(!stopped){onState(false);timer=setTimeout(stream,Math.min(30000,2000*2**Math.min(attempt++,4)));}
    }
  }
  void stream();
  return ()=>{stopped=true;clearTimeout(timer);controller?.abort();};
}

export function impactText(impact) {
  if(!impact)return '';
  if(impact.status==='pending')return 'Analyzing market impact…';
  if(impact.status==='limited')return 'Impact analysis paused by the usage limit.';
  if(!impact.brief)return 'Market analysis unavailable.';
  const b=impact.brief;
  return [b.summary,'Markets · '+b.markets,'FX · '+b.currencies,'Headwinds · '+b.headwinds,'Tailwinds · '+b.tailwinds,'Watch · '+b.uncertainty].join('\n');
}
