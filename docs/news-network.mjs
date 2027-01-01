import {metadata} from './story-media.mjs';
// Fixed public publisher list. No caller-supplied upstream URLs or credentials.
export const publishers = [
  ['wallstreetcn','WallstreetCN','https://feed.wallstreetcn.com/wallstreetcn/news/global'],
  ["baltic","NATO watch","https://news.google.com/rss/search?q=(%22NATO%22%20OR%20%22Baltic%22)%20(%22airfields%22%20OR%20%22airbase%22%20OR%20%22airspace%22%20OR%20%22military%20buildup%22)%20when%3A7d&hl=en-US&gl=US&ceid=US:en"],
  ["straits","Shipping alerts","https://news.google.com/rss/search?q=(%22UKMTO%22%20OR%20%22Strait%20of%20Hormuz%22%20OR%20%22Bab%20el-Mandeb%22)%20(tanker%20OR%20shipping%20OR%20transit%20OR%20closure)%20when%3A2d&hl=en-US&gl=US&ceid=US:en"],
  ["bbc","BBC World","https://feeds.bbci.co.uk/news/world/rss.xml"],
  ["err","ERR Estonia","https://news.err.ee/rss/news"],
  ["defense","Defense News Europe","https://www.defensenews.com/arc/outboundfeeds/rss/category/global/europe/?outputType=xml"],
  ["usni","USNI News","https://news.usni.org/feed"],
  ["naval","Naval News","https://www.navalnews.com/feed/"],
  ["shipping","gCaptain","https://gcaptain.com/feed/"],
  ["energy","Rigzone","https://www.rigzone.com/news/rss/rigzone_latest.aspx"],
  ["guardian","Guardian Europe","https://www.theguardian.com/world/europe-news/rss"],
  ["mideast","BBC Middle East","https://feeds.bbci.co.uk/news/world/middle_east/rss.xml"],
  ["dot","White House","https://www.whitehouse.gov/briefings-statements/feed/"],
  ["dot","CISA","https://www.cisa.gov/cybersecurity-advisories/all.xml"],
  ["official","Fed","https://www.federalreserve.gov/feeds/press_all.xml"],
  ["official","BEA","https://apps.bea.gov/rss/rss.xml"],
  ["official","EIA","https://www.eia.gov/rss/todayinenergy.xml"],
  ["official","ECB","https://www.ecb.europa.eu/rss/press.html"]
];
export const edge='https://sessionpath-world-wire.jjj-jason2345.workers.dev/';
export function domains(url){
 const host=new URL(url).hostname;
 if(host==='feeds.bbci.co.uk')return ['www.bbc.co.uk','www.bbc.com'];
 if(host==='feed.wallstreetcn.com')return ['wallstreetcn.com','www.wallstreetcn.com'];
 if(host==='apps.bea.gov')return [host,'www.bea.gov','bea.gov'];
 return [host,host.replace(/^www\./,'')];
}
export const partners=publishers.filter(([id])=>!['wallstreetcn','official','dot'].includes(id)).map(([id,name,url])=>Object.freeze({id,name,kind:'network',hosts:domains(url),url:edge+id,pollMs:60000}));

function plain(s){
 return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gu,'$1').replace(/<[^>]*>/gu,' ')
 .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|apos|quot|nbsp);/giu,(_,key)=>{
  const n=key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
  return key[0]==='#'?(n>0&&n<=0x10ffff?String.fromCodePoint(n):' '):({amp:'&',lt:'<',gt:'>',apos:"'",quot:'"',nbsp:' '}[key]||' ');
 }).replace(/[\u0000-\u001f\s]+/gu,' ').trim();
}
export function extract(xml,url,now){
 if(!/<rss[\s>]/i.test(xml))throw Error('Expected RSS');
 const id=publishers.find(p=>p[2]===url)?.[0];
 const records=[];
 for(const [,body] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)){
  const get=key=>plain(body.match(new RegExp('<'+key+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+key+'>','i'))?.[1]||'');
  const title=get('title'),date=Date.parse(get('pubDate')||get('dc:date')),href=get('link');
  if(!title||!href||!Number.isFinite(date)||date>now+60000)continue;
  let link;try{link=new URL(href,url)}catch{continue}
  if(link.hostname==="news.google.com"&&!link.pathname.startsWith("/rss/articles/"))continue;
  if(!domains(url).includes(link.hostname)||link.username||link.password||link.port||link.pathname==='/'||!/^https?:$/.test(link.protocol))continue;
  link.protocol='https:';link.hash='';
  records.push({title:title.slice(0,500),link:link.href,pubDate:new Date(date).toISOString(),...metadata(body,title,id)});
  if(records.length>=50)break;
 }
 if(!records.length)throw Error('No valid dated records');
 return records.filter(r=>now-Date.parse(r.pubDate)<7*86400000);
}
export async function collectPublic(id,read=fetch,now=Date.now()){
 const feeds=publishers.filter(p=>p[0]===id);
 if(!feeds.length)throw Error('Unknown source');
 const results=await Promise.allSettled(feeds.map(async ([,name,url])=>{
  const res=await read(url,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/rss+xml, application/xml, text/xml'}});
  if(!res.ok||Number(res.headers.get('content-length'))>4500000)throw Error('Upstream unavailable');
  const reader=res.body.getReader(),decoder=new TextDecoder();let bytes=0,xml='';
  while(true){
   const {value,done}=await reader.read();if(done)break;
   if((bytes+=value.length)>4500000){await reader.cancel();throw Error('Oversize')}
   xml+=decoder.decode(value,{stream:true});
  }
  return extract(xml+decoder.decode(),url,now).map(r=>({...r,publisher:name}));
 }));
 if(results.every(x=>x.status==='rejected'))throw Error('No responding sources');
 return {id,checkedAt:now,unavailable:feeds.filter((_,j)=>results[j].status==='rejected').map(p=>p[1]),records:results.flatMap(r=>r.value||[]).sort((a,b)=>b.pubDate.localeCompare(a.pubDate))};
}
