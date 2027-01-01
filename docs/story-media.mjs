// Only accept a publisher's own syndicated image. No article fetches, open proxy,
// HTML injection, private wire content in searches or images borrowed from other stories.
const roots={
 abcnews:['s.abcnews.com/images/'],
 bbc:['ichef.bbci.co.uk/'],mideast:['ichef.bbci.co.uk/'],
 err:['s.err.ee/photo/'],guardian:['i.guim.co.uk/img/'],
 defense:['one.sightlinemg.com/wp-content/uploads/'],
 usni:['news.usni.org/wp-content/uploads/'],naval:['www.navalnews.com/wp-content/uploads/'],
 dot:['www.whitehouse.gov/wp-content/uploads/'],
 wallstreetcn:['wpimg-wscn.awtmt.com/','image.wscn.net/']
};
const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',hellip:'…',ndash:'–',mdash:'—',bull:'•',pound:'£',euro:'€',yen:'¥',percnt:'%',times:'×'};
function decode(s){
 return s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]+);/gi,(ent,key)=>{
  if(key[0]!=='#')return Object.hasOwn(named,key)?named[key]:ent;
  const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));
  return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):' ';
 });
}
function field(xml,key){
 return xml.match(new RegExp('<'+key+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+key+'\\s*>','i'))?.[1]?.trim()||'';
}
function markup(s){
 return decode(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1'));
}
function clean(s){
 return decode(markup(String(s||'').slice(0,12000))
  .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<!--[\s\S]*?-->/g,' ').replace(/<[^>]+>/g,' '))
  .replace(/[\u0000-\u001f\u007f\s]+/g,' ').trim();
}
export function imageURL(value,id){
 if(typeof value!=='string'||!value||value.length>1600||!Object.hasOwn(roots,id))return '';
 try{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.port||!roots[id].some(r=>(u.hostname+u.pathname).startsWith(r))||
     !/\.(?:jpe?g|png|webp|avif)$/i.test(u.pathname)||/\/(?:spacer|pixel|logo|default|avatar)[-_./]/i.test(u.pathname))return '';
  u.hash='';
  return u.href;
 }catch{return ''}
}
const key=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
export function excerpt(text,title){
 let s=clean(text).replace(/\s*(?:Continue reading(?:\.{3}|…)?|Read more(?:\.{3}|…)?|The post .{1,600} appeared first on .{1,120})\s*$/i,'').trim();
 if(!s||!key(s)||key(title).includes(key(s))||/^https?:\/\/\S+$/.test(s))return '';
 if(s.startsWith(title))s=s.slice(title.length).replace(/^[\s·:—-]+/u,'');
 const limit=/[\u3400-\u9fff]/u.test(s)?190:460;
 if(s.length<=limit)return s;
 const part=s.slice(0,limit);
 const end=Math.max(...['. ','! ','? ','。','！','？'].map(c=>part.lastIndexOf(c)));
 if(end>limit*.38)return part.slice(0,end+1);
 return part.replace(/[\ud800-\udbff]$/,'').replace(/\s+\S{0,28}$/u,'').trimEnd()+'…';
}
function photo(xml,id){
 if(!Object.hasOwn(roots,id))return;
 const choices=[];
 const body=markup(xml);
 for(const [tag,type] of body.matchAll(/<(media:content|media:thumbnail|enclosure|img)\b[^>]{0,6500}>/gi)){
  const attr=name=>tag.match(new RegExp('\\s'+name+'\\s*=\\s*["\\x27]([^"\\x27]+)["\\x27]','i'))?.[1];
  const src=imageURL(attr(type.toLowerCase()==='img'?'src':'url'),id);
  const width=Number(attr('width')||attr('data-wscnw')||0),height=Number(attr('height')||attr('data-wscnh')||0);
  if(!src||!Number.isFinite(width)||width>16000||width&&width<64||height&&height<50)continue;
  if(choices.some(v=>v.src===src))continue;
  choices.push({src,width});
  // Keep the first illustration from a multi-image article.
  if(type.toLowerCase()==='img'||choices.length>=10)break;
 }
 if(!choices.length)return;
 choices.sort((a,b)=>a.width-b.width);
 const lead=choices.find(v=>v.width>=900)||choices.at(-1);
 const small=choices.find(v=>v.width>=240)||lead;
 const credit=clean(field(xml,'media:credit')).slice(0,150);
 return {...lead,...(lead.src!==small.src?{small:small.src}:{}),...(credit?{credit}:{})};
}
export function metadata(body,title,id){
 if(id==='baltic'||id==='straits'){
  const outlet=clean(field(body,'source')).slice(0,96);
  return outlet?{outlet}:{};
 }
 const detail=excerpt(field(body,'description'),title);
 const image=photo(body,id);
 return {...(detail?{detail}:{}),...(image?{image}:{})};
}
export function safeMetadata(record,id){
 const detail=excerpt(record.detail,record.title);
 const outlet=['baltic','straits'].includes(id)?clean(record.outlet).slice(0,96):'';
 const m=record.image,src=imageURL(m?.src,id);
 return {...(detail?{detail}:{}),...(outlet?{outlet}:{}),...(src?{image:{
  src,small:imageURL(m.small,id),width:Number.isFinite(m.width)?m.width:0,credit:clean(m.credit).slice(0,150)
 }}:{})};
}
// Join only by an exact, publisher-supplied URL. An omitted RSS item cannot
// shift images onto the next story.
export function addRSSMedia(items,xml,id){
 const byLink=new Map(items.map(i=>[i.url,i]));
 for(const [,body] of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)){
  let link;
  try{link=new URL(markup(field(body,'link'))).href}catch{continue}
  const item=byLink.get(link);
  if(item)Object.assign(item,metadata(body,item.title,id));
 }
 return items;
}
