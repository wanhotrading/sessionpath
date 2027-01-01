import {fitCoverage,headline,preview,visual} from '../../docs/news-cards.mjs';
import {by} from './geo.js';
const $=id=>document.getElementById(id);
export function focusPlace(i){
 const t=i?.title||'';
 if(/hormuz|霍爾木茲|霍尔木兹/i.test(t))return {pos:[56.45,26.56],n:'Strait of Hormuz',id:'hormuz',channel:true};
 if(/bab.el.mandeb/i.test(t))return {pos:[43.33,12.58],n:'Bab el-Mandeb',id:'mandeb',channel:true};
 if(/suez canal|蘇伊士運河/i.test(t))return {pos:[32.33,30.54],n:'Suez Canal',id:'suez',channel:true};
 return by[i?.ids[0]];
}
const symbols={
 energy:'M6 27h36l-6 10H13Z M13 26V15h8v11 M25 26v-7h10v7 M15 15V9 M6 42q5-4 10 0t10 0t10 0t8 0',
 trade:'M5 16h36l-8-8m8 8-8 8 M43 32H7l8-8M7 32l8 8',
 policy:'M5 18l19-12 19 12ZM10 23v13m9-13v13m10-13v13m9-13v13M6 41h36',
 security:'M24 5l16 6v12q-1 12-16 20Q9 35 8 23V11ZM17 24l5 5 10-11',
 air:'M13 4h22v40H13ZM24 8v5m0 8v6m0 8v5M18 8v6m12-6v6M18 34v6m12-6v6',
 markets:'M7 39V7M7 39h35M12 30l9-12 7 5L41 9M31 9h10v10',
 world:'M24 5a19 19 0 1 1-.01 0M5 24h38M24 5c-13 9-13 29 0 38 13-9 13-29 0-38'
};
const themes=[
 [/airfields?|airbases?|air bases?|runways?|空軍基地/i,'air','Airfields'],
 [/tanker|shipping|strait|oil|hormuz|petroleum|crude|LNG\b|refiner|原油|油輪|石油|海峽/i,'energy','Energy & shipping'],
 [/tariff|export|import|trade deal|關稅|出口/i,'trade','Trade'],
 [/rate cut|rate hike|yields?|federal reserve|fomc|central bank|\bfed\b|貨幣政策|美聯儲/i,'policy','Monetary policy'],
 [/cyber|security|nato|missile|drone|armed forces|war\b|airstrike|troops?|無人機|攻擊|導彈/i,'security','Security'],
 [/stocks?|bonds?|market|indices|currency|dollar|股市|美元/i,'markets','Markets']
];
export function theme(i){
 return themes.find(([r])=>r.test(window.newsText(headline(i))))?.slice(1)||['world','World'];
}
export function level(c){
 if(c.channel)return 4.15;
 return /^(RU|US|CN|CA|AU|BR|IN)$/.test(c.id)?1.56:/^(EE|KR|KP|IL|TW|QA|AE|SG|KW|BH|NL|BE)$/.test(c.id)?4.5:2.45;
}
export function caption(i,source,time){
 const [kind,name]=theme(i),country=focusPlace(i),box=$('cinemaStory');
 $('sceneType').textContent=name;
 $('sceneStamp').textContent=source+'  /  '+time+' ET';
 const title=document.createElement('strong'),frag=document.createDocumentFragment();
 const terms=new Set((i.terms||[]).map(x=>x.toLowerCase()));
 const words=window.newsText(headline(i)).split(/(\s+|(?<=[，。！？]))/u);
 let n=0;
 for(const word of words){
  if(!word.trim()){frag.append(word);continue}
  const span=document.createElement('span');span.textContent=word;
  if(terms.has(word.toLowerCase())||/\d[%.,\d]*|oil|tariffs?|rates?|airfields?|NATO|war\b|tanker|原油|利率/i.test(word))span.className='emphasis';
  span.style.animationDelay=Math.min(1100,n++*48)+'ms';frag.append(span);
 }
 title.append(frag);
 const small=document.createElement('small');
 small.textContent=[country.n,...i.ids.slice(country.channel?0:1,3).map(id=>by[id].n)].join('  /  ');
 const extra=preview(i),picture=visual(i,'scene',source);
 box.replaceChildren(small,title,picture);
 if(extra)box.append(extra);
 box._coverageKey=null;
 fitCoverage(box,[{box,item:i,heading:title,copy:extra}],'tour');
 $('sceneMap').dataset.theme=kind;
 $('sceneIcon').setAttribute('d',symbols[kind]);
 $('sceneAssets').textContent=i.assets.slice(0,4).join('   ·   ');
}
// The arc only links places explicitly mentioned together. It is not a flight track.
export function annotate(i,c,project,visible,w,h){
 const layer=$('sceneMap');
 if(!i||!c||!visible(c.pos)){layer.hidden=true;return}
 const [x,y]=project(c.pos);
 if(x<0||x>w||y<0||y>h){layer.hidden=true;return}
 layer.hidden=false;
 const pin=$('scenePin');
 pin.style.left=x+'px';pin.style.top=(y-(h<530?43:80))+'px';
 const mark=$('locator');mark.style.left=x+'px';mark.style.top=y+'px';
 $('sceneName').textContent=c.n;
 // Regional label anchor in western Russia when the story concerns the Baltic border.
 const second=i.ids.map(id=>id==='RU'&&c.id==='EE'?{...by.RU,pos:[45,57]}:by[id]).find(b=>b!==c&&visible(b.pos)&&
  (([a,b])=>a>65&&a<w-65&&b>86&&b<h*.72&&Math.hypot(a-x,b-y)>Math.min(145,w*.23))(project(b.pos)));
 const arc=$('sceneArc'),other=$('sceneOther');
 arc.style.display=!second?'none':'';
 other.hidden=!second;
 if(!second)return;
 const [a,b]=project(second.pos);
 // In the Baltic border story, keep the airfield illustration on the Russian side.
 if(second.id==='RU'&&c.id==='EE'&&layer.dataset.theme==='air'){
  pin.style.left=a+'px';pin.style.top=(b-(h<530?43:80))+'px';mark.style.left=a+'px';mark.style.top=b+'px';
  $('sceneName').textContent=second.n;other.style.left=x+'px';other.style.top=(y-45)+'px';other.textContent=c.n;
 }else{
 other.style.left=a+'px';other.style.top=b+'px';other.textContent=second.n;
 }
 arc.setAttribute('d','M'+x+' '+y+' Q'+(x+a)/2+' '+Math.max(20,Math.min(y,b)-100)+' '+a+' '+b);
}
export function narrator(){
 const synth=window.speechSynthesis;
 let enabled=false,playing=null,waiting,serial=0;
 const buttons=[$('voice'),$('alertVoice')];
 const voices=()=>synth?.getVoices().filter(v=>v.localService)||[];
 function paint(note){
  for(const b of buttons){
   b.disabled=!synth;
   b.textContent=note||(!synth?'Audio unavailable':enabled?'Voice on':'Read aloud');
   b.setAttribute('aria-pressed',String(enabled));
   b.title=note|| (enabled?'Stop narration':'Read headlines on this device');
  }
 }
 function stop(){
  serial++;clearTimeout(waiting);
  if(playing)synth.cancel();
  playing=null;
 }
 function say(i,one=false){
  stop();if(!i||!synth||(!enabled&&!one))return;
  const text=window.newsText(headline(i)).replace(/https?:\/\/\S+/g,'').replace(/\bS\.\s*Korea/gi,'South Korea').replace(/\bN\.\s*Korea/gi,'North Korea');
  const chinese=/[\u3400-\u9fff]/u.test(text),pool=voices().filter(v=>chinese?/^zh/i.test(v.lang):/^en/i.test(v.lang));
  const voice=pool.find(v=>chinese?/zh-TW/i.test(v.lang):/David|Daniel|Mark|Alex|Guy/i.test(v.name))||(chinese&&pool.find(v=>/Kangkang/i.test(v.name)))||pool[0];
  if(!voice){paint('No local '+(chinese?'Chinese':'English')+' voice');return}
  const key=serial,u=new SpeechSynthesisUtterance(text);
  u.voice=voice;u.lang=voice.lang;u.rate=1.06;u.pitch=.94;
  playing=u;paint();
  u.onend=()=>{if(serial===key){playing=null;clearTimeout(waiting);paint()}};
  u.onerror=()=>{if(serial===key){playing=null;paint('Voice unavailable')}};
  waiting=setTimeout(()=>{if(serial===key){stop();paint('Audio stopped')}},45000);
  synth.speak(u);
 }
 paint();
 return {stop,say,busy:()=>!!playing,toggle(i){
  enabled=!enabled;paint();if(enabled)say(i);else stop();
 }};
}