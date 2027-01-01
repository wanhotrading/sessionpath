import {addRSSMedia,safeMetadata} from './story-media.mjs';
import {NEWS_SOURCES as base,loadNewsSource as original,classifyNews,parseNewsRSS} from './news-feed.mjs?v=brief-20261215';
import {partners,edge,publishers,domains,collectPublic} from './news-network.mjs?v=photo1';
export const NEWS_SOURCES=[...base,...partners];
export const webSources=NEWS_SOURCES.filter(p=>!['baltic','straits'].includes(p.id));
export const expandedNames=Object.fromEntries(partners.map(p=>[p.id,p.name]));
export function normalize(id,data,now){
 if(data.id!==id||!(Math.abs(now-data.checkedAt)<240000)||!Array.isArray(data.records)||data.records.length>200)throw Error('Invalid publisher snapshot');
 const feeds=publishers.filter(p=>p[0]===id);
 const items=[];
 for(const row of data.records){
  const feed=feeds.find(p=>p[1]===row.publisher);
  let url;try{url=new URL(row.link)}catch{continue}
  if(!feed||!domains(feed[2]).includes(url.hostname)||url.protocol!=='https:'||url.username||url.password||url.port)continue;
  const at=Date.parse(row.pubDate);
  if(!(at>=now-604800000&&at<=now+60000)||typeof row.title!=='string'||!row.title.trim()||row.title.length>500)continue;
  const title=row.title.trim();
  items.push({id:id+':'+url.href,source:id,title,url:url.href,publishedAt:new Date(at).toISOString(),receivedAt:new Date(now).toISOString(),categories:classifyNews(title),publisher:feed[1],supplement:true,...safeMetadata(row,id)});
 }
 if(data.records.length&&!items.length)throw Error('No valid items');
 return items;
}
export async function loadNewsSource(source,options={}){
 const {id}=source,legacy=id==='dot'||id==='official';
 if(['abcnews','cnbc'].includes(id)){
  const read=options.readRSS||parseNewsRSS;
  return original(source,{...options,readRSS:(xml,opts)=>addRSSMedia(read(xml,opts),xml,id)});
 }
 if(id==='wallstreetcn'){
  // Never pick a story by proximity, and never add rows the original feed did not authorize.
  const previews=wallstreetPreviews(options).catch(()=>null);
  const r=await original(source,options);
  if(!r.items.length)return r;
  // Bound the cold-start wait. Subsequent refreshes can reuse publisher metadata immediately.
  let timer;
  if(!publicPreviews.size)await Promise.race([previews,new Promise(resolve=>{timer=setTimeout(resolve,1400)})]);
  clearTimeout(timer);
  // A live headline may remain visible beyond the publisher's short RSS window.
  for(const [link,entry] of publicPreviews)if(entry.until<Date.now())publicPreviews.delete(link);
  for(const i of r.items){
   const matched=publicPreviews.get(i.url)?.record;
   if(matched&&i.title===matched.title)Object.assign(i,safeMetadata(matched,id));
  }
  return r;
 }
 if(!legacy&&!partners.some(p=>p.id===id))return original(source,options);
 const prior=legacy?original(source,{...options,timeoutMs:4000}):null;
 const fresh=async()=>{
  if(options.direct){
   try{return await collectPublic(id)}
   catch(e){if(['baltic','straits'].includes(id))throw e}
  }
  const response=await fetch(edge+id,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.any([AbortSignal.timeout(9000),...(options.signal?[options.signal]:[])])});
  if(!response.ok)throw Error('Wire unavailable');
  return response.json();
 };
 const [old,newer]=await Promise.allSettled([prior,fresh()]);
 const existing=old.value?.source.status==='ok'?old.value:null;
 const now=Date.now(),stamp=new Date(now).toISOString();
 let add,unavailable=[];
 try{
  add=normalize(id,newer.value,now);unavailable=newer.value.unavailable||[];
 }catch{
  if(existing)return {...existing,source:{...existing.source,note:'Supplement offline'}};
  return {source:{id,name:source.name,status:'error',error:'No current publisher response',fetchedAt:stamp},items:[]};
 }
 const seen=new Set(),items=[...(existing?.items||[]),...add].filter(i=>{
  const key=i.url||i.id;
  if(seen.has(key))return false;
  seen.add(key);return true;
 }).sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
 const note=[id==='dot'&&!existing?'Government fallback · Dot scan offline':id==='official'&&!existing?'Direct releases only':'',unavailable.length?'Offline: '+unavailable.join(', '):''].filter(Boolean).join(' · ');
 return {source:{id,name:source.name,status:'ok',fetchedAt:stamp,latestAt:items[0]?.publishedAt||null,note},items};
}
const publicPreviews=new Map();
async function wallstreetPreviews({signal,fetchImpl=fetch}){
 // The publisher may decline direct PC requests. The same fixed public feed works in both clients.
 const data=await fetchImpl(edge+'wallstreetcn',{
  signal:AbortSignal.any([AbortSignal.timeout(9500),...(signal?[signal]:[])]),credentials:'omit',referrerPolicy:'no-referrer'
 }).then(r=>r.ok?r.json():null);
 if(data?.id!=='wallstreetcn'||!Number.isFinite(data.checkedAt)||Math.abs(Date.now()-data.checkedAt)>240000||!Array.isArray(data.records)||data.records.length>50)return;
 for(const record of data.records){
  if(!record||typeof record.link!=='string'||!record.link.startsWith('https://')||typeof record.title!=='string')continue;
  if((publicPreviews.get(record.link)?.checkedAt||0)>data.checkedAt)continue;
  publicPreviews.delete(record.link);
  publicPreviews.set(record.link,{record,checkedAt:data.checkedAt,until:data.checkedAt+86400000});
 }
 while(publicPreviews.size>350)publicPreviews.delete(publicPreviews.keys().next().value);
}
// New sources reach the display and TXT export without changing paid model input.
export function originalBatch(result){
 if(!base.some(p=>p.id===result.source.id))return null;
 return {...result,items:result.items.filter(i=>!i.supplement).map(({detail,image,outlet,...wire})=>wire)};
}
