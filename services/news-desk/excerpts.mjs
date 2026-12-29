// Only the two public RSS feeds already used by SessionPath offer these descriptions.
// No selected headline, URL, credential or other reader data is sent to the publisher.
const feeds=new Map([
 ['abcnews','https://abcnews.com/abcnews/internationalheadlines'],
 ['cnbc','https://www.cnbc.com/id/100003114/device/rss/rss.html']
]);
const cache=new Map();
async function load(source){
 const {rssRecords}=await import('./collector.mjs');
 const {cleanNewsText,normalizeRSSRecords}=await import('../../docs/news-feed.mjs');
 const result=await fetch(feeds.get(source),{signal:AbortSignal.timeout(8000),headers:{Accept:'application/rss+xml, application/xml, text/xml'}});
 if(!result.ok)throw Error();
 const chunks=[];let size=0;
 for await(const chunk of result.body){
  if((size+=chunk.length)>2_000_000)throw Error();
  chunks.push(chunk);
 }
 const entries=[];
 for(const record of rssRecords(Buffer.concat(chunks).toString('utf8'))){
  const [item]=normalizeRSSRecords([record],{source});
  const desc=cleanNewsText(record.description).replace(/\s+/gu,' ').trim();
  if(item&&desc&&desc.toLowerCase()!==item.title.toLowerCase())entries.push([item.id,desc.length>580?desc.slice(0,577)+'…':desc]);
 }
 return entries;
}
export function excerpts(source){
 if(!feeds.has(source))return [];
 const entry=cache.get(source);
 if(entry&&entry.expires>Date.now())return entry.result;
 const result=load(source).catch(()=>[]);
 cache.set(source,{expires:Date.now()+60000,result});
 return result;
}