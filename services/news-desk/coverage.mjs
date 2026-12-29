import {rssRecords} from './collector.mjs';
import {cleanNewsText} from '../../docs/news-feed.mjs';
import {readFileSync} from 'node:fs';
const places=JSON.parse(readFileSync(new URL('./countries.json',import.meta.url)));
const languages={JP:'ja',KR:'ko',TW:'zh-Hant',HK:'zh-Hant',FR:'fr',DE:'de',AT:'de',IT:'it',BR:'pt-419',MX:'es-419',AR:'es-419',CO:'es-419',ES:'es',CL:'es-419',PE:'es-419',UA:'uk',RU:'ru',ID:'id',VN:'vi',TH:'th',TR:'tr',IL:'he',EG:'ar',SA:'ar',AE:'ar',LB:'ar',PL:'pl',NL:'nl',CH:'de',SE:'sv',NO:'no',FI:'fi',DK:'da',PT:'pt-150',GR:'el',BE:'nl',CZ:'cs',RO:'ro',HU:'hu',RS:'sr',BD:'bn',PK:'en',NG:'en'};
const editions=new Set(['US','GB','CA','NZ','AU','ZA','IE','IN','PH','SG','MY','KE','GH','TZ','UG','ZW',...Object.keys(languages)]);
const domains={CN:'chinadaily.com.cn|globaltimes.cn|caixinglobal.com',IR:'tehrantimes.com|irna.ir|mehrnews.com',IQ:'ina.iq|rudaw.net',QA:'thepeninsulaqatar.com|gulf-times.com',YE:'sabanew.net|yementimes.com',SY:'sana.sy',PS:'wafa.ps|maannews.net',VE:'eluniversal.com|elnacional.com',CU:'granma.cu|cubadebate.cu',TW:'focustaiwan.tw|taipeitimes.com|cna.com.tw',AE:'thenationalnews.com|gulfnews.com',SA:'arabnews.com|saudigazette.com.sa',US:'cnn.com|apnews.com|cnbc.com|abcnews.com|wsj.com|bloomberg.com|npr.org|foxnews.com|nytimes.com|washingtonpost.com'};
const cache=new Map();let busy=0;
async function pull(id,us){
 const c=places[id],code=us?'US':id,lang=languages[code]||'en';
 const sites=domains[code]?.split('|')||[];
 const query=us?'"'+({TR:'Turkey',CG:'Republic of Congo',CD:'DR Congo'}[id]||c.n)+'" ':'';
 const specific=sites.length||!editions.has(code),region=specific?'US':code;
 const q=specific?query+'when:7d ('+(sites.length?sites.map(s=>'site:'+s).join(' OR '):'site:.'+id.toLowerCase())+')':'';
 const url=new URL('https://news.google.com/rss'+(q?'/search':''));if(q)url.searchParams.set('q',q);
 url.searchParams.set('hl',specific?'en-US':lang);url.searchParams.set('gl',region);url.searchParams.set('ceid',region+':'+(specific?'en':lang.split('-')[0]));
 const r=await fetch(url,{signal:AbortSignal.timeout(8500),redirect:'error'});
 if(!r.ok)throw Error();
 const xml=await r.text();if(xml.length>3000000)throw Error();
 const records=rssRecords(xml),entries=[...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)],rows=[];
 for(let k=0;k<records.length;k++){
  const item=records[k],s=entries[k]?.[1].match(/<source url="([^"]+)">([^<]+)<\/source>/);
  if(!s||!item.title||!item.link?.startsWith('https://news.google.com/'))continue;
  const host=new URL(s[1]).hostname;
  if(sites.length&&!sites.some(domain=>host===domain||host.endsWith('.'+domain)))continue;
  if(!sites.length&&specific&&!host.endsWith('.'+id.toLowerCase()))continue;
  const name=cleanNewsText(s[2]),title=cleanNewsText(item.title).replace(new RegExp(' - '+name.replace(/[.*+?^$()|[\]\\]/g,'\\$&')+'$'),'');
  const at=Date.parse(item.pubDate);if(!at||at>Date.now()+60000||Date.now()-at>7*86400000)continue;
  rows.push({title,name,at,url:item.link});
 }
 return {rows:rows.sort((a,b)=>b.at-a.at).slice(0,18),label:us?'U.S. publishers · Last 7 days':specific?'Local publisher domains · Last 7 days':'Local edition · May include international publishers',checked:Date.now()};
}
export async function coverage(id,us){
 if(!places[id])throw Error();
 const key=id+us,old=cache.get(key);
 if(old&&Date.now()<old.until)return old.value;
 if(busy>=6)throw Error();busy++;
 const value=pull(id,us).finally(()=>busy--);cache.set(key,{until:Date.now()+60000,value});return value;
}