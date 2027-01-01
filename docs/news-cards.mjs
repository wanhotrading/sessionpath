// News presentation only. The source title, rank key and text export remain unchanged.
import {imageURL} from './story-media.mjs';
const node=(tag,cls,text)=>{
 const el=document.createElement(tag);el.className=cls;
 if(text)el.textContent=window.newsText(text);
 return el;
};
export const sourceLabel=(i,names={})=>i.outlet||i.publisher||names[i.source]||i.source;
export function headline(i){
 const suffix=' - '+i.outlet;
 return i.outlet&&i.title.endsWith(suffix)&&i.title.length>suffix.length?i.title.slice(0,-suffix.length):i.title;
}
const art=[
 [/tanker|hormuz|shipping|red sea|suez|strait|maritime|vessel|shipyard|warship|油輪|海峽|海運|船舶/i,0,'Shipping'],
 [/\b(oil|brent|wti|petroleum|lng|crude|opec|gasoline|natural gas|refiner\w*|barrels?)\b|原油|石油|油價|布油|天然氣/i,1,'Energy'],
 [/\b(gold|bullion|silver|precious metals?)\b|黃金|金價|貴金屬/i,6,'Metals'],
 [/\b(fed|fomc|ecb|boj|boe|treasur\w+|bonds?|yields?|inflation|interest rates?|rate cuts?|monetary|central bank|cpi|pce|ppi|payrolls?|unemployment|gdp|dollar|yen|pound|euro)\b|美債|央行|美聯儲|美元|利率|通脹|通膨|債券/i,2,'Macro'],
 [/\b(semiconductors?|chips?|ai|robot\w*|nvidia|intel|anthropic|grok|apple|openai|microsoft|cyber\w*|computing|technology|software|datacenters?|data centers?|gpu|internet|chatgpt|cisa|nsa)\b|科技|晶片|芯片|人工智能|算力|英偉達|機器人|網絡/i,4,'Technology'],
 [/\b(tariffs?|exports?|imports?|duties|trade|cargo|goods|port|freight|supply chain)\b|關稅|進口|出口|貿易|港口/i,7,'Trade'],
 [/\b(shares?|stocks?|equities|markets?|nasdaq|dow|s&p|futures|indexes|indices|earnings|investment|bank\w*|revenue|wall street)\b|指數|期貨|股票|美股|股價|港股|投資|營收|漲幅/i,3,'Markets'],
 [/\b(diploma\w*|talks?|negotiations?|defen[cs]e|military|ceasefire|peace|president|minister|government|nato|border|attack|war|weapons?|missiles?|drones?|sanctions?|ambassador|trump|elections?)\b|軍事|總統|外交|戰爭|停火|特朗普|川普|制裁/i,5,'World affairs']
];
export function topic(i){
 const s=window.newsText(headline(i));
 return art.find(([pattern])=>pattern.test(s))||[null,8,'World'];
}
// Never infer figures from an unlabeled sequence of numbers or mix separate releases.
export function figures(i){
 const record=[i.detail,i.title].find(s=>s&&/\bactual\b/i.test(s)&&/\bforecast\b/i.test(s));
 if(!record||record.match(/\bactual\b/ig)?.length!==1)return;
 const match=record.match(/\bactual\s*:?\s*([+\-−]?\d[\d,.]*\s*(?:%|[kbmt]\b|bps\b)?)\s*[,(|/]*\s*forecast\s*:?\s*([+\-−]?\d[\d,.]*\s*(?:%|[kbmt]\b|bps\b)?)\s*[,|/]*\s*(?:previous|prior)\s*:?\s*([+\-−]?\d[\d,.]*\s*(?:%|[kbmt]\b|bps\b)?)(?=\s|[.)\]|,]|$)/i);
 return match?.slice(1).map(v=>v.trim().replace(/,$/,''));
}
export function factStrip(i){
 const values=figures(i);if(!values)return null;
 const strip=node('span','newsStats');
 values.forEach((value,k)=>{
  const cell=node('span','statCell');cell.append(node('span','statLabel',['Actual','Forecast','Previous'][k]),node('strong','statValue',value));strip.append(cell);
 });
 return strip;
}
// The counts describe coverage in this feed, not independent verification of a claim.
const feedTime=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const outlets={financialjuice:'FinancialJuice',wallstreetcn:'WallstreetCN',cnbc:'CNBC',abcnews:'ABC News',official:'Official',dot:'Dot'};
const publisher=i=>sourceLabel(i,{...window.expandedNames,...outlets});
function indexCoverage(rows){
 const topics=new Map(),sources=new Map();
 for(const i of rows){
  const label=topic(i)[2],from=publisher(i);
  if(!topics.has(label))topics.set(label,{count:0,sources:new Set()});
  if(!sources.has(from))sources.set(from,{count:0,latest:0});
  const group=topics.get(label),outlet=sources.get(from);
  group.count++;group.sources.add(from);
  outlet.count++;outlet.latest=Math.max(outlet.latest,timestamp(i)||0);
 }
 for(const i of rows){
  const label=topic(i)[2],group=topics.get(label),from=publisher(i),outlet=sources.get(from);
  const matches=i.related||[];
  const zh=/[\u3400-\u9fff]/u.test(headline(i));
  const names=[...new Set(matches.map(publisher))];
  const subject=zh?({Shipping:'航運',Energy:'能源',Metals:'金屬',Macro:'宏觀經濟',Technology:'科技',Trade:'貿易',Markets:'市場','World affairs':'國際事務',World:'全球'})[label]:label;
  let scope,info;
  if(matches.length&&i.detail){
   scope=zh?'相關報道 '+matches.length+' 則':matches.length+' related '+(matches.length===1?'report':'reports');
   info=names.join(' · ');
  }else if(label!=='World'&&group.count>1){
   scope=zh?subject+'新聞':subject+' in this feed';
   info=zh?group.sources.size+' 個來源，共 '+group.count+' 則消息':group.count+' headlines from '+group.sources.size+(group.sources.size===1?' source':' sources');
  }else{
   scope=zh?'此來源的報道':'From this source';
   info=zh?'此來源共有 '+outlet.count+' 則消息':outlet.count+(outlet.count===1?' headline':' headlines')+' in this feed';
   if(outlet.latest>timestamp(i))info+=(zh?' · 最新 ':' · Latest ')+feedTime.format(outlet.latest)+' ET';
  }
  Object.defineProperty(i,'coverageInfo',{configurable:true,enumerable:false,value:[scope,info]});
 }
}
function textLines(n){
 if(!n)return 0;
 return Math.max(1,Math.round(n.clientHeight/parseFloat(getComputedStyle(n).lineHeight)));
}
export function fitCoverage(container,rows,mode='list'){
 if(!container?.clientWidth||(mode==='list'&&compact()))return;
 const updates=[],width=container.clientWidth;
 for(const row of rows){
  const {box,item,heading,copy}=row;
  if(!box||!item?.coverageInfo||!heading||!copy)continue;
  const id=[width,mode,item.id,...item.coverageInfo].join('|');
  if(box._coverageKey===id&&box._coverageCopy===copy)continue;
  const lines=textLines(heading)+(copy.classList.contains('newsStats')?2:textLines(copy));
  box._coverageCopy=copy;
  updates.push({box,item,missing:Math.max(0,5-lines),id});
 }
 // Batch all reads above, then write. No forced layout for each of hundreds of stories.
 for(const {box,item,missing,id} of updates){
  box._coverageKey=id;
  const existing=box.querySelector(':scope > .feedContext');
  if(!missing){existing?.remove();continue}
  const footer=existing||node('span','feedContext');
  const [scope,info]=item.coverageInfo;
  footer.replaceChildren(node('span','contextScope',scope),node('span','contextInfo',info));
  if(missing>2){
   const at=timestamp(item);
   let host='';
   try{host=new URL(item.url).hostname.replace(/^www\./,'')}catch{}
   const receipt=[host,at&&feedTime.format(at)+' ET'].filter(Boolean);
   if(receipt.length)footer.append(node('span','contextInfo',receipt.join(' · ')));
  }
  footer.classList.toggle('stack',missing>1);
  if(!existing)box.append(footer);
 }
}
export function fitList(list){
 if(compact()||!list.clientWidth)return;
 const rows=[];
 for(const row of list.children){
  if(!row._item)continue;
  const box=row.querySelector('.cardBody');
  if(box)rows.push({box,item:row._item,heading:box.firstElementChild,copy:box.querySelector('.newsDeck,.newsStats')});
 }
 fitCoverage(list,rows);
}
export function observeList(list){
 if('ResizeObserver' in window)new ResizeObserver(()=>fitList(list)).observe(list);
 document.fonts?.ready.then(()=>fitList(list));
}
const omit=new Set('the a an from that this will with more about after during earlier first says say said amid under before into than over against could would should being been have has sources source report reports reported news latest update years year price prices just hits makes back ahead world market markets today live breaking global their official friday monday tuesday wednesday thursday saturday sunday financialjuice reuters cnbc bloomberg according they these where when still also much other there only minister president government international foreign'.split(' '));
function tokens(i){
 const s=window.newsText(headline(i)).toLowerCase().replace(/https?:\/\/\S+/gu,'');
 const en=s.match(/\b(?:[a-z]{4,}|fed|oil|gas|cpi|ecb|boj|gdp|war|tax|lng|wti|nsa|yen|dxy|ipo)\b/g)||[];
 const zh=s.match(/伊朗|俄羅斯|以色列|烏克蘭|海峽|霍爾木茲|特朗普|歐洲|通脹|原油|布油|產量|石油|出口|進口|無人機|美聯儲|美債|黃金|芯片|關稅|英偉達|降息|制裁|海運|供應|通膨|沙特|蘋果|美元|納斯達克|臺灣|以軍|美軍/g)||[];
 return [...new Set([...en,...zh].filter(x=>!omit.has(x)))].slice(0,22);
}
const timestamp=i=>i.at||Date.parse(i.publishedAt);
const normalize=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
// Local keyword overlap is a reading aid, never a claim of verification.
export function linkReports(rows){
 const index=new Map(),terms=new Map(),keys=new Map();
 for(const i of rows){
  const set=tokens(i);terms.set(i,set);keys.set(i,normalize(headline(i)));
  for(const word of set){
   if(!index.has(word))index.set(word,[]);
   index.get(word).push(i);
  }
 }
 for(const i of rows){
  const score=new Map();
  for(const word of terms.get(i)){
   const group=index.get(word);
   if(group.length>120)continue;
   for(const other of group){
    if(other===i||Math.abs(timestamp(i)-timestamp(other))>86400000||keys.get(i)===keys.get(other)||i.url&&i.url===other.url)continue;
    score.set(other,(score.get(other)||0)+1);
   }
  }
  const top=[...score].filter(([r,n])=>n>=2&&(n>=3||n>=Math.min(terms.get(i).length,terms.get(r).length)*.35))
   .sort(([a,sa],[b,sb])=>sb-sa||Number(a.source===i.source)-Number(b.source===i.source)||timestamp(b)-timestamp(a));
  const seen=new Set();
  const links=[];
  for(const [r] of top){
   const k=keys.get(r);if(seen.has(k))continue;
   seen.add(k);links.push(r);if(links.length===3)break;
  }
  // Do not serialize a graph of private stories into any downstream payload.
  Object.defineProperty(i,'related',{configurable:true,enumerable:false,value:links});
 }
 indexCoverage(rows);
}
const watch=[
 [/hormuz|tanker|shipping|transit|suez|海峽|油輪/i,'Check vessel traffic, delays and any change to insurance or freight costs.','留意船舶通行量、延誤以及保險與運費的變化。'],
 [/oil|brent|petroleum|opec|原油|石油|油價/i,'Check whether output, inventories or export volumes actually changed.','確認產量、庫存或出口量是否出現實際變化。'],
 [/tariff|trade deal|sanction|關稅|制裁/i,'Check the effective date, exemptions and which goods are covered.','留意生效日期、豁免條款與涉及的商品。'],
 [/\bfed\b|fomc|federal open market committee|central bank|interest rate|\becb\b|美聯儲|央行|利率/i,'Distinguish a policy decision from a speech. Check the statement and guidance.','區分官員言論與正式決議，留意政策聲明和前瞻指引。'],
 [/cpi|inflation|jobs report|employment|retail sales|gdp|通脹|通膨|就業/i,'Compare the release with forecasts and check revisions to the previous period.','比較公布值、預期及上期修訂數據。'],
 [/earnings|revenue|profit|營收|盈利|業績/i,'Compare reported results with guidance and the outlook for the next quarter.','比較已公布業績、管理層指引及下一季展望。'],
 [/ceasefire|airstrike|missile|armed forces|attack|airfield|軍事|停火|襲擊/i,'Check when and where this occurred and whether independent reports agree.','核對時間、地點以及其他獨立報道。'],
 [/factory (?:orders|data|output)|manufacturing|pmi\b|industrial production|工廠訂單|製造業|工業生產/i,'Compare new orders, production and inventories. Look for revisions to the previous month.','比較新訂單、產量和庫存，並留意上月數據的修訂。'],
 [/\bports?\b|terminals?|航運|港口/i,'Check the route, cargo volume and any changes to the shipping schedule.','核對航線、貨運量及船期有否更改。'],
 [/\b(?:imports?|exports?|trade balance)\b|進口|出口|貿易差額/i,'Check whether the figures measure value or volume, and compare them with the same period last year.','核對數據是按金額還是數量計算，並與去年同期比較。'],
 [/\btax\b|spending|fiscal|budget|government debt|稅率|預算|財政/i,'Check the size and timing of the change, and whether it has been approved.','確認調整規模及時間，並留意是否已獲批准。'],
 [/\b(yields?|bonds?|treasur\w+|yen|dollar|euro|currency|forex)\b|美債|債券|美元|日圓|匯率/i,'Compare the quoted move with the previous close. Check the currency pair or bond maturity.','與前收市價比較，並核對貨幣對或債券年期。'],
 [/\b(gold|silver|copper|metals?)\b|黃金|金價|白銀|銅價/i,'Check which contract or spot price is quoted, the currency and the comparison period.','核對報價所用的合約或現貨價格、幣種和比較期間。'],
 [/\b(stocks?|shares?|indices|futures|nasdaq|s&p|markets?)\b|指數|期貨|股票|美股|股價/i,'Check the session, which sectors moved and whether the change extends beyond the largest companies.','留意交易時段、板塊表現，以及走勢是否由少數大型股帶動。'],
 [/\b(nato|military|airspace|defen[cs]e|air base|troops?|security)\b|軍事|防務|北約/i,'Check the location and timeline. Distinguish planned exercises from an actual deployment.','核對地點與時間，並區分計劃中的演習及實際部署。'],
 [/\b(tech|ai|chips?|semiconductors?|software|nvidia|microsoft|apple)\b|科技|晶片|芯片|英偉達|人工智能/i,'Check the launch date, customers and whether sales or investment figures have been disclosed.','核對推出日期、客戶，以及銷售或投資金額是否已經披露。'],
 [/\b(power|electricity|blackouts?|outages?|disruptions?)\b|供電|停電|電力/i,'Check the areas affected, available capacity and estimated restoration time.','確認受影響地區、可用容量及預計恢復時間。'],
 [/\b(deaths?|dead|injured|killed|explosions?|blast|rescue|earthquake|wildfires?|floods?|storms?)\b|地震|災情|爆炸|受傷|死亡/i,'Check the latest local authority update and the time of the reported figures.','查閱當地部門的最新消息及公布數字的時間。'],
 [/\b(vote|election|president|minister|talks?|government|ceasefire|near deal)\b|總統|大選|會談|政府/i,'Check which parties have confirmed the report, what has been agreed and when it takes effect.','確認哪些方面已證實消息、協議具體內容及生效日期。']
];
export function watchFor(i){
 const s=window.newsText(headline(i)),row=watch.find(([re])=>re.test(s));
 return row?.[/[\u3400-\u9fff]/u.test(s)?2:1];
}
// When even the local cross-references are empty, explain what the feed actually sent.
export function sourceNote(i){
 if(i.detail||figures(i))return '';
 const zh=/[\u3400-\u9fff]/u.test(headline(i));
 if(i.source==='financialjuice')return i.url?'Open the original FinancialJuice message on Discord to check for follow-ups or corrections.':'The Discord alert did not include a link or a longer report. Watch for a follow-up from FinancialJuice.';
 if(i.outlet)return 'The news index supplied a headline from '+i.outlet+'. Open the publisher’s report for details.';
 if(zh)return i.url?'此則快訊僅提供標題。開啟原文，查看完整內容、數據來源和後續更新。':'快訊未附內文或原文連結，請留意發布方的後續消息。';
 return i.url?'The feed has no excerpt for this story. Open the original report for the full text and any updates.':'The source supplied no excerpt or link. Watch for an update from the publisher.';
}
export function deck(i,allowRelated=true){
 if(i.detail&&normalize(i.detail)!==normalize(i.title))return ['',i.detail];
 if(i.impact?.brief?.summary)return ['Analysis',i.impact.brief.summary];
 if(i.analysis?.rationale)return ['Context',i.analysis.rationale];
 if(i.codex?.mechanism)return ['Codex',i.codex.mechanism];
 if(i.pick?.why)return ['Analysis',i.pick.why];
 if(allowRelated&&i.related?.[0])return ['Related · '+sourceLabel(i.related[0],window.expandedNames),headline(i.related[0])];
 const prompt=watchFor(i);
 if(prompt)return [/[\u3400-\u9fff]/u.test(headline(i))?'留意':'Watch',prompt];
 const note=sourceNote(i);
 return note?[/[\u3400-\u9fff]/u.test(headline(i))?'僅標題':'Headline only',note]:null;
}
export function preview(i,cls=''){
 const facts=factStrip(i);
 if(facts)return facts;
 const summary=deck(i);
 if(!summary)return null;
 const [label,text]=summary;
 const p=node('span','newsDeck '+cls,text);
 if(label)p.prepend(node('span','deckLabel',label+' · '));
 // A second, clearly attributed line adds context to terse wire notices.
 if(text.length<(/[\u3400-\u9fff]/u.test(text)?80:185)){
  const other=i.related?.[0],q=watchFor(i);
  let next;
  if(i.detail&&i.impact?.brief?.summary)next=['Analysis',i.impact.brief.summary];
  else if(i.detail&&i.pick?.why)next=['Analysis',i.pick.why];
  else if(other&&!label.startsWith('Related'))next=['Related · '+sourceLabel(other,window.expandedNames),headline(other)];
  else if(q&&q!==text)next=[/[\u3400-\u9fff]/u.test(headline(i))?'留意':'Watch',q];
  if(next&&normalize(text)!==normalize(next[1])){
   const extra=node('span','deckContext',next[1]);
   extra.prepend(node('span','deckLabel',next[0]+' · '));p.append(document.createElement('br'),extra);
  }
 }
 return p;
}

// Use a publisher picture only on its own article. Editorial graphics are
// deliberately marked as illustrations, even in the small floating map cards.
const unavailable=new Set();
export function visual(i,kind='thumb',name=''){
 const frame=node('span','storyVisual visual-'+kind);
 const large=kind==='hero'||kind==='alert'||kind==='scene';
 const info=i.image||{},src=imageURL(info.src,i.source),small=imageURL(info.small,i.source);
 const label=name||sourceLabel(i);
 const art=()=>{
  const [,tile,category]=topic(i);
  const background=node('i','artTile');
  background.style.backgroundPosition=((tile%3)*50)+'% '+(Math.floor(tile/3)*50)+'%';
  const badge=node('span','artBadge','Illustration');
  frame.classList.add('is-art');
  frame.classList.remove('is-small');
  frame.title=category+' · Editorial illustration';
  frame.replaceChildren(background,badge);
  const figure=frame.closest('.storyFigure');
  if(figure){
   figure.classList.remove('is-small');
   figure.querySelector('figcaption')?.remove();
   const button=frame.parentNode;
   if(button.tagName==='BUTTON')button.replaceWith(frame);
  }
 };
 if(!src||unavailable.has(src)&&(!small||unavailable.has(small))){art();return frame}
 const pic=document.createElement('img');
 pic.decoding='async';pic.referrerPolicy='no-referrer';pic.alt='';
 const options=[...new Set(large?[src,small]:[small,src])].filter(url=>url&&!unavailable.has(url));
 if(!large){pic.loading='lazy';pic.fetchPriority='low'}
 if(info.width>0&&info.width<190)frame.classList.add('is-small');
 frame.title=info.credit||label+' · Publisher image';
 pic.onerror=()=>{
  if(unavailable.size>250)unavailable.clear();
  unavailable.add(pic.src);
  if(options.length)pic.src=options.shift();else art();
 };
 pic.onload=()=>{if(pic.naturalWidth<48||pic.naturalHeight<40)art();else{
  frame.classList.add('is-ready');
  if(kind==='hero'){
   frame.style.setProperty('--originalWidth',pic.naturalWidth+'px');
   frame.style.setProperty('--imgRatio',Math.min(3,pic.naturalWidth/pic.naturalHeight));
  }
 }};
 frame.append(pic);pic.src=options.shift();
 return frame;
}
function enlarge(frame,caption,heading){
 const img=frame.querySelector('img');
 if(!img)return;
 const dialog=node('dialog','photoView'),close=node('button','photoClose','×');
 close.setAttribute('aria-label','Close picture');close.onclick=()=>dialog.close();
 const copy=img.cloneNode();copy.alt='Image supplied with this report';copy.loading='eager';
 dialog.setAttribute('aria-label','Story image');
 dialog.append(close,copy,node('p','photoTitle',heading),node('p','photoCredit',caption));
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
 dialog.addEventListener('keydown',e=>e.stopPropagation());
 document.body.append(dialog);dialog.showModal();
}
export function hero(i,name){
 const figure=node('figure','storyFigure'),frame=visual(i,'hero',name);
 if(!frame.classList.contains('is-art')){
  const button=node('button','photoZoom'),caption=i.image.credit||'Image from '+name;
  if(frame.classList.contains('is-small'))figure.classList.add('is-small');
  button.setAttribute('aria-label','View larger picture');
  button.append(frame,node('span','zoomIcon','⤢'));
  button.onclick=()=>enlarge(frame,caption,headline(i));
  figure.append(button,node('figcaption','',caption));
 }else figure.append(frame);
 return figure;
}
export function compact(){
 return document.body.classList.contains('compactNews');
}
export function setupDensity(change){
 const b=document.getElementById('density'),storage='sessionpath-news-compact';
 function display(use){
  document.body.classList.toggle('compactNews',use);
  b.setAttribute('aria-pressed',String(use));
  b.title=use?'Show images and descriptions':'Show only headlines in the list';
 }
 let initial=false;
 try{initial=localStorage.getItem(storage)==='1'}catch{}
 display(initial);
 b.onclick=()=>{
  display(!compact());
  try{localStorage.setItem(storage,compact()?'1':'0')}catch{}
  change();
 };
 window.addEventListener('storage',e=>{
  if(e.key===storage){display(e.newValue==='1');change()}
 });
}
// Keep existing elements and browser image decode state across wire refreshes.
export function reconcile(list,rows){
 const keep=new Set(rows);
 for(const child of [...list.children])if(!keep.has(child))child.remove();
 let cursor=list.firstChild;
 for(const row of rows){
  if(cursor===row)cursor=cursor.nextSibling;
  else list.insertBefore(row,cursor);
 }
}
export function storyKey(i){
 return JSON.stringify([i.source,i.url,i.title,i.detail,i.outlet,i.publisher,i.image,i.urgent,i.impact?.status,i.impact?.brief,i.codex,i.pick,i.sol,i.analysis,i.assets,i.related?.map(x=>[x.id,x.title])]);
}
