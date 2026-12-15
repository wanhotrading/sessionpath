import {loadMoves,sample,project,observations} from './distance.mjs';
import {clock} from './model.mjs';
import {forecastArchiveState} from '../forecast-archive.mjs';

const tag=(type,cls,text)=>{
  const el=document.createElement(type);
  if(cls)el.className=cls;
  if(text!==undefined)el.textContent=text;
  return el;
};
const pc=x=>x>0&&x<.001?'<0.1%':x<1&&x>.999?'>99.9%':(x*100).toFixed(1)+'%';
const at=(h,id)=>pc(h[id]/h.n);
const labels={I:'Inside',U:'Above',D:'Below'};
const name=h=>h.terminal?'Box end':('+'+h.span+' min');
function grid(rows,before) {
  const table=tag('table','sp-distance-grid');
  const header=table.createTHead().insertRow(),body=table.createTBody();
  const inside=rows[0].side==='I';
  const cols=before?(inside?['By NY','Above¹','Below¹','Either','Stayed in']:['By NY','Back to edge²','Held outside²']):
    ['At NY','Above','Inside','Below','Outside'];
  for(const str of cols)header.append(tag('th','',str));
  for(const h of rows){
    const tr=body.insertRow();
    tr.dataset.horizon=h.terminal?'end':h.span;
    const th=tag('th','',name(h));
    th.scope='row';th.append(tag('small','',clock(h.minute)));
    tr.append(th);
    const values=before?(inside?[at(h,'up'),at(h,'down'),at(h,'exit'),pc(1-h.exit/h.n)]:
      [at(h,'back'),pc(1-h.back/h.n)]):[at(h,'above'),at(h,'inside'),at(h,'below'),pc(1-h.inside/h.n)];
    for(const str of values)tr.append(tag('td','',str));
  }
  return table;
}

// Save only probabilities that the panel actually showed. Do not store chart prices or credentials.
function logForecast(market,date,id,entry) {
  const key='sp-issued-v1-'+market;
  let state;
  try{state=JSON.parse(sessionStorage.getItem(key));}catch{}
  if(!state||state.date!==date||!Array.isArray(state.series))state={date,series:[]};
  let s=state.series.find(s=>s.id===id);
  if(!entry)return s?.values??[];
  if(!s){s={id,values:[]};state.series.push(s);}
  if(!s.values.some(x=>x[0]===entry[0]))s.values.push(entry);
  s.values.sort((a,b)=>a[0]-b[0]);
  try{sessionStorage.setItem(key,JSON.stringify(state));}catch{}
  return s.values;
}
function trail(values,start,end) {
  const el=tag('div','sp-distance-trail'),cap=tag('div','sp-distance-caption');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const label=i=>{
    const [t,u,a,d]=values[i];
    cap.textContent=clock(t)+' NY   ·   Above '+pc(u)+'   ·   Inside '+pc(a)+'   ·   Below '+pc(d);
    svg.setAttribute('aria-valuetext',cap.textContent);
    svg.setAttribute('aria-valuenow',i);
    cursor.setAttribute('x1',x(t));cursor.setAttribute('x2',x(t));
  };
  const x=t=>3+(t-start)*494/(end-start);
  const shape=(type,attrs)=>{
    const n=document.createElementNS(svg.namespaceURI,type);
    for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
    svg.append(n);return n;
  };
  svg.setAttribute('viewBox','0 0 500 94');svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('role','slider');svg.setAttribute('tabindex',0);svg.setAttribute('aria-label','Issued box-end forecasts');
  svg.setAttribute('aria-valuemin',0);svg.setAttribute('aria-valuemax',values.length-1);
  for(const y of [3,47,91])shape('line',{x1:3,x2:497,y1:y,y2:y,stroke:'#c0d0ff33'});
  for(const [i,color] of [[1,'#7ce4ce'],[2,'#cab4ff'],[3,'#ff9eaa']]){
    let d='';
    for(const [j,r] of values.entries()){
      const connected=values[j-1]?.[0]===r[0]-5;
      const a=x(r[0]),b=91-88*r[i];
      d+=(connected?'L':'M')+a+' '+b;
      if(!connected||values[j+1]?.[0]!==r[0]+5)shape('circle',{cx:a,cy:b,r:2.6,fill:color});
    }
    shape('path',{d,fill:'none',stroke:color,'stroke-width':2,'vector-effect':'non-scaling-stroke'});
  }
  const cursor=shape('line',{y1:0,y2:94,stroke:'#fff9','stroke-dasharray':'3 3'});
  let i=values.length-1;
  function hover(e){
    const rect=svg.getBoundingClientRect(),px=(e.clientX-rect.left)/rect.width*500;
    i=values.reduce((a,b,j)=>Math.abs(x(b[0])-px)<Math.abs(x(values[a][0])-px)?j:a,0);
    label(i);
  }
  svg.onpointermove=svg.onpointerdown=hover;
  svg.onkeydown=e=>{
    const n={Home:0,End:values.length-1,ArrowLeft:i-1,ArrowRight:i+1}[e.key];
    if(n!==undefined){e.preventDefault();i=Math.max(0,Math.min(values.length-1,n));label(i);}
  };
  label(i);
  el.append(tag('h4','','Box-end forecasts seen in this tab'),svg,cap);
  if(values.length===1)el.append(tag('small','','The next verified close adds a point. Gaps stay blank.'));
  return el;
}
export function mountDistance(root,market,load=loadMoves){
  if(!document.getElementById('sp-distance-style')){
    const link=tag('link');link.id='sp-distance-style';link.rel='stylesheet';
    link.href=new URL('./outlook.css',import.meta.url).href;document.head.append(link);
  }
  let revision=0,scope='',previous='',saved=null,retry=0;
  const status=text=>root.replaceChildren(tag('p','compact-note',text));
  async function update(ctx,signal,begin=false){
    const {record,window,bounds,date,replay}=ctx;
    const snapshot=record?.snapshot,archive=forecastArchiveState();
    const {minute:start,endMinute:end}=window||{};
    const op=snapshot?.reference_price,avr=snapshot?.avr;
    if(!record||!bounds||![op,avr,bounds.lower,bounds.upper].every(Number.isFinite)||avr<=0||
        !(bounds.lower<=op && op<=bounds.upper && bounds.lower<bounds.upper)||archive.status!=='ready'){
      revision++;scope='';previous='';saved=null;
      status('Waiting for a verified box and AVR.');return;
    }
    const id=[date,record.contract,start,end,bounds.lower,bounds.upper,op,avr,archive.start,!!replay].join('/');
    if(scope===id&&begin)return;
    if(scope!==id){
      revision++;scope=id;previous='';saved=null;retry=0;status('Loading historical moves…');
    }
    const obs=observations(ctx,signal);
    let point=obs.points.at(-1);
    if(saved && saved.t>point.t && saved.t<=obs.due && !saved.private)point=saved;
    else saved={...point,private:!!ctx.privateBars?.size};
    const key=JSON.stringify([id,point.t,point.price,obs.due,obs.events,obs.gap,obs.returned]);
    if(previous===key||Date.now()<retry)return;
    previous=key;
    const run=++revision;
    const {t,price,side}=point;
    if(obs.due===end){
      status(t===end?clock(end)+' NY · Finished '+labels[side].toLowerCase()+' the box.':clock(end)+' NY · Final close unverified.');
      if(obs.events.length)root.append(tag('p','compact-note',obs.events.map(([t,v])=>clock(t)+' '+v).join('  ·  ')));
      const history=logForecast(market,date,id);
      if(history.length)root.append(trail(history,start,end));
      return;
    }
    try{
      const data=await load(market,start);
      if(run!==revision)return;
      const pool=sample(data,archive.start,date);
      if(!pool){status('No earlier completed archive periods for this date.');return;}
      const rows=project(pool,t,price,avr,bounds);
      if(!rows.length)throw Error('No forecast');
      const h=rows.at(-1),frag=document.createDocumentFragment();
      const stamp=(replay?'Replay · ':t<obs.due?'Last verified · ':'')+clock(t)+' NY · '+(t===start?'Decision open':labels[side]+' the box')+' · '+market;
      const head=tag('div','sp-distance-head',stamp);
      head.dataset.time=t;
      frag.append(head);
      const line=tag('div','compact-note sp-distance-sample',pool.n.toLocaleString('en-US')+' windows · '+pool.first+' – '+pool.last);
      line.dataset.archive=archive.start;
      frag.append(line);
      if(t<obs.due)frag.append(tag('p','compact-note sp-distance-delay','No verified close at '+clock(obs.due)+' NY. Showing the earlier forecast.'));
      frag.append(tag('h4','','Closing position'),grid(rows,false));
      frag.append(tag('h4','',side==='I'?(obs.returned?'Another outside close':'At least one outside close'):'Return from '+labels[side].toLowerCase()),grid(rows,true));
      frag.append(tag('p','compact-note',side==='I'?'¹ A path can cross both sides. Either counts it once. Stayed in means every remaining five-minute close was inside.':'² A five-minute close back to or through the '+(side==='U'?'upper':'lower')+' edge counts. A jump across the whole box also qualifies.'));
      const events=tag('div','sp-distance-events');
      for(const [time,v] of obs.events){
        const hit=v.endsWith('75%')&&obs.points.find(x=>x.t===time);
        const odds=hit&&project(pool,time,hit.price,avr,bounds).at(-1);
        events.append(tag('span','',clock(time)+'  '+v+(odds?' · '+pc(1-odds.inside/odds.n)+' outside at touch':'')));
      }
      if(obs.events.length)frag.append(events);
      if(obs.gap)frag.append(tag('p','compact-note','Partial close history. Events after a gap show when the move was observed. Its exact time can be earlier.'));
      if(!replay){
        const entry=[t,h.above/h.n,h.inside/h.n,h.below/h.n];
        const history=logForecast(market,date,id,entry);
        frag.append(trail(history,start,end));
      }
      const about=tag('details','box-close-details sp-distance-how');
      about.open=!!root.querySelector('.sp-distance-how[open]');
      about.append(tag('summary','','How these estimates work'),tag('p','compact-note','We measure both edge distances in AVR, then apply earlier moves from the same market and NY time. Moves are grouped in 0.25 percentage points of AVR. A close on an edge is inside. The 75% touch uses a wick. The return and repeat break use completed closes. Events are shown for context.'),
        tag('p','compact-note','The recent November–December check found more outside closes along the way than estimated. Treat the path estimates as experimental. The 2026 archive has a gap between October and November.'),
        tag('p','compact-note','All times are New York time. Horizons stop at the box end. Only complete windows enter the sample. Earlier replays exclude the entire archive period containing the replay date. The graph saves issued probabilities in this tab. These estimates do not measure trade returns.'));
      frag.append(about);
      root.replaceChildren(frag);
    }catch{
      if(run!==revision)return;
      previous='';retry=Date.now()+15000;
      status('Distance estimates unavailable. Retrying on the next refresh.');
    }
  }
  return update;
}
