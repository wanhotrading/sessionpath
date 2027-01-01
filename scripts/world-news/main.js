import {fitList,observeList,fitCoverage,visual,preview,hero,factStrip,sourceNote,sourceLabel,headline,watchFor,linkReports,compact,setupDensity,reconcile,storyKey,topic} from '../../docs/news-cards.mjs';
import {narrator,caption,level,focusPlace} from './broadcast.js';
import {setupRanking} from './rank.js';
import {breakingReview,fullscreen} from './review.js';
import {all,by,tag,highlight} from './geo.js';
import {mount,flag} from './globe.js';
import {sampleSession} from '../../docs/reader/sample.mjs';
import {breakingTopic} from '../../docs/reader/news-breaking.mjs';
const $=id=>document.getElementById(id),el=(tag,s='',cls='')=>{const n=document.createElement(tag);n.textContent=window.newsText(s);n.className=cls;return n};
const btn=(s,fn,cls)=>{const b=el('button',s,cls);b.onclick=fn;return b};
const link=(s,url)=>{const a=el('a',s);if(/^https:\/\//.test(url)){a.href=url;a.target='_blank';a.rel='noopener noreferrer'}return a};
const file=location.protocol==='file:',sample=file||location.search.includes('sample'),demo=sample?sampleSession():null,now=()=>demo?.clock||Date.now();
const time=(t,secs=false)=>new Date(t).toLocaleTimeString('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',...(secs?{second:'2-digit'}:{})});
const date=t=>new Date(t).toLocaleDateString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric'});
const since=t=>{let v=Math.floor((now()-t)/60000);return !t?'—':v<1?'Now':v<60?v+'m':v<1440?Math.floor(v/60)+'h':Math.floor(v/1440)+'d'};
const money=v=>v<1?'$'+Math.round(v*1000)+'K':v>=1000?'$'+(v/1000).toFixed(2)+'B':'$'+v.toFixed(1)+'M';
const names={...window.expandedNames,cnbc:'CNBC',financialjuice:'FinancialJuice',official:'Official',dot:'Dot',wallstreetcn:'WallstreetCN',abcnews:'ABC News'};
const arrivals=new Map(),feeds=new Map(),reports=new Map(),known=new Set(),panel=$('panel'),inside=$('inside'),list=$('list');
let historyHours=[],items=[],shown=[],hour,impacts=[],connected=false,discord='Connecting',first=true,active,profile,page='',filter='',tour,timer,coverageTimer,epoch=0,repaint,flat=false;
function stars(){
 const b=$('stars'),w=b.width=b.clientWidth,h=b.height=b.clientHeight,g=b.getContext('2d');
 let seed=92;const random=()=>((seed=seed*16807%2147483647)/2147483647);
 for(let i=0;i<w*h/820;i++){const size=random()**4*1.3+.32;g.fillStyle='rgba(193,218,255,'+(random()*.48+.12)+')';g.fillRect(random()*w,random()*h,size,size)}
}
new ResizeObserver(stars).observe($('stars'));
const voice=narrator();
const map=mount(c=>country(c),i=>story(i),stop);
let resumeTour=false,tourIndex=0,tourStory;
function stop(){voice.stop();$('cinemaPause').textContent='Resume tour';clearTimeout(tour);tour=0;$('tour').textContent='▷  News tour';$('tour').setAttribute('aria-pressed','false')}
function openPanel(){clearTimeout(coverageTimer);epoch++;panel.hidden=false;inside.replaceChildren();panel.scrollTop=0;map.refresh()}
function close(reset=false,redraw=true){
 clearTimeout(coverageTimer);epoch++;panel.hidden=true;profile=null;active=null;page='';stop();map.focus(null);if(redraw)map.set(shown);if(reset)map.reset();
 list.querySelector('.active')?.classList.remove('active');
}
$('close').onclick=$('reset').onclick=()=>review.active()?showAlert(review.active()):close(true);
for(const id of ['globe','flat'])$(id).onclick=()=>{
 flat=id==='flat';$('globe').setAttribute('aria-pressed',String(!flat));$('flat').setAttribute('aria-pressed',String(flat));map.mode(flat);
 if(profile)focusCountry(profile);else if(active?.ids[0])map.focus(by[active.ids[0]],1.6);
};
function placeButton(c){const b=btn(c.n,()=>country(c));b.prepend(flag(c.id));return b}
function focusCountry(c){
 const links=[...new Set([...(c.us?['US']:[]),...(c.exports?.partners||[]).slice(0,3).map(a=>a[0])])].filter(k=>by[k]&&k!==c.id);
 map.focus(c,['US','RU','AU','CN','CA','BR'].includes(c.id)?1.55:2.65,links);
}
function block(title,text){inside.append(el('h3',title));if(text)inside.append(el('p',text))}
function line(k,v){const row=el('div','','line');row.append(el('span',k),el('strong',v));inside.append(row)}
function country(c,tab='Profile',move=true){
 stop();profile=c;active=null;page=tab;openPanel();if(move)focusCountry(c);
 $('matches').hidden=true;$('find').value='';
 const heading=el('h2',c.n,'pTitle');heading.prepend(flag(c.id));inside.append(heading,el('small',[c.region,c.capital,c.fx].filter(Boolean).join('  ·  ')));
 const tabs=el('div','','tabs');
 for(const n of ['Profile','Local','U.S. reports'])tabs.append(btn(n,()=>country(c,n,false),n===tab?'active':''));
 inside.append(tabs);
 const related=items.filter(i=>i.ids.includes(c.id));
 if(tab!=='Profile'){
  const target=el('div','Checking publishers…');inside.append(target);
  const own=related.filter(i=>tab==='Local'?c.id==='US'&&['abcnews','cnbc'].includes(i.source)||c.id==='CN'&&i.source==='wallstreetcn':['abcnews','cnbc'].includes(i.source));
  if(own.length){block('From your wire');for(const i of own)inside.append(row(i,true))}
  if(sample){target.textContent='Local and U.S. publisher feeds are available in Live mode.';return}
  const generation=epoch;
  async function refresh(){
   try{
    const r=await (window.sessionFetch||fetch)('/coverage/'+c.id+'/'+(tab==='Local'?'local':'us'),{signal:AbortSignal.timeout(12000)});
    if(!r.ok)throw Error();const data=await r.json();if(generation!==epoch)return;
    const nodes=[el('small',data.label+' · Checked '+time(data.checked)+' ET')];
    for(const i of data.rows){
     const a=link('',i.url);a.className='coverage';a.append(el('small',i.name+' · '+since(i.at)+' ↗'));
     const b=el('b');b.dir='auto';highlight(b,tag(i));a.append(b);nodes.push(a);
    }
    if(!data.rows.length)nodes.push(el('p','No recent articles found in this edition.'));
    target.replaceChildren(...nodes);
   }catch{if(generation!==epoch)return;if(!target.querySelector('a'))target.replaceChildren(el('p',window.publicWire?'Connect this PC for publisher feeds.':'Publisher feed unavailable. Retrying in one minute.'),link('Search news ↗','https://news.google.com/search?hl=en-US&gl=US&ceid=US:en&q='+encodeURIComponent(c.n+(tab==='Local'?' site:.'+c.id.toLowerCase(): ' (site:apnews.com OR site:cnbc.com OR site:abcnews.go.com)'))));else target.querySelector('small').textContent='Last check failed · Showing earlier coverage'}
   if(generation===epoch)coverageTimer=setTimeout(refresh,60000);
  }
  refresh();return;
 }
 if(related.length){
  block(related.length+(related.length===1?' mention':' mentions')+' on the wire');inside.append(row(related[0],true));
  if(related.length>1)inside.append(btn('See all mentions →',()=>{filter='';$('source').value='';$('search').value=c.n;paint(true);close()} ,'more'));
 }else inside.append(el('p','No current mentions on your wire. Check local coverage.'));
 block('Economic background · Archive',c.summary?c.summary[0].toUpperCase()+c.summary.slice(1)+'.':c.region);
 if(c.us){
  block('U.S. goods trade · 2024');
  line('U.S. imports from here',money(c.us[0]));line('U.S. exports here',money(c.us[1]));
  inside.append(link('U.S. Census Bureau ↗','https://www.census.gov/foreign-trade/balance/c'+c.us[2]+'.html'));
 }
 const shared=c.groups?.filter(n=>by.US.groups.includes(n));
 if(shared?.length&&c.id!=='US')block('Shared forums in the U.S. profile',shared.join(' · '));
 if(c.groups?.length)block('Groups in the archived profile',c.groups.join(' · '));
 for(const [k,label,goods] of [['exports','Export destinations',c.goods],['imports','Import origins',c.buy]]){
  const data=c[k];if(!data?.partners.length)continue;
  block(label+' · '+data.year,goods);const div=el('div','','partners');
  for(const [id,pct] of data.partners){
   const b=by[id]?placeButton(by[id]):el('span',id);b.append(' '+pct+'%');div.append(b);
  }inside.append(div);
 }
 if(c.neighbors.length){block('Land neighbors');const div=el('div','','partners');for(const k of c.neighbors)div.append(placeButton(by[k]));inside.append(div)}
 if(c.path)inside.append(link('Archived World Factbook ↗','https://github.com/factbook/factbook.json/blob/master/'+c.path));
 inside.append(el('p','Trade shares show exposure to changes in demand and supply. Lines connect leading export destinations and the U.S. where data is available.','note'));
}
const ranks=setupRanking({now,names,sample,open:story,refresh:()=>paint(true)});
function titleInto(el,i){
 const title=headline(i);highlight(el,title===i.title?i:{...i,title});
}
function row(i,mini=false){
 const b=btn('',()=>story(b._item),mini?'coverage':'row'+(i.id===active?.id?' active':''));
 b.dataset.id=i.id;b._item=i;const m=el('div','','meta'),c=focusPlace(i);
 if(c){m.append(...(c.channel?[]:[flag(c.id)]),el('em',c.n.length>19?c.id:c.n))}
 const name=sourceLabel(i,names),publisher=el('span',name,'cardSource');
 publisher.title=name;
 m.append(publisher,el('time',time(i.at)+' · '+since(i.at)));
 const title=el('b'),body=el('span','','cardBody');titleInto(title,i);
 body.append(title);
 if(mini||!compact()){
  const summary=preview(i);if(summary)body.append(summary);
  body.append(visual(i,'thumb',name));
 }
 b.append(m,body);
 const tags=el('div','','tags');
 const manual=ranks.get(i);
 if(i.codex)tags.append(el('span',i.codex.score+' / 100 · '+i.codex.assets.join(' · '),'ai'));
 if(manual)tags.append(el('span','Codex #'+manual.rank,'ai'));
 if(i.urgent)tags.append(el('span','Breaking','hot'));
 if(i.pick)tags.append(el('span',(sample?'Sample':'Sol')+' · '+i.pick.level,'ai'));
 else if(i.impact?.brief)tags.append(el('span',sample?'Sample impact':'Sol analysis','ai'));
 if(i.analysis)tags.append(el('span',(i.pick?'':'Sol · ')+i.analysis.category,'ai'));
 if(i.change)tags.append(el('span',i.change,'watch'));
 for(const k of i.assets)tags.append(el('span',k));
 if(!tags.childElementCount&&!compact())tags.append(el('span',topic(i)[2],'topic'));
 if(tags.children.length)b.append(tags);return b;
}
function story(i,move=true){
 stop();profile=null;page='story';active=i;openPanel();map.set(shown,i);
 if(move&&(!review.active()||follow||review.active().id!==i.id))map.focus(focusPlace(i)||null,review.active()?alertZoom(focusPlace(i)):1.8);
 for(const b of list.children)b.classList.toggle('active',b.dataset.id===i.id);
 const name=sourceLabel(i,names);
 const info=el('small',name+'  ·  '+date(i.at)+'  ·  '+time(i.at,true)+' ET','storySource');
 inside.append(info);
 const h=el('h2');titleInto(h,i);inside.append(h);
 const actions=el('div','','storyActions');
 if(i.url&&/^https:\/\//i.test(i.url))actions.append(link((i.source==='financialjuice'&&/^https:\/\/discord\.com\//i.test(i.url)?'Open in Discord':'Original report')+' ↗',i.url));
 if(window.speechSynthesis)actions.append(btn('Read headline',()=>voice.say(i,true),'more'),btn('Stop audio',voice.stop,'more'));
 if(actions.childElementCount)inside.append(actions);
 const stats=factStrip(i);
 if(stats)inside.append(stats);
 const picture=hero(i,name);
 inside.append(picture);
 if(i.detail&&!stats)inside.append(el('p',i.detail,'sourceLead'));
 else if(!stats&&!i.related?.length&&!watchFor(i)&&!i.impact?.brief&&!i.pick&&!i.codex)inside.append(el('p',sourceNote(i),'sourceNote'));
 if(i.assets.length){
  const assets=el('div','','marketList');
  assets.append(el('span','Markets to watch'));
  for(const k of i.assets)assets.append(el('strong',k));
  inside.append(assets);
 }
 if(i.ids.length){block('Places mentioned');const div=el('div','','places');for(const id of i.ids)div.append(placeButton(by[id]));inside.append(div)}
 const manual=ranks.get(i);
 if(i.codex){
  const a=i.codex;
  block('Codex · '+a.score+' / 100 · '+a.category,[a.novelty+' · group '+a.group,a.assets.join(' / '),a.direction,a.confidence+' confidence'].join(' · '));
  for(const key of ['mechanism','immediate','delayed','headwinds','tailwinds','invalidate'])block(key,a[key]);
 }
 if(manual)block('Codex · #'+manual.rank,manual.note);
 if(i.analysis)block('Sol 6.2 · '+i.analysis.category,i.analysis.assets.join(' · ')||'No clear instrument link.');
 if(i.pick)block((sample?'Illustrative':'Sol 6.2')+' · '+i.pick.level+' · '+i.pick.assets.join(' / '),i.pick.why);
 if(i.change)block('Signal to verify','“'+i.change.toLowerCase()+'” appears in this headline. Check for an update or denial from the original source.');
 const earlier=items.filter(x=>x.at<i.at&&x.id!==i.id&&x.ids.some(id=>i.ids.includes(id))&&x.assets.some(k=>i.assets.includes(k))).slice(0,3);
 const a=i.impact?.brief;
 if(a){
  block(sample?'Illustrative analysis':'Sol 6.2 · Event analysis',a.summary);
  for(const [k,n] of [['crude','Crude oil · WTI / Brent'],['indices','Indices · NQ / ES'],['markets','Markets'],['currencies','FX and dollar'],['headwinds','Headwinds'],['tailwinds','Tailwinds'],['uncertainty','What to verify']])if(a[k])block(n,a[k]);
 }else if(i.impact)block('Event analysis',i.impact.status==='pending'?'Sol is reviewing this event…':'Unavailable for this event.');
 const watch=watchFor(i);
 if(!a?.uncertainty&&!i.codex?.invalidate&&(watch||i.assets.length))
  block('What to verify',watch||(i.assets.includes('Crude')?'Check production, export volumes and delivery dates against the previous report.':i.assets.includes('Treasuries')?'Compare the release with forecasts and the moves in short and long Treasury yields.':'Check the original source for confirmation and revisions.'));
 const related=i.related||[];
 if(related.length){block('Related reporting');for(const x of related)inside.append(row(x,true))}
 else if(earlier.length){block('Earlier · Same country and market');for(const x of earlier)inside.append(row(x,true))}
 if(!sample){
  const receipt=el('details','','timing');receipt.append(el('summary','Source and delivery times'));
  const record=arrivals.get(i.id),checked=Date.parse(reports.get(i.source)?.fetchedAt);
  if(checked)receipt.append(el('p',(i.source==='financialjuice'?'Latest Discord snapshot':'Source last checked')+' · '+date(checked)+' '+time(checked,true)+' ET','note'));
  if(record){
   const seconds=Math.round((record.time-i.at)/1000);
   receipt.append(el('p',record.baseline?'Already present when this feed opened. First delivery time unknown.':'First seen in this tab · '+date(record.time)+' '+time(record.time,true)+' ET'+(seconds>=0?' · '+(seconds>=120?Math.floor(seconds/60)+' min':seconds+' s')+' after publication':''),'note'));
  }
  receipt.append(el('p','Headlines alone cannot show whether markets have already priced in an event.','note'));
  inside.append(receipt);
 }
 if(!sample&&!i.detail&&!window.publicWire&&['abcnews','cnbc'].includes(i.source)){
  const token=epoch;(window.sessionFetch||fetch)('/excerpts/'+i.source).then(r=>r.json()).then(data=>{const d=new Map(data).get(i.id);if(token===epoch&&d&&d!==i.title)picture.after(el('p',d,'sourceLead'))}).catch(()=>{});
 }
 if(!review.active()&&shown.some(x=>x.id===i.id)){
  const nav=el('div','','storyNav');
  nav.append(btn('← Previous',()=>step(-1)),btn('Next story →',()=>step(1)));
  inside.prepend(nav);navState();
 }
}
function navState(){
 const nav=inside.querySelector('.storyNav');
 if(!nav||page!=='story')return;
 const idx=shown.findIndex(x=>x.id===active?.id);
 nav.firstChild.disabled=idx<=0;
 nav.lastChild.disabled=idx===-1||idx+1>=shown.length;
}
function step(delta){
 if(page!=='story'||review.active())return;
 const idx=shown.findIndex(x=>x.id===active?.id);
 if(idx<0||!shown[idx+delta])return;
 story(shown[idx+delta]);
 list.children[idx+delta]?.scrollIntoView({block:'nearest'});
 const nav=inside.querySelector('.storyNav');
 if(nav){
  const target=delta<0?nav.firstChild:nav.lastChild;
  (target.disabled?$('close'):target).focus({preventScroll:true});
 }
}
document.addEventListener('keydown',e=>{
 if(page!=='story'||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.target.closest('input,textarea,select,dialog'))return;
 if(e.key==='Escape'&&!document.body.classList.contains('cinema')){$('close').click();return}
 if(e.key==='ArrowLeft'||e.key==='ArrowRight')step(e.key==='ArrowLeft'?-1:1);
});


function paint(reset=false){
 const q=$('search').value.trim().toLowerCase(),source=$('source').value;
 shown=items.filter(i=>(!source||i.source===source)&&(!filter||(filter==='Priority'?i.urgent||i.pick||i.change||i.assets.includes('Crude')||i.assets.includes('Indices'):i.assets.includes(filter)))&&
  [i.title,window.newsText(i.title),i.detail,window.newsText(i.detail||""),i.outlet,...i.assets,...i.ids.map(id=>by[id].n),i.publisher,names[i.source]].join(' ').toLowerCase().includes(q));
 if(filter==='Priority')shown.sort((a,b)=>Math.floor((now()-a.at)/3600000)-Math.floor((now()-b.at)/3600000)||score(b)-score(a)||b.at-a.at);
 const sort=$('sortNews').value;
 if(sort&&!$('codexBar').hidden){
  const priority=i=>sort==='score'?0:sort==='asset'?(i.codex?.assets[0]||'~'):Number(!i.codex?.assets.includes(sort));
  shown.sort((a,b)=>String(priority(a)).localeCompare(String(priority(b)))||(b.codex?.score??-1)-(a.codex?.score??-1)||b.at-a.at);
 }
 const anchor=!reset&&list.scrollTop>2&&[...list.children].find(n=>n.offsetTop+n.offsetHeight>list.scrollTop),off=anchor?anchor.offsetTop-list.scrollTop:0;
 const previous=list.firstChild?.dataset?.id;
 $('count').textContent=shown.length;
 const existing=new Map([...list.children].map(n=>[n.dataset.id,n]));
 const focus=document.activeElement?.closest('#list .row')?.dataset.id;
 const nodes=shown.map(i=>{
  const key=storyKey(i)+'|'+i.at+'|'+(ranks.get(i)?.rank||'')+'|'+compact();
  let n=existing.get(i.id);
  if(n?._key!==key){n=row(i);n._key=key}
  else{
   n.classList.toggle('active',i.id===active?.id);
   n._item=i;
   const t=n.querySelector('time'),label=time(i.at)+' · '+since(i.at);if(t.textContent!==label)t.textContent=label;
  }
  return n;
 });
 reconcile(list,nodes);fitList(list);
 if(focus&&document.activeElement===document.body)nodes.find(n=>n.dataset.id===focus)?.focus({preventScroll:true});
 navState();
 if(!shown.length)list.append(el('div',first?'Waiting for the live wire…':'No matching headlines. Try All or clear the search.','empty'));
 if(anchor){const n=[...list.children].find(n=>n.dataset.id===anchor.dataset.id);if(n)list.scrollTop=n.offsetTop-off;if(previous!==shown[0]?.id)$('new').hidden=false}
 else{list.scrollTop=0;$('new').hidden=true}
 for(const b of $('filters').children)b.classList.toggle('active',filter===b.dataset.k);
 $('tour').disabled=!shown.some(i=>focusPlace(i));map.set(page==='alert'&&active&&!shown.includes(active)?[active,...shown]:shown,active);
}
function fallback(){
 const end=hour?.end;
 if(sample||!end||hour.brief?.summary||!['unavailable','limited','empty'].includes(hour.status))return [];
 return items.filter(i=>i.at>=end-3600000&&i.at<end&&(i.assets.length||i.change||i.urgent)).sort((a,b)=>score(b)-score(a)).slice(0,6);
}
function score(i){return (i.pick?.level==='High'?40:i.pick?25:0)+(i.urgent?15:0)+(i.change?5:0)+(i.assets.includes('Crude')||i.assets.includes('Indices')?4:i.assets.length?1:0)}
const motionKey='sp-focus-breaking-v1';
let follow=true;
try{follow=localStorage.getItem(motionKey)!=='off'}catch{}
function showSwitch(){
 $('auto').setAttribute('aria-pressed',String(follow));
 $('auto').textContent='Auto spin '+(follow?'on':'off');
}
showSwitch();
$('auto').onclick=()=>{
 follow=!follow;showSwitch();
 try{localStorage.setItem(motionKey,follow?'on':'off')}catch{}
};
fullscreen(map,on=>{
 if(!on){resumeTour=false;stop();if(!review.active()&&panel.hidden)map.reset();return}
 if(review.active()){resumeTour=true;return}
 if(tour)tourIndex=Math.max(0,tourIndex-1);
 startTour();
});
$('voice').onclick=()=>voice.toggle(tourStory);
$('alertVoice').onclick=()=>voice.toggle(review.active());
$('cinemaPause').onclick=()=>tour?stop():startTour();
$('cinemaStory').onclick=()=>{if(tourStory)story(items.find(i=>i.id===tourStory.id)||tourStory)};
$('openAlert').onclick=$('detailsAlert').onclick=()=>{
 const row=review.active();
 if(row){story(row);$('close').focus({preventScroll:true})}
};
function renderAlert(i){
 const a=i.impact?.brief,b=$('openAlert'),place=focusPlace(i);
 const key=storyKey(i)+'|'+i.id+'|'+i.at;
 if(b._key===key)return;
 const pos=b._id===i.id?b.scrollTop:0;b._id=i.id;b._key=key;
 const parts=[el('small',[sample?'Example':sourceLabel(i,names),place?.n||"Location unconfirmed",time(i.at,true)+' ET'].filter(Boolean).join('   /   ')),el('strong',headline(i))];
 if(place&&!place.channel)parts[0].prepend(flag(place.id));
 parts.push(visual(i,'alert',sourceLabel(i,names)));
 const facts=factStrip(i);
 if(facts)parts.push(facts);
 else if(i.detail)parts.push(el('span',i.detail,'abstract'));
 if(a?.summary&&a.summary!==i.detail)parts.push(el('span',a.summary,'abstract'));
 if(!facts&&!i.detail&&!a?.summary&&!i.pick?.why){const extra=preview(i);if(extra)parts.push(extra)}
 if(i.analysis)parts.push(el('em',[i.analysis.category,...i.analysis.assets].join(' · ')));
 if(i.pick?.why)parts.push(el('span',i.pick.why,'abstract'));
 if(a?.crude&&a.indices){
  for(const [k,v] of [['Crude oil',a.crude],['Indices',a.indices]]){
   const row=el('span',v);row.prepend(el('b',k));parts.push(row);
  }
  if(a.uncertainty)parts.push(el('span',a.uncertainty,'abstract'));
  parts.push(el('em',sample?'Illustrative scenario':'Sol 6.2 · Conditional outlook'));
 }else parts.push(el('em',a?.markets||(['limited','unavailable'].includes(i.impact?.status)?'Crude oil and indices · Analysis '+i.impact.status:window.publicWire?'Connect this PC for private impact analysis.':'No market analysis available yet')));
 b.replaceChildren(...parts);
 fitCoverage(b,[{box:b,item:i,heading:parts[1],copy:b.querySelector('.abstract,.newsDeck,.newsStats')}],'alert');
 b.scrollTop=pos;
}
function showAlert(i){
 if(tour)resumeTour=true;
 stop();profile=null;active=i;page='alert';epoch++;clearTimeout(coverageTimer);panel.hidden=true;
 const c=focusPlace(i);
 map.set(shown,i);map.breaking(true,c);voice.say(i);
 if(follow&&c)map.focus(c,alertZoom(c));
}
function alertZoom(c){return c?.channel?4.15:['KR','KP'].includes(c?.id)?2.6:1.55}
const review=breakingReview({now,render:renderAlert,show:showAlert,finish(){
 voice.stop();clearTimeout(coverageTimer);epoch++;panel.hidden=true;profile=null;
 active=null;page='';map.breaking(false);map.set(shown);
 if(resumeTour){resumeTour=false;startTour()}else if(follow)map.reset();
}});
function update(){
 const ranked=new Map((hour?.ranked||[]).map(v=>[JSON.stringify([v.source,v.id,v.at,v.title]),v]));
 $('codexBar').hidden=!hour?.completed;
 if(hour?.completed)$('archive').textContent='Codex · '+date(hour.completed)+' '+time(hour.completed)+' ET ▾';
 const labels=new Map([...(hour?.brief?.classifications||[]),...impacts.slice().reverse().flatMap(a=>a.brief?.classifications||[])].map(t=>[t.title.toLowerCase(),t]));
 const picks=[...impacts,...(hour?[hour]:[])].flatMap(a=>a.brief?.picks||[]),old=active;
 items=[...feeds.values()].flat().map(i=>{
  const at=Date.parse(i.publishedAt),impact=impacts.find(a=>a.items?.some(t=>t.id===i.id)),pick=picks.find(t=>t.source===i.source&&t.at===at&&t.title===i.title.replace(/https?:\/\/\S+|<[@#][^>]*>/gu,'').replace(/\s+/gu,' ').trim().slice(0,500));
  const analysis=labels.get(i.title.replace(/https?:\/\/\S+|<[@#][^>]*>/gu,'').replace(/\s+/gu,' ').trim().slice(0,500).toLowerCase());
  const update=i.title.match(/\b(correction|revised|revises|withdraws|denies|suspends|resumes|reopens|halts|shuts down|closes|ceasefire|blocks|invades|declares war|shuts|outage|sanctions|disrupted|disruption|delays|reroutes|mobilizes|evacuates|emergency|strike|explosion|suspension|shutdown|escalation|attack|missile|airstrike|embargo|withdrawal|cancels|redirects)\b/i);
  const codex=ranked.get(JSON.stringify([i.source,i.id,at,i.title]));
  const tagged=tag({...i,at,codex,analysis,age:since(at),impact,urgent:sample?i.urgent:!!(breakingTopic(i)||impact),change:update?update[0].toUpperCase():''},pick);
  if(codex)tagged.terms=[...new Set([...codex.terms,...tagged.terms])];
  return tagged;
 }).filter(i=>i.at).sort((a,b)=>b.at-a.at);
 linkReports(items);
 const end=hour?.end;
 $('period').textContent=end?(now()-end>3700000?date(end)+' ':'')+time(end-3600000)+'–'+time(end)+' ET':'';
 $('summary').textContent=hour?.brief?.summary||({empty:'No headlines in the previous hour.',pending:'Sol is reviewing the previous hour…',unavailable:'Brief unavailable. The wire continues to update.',limited:'Analysis limit reached.'}[hour?.status]||(window.publicWire?'Public wire · Connect this PC for Discord and private analysis.':'Waiting for the next brief.'));
 if(fallback().length)$('summary').textContent='No Sol brief · Wire highlights · '+fallback().map(i=>window.newsText(i.title)).join('   /   ');
 ranks.update(items);review.update(items,sample);
 for(const i of items)known.add(i.id);
 if(known.size>6000){const current=new Set(items.map(i=>i.id));for(const id of known)if(!current.has(id)){known.delete(id);arrivals.delete(id)}}
 first=false;paint();
 const current=items.find(i=>i.id===old?.id);
 if(current&&page==='story'&&storyKey(current)!==storyKey(old)){
  const scroll=panel.scrollTop;story(current,false);panel.scrollTop=scroll;
 }
 status();
}
function status(){
 $('health').classList.toggle('ok',connected&&!sample);
 const stale=s=>s.id!=='financialjuice'&&Date.now()-Date.parse(s.fetchedAt)>180000;
 const errors=[...reports.values()].filter(r=>r.status!=='ok'||stale(r)).length;
 const quiet=s=>s.id==='financialjuice'&&Date.now()-Date.parse(s.latestAt)>1800000;
 $('health').lastChild.textContent=sample?'Sample session':window.publicWire?'Public wire':!connected?'Reconnecting':errors||discord!=='connected'?'Check sources':'Live feed';
 $('status').replaceChildren(el('strong',sample?'Illustrative stories only':'Discord · '+discord));
 for(const [id,s] of reports){
  const t=new Date(s.fetchedAt).getTime();$('status').append(el('div',(names[id]||id)+' · '+(s.status!=='ok'?'Unavailable':stale(s)?'Stale':quiet(s)?'Quiet 30m+ · last push':id==='financialjuice'?'Last push':'Checked')+(t?' · '+time(t,true)+' ET':'')+' · '+(feeds.get(id)?.length||0)+(s.note?' · '+s.note:'')));
 }
 if(window.wirePair)$('status').append(window.wirePair);
 if(!sample)$('status').append(el('div',(hour?.completed?'Codex brief · ':'Sol brief · ')+(hour?.status||'waiting')));
 $('status').append(el('p',sample?'No live alerts or AI calls.':'Website feeds poll every minute. Discord pushes updates. Publication and provider delays vary.'));
}
function tick(){
 $('clock').textContent=time(now(),true)+' ET';
 if(!sample&&connected&&Date.now()-timer>45000){connected=false;status()}
}
$('health').onclick=()=>$('status').hidden=!$('status').hidden;
$('sortNews').onchange=()=>paint(true);
function showHour(entry){
 close();openPanel();
 const select=el('select');
 select.setAttribute('aria-label','Hourly archive');
 for(const h of historyHours)select.append(new Option(date(h.end)+' · '+time(h.end-3600000)+'–'+time(h.end)+' ET',h.end));
 select.value=entry.end;
 select.onchange=()=>showHour(historyHours.find(h=>h.end===Number(select.value)));
 inside.append(select);
 block('Codex · '+new Date(entry.completed).toISOString(),entry.brief.summary);
 for(const [k,label] of Object.entries({top:'Top developments',changes:'Since the prior hour',oil:'WTI / Brent',indices:'NQ / ES',ratesFX:'Bonds / DXY / FX',risks:'Risks and delayed effects',watch:'Next hour'})){
  if(k==='top'){block(label);for(const t of entry.brief.top)inside.append(el('p',t));if(!entry.brief.top.length)inside.append(el('p','No material developments identified.'))}
  else block(label,entry.brief[k]);
 }
 block('Collection status',entry.coverage.map(x=>x.source+' · '+x.status).join(' / ')||'No polling record for this hour');
}
$('archive').onclick=()=>showHour(hour);
$('summary').onclick=()=>{if(hour?.completed)return showHour(hour);close();openPanel();block('Hourly brief · '+$('period').textContent,$('summary').textContent);if(fallback().length){block('From the wire','Keyword matches from the previous hour. These headlines have no AI ranking.');inside.querySelector('p').textContent='Sol brief unavailable.';for(const i of fallback())inside.append(row(i,true))}else for(const i of items.filter(x=>x.pick))inside.append(row(i,true))};

$('about').onclick=()=>{
 close();openPanel();block('Reading the map','Drag to spin or pan. Scroll or pinch to zoom. Flags show through at 60% opacity. Hover to see a solid flag. Select a country for its background and the Local and U.S. reports tabs. White borders mark featured stories. News tour follows the latest mapped stories. On opening, review breaking headlines from the last hour. Auto spin controls camera movement. Sunlight follows UTC. Night lights are NASA’s 2016 composite.');
 block('Coverage','Pins mark country mentions inferred from headline text, including capitals and selected institutions. Locations are approximate. Unmatched headlines stay in the list. The list can include older stories. Times use New York time.');
 block('Signals','Gold terms, market tags and change words come from local rules. Sol labels identify AI analysis from the hourly and breaking feed. Priority prioritizes crude, indices, breaking stories, Sol picks and possible changes within each hour of age. No price feed is connected.');
 block('Country data','Historical trade figures and group memberships come from archived sources. Partner shares are rounded. Local coverage uses publisher domains or local editions. U.S. coverage searches selected U.S. outlets. Boundaries are illustrative.');
 for(const [label,url] of [['NASA Black Marble','https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/'],['NASA Blue Marble','https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/'],['Natural Earth','https://www.naturalearthdata.com/'],['Country data · ODbL','https://github.com/mledoze/countries'],['U.S. Census','https://www.census.gov/foreign-trade/balance/country.xlsx'],['World Factbook','https://github.com/factbook/factbook.json']])inside.append(link(label+' ↗',url));
 if(!file){const a=el('a','Credits and licenses');a.href='credits.txt';a.target='_blank';inside.append(a)}
};
$('tour').onclick=()=>{if(tour)stop();else{tourIndex=0;startTour()}};
function startTour(){
 close(false,false);
 function advance(){
  if(voice.busy()){tour=setTimeout(advance,400);return}

  const cinema=document.body.classList.contains('cinema');
  const rows=shown.filter(i=>focusPlace(i));
  if(cinema)rows.sort((a,b)=>Math.floor((now()-a.at)/3600000)-Math.floor((now()-b.at)/3600000)||score(b)-score(a));
  if(!rows.length){
   tour=setTimeout(advance,8000);
   $('cinemaStory').disabled=true;$('cinemaStory').textContent='Waiting for mapped headlines…';
   if(!document.body.classList.contains('cinema'))stop();return;
  }
  tourStory=active=rows[tourIndex++%rows.length];const c=focusPlace(active);
  tour=setTimeout(advance,active.detail?.length>190?12000:8000);
  $('cinemaStory').disabled=false;
  caption(active,sourceLabel(active,names),time(active.at,true));voice.say(active);
  map.set(shown,active);map.focus(c,cinema?level(c):alertZoom(c));
  for(const b of list.children)if(b.dataset.id){b.classList.toggle('active',b.dataset.id===active.id);if(b.dataset.id===active.id)b.scrollIntoView({block:'nearest'})}
 }
 $('tour').textContent='Ⅱ  Pause tour';$('tour').setAttribute('aria-pressed','true');$('cinemaPause').textContent='Pause tour';advance();
};
observeList(list);
setupDensity(()=>paint());
$('search').oninput=$('source').onchange=()=>{stop();paint(true)};
for(const b of $('filters').children)b.onclick=()=>{filter=b.dataset.k;stop();paint(true)};
$('new').onclick=()=>{list.scrollTop=0;$('new').hidden=true};
list.onscroll=()=>{if(list.scrollTop<3)$('new').hidden=true};
$('find').oninput=$('find').onfocus=()=>{
 const q=$('find').value.toLowerCase().trim(),m=$('matches');
 const a=all.filter(c=>[c.n,c.id,c.cca3,c.capital,c.zh,c.id==='TR'?'Turkey':'',c.id==='GB'?'UK':''].some(s=>s&&s.toLowerCase().includes(q))).sort((a,b)=>Number(b.id.toLowerCase()===q)-Number(a.id.toLowerCase()===q)||Number(b.n.toLowerCase().startsWith(q))-Number(a.n.toLowerCase().startsWith(q))||a.n.localeCompare(b.n));
 m.replaceChildren(...a.map(placeButton));if(!a.length)m.textContent='No country found';m.hidden=false;
};
$('find').onkeydown=e=>{if(e.key==='Enter')$('matches').querySelector('button')?.click()};
document.onclick=e=>{if(!e.target.closest('.finder'))$('matches').hidden=true;if(!e.target.closest('#health,#status'))$('status').hidden=true};
document.onkeydown=e=>{if(e.key==='Escape'&&review.active()&&!panel.hidden)showAlert(review.active());else if(e.key==='Escape'&&!review.active()){close(true);$('matches').hidden=true;$('status').hidden=true;$('alert').hidden=true}};
function ingest(id,rows){
 for(const i of rows)if(!arrivals.has(i.id))arrivals.set(i.id,{time:Date.now(),baseline:!feeds.has(id)});
 if(!feeds.has(id))$('source').append(new Option(names[id]||id,id));
 feeds.set(id,rows);
}
tick();setInterval(tick,1000);
if(!sample)setInterval(()=>{for(const i of items)i.age=since(i.at);paint();status()},30000);
if(sample){
 $('mode').textContent='Go live';$('mode').href=file?'http://127.0.0.1:4197/world/':'./';
 $('read').href=(file?'http://127.0.0.1:4197':'..')+'/reader/?sample=1';if(file)document.querySelector('.logo').href='http://127.0.0.1:4197/sessionpath/';
 $('brief').firstChild.lastChild.textContent='Sample brief';
 const rows=[['Saudi Arabia cuts June crude exports as refinery demand rises','SA','Crude','crude exports','Lower export volumes could tighten prompt crude supply if refiners maintain demand.'],['Japan’s bond yields climb as the yen gains against the dollar','JP','Treasuries','bond yields','Rising Japanese yields may reduce overseas demand for U.S. debt.'],['Germany reports a rebound in factory orders','DE'],['Brazil reopens a major export terminal after maintenance','BR'],['South Africa lifts power restrictions for industrial users','ZA'],['China announces support for technology firms as Nasdaq futures rise','CN','Indices','Nasdaq futures','Policy support could improve risk appetite, subject to implementation.'],['Egypt reports increased tanker traffic through the Suez Canal','EG'],['India refiners review June purchases of Russian oil','IN']];
 const test=btn('Test alert',()=>review.preview(['world0','world1'].map(id=>({...items.find(i=>i.id===id),urgent:true}))));test.id='testAlert';$('motion').append(test);
 demo.impacts.push({items:[{id:'world1'}],status:'ready',brief:{summary:'Illustrative change in Japanese funding costs.',crude:'A stronger yen could reduce import costs in Japan. Global supply is unchanged.',indices:'Higher funding costs could pressure leveraged positions in US technology shares.'}});
 demo.impacts.push({items:[{id:'world0'}],status:'ready',brief:{summary:'Illustrative export cut',crude:'Fewer Saudi barrels could lift prompt crude prices if buyers cannot replace them.',indices:'Higher fuel costs could pressure airlines and transport stocks while supporting energy producers.'}});
 hour=demo.hour;hour.brief.picks=[];impacts=demo.impacts;
 for(const [j,[title,id,asset,term,why]] of rows.entries()){
  const source=j%2?'cnbc':'financialjuice',at=now()-(j+.5)*60000;
  demo.items.push({source,title,id:'world'+j,publishedAt:new Date(at).toISOString(),urgent:!j});
  if(asset)hour.brief.picks.push({title,source,at,level:j?'Watch':'High',assets:[asset],terms:[term],why});
 }
 for(const i of demo.items)ingest(i.source,[...(feeds.get(i.source)||[]),i]);update();
}else{
 const stream=window.sessionWire?window.sessionWire():new EventSource('/events');
 for(const event of ['hello','heartbeat'])stream.addEventListener(event,e=>{timer=Date.now();connected=true;discord=JSON.parse(e.data).discord;status()});
 stream.addEventListener('source',e=>{const {source:s,items:rows}=JSON.parse(e.data);reports.set(s.id,s);if(rows.length||s.status==='ok'||!feeds.has(s.id))ingest(s.id,rows);clearTimeout(repaint);repaint=setTimeout(update,120)});
 stream.addEventListener('brief',e=>{const d=JSON.parse(e.data);historyHours=d.history||[];hour=d.hour;impacts=d.impacts||[];clearTimeout(repaint);update()});
 stream.onerror=()=>{connected=false;status();if(first)$('summary').textContent='Waiting for SessionPath News on this PC. Retrying automatically.'};
 window.addEventListener('pagehide',()=>stream.close());window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});paint();
}
