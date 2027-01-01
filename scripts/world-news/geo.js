import places from '../../docs/world/places.json';
export const all=Object.values(places),by=places;
const extra={
EE:'Estonia|Estonian|Narva|愛沙尼亞|爱沙尼亚',
US:'U.S.|U.S.A.|United States of America|Washington DC|Washington, D.C.|Federal Reserve|FOMC|Fed|White House|Pentagon|Trump|Wall Street|NSA|Mar-a-Lago|New York|Florida|美國|美国|美联储|美聯儲',
GB:'UK|U.K.|British|Britain|Bank of England|英國',CN:'China|Chinese|Beijing|PBOC|中國',JP:'BOJ|Bank of Japan|Japanese|Tokyo',TR:'Turkey|Türkiye|Turkish',TW:'Taiwan|臺灣|台灣|TSMC',KR:'South Korea|South Korean|Seoul|韓國|南韓|南韩|韩国',KP:'North Korea|North Korean|Pyongyang|北韓|北韩',RU:'Russia|Russian|Kremlin|Putin|Moscow|俄羅斯',UA:'Ukraine|Ukrainian|Kyiv|Zelensky|Zelenskyy|烏克蘭',PS:'Gaza|West Bank|Palestinian',IR:'Tehran|Iranian|Iran|伊朗',IL:'Israel|Israeli|Tel Aviv|Netanyahu|以色列',AE:'Dubai|UAE|Emirati',SA:'Saudi|Saudi Arabia|Riyadh|Aramco',YE:'Houthi|Houthis|Yemen|Yemeni',LB:'Hezbollah|Lebanon|Lebanese',VE:'Venezuela|Venezuelan',CA:'Canada|Canadian|Bank of Canada',CH:'Swiss|SNB',CD:'DRC|DR Congo|Democratic Republic of Congo|Democratic Republic of the Congo|Kinshasa',CG:'Congo-Brazzaville|Brazzaville',AU:'RBA|Australia|Australian',IN:'RBI|India|Indian|Mumbai',DE:'Germany|German|Berlin|德國',FR:'France|French|法國',MX:'Mexico|Mexican',EG:'Egypt|Egyptian|Suez Canal',SY:'Syria|Syrian',CI:'Ivory Coast',MM:'Burma',NL:'Dutch|Netherlands',ES:'Spain|Spanish'};
const avoid=new Set(['US','Jordanian','American','Washington, D.C.','British Virgin Islander','Korean','Congo','Congolese','Dominican','Georgia','Georgian','Georgetown','Kingston','Victoria','Port of Spain','San José','Hamilton','Male','Saint George','English','Islamabad Capital Territory','Guinea','Chinese','Indian','Palestine, State of','French','South Georgia','Panama City']);
const words=new Map(),zh=[];
const norm=s=>s.normalize('NFKC').toLowerCase();
for(const c of all){
 for(const a of [c.n,c.capital,c.adj])if(a&&a.length>3&&!avoid.has(a))words.set(norm(a),c.id);
 if(c.zh&&c.zh.length>=2)zh.push([c.zh,c.id]);
}
for(const [id,aliases] of Object.entries(extra))for(const a of aliases.split('|'))if(/[\u3400-\u9fff]/u.test(a))zh.push([a,id]);else words.set(norm(a),id);
const escape=s=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&');
const rx=new RegExp('(?<![\\p{L}\\p{N}])('+[...words.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|')+')(?![\\p{L}\\p{N}])','giu');
export function locate(title){
 title=title.replace(/\b([sn])(?:\.\s*|\s+)korea(n?)\b/gi,(_,d,n)=>(d.toUpperCase()==='S'?'South':'North')+' Korea'+n);
 const found=[];if(/\bUS\b/.test(title))title=title.replace(/\bUS\b/g,'United States');
 for(const m of norm(title).matchAll(rx))found.push(words.get(m[0]));
 for(const [a,id] of zh)if(title.includes(a))found.push(id);
 return [...new Set(found.filter(Boolean))];
}
const terms={
 Crude:/\b(?:WTI|Brent|(?:crude )?oil|OPEC\+?|refiner(?:y|ies)|EIA|petroleum|barrels?|pipeline|Hormuz|tanker[s]?|fuel|gasoline|oilfield|Red Sea|barrel|bpd|refiners?|shipping lane)\b|原油|油价|油價/gi,
 Indices:/\b(?:NQ|ES|S&P(?: 500)?|Nasdaq(?: 100)?|Dow Jones|stocks?|equities|equity|index futures|tech shares|Nvidia|Wall Street|tariffs?|SPX|earnings)\b|纳指|美股/gi,
 Treasuries:/\b(?:treasur(?:y|ies)|bonds?|yields?|FOMC|Fed|Federal Reserve|rate (?:cut|hike|decision)s?|CPI|PCE|nonfarm payrolls|inflation|interest rates?|10-year|2-year)\b|美债|美債|通胀|美联储/gi,
 FX:/\b(?:FX|forex|currenc(?:y|ies)|yen|yuan|sterling|euro|BOJ|ECB|PBOC|BOE|(?:USD|EUR|GBP|CHF|JPY|AUD|NZD|CAD|CNY|CNH)(?:\/?(?:USD|EUR|GBP|JPY|CHF|CAD|CNY|CNH))?)\b|外汇|日元/gi,
 DXY:/\b(?:DXY|greenback|(?:US )?dollar(?: index)?)\b|美元/gi};
export const markets=Object.keys(terms);
export function tag(i,pick){
 const hits=[],assets=[];
 for(const [k,re] of Object.entries(terms)){
  const m=i.title.match(re);if(!m)continue;
  hits.push(...m);assets.push(k);
 }
 i.assets=[...new Set([...(pick?.assets||[]),...(i.analysis?.assets||assets)])];
 i.terms=[...new Set([...(pick?.terms||[]),...hits])].filter(Boolean).sort((a,b)=>b.length-a.length);
 i.pick=pick;i.ids=locate(i.title);
 if(/airfields?|air bases?|airbases?/i.test(i.title)&&i.ids.includes('EE')&&i.ids.includes('RU'))i.ids=['EE','RU',...i.ids.filter(k=>!['EE','RU'].includes(k))];
 if(!i.ids.length&&['White House','CISA','Fed','BEA','EIA'].includes(i.publisher))i.ids=['US'];return i;
}
export function highlight(b,raw){
 const i={...raw,title:window.newsText(raw.title),terms:raw.terms.map(window.newsText)};
 if(!i.terms.length){b.textContent=i.title;return}
 const exp=new RegExp('('+i.terms.map(escape).join('|')+')','ig');
 let start=0;i.title.split(exp).forEach((v,k)=>{const end=start+v.length,partial=/[a-z0-9]/i.test(i.title[start-1]||'')&&/^[a-z0-9]/i.test(v)||/[a-z0-9]/i.test(i.title[end]||'')&&/[a-z0-9]$/i.test(v);start=end;
  if(k%2&&!partial){const m=document.createElement('mark');m.textContent=v;if(i.pick?.terms.some(t=>norm(t)===norm(v)))m.className='ai';b.append(m)}
  else b.append(v);
 });
}