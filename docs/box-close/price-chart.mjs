import {loadMoves,project,sample} from './distance.mjs';
import {forecastArchiveState} from '../forecast-archive.mjs';
import {clock, earlierRows, priceSide, studyMethod} from './model.mjs';
import {loadBoxStudy} from './card.mjs?v=box-chart-1';
import {bboxScenario, chartRanges, chartScenario, closingCases, minimumPrinted, rememberChartCloses} from './chart-scenario.mjs?v=known-range-1';
import {mountPricePlot} from './price-plot.mjs?v=candles-1';
import {chartBars,readChartExport} from './chart-candles.mjs';
import {privateCandleReader} from './private-candles.mjs';
import {loadExpansionStudy} from '../range-expansion/panel.mjs?v=box-chart-1';
import {avrBand, earlierExpansionCounts, expansionObservations, expansionOdds, expansionStage} from '../range-expansion/model.mjs?v=remaining-avr-1';
import {bboxDistanceBand} from '../bbox-ny-return.mjs?v=bbox-return-quartiles-20261125';

const ticks={CL:.01,NQ:.25,ES:.25,GC:.1};
const pc=v=>(100*v).toFixed(1)+'%';
const sideText={U:'above the upper edge',I:'inside the box',D:'below the lower edge'};
function option(value,label) { return new Option(label,value); }
function times(select,start,end) {
  select.replaceChildren(...Array.from({length:(end-start)/5+1},(_,i)=>option(start+5*i,clock(start+5*i))));
}
function frequency(k,n) {
  return n < 10 ? k+'/'+n : pc(k/n)+' · '+k+'/'+n;
}

export function mountPriceChart(market, readBBox, onCandleChange) {
  const root=document.createElement('section');
  root.id='sessionpath-price-chart';
  root.className='session-price-chart';
  root.setAttribute('aria-label','SessionPath price chart');
  root.innerHTML='<header><h2>SessionPath price chart</h2><div class="price-chart-tools"><button type="button" class="quiet" data-latest hidden>Latest observation</button><button type="button" class="quiet" data-data-button>Candle data</button></div></header>'+
    '<p data-meta class="compact-note" role="status"></p><div data-content hidden>'+
    '<svg class="session-price-plot" role="img" aria-label="Five-minute price bars with frozen SessionPath upper and lower edges and decision open"></svg>'+
    '<p data-source class="compact-note"></p><p data-bar></p><p data-selection></p><dl class="price-chart-odds">'+
    '<div><dt>Box-end close</dt><dd data-close></dd></div><div><dt>BBOX return</dt><dd data-bbox></dd></div>'+
    '<div><dt>Remaining expansion</dt><dd data-expansion></dd></div></dl>'+
    '<details class="price-assumptions"><summary>Explore a price and time</summary><div class="price-controls">'+
    '<label>Time · NY<select data-time></select></label><label>Price<input data-price type="number"></label>'+
    '<label>First breach<select data-breach><option value="auto">Use verified history</option><option value="DC">Assume lower close outside</option><option value="UC">Assume upper close outside</option></select></label>'+
    '<label data-first-label hidden>First breach at<select data-first></select></label>'+
    '<label>Five-minute close path<select data-route><option value="any">Any path</option><option value="returned">Returned and stayed inside</option><option value="again">Outside again after a return</option><option value="held">Stayed outside from first breach</option></select></label>'+
    '<label>Assumed AVR printed · %<input data-printed type="number" min="0" step="0.1" placeholder="Use observed range"></label>'+
    '</div></details><p class="compact-note" data-condition></p></div>'+
    '<dialog data-data-dialog aria-label="Candle data"><header><h2>Candle data</h2><button type="button" class="quiet" data-dismiss>Close</button></header>'+
    '<form data-unlock><label>Private candle read key<input type="password" data-key autocomplete="off" spellcheck="false"></label><button type="submit">Connect privately</button></form>'+
    '<button type="button" data-lock hidden>Disconnect private candles</button><p data-access role="status"></p>'+
    '<label class="price-chart-file">TradingView five-minute CSV<input type="file" accept=".csv,text/csv" data-file></label>'+
    '<p data-import-status role="status"></p></dialog>';
  const field=name=>root.querySelector('[data-'+name+']');
  const meta=field('meta'), content=field('content'), latest=field('latest'), time=field('time'), price=field('price');
  const breach=field('breach'), first=field('first'), route=field('route'), printed=field('printed');
  const format=p=>p.toFixed(market==='GC'?1:2);
  price.step=ticks[market];
  let ctx, scope='', points=[], signal, rows=null, expansion=null, historyError='', expansionError='', readings=[];
  let chosen=null, extra=null, researchRun=0, runKey='', retryAt=0, lastBbox='', bboxRun=0, plotKey='';
  const boxCache=new Map(), bboxCache=new Map(), observedRanges=new Map();
  const collectCloses=rememberChartCloses(market);
  let ranges=[],bars=[],barsByTime=new Map(),imported=null,importScope='';
  const reader=privateCandleReader(market,()=>{syncAccess();if(ctx)update(ctx);onCandleChange?.();});
  const dialog=field('data-dialog');
  function syncAccess(){
    field('unlock').hidden=reader.connected;field('lock').hidden=!reader.active;
    field('access').textContent=reader.message;
  }
  field('data-button').onclick=()=>{syncAccess();dialog.showModal();};
  field('dismiss').onclick=()=>dialog.close();
  field('unlock').onsubmit=e=>{
    e.preventDefault();
    if(!ctx || ctx.record.contract.split(':').at(-1)!==market+'1!'){
      field('access').textContent='Select a verified continuous futures window to connect.';return;
    }
    const entry=field('key');
    if(!reader.connect(entry.value.trim())) {field('access').textContent='Enter your private read key.';return;}
    entry.value='';syncAccess();
  };
  field('lock').onclick=()=>reader.disconnect();
  field('file').onchange=async e=>{
    const file=e.target.files[0], originalScope=importScope;
    e.target.value='';if(!file)return;
    try{
      if(!ctx)throw Error('Select a verified SessionPath window first.');
      if(file.size>20*1024*1024)throw Error('Choose a CSV under 20 MB.');
      const text=await file.text();
      if(originalScope!==importScope || !ctx)return;
      const coverage=readChartExport(text,{...ctx,...ctx.record,name:file.name,tick:ticks[market],
        barAt:t=>reader.bars.get(t)??ctx.barAt?.(t)});
      imported=new Map([...(imported??[]),...coverage]);update(ctx);
      field('import-status').textContent=coverage.size+' completed five-minute candles loaded on this device.';
    }catch(err){field('import-status').textContent=err.message;}
  };
  const plot=mountPricePlot(root.querySelector('svg'),format,ticks[market],select);
  const baseline=()=>({time:points.at(-1)[0], price:points.at(-1)[1]});

  function select(t,p) {
    if (!ctx || !Number.isFinite(t) || !Number.isFinite(p) || p<=0) return;
    chosen={time:t,price:p};
    render();
  }
  function restore() {
    chosen=null; extra=null; breach.value='auto'; route.value='any'; printed.value='';
    field('first-label').hidden=true;
    if(ctx)update(ctx);
  }
  latest.onclick=restore;
  time.onchange=()=>select(Number(time.value),Number(price.value));
  price.oninput=()=>{
    if(Number.isFinite(price.valueAsNumber) && price.valueAsNumber>0) select(Number(time.value),price.valueAsNumber);
  };
  price.onchange=()=>{
    if(price.valueAsNumber>0) {
      extra=price.valueAsNumber;
      chosen={time:Number(time.value),price:extra};
      update(ctx);
    } else render();
  };
  price.onblur=()=>{if(ctx && points.length)price.value=format((chosen??baseline()).price);};
  for (const control of [breach,first,route,printed]) control.onchange=()=>{
    field('first-label').hidden=breach.value==='auto';
    if (!chosen) chosen=baseline();
    render();
  };

  function loadResearch(method) {
    const key=scope+'|'+method;
    if (key===runKey && (!retryAt || Date.now()<retryAt)) return;
    runKey=key; retryAt=0;
    const run=++researchRun, date=ctx.date, start=ctx.window.minute;
    if (method) void loadBoxStudy(market).then(study=>{
      if (run!==researchRun) return;
      rows=earlierRows(study,market,method,date); historyError=''; boxCache.clear(); render();
    }).catch(()=>{if(run===researchRun){historyError='Box-close study unavailable.';retryAt=Date.now()+30000;render();}});
    else historyError='No box-close study for this box method.';
    void loadExpansionStudy(market).then(study=>{
      if (run!==researchRun) return;
      expansion={counts:earlierExpansionCounts(study,date,start),conditioning:study.conditioning};
      expansionError=''; render();
    }).catch(()=>{if(run===researchRun){expansionError='Expansion study unavailable.';retryAt=Date.now()+30000;render();}});
  }

  function showBBox(t,p) {
    const cell=field('bbox'), {minute:start,endMinute:end}=ctx.window;
    const q=bboxScenario({date:ctx.date,minute:t,price:p,bounds:ctx.bounds,snapshot:ctx.record.snapshot});
    if (!q || t===end || t===start || !readBBox) {
      ++bboxRun; lastBbox=''; cell.textContent='Available at completed in-window closes.'; return;
    }
    if (q.inside) {++bboxRun;lastBbox='';cell.textContent='Price is inside the prior NY BBOX.';return;}
    if(t>=510 && ctx.bounds.nyResearchMethod!=='Prior Wide')q.group=null;
    const key=[ctx.date,ctx.year,t,q.side,q.group,t>=510?bboxDistanceBand(q.distance):0].join('|');
    if (key===lastBbox) return;
    lastBbox=key;
    const run=++bboxRun;
    if (!bboxCache.has(key)) {
      if(bboxCache.size>=150) bboxCache.delete(bboxCache.keys().next().value);
      bboxCache.set(key,readBBox(q).catch(error=>{bboxCache.delete(key);throw error;}));
    }
    cell.textContent='Reading earlier dates…';
    void bboxCache.get(key).then(({remaining:r,criteria})=>{
      if (run!==bboxRun) return;
      cell.textContent=r.n ? frequency(r.k,r.n)+' back inside by '+clock(q.end)+' NY'+
        (r.n<30?' · small sample':'')+(criteria?' · '+criteria:'') : 'No matching earlier closes.';
    }).catch(()=>{if(run===bboxRun){lastBbox='';cell.textContent='BBOX study unavailable.';}});
  }

  function showExpansion(t,p) {
    const cell=field('expansion'), {minute:start,endMinute:end}=ctx.window;
    if (t===end) {cell.textContent='Window ended.'; return;}
    if ((t-start)%30) {
      const next=t+(30-(t-start)%30);
      cell.textContent=next<end?'Next study checkpoint '+clock(next)+' NY.':'Last study checkpoint '+clock(end-30)+' NY.';
      return;
    }
    if (!expansion) {cell.textContent=expansionError || 'Reading earlier dates…';return;}
    const i=(t-start)/30, snapshot=ctx.record.snapshot;
    const exact=readings[i], base=readings[Math.min(i,readings.length-1)];
    const floor=minimumPrinted(ranges[(t-start)/5],p,snapshot.avr,base);
    if (!Number.isFinite(floor)) {cell.textContent='Verified range unavailable.';return;}
    const manual=printed.value!=='' && Number.isFinite(printed.valueAsNumber);
    const value=manual?printed.valueAsNumber/100:floor;
    if (value+1e-8<floor) {cell.textContent='This price requires at least '+pc(floor)+' AVR printed.';return;}
    const measured=!manual && Number.isFinite(exact) && Math.abs(exact-floor)<1e-8 && !chosen;
    const [hold,add]=expansionOdds(expansion.counts[i],avrBand(value),expansion.conditioning[expansionStage(start,t)]);
    cell.textContent=hold && add ? pc(hold.probability)+' no further expansion · '+pc(add.probability)+' add ≥25 pp · '+
      (measured?'observed ':manual?'assuming ':'assuming the minimum ')+pc(value)+' AVR printed · '+hold.n+' earlier dates' : 'Too few earlier dates.';
  }

  let movePool=null,moveKey='',movePending=false,moveRetry=0;
  function render() {
    if (!ctx || !points.length) return;
    const {minute:start,endMinute:end}=ctx.window;
    const {time:t,price:p}=chosen??baseline();
    time.value=String(t);
    if(document.activeElement!==price)price.value=format(p);
    latest.hidden=!chosen;
    plot.position({time:t,price:p});
    const side=priceSide(p,ctx.bounds);
    const bar=barsByTime.get(t);
    field('bar').textContent=bar ? clock(t-5)+'–'+clock(t)+' NY · '+(bar.open==null?'Open unavailable':'O '+format(bar.open))+
      ' · H '+format(bar.high)+' · L '+format(bar.low)+' · C '+format(bar.close) : '';
    field('bar').hidden=!bar;
    field('selection').textContent=(chosen?'What if':'Observed')+' · '+clock(t)+' NY · '+format(p)+' · '+sideText[side];
    const sc=chartScenario({signal,bounds:ctx.bounds,start,minute:t,assumed:breach.value,firstAt:Number(first.value)});
    const observed=points.at(-1);
    if (chosen && breach.value==='auto' && observed[0]>start && observed[0]<t) {
      sc.known={time:observed[0],side:priceSide(observed[1],ctx.bounds)};
    }
    const key=JSON.stringify([t,side,sc,route.value]);
    const cell=field('close');
    let condition='';
    if (sc.kind) {
      const bucket=Math.floor((sc.at-1)/30)*30;
      condition=(breach.value==='auto'?'Verified':'Assumed')+' first '+(sc.kind[0]==='U'?'upper':'lower')+
        (sc.kind[1]==='C'?' outside close':' wick, closed inside')+' at '+clock(sc.at)+' · matches breach candles in '+clock(bucket)+'–'+clock(bucket+30)+' NY.';
    } else if (sc.untouched>start) condition='Matches days without a wick breach through '+clock(sc.untouched)+' NY.';
    else condition='First-breach history unrestricted.';
    if (route.value!=='any') condition+=' '+route.selectedOptions[0].textContent+'.';
    if (sc.known) condition+=' Also '+sideText[sc.known.side]+' at '+clock(sc.known.time)+' NY.';
    const direct=route.value==='any' && breach.value==='auto';
    if(direct)condition='Box-end odds use time and AVR distance. Manual path filters switch to the earlier scenario study.';
    else condition+=' Box-end matches use the selected price zone · 2022–Oct 2026.';
    field('condition').textContent=condition;
    if(t===end) cell.textContent='Window-end price '+sideText[side]+'.';
    else if(direct && (t!==start||!chosen||Math.abs(p-ctx.record.snapshot.reference_price)<=1e-8)){
      const result=project(movePool,t,p,ctx.record.snapshot.avr,ctx.bounds).at(-1);
      cell.textContent=result?'Outside '+pc(1-result.inside/result.n)+' · above '+pc(result.above/result.n)+' · inside '+pc(result.inside/result.n)+' · below '+pc(result.below/result.n)+' · '+result.n+' windows':movePending?'Reading earlier dates…':'Distance estimate unavailable.';
    }
    else if(sc.ambiguous) cell.textContent='Both edges broke in the same candle. First side unknown.';
    else if(sc.at>t) cell.textContent='Select a time at or after the assumed first breach.';
    else if(t===start && chosen && Math.abs(p-ctx.record.snapshot.reference_price)>1e-8) cell.textContent='The decision open is fixed.';
    else if (!rows) cell.textContent=historyError || 'Reading earlier dates…';
    else {
      if(!boxCache.has(key)) boxCache.set(key,closingCases(rows,{start,minute:t,side,scenario:sc,route:route.value}));
      const a=boxCache.get(key);
      cell.textContent=a.n ? 'Outside '+frequency(a.U+a.D,a.n)+' · above '+frequency(a.U,a.n)+' · inside '+frequency(a.I,a.n)+
        ' · below '+frequency(a.D,a.n)+(a.n<30?' · small sample':'') : 'No matching earlier windows.';
    }
    showBBox(t,p); showExpansion(t,p);
  }

  function update(data) {
    const b=data?.bounds, open=data?.record?.snapshot.reference_price;
    const valid=[b?.lower,open,b?.upper].every(Number.isFinite) && b.lower<=open && open<=b.upper && b.lower<b.upper;
    if (!valid) {
      reader.refresh(null);
      ctx=null; scope='';movePool=null;moveKey='';movePending=false;runKey='';++researchRun;++bboxRun;lastBbox='';points=[];plotKey='';content.hidden=true;latest.hidden=true;
      for(const key of ['date','cutoff','upper','lower','open'])delete root.dataset[key];
      meta.textContent='Waiting for a verified '+market+' SessionPath box.'; return;
    }
    ctx=data;
    const {date,record,window:{minute:start,endMinute:end,cutoff},replay}=data;
    const archive=forecastArchiveState(),lookup=[market,start,date,archive.start,archive.status].join('/');
    if(lookup!==moveKey || (moveRetry && Date.now()>=moveRetry)){
      moveKey=lookup;movePool=null;movePending=true;moveRetry=0;
      void loadMoves(market,start).then(data=>{
        if(moveKey===lookup && archive.status==='ready')movePool=sample(data,archive.start,date);
      }).catch(()=>{if(moveKey===lookup)moveRetry=Date.now()+15000;}).finally(()=>{
        if(moveKey===lookup){movePending=false;render();}
      });
    }
    const fileScope=[date,record.contract,cutoff,replay].join('|');
    if(fileScope!==importScope){importScope=fileScope;imported=null;field('import-status').textContent='Files stay on this device.';}
    reader.refresh(data);
    const key=[date,record.contract,cutoff,b.upper,b.lower,b.nyResearchMethod||'',replay].join('|');
    if(key!==scope) {
      scope=key; chosen=null; extra=null; signal=null; rows=null; expansion=null; retryAt=0; historyError=''; expansionError='';
      boxCache.clear();bboxCache.clear();observedRanges.clear();lastBbox='';++bboxRun; plotKey=''; readings=[];
      times(time,start,end);times(first,start+5,end);first.value=String(start+5);
      route.value='any';breach.value='auto';field('first-label').hidden=true;printed.value='';
    }
    bars=chartBars(data,imported,reader.bars);
    barsByTime=new Map(bars.map(bar=>[bar.time,bar]));
    const closes=new Map(collectCloses(data));
    for(const bar of bars)closes.set(bar.time,bar.close);
    points=[...closes].sort((a,b)=>a[0]-b[0]);
    if(data.rangeObservation)observedRanges.set(data.rangeObservation.time,data.rangeObservation);
    ranges=chartRanges({...data,barAt:t=>barsByTime.get(t)??data.barAt?.(t)},points,observedRanges);
    readings=expansionObservations({market,date,contract:record.contract,window:data.window,snapshot:record.snapshot,packets:data.packets,
      asOf:data.asOfMinute,replay},readings);
    Object.assign(root.dataset,{date,cutoff,upper:b.upper,lower:b.lower,open});
    content.hidden=false;
    meta.textContent=(replay?'Replay · ':'')+record.contract+' · '+date+' · '+clock(start)+'–'+clock(end)+' NY';
    const last=points.at(-1);
    field('source').textContent=points.length>1?'Last confirmed close '+clock(last[0])+' NY · '+format(last[1])+' · Gaps mark missing closes.':
      'Decision open verified. Five-minute closes appear as they become available.';
    if(bars.length){
      const full=bars.filter(bar=>bar.open!==null).length;
      const legend=[full && full+' candlestick'+(full===1?'':'s'),full<bars.length && (bars.length-full)+' H/L/C bars (open unavailable)'].filter(Boolean);
      field('source').textContent+=' '+legend.join(' · ')+'.';
    }
    const nextPlot=JSON.stringify([points,bars,extra]);
    if(nextPlot!==plotKey){plotKey=nextPlot;plot.draw({points,bars,start,end,open,...b,extra});}
    loadResearch(studyMethod(start,b.nyResearchMethod));
    render();
  }
  function observe(context,value) {
    if(ctx!==context)return;
    if (['breach','ambiguous','unbreached'].includes(value?.status) && value.minute<=context.asOfMinute) signal=value;
    if (signal?.status==='breach' && breach.value==='auto') first.value=String(signal.minute);
    render();
  }
  update(null);
  // Cursor selections, hypothetical prices and manual CSVs stay in the chart.
  return {root,update,observe,verifiedBars:data=>ctx===data ? reader.bars : null};
}
