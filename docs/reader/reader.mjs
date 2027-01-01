import {fitList,observeList,fitCoverage,headline,preview,visual,hero,sourceNote,watchFor,linkReports,setupDensity,compact,reconcile,storyKey,factStrip} from '../news-cards.mjs?v=photo3';
import {sampleSession} from './sample.mjs';
import {breakingTopic} from './news-breaking.mjs';

const $=id=>document.getElementById(id);
function el(type,cls='',value=''){
 const node=document.createElement(type);
 node.className=cls; node.textContent=window.newsText(value);
 return node;
}
const paths={
 search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
 down:'M6 9l6 6 6-6',up:'M6 15l6-6 6 6',left:'M14 6l-6 6 6 6',
 pulse:'M2 12h5l3-9 4 18 3-9h5',bolt:'M14 2L4 14h7l-1 8 10-12h-7z',
 save:'M6 21V5q0-2 2-2h8q2 0 2 2v16l-6-4z',filter:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
 copy:'M9 9h12v12H9zM15 6V3H3v12h3',x:'M6 6l12 12M6 18L18 6',link:'M6 18L18 6M7 6h11v11',
 rise:'M2 17l7-7 4 4 8-9m-7 0h7v7',fall:'M2 7l7 7 4-4 8 9m-7 0h7v-7'
};
function icon(id){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','ico');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',paths[id]);svg.append(path);return svg;
}
document.querySelectorAll('[data-icon]').forEach(i=>i.append(icon(i.dataset.icon)));
const brands={financialjuice:['FinancialJuice','#a995ff'],wallstreetcn:['WallstreetCN','#ffa478'],cnbc:['CNBC','#5dd9ae'],abcnews:['ABC News','#f0c668'],official:['Official releases','#7bb6ff'],dot:['Dot','#ef88b8']};
const brand=id=>brands[id]?.[0]||window.expandedNames?.[id]||id;
const fmt=options=>new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',...options}).format;
const time=fmt({hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),day=fmt({weekday:'short',month:'short',day:'numeric'}),date=fmt({month:'short',day:'numeric',year:'numeric'});
const stamp=i=>Date.parse(i.publishedAt)||Date.parse(i.receivedAt)||0;
const offline=location.protocol==='file:',sample=offline||new URLSearchParams(location.search).has('sample');
const demo=sample?sampleSession():null, now=()=>demo?.clock||Date.now();
const pool=new Map(), reports=new Map(), impacts=new Map(),seen=new Set(), alerted=new Set();
let selected,tab='all',shown=[],items=[],hour,stream,online=false,ready=false,discord='',pending=0,lastStory='',timer,toastTimer;
const saveKey='elf-bookmarks-'+(sample?'sample':'live');
let saved=new Set();
try{saved=new Set(JSON.parse(localStorage.getItem(saveKey)||'[]'))}catch{}
const source=$('source'),query=$('query'),list=$('list'),story=$('story');
const press=(node,state)=>node.setAttribute('aria-pressed',String(state));
function toast(text){
 $('toast').textContent=text; clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>$('toast').textContent='',2300);
}
const byline=i=>i.outlet||i.publisher||brand(i.source);
function publisher(i){
 const p=el('span','publisher',byline(i));
 p.style.setProperty('--tone',brands[i.source]?.[1]||'#abd');return p;
}
function meta(i,full){
 const box=el('div','meta');box.append(publisher(i));
 if(i.urgent){const flag=el('span','flash','Breaking');flag.prepend(icon('bolt'));box.append(flag)}
 if(full)box.append(el('time','',date(stamp(i))+' · '+time(stamp(i))+' ET'));
 return box;
}
function saveButton(button,i){
 const on=saved.has(i.id);
 press(button,on);button.title=on?'Remove bookmark':'Save story';button.setAttribute('aria-label',button.title);
 button.onclick=()=>{
  if(on)saved.delete(i.id);else saved.add(i.id);
  try{localStorage.setItem(saveKey,JSON.stringify([...saved]))}catch{toast('Bookmarks will last for this tab only.')}
  paint();
 };
}
function empty(container,title,info,action,click){
 const msg=el('div','empty');msg.append(el('h3','',title),el('p','',info));
 if(action){const b=el('button','',action);b.onclick=click;msg.append(b)}
 container.replaceChildren(msg);
}
function reset(){
 tab='all';source.value='';query.value='';paint(true);
}
let mobileAnchor;
function jump(i,scroll=true){
 if(!shown.includes(i))reset();
 selected=i.id;seen.add(selected);
 for(const row of list.querySelectorAll('.row')){
  const current=row.dataset.id===selected;
  row.classList.toggle('selected',current);row.classList.toggle('seen',seen.has(row.dataset.id));
  row.firstChild.setAttribute('aria-current',String(current));
  if(current&&scroll)row.scrollIntoView({block:'nearest'});
 }
 if(matchMedia('(max-width:800px)').matches&&list.clientHeight){
  const row=[...list.querySelectorAll('.row')].find(n=>n.offsetTop+n.offsetHeight>list.scrollTop);
  mobileAnchor=row?{id:row.dataset.id,offset:row.offsetTop-list.scrollTop}:null;
 }
 document.body.classList.add('reading');detail();
 if(matchMedia('(max-width:800px)').matches)story.focus({preventScroll:true});
}
function paint(resetView=false){
 const first=list.scrollTop>2?[...list.querySelectorAll('.row')].find(r=>r.offsetTop+r.offsetHeight>list.scrollTop):null;
 const offset=first?first.offsetTop-list.scrollTop:0;
 const focus=document.activeElement.closest('.row')?.dataset.id,markFocus=document.activeElement.classList.contains('mark');
 const prev=new Set(shown.map(i=>i.id));
 const words=query.value.toLowerCase().trim().split(/\s+/);
 const matched=items.filter(i=>(!source.value||i.source===source.value)&&words.every(w=>[i.title,window.newsText(i.title),window.newsText(i.detail||""),i.detail,i.outlet,i.publisher,brand(i.source),...(i.categories||[]),...(i.markets||[])].join(' ').toLowerCase().includes(w)));
 shown=matched.filter(i=>tab==='all'||(tab==='breaking'?i.urgent:saved.has(i.id)));
 $('count').textContent=matched.length;
 $('sourceName').textContent=source.value?brand(source.value):'All sources';
 document.querySelectorAll('[data-tab]').forEach(t=>press(t,t.dataset.tab===tab));
 if(resetView||!shown.some(i=>i.id===selected))selected=shown[0]?.id;
 if(!shown.length)document.body.classList.remove('reading');
 if(resetView||!first)pending=0;
 else pending+=shown.filter(i=>!prev.has(i.id)&&stamp(i)>=stamp(shown.find(i=>prev.has(i.id))||{})).length;
 const existing=new Map([...list.children].map(n=>[n.dataset.id,n]));
 const fragment=[];
 let currentDay,anchor,refocus;
 for(const i of shown){
  const label=day(stamp(i));
  if(currentDay!==label){currentDay=label;fragment.push(el('div','day',label+'  ·  New York'))}
  const active=selected===i.id;
  let row=existing.get(i.id);
  const key=storyKey(i)+'|'+stamp(i)+'|'+compact();
  if(row?._key!==key){
   row=el('div','row');row.dataset.id=i.id;row._key=key;
   const pick=el('button','pick'),mark=el('button','mark');
   const text=el('span','cardBody'),info=meta(i);
   info.append(el('time','',time(stamp(i))));
   text.append(el('span','title',headline(i)));
   if(!compact()){
    const desc=preview(i);if(desc)text.append(desc);
    text.append(visual(i,'thumb',byline(i)));
   }
   pick.append(info,text);
   pick.onclick=()=>jump(row._item,false);
   mark.append(icon('save'));row.append(pick,mark);
  }
  row._item=i;row.classList.toggle('selected',active);row.classList.toggle('seen',seen.has(i.id));
  const pick=row.firstChild,mark=row.lastChild;
  pick.setAttribute('aria-current',String(active));
  saveButton(mark,i);fragment.push(row);
  if(i.id===first?.dataset.id)anchor=row;
  if(i.id===focus)refocus=markFocus?mark:pick;
 }
 reconcile(list,fragment);fitList(list);
 if(resetView)list.scrollTop=0;else if(anchor)list.scrollTop=anchor.offsetTop-offset;
 refocus?.focus({preventScroll:true});
 $('newItems').hidden=!pending;$('newItems').textContent='↑  '+pending+' new';
 if(!shown.length){
  if(!ready)empty(list,online?'Receiving headlines…':'Waiting for the news service','You can explore a sample session while the feed connects.','View sample',()=>$('sample').click());
  else if(!items.length)empty(list,'No headlines yet','New stories will appear here automatically.');
  else if(tab==='saved'&&!saved.size)empty(list,'No saved stories','Use the bookmark on any headline to find it here while it’s in the feed.','Browse all news',reset);
  else empty(list,tab==='breaking'?'No breaking stories':'No matching stories','Try another source or search term.','Show all news',reset);
 }
 detail();
}
const excerpts=new Map();
async function showExcerpt(i,heading){
 let entry=excerpts.get(i.source);
 if(!entry||entry.until<Date.now()){
  entry={until:Date.now()+60000,promise:(window.sessionFetch||fetch)('/excerpts/'+i.source).then(res=>res.json()).then(rows=>new Map(rows)).catch(()=>new Map())};
  excerpts.set(i.source,entry);
 }
 const description=(await entry.promise).get(i.id);
 if(description&&heading.isConnected&&i.id===selected)heading.after(el('p','lead',description));
}
function detail(){
 const at=shown.findIndex(i=>i.id===selected),i=shown[at];
 $('position').textContent=i?(at+1)+' of '+shown.length:'';
 $('prev').disabled=at<=0;$('next').disabled=at<0||at===shown.length-1;
 for(const id of ['copy','size','bookmark'])$(id).disabled=!i;
 if(!i){lastStory='';press($('bookmark'),false);empty(story,'Select a headline','Story details and available market analysis will appear here.');return}
 saveButton($('bookmark'),i);
 const old=lastStory===i.id?story.scrollTop:0;
 lastStory=i.id;
 const article=el('article'),impact=impacts.get(i.id),brief=impact?.brief;
 const key=i.id+'|'+stamp(i)+'|'+storyKey(i)+'|'+shown.length+'|'+tab+'|'+source.value+'|'+query.value;
 if(story.firstElementChild?._storyKey===key)return;
 article._storyKey=key;
 const picture=hero(i,byline(i));
 article.append(meta(i,true),el('h2','',headline(i)));
 const stats=factStrip(i);
 if(stats)article.append(stats);
 article.append(picture);
 if(i.detail&&!stats)article.append(el('p','lead',i.detail));
 else if(!stats&&!i.related?.length&&!watchFor(i)&&!brief&&!i.analysis?.rationale)article.append(el('p','sourceNote',sourceNote(i)));
 if(!i.detail&&!sample&&!window.publicWire&&['abcnews','cnbc'].includes(i.source))showExcerpt(i,picture);
 if(!i.detail&&i.analysis?.rationale&&i.analysis.rationale!==i.title)article.append(el('p','lead',i.analysis.rationale));
 const actions=el('div','actions');
 if(sample)actions.append(el('span','sampleTag','Sample'));
 if(i.source==='financialjuice'&&!sample)actions.append(el('span','tag','Discord'));
 if(i.sol)actions.append(el('span','tag','Sol 6.2 · '+[i.sol.category,...i.sol.assets].join(' · ')));
 for(const tag of [...new Set([...(i.categories||[]),...(i.markets||[])])].slice(0,6))if(typeof tag==='string')actions.append(el('span','tag',tag));
 const links=new Set();
 for(const s of [...(i.sources||[]),i]){
  let url;try{url=new URL(s.url)}catch{continue}
  if(url.protocol!=='https:'||url.username||url.password||links.has(url.href))continue;
  links.add(url.href);
  const a=el('a','',s.name||('Open '+(i.source==='financialjuice'&&url.hostname==='discord.com'?'in Discord':byline(i))));
  a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.append(icon('link'));actions.append(a);
 }
 if(actions.childElementCount)article.append(actions);
 if(impact){
  const block=el('section','block'),heading=el('h3','','Market impact');
  heading.prepend(icon('pulse'));heading.append(el('small','',sample?'Illustrative':'AI analysis'));block.append(heading);
  if(brief?.summary&&brief.summary!==i.detail)block.append(el('p','lead',brief.summary));
  const grid=el('div','analysis');
  for(const [key,label,cls,symbol] of [['crude','Crude oil'],['indices','Indices'],['markets','Markets'],['currencies','Currencies'],['headwinds','Headwinds','negative','fall'],['tailwinds','Tailwinds','positive','rise'],['uncertainty','Watch']]){
   if(!brief?.[key])continue;
   const b=el('b',cls,label);if(symbol)b.prepend(icon(symbol));
   grid.append(b,el('p','',brief[key]));
  }
  block.append(brief?grid:el('p','lead',impact.status==='pending'?'Analyzing market impact…':impact.status==='limited'?'Analysis paused at the usage limit.':'No analysis available for this event.'));
  article.append(block);
 }
 const check=watchFor(i);
 if(check&&!brief?.uncertainty){
  const block=el('section','block checkpoints');
  block.append(el('h3','','What to verify'),el('p','',check));article.append(block);
 }
 const related=i.related||[];
 const others=related.length?related:shown.filter(x=>x.source===i.source&&x.id!==i.id).sort((a,b)=>Math.abs(stamp(a)-stamp(i))-Math.abs(stamp(b)-stamp(i))).slice(0,4);
 if(others.length){
  const section=el('section','block related');section.append(el('h3','',related.length?'Related reporting':'More from '+(i.publisher||brand(i.source))));
  for(const x of others){
   const b=el('button');b.append(el('time','',(day(stamp(x))===day(stamp(i))?'':date(stamp(x))+' ')+time(stamp(x))),el('span','relatedTitle',headline(x)),visual(x,'related',byline(x)));
   if(related.length)b.querySelector('.relatedTitle').prepend(publisher(x));
   b.onclick=()=>jump(x);section.append(b);
  }
  article.append(section);
 }
 story.replaceChildren(article);story.scrollTop=old;
}
function health(){
 $('health').classList.toggle('online',online&&!sample);
 $('feedStatus').textContent=sample?'Example':window.publicWire?'Public wire':online?(discord==='connected'?'Connected':'Check Discord'):'Connecting';
 $('health').setAttribute('aria-label','News sources · '+$('feedStatus').textContent);
 $('retry').hidden=sample;
 $('sources').replaceChildren();
 for(const [id,s] of reports){
  const row=el('div','',brand(id));
  const value=sample?'Sample':!online?'Offline':s.status==='error'?'Unavailable':id==='financialjuice'?'Discord · '+discord:s.fetchedAt?'Checked '+time(new Date(s.fetchedAt))+' ET':'Connected';
  row.append(el('span','',value));$('sources').append(row);
 }
}
function overview(){
 $('clock').textContent=time(now())+' ET';
 const end=Number(hour?.end);
 $('interval').textContent=end?(now()-end>3700000?date(end)+' · ':'')+time(end-3600000)+'–'+time(end)+' ET':'';
 $('summary').textContent=hour?.brief?.summary||({empty:'No headlines arrived during this hour.',pending:'Preparing the previous hour’s brief…',limited:'Hourly analysis paused at the usage limit.'}[hour?.status]||(hour?'The brief for this hour is unavailable.':'Waiting for the next hourly brief.'));
 const bins=Array(30).fill(0);
 for(const i of items){const bin=29-Math.floor((now()-stamp(i))/120000);if(bin>=0&&bin<30)bins[bin]++}
 $('bars').replaceChildren(...bins.map((n,k)=>{
  const bar=el('span',n?'':'zero');bar.style.height=100*n/Math.max(1,...bins)+'%';
  bar.title=time(now()-(30-k)*120000)+' ET · '+n;return bar;
 }));
 $('volume').textContent=bins.reduce((a,b)=>a+b,0)+' headlines';
}
function update(){
 const current=shown.find(i=>i.id===selected);
 const unique=new Map();
 for(const rows of pool.values())for(const i of rows)unique.set(i.id,i);
 if(current&&!unique.has(selected))unique.set(selected,current);
 items=[...unique.values()].sort((a,b)=>stamp(b)-stamp(a));
 const labels=new Map((hour?.brief?.classifications||[]).map(t=>[t.title.toLowerCase(),t]));
 for(const i of items){
  const rows=impacts.get(i.id)?.brief?.classifications;
  i.sol=rows?.find(t=>t.at===stamp(i)&&t.source===i.source)||labels.get(i.title.replace(/https?:\/\/\S+|<[@#][^>]*>/gu,'').replace(/\s+/gu,' ').trim().slice(0,500).toLowerCase());
 }
 for(const i of items){
  const impact=impacts.get(i.id);
  i.urgent=sample?i.urgent:Boolean(impact||breakingTopic(i));
  // An event's items may contain the very same sample object. Only attach the display fields.
  i.impact=impact?{status:impact.status,brief:impact.brief}:undefined;
 }
 linkReports(items);
 const options=[...reports.keys()].sort();
 if(source.options.length!==options.length+1||options.some((id,k)=>source.options[k+1]?.value!==id)){
  const old=source.value;
  source.replaceChildren(new Option('All sources',''),...options.map(id=>new Option(brand(id),id)));
  source.value=old;
 }
 if(ready&&!sample){
  const fresh=items.find(i=>i.urgent&&!alerted.has(i.id)&&Math.abs(now()-stamp(i))<=300000);
  if(fresh){
   $('popup').hidden=false;
   const b=$('alertOpen'),summary=preview(fresh);
   b.replaceChildren(el('strong','','Breaking · '+byline(fresh)),el('span','popupHeadline',headline(fresh)),visual(fresh,'thumb',byline(fresh)));
   if(summary)b.append(summary);
   fitCoverage(b,[{box:b,item:fresh,heading:b.querySelector('.popupHeadline'),copy:summary}],'alert');
   $('alertOpen').onclick=()=>{
    $('popup').hidden=true;
    const item=items.find(i=>i.id===fresh.id);
    if(item)jump(item);else toast('Story has left the feed.');
   };
  }
 }
 for(const i of items)if(i.urgent)alerted.add(i.id);
 if(alerted.size>5000)for(const id of alerted)if(!unique.has(id))alerted.delete(id);
 ready=true;health();overview();paint();
}
function receive(data){
 hour=data.hour;impacts.clear();
 for(const impact of data.impacts||[])for(const i of impact.items||[])if(!impacts.has(i.id))impacts.set(i.id,impact);
 clearTimeout(timer);update();
}
function connect(){
 stream?.close();
 stream=window.sessionWire?window.sessionWire():new EventSource('/events');
 for(const name of ['hello','heartbeat'])stream.addEventListener(name,e=>{
  online=true;discord=JSON.parse(e.data).discord;$('notice').hidden=true;health();
 });
 stream.addEventListener('source',e=>{
  const {source:s,items:rows}=JSON.parse(e.data);
  reports.set(s.id,s);
  if(s.status==='ok'||rows.length||!pool.has(s.id))pool.set(s.id,rows);
  clearTimeout(timer);timer=setTimeout(update,100);
 });
 stream.addEventListener('brief',e=>receive(JSON.parse(e.data)));
 stream.onerror=()=>{
  online=false;health();
  $('notice').hidden=false;$('notice').textContent=ready?'Connection lost. Showing the last received headlines while reconnecting.':'Waiting for SessionPath News on this PC. Retrying automatically.';
 };
}
function report(open){$('report').hidden=!open;$('health').setAttribute('aria-expanded',String(open))}
$('health').onclick=()=>report($('report').hidden);
document.addEventListener('click',e=>{if(!e.target.closest('.connections'))report(false)});
$('retry').onclick=()=>{report(false);connect()};
$('collapse').onclick=()=>{
 const closed=$('overview').classList.toggle('folded'),b=$('collapse');
 b.setAttribute('aria-expanded',String(!closed));b.title=(closed?'Expand':'Collapse')+' hourly brief';b.setAttribute('aria-label',b.title);
};
$('dismiss').onclick=()=>$('popup').hidden=true;
$('newItems').onclick=()=>{list.scrollTop=0;pending=0;$('newItems').hidden=true};
list.onscroll=()=>{if(list.scrollTop<2){pending=0;$('newItems').hidden=true}};
for(const button of document.querySelectorAll('[data-tab]'))button.onclick=()=>{tab=button.dataset.tab;paint(true)};
source.onchange=query.oninput=()=>paint(true);
$('size').onclick=()=>press($('size'),story.classList.toggle('large'));
$('back').onclick=()=>{document.body.classList.remove('reading');
 if(mobileAnchor){
  const row=[...list.querySelectorAll('.row')].find(n=>n.dataset.id===mobileAnchor.id);
  if(row)list.scrollTop=row.offsetTop-mobileAnchor.offset;
  mobileAnchor=null;
 }
 list.focus({preventScroll:true})};
function step(delta){
 const item=shown[shown.findIndex(i=>i.id===selected)+delta];
 if(item)jump(item);
}
$('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1);
$('copy').onclick=async()=>{
 const item=shown.find(i=>i.id===selected);
 const link=story.querySelector('a');
 try{await navigator.clipboard.writeText((sample?'[Sample] ':'')+item.title+(link?'\n'+link.href:''));toast(link?'Headline and link copied':'Headline copied')}
 catch{toast('Select the headline to copy it manually.')}
};
document.addEventListener('keydown',e=>{
 if(e.metaKey||e.ctrlKey||e.altKey||e.target.closest('select,option'))return;
 if(e.key==='Escape'){
  if(!$('report').hidden)report(false);
  else if(!$('popup').hidden)$('popup').hidden=true;
  else if(e.target===query&&!query.value)query.blur();
  else $('back').click();
  return;
 }
 if(e.target===query)return;
 if(e.key==='/'){e.preventDefault();$('back').click();query.focus()}
 if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();step(e.key==='ArrowDown'?1:-1)}
});
observeList(list);
setupDensity(()=>paint());
press($('sample'),sample);press($('live'),!sample);
$('sampleBanner').hidden=!sample;
$('sample').onclick=()=>{if(!sample)location.search='?sample=1'};
$('live').onclick=()=>{if(offline)window.open('http://127.0.0.1:4197/reader/','_blank','noopener');else if(sample)location.search=''};
if(offline)document.querySelector('.identity').href='http://127.0.0.1:4197/sessionpath/';
if(sample){
 for(const i of demo.items){reports.set(i.source,{});if(!pool.has(i.source))pool.set(i.source,[]);pool.get(i.source).push(i)}
 receive(demo);
}else{
 health();paint();connect();setInterval(overview,15000);
 window.addEventListener('pagehide',()=>stream.close());
 window.addEventListener('pageshow',e=>{if(e.persisted)connect()});
}
