// ../../../docs/prior-ny-coverage.mjs
// A shortened reference needs the exchange's final-bar timestamp, carried by the
// authenticated sender. The ten-day AVR continues to use full 78-bar sessions.
const coverageClock = new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York',
  year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
function validPriorCoverage(snapshot) {
  const {prior_ny_count: count, prior_ny_date: date, prior_exchange_close: close, avr_dates: dates} = snapshot;
  if (!Array.isArray(dates) || dates.length !== 10) return false;
  if (count === 78) return !close && dates[9] === date;
  if (!Number.isInteger(count) || count < 1 || count >= 78 || typeof close !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00(?:\.000)?Z$/.test(close) || !(dates[9] < date)) return false;
  const ms = Date.parse(close);
  if (!Number.isFinite(ms)) return false;
  const p = Object.fromEntries(coverageClock.formatToParts(ms).map(v => [v.type,v.value]));
  return [p.year,p.month,p.day].join('-') === date && Number(p.hour)*60+Number(p.minute) === 570+5*count;
}

// Exchange holidays are candidates only. Missing observations alone never
// authorize an older BBOX. CME Globex hours: https://www.cmegroup.com/trading-hours
function dayBefore(date) {
  return new Date(Date.parse(date+'T12:00:00Z')-86400000).toISOString().slice(0,10);
}
function priorBusinessDay(date) {
  let d=dayBefore(date);
  while([0,6].includes(new Date(d+'T12:00Z').getUTCDay())) d=dayBefore(d);
  return d;
}

// Gregorian computus. Do the calendar arithmetic at noon UTC, never by
// subtracting a day from a New York timestamp across a DST change.
function goodFriday(y) {
  const f=Math.floor,a=y%19,b=f(y/100),c=y%100;
  const h=(19*a+b-f(b/4)-f((b-f((b+8)/25)+1)/3)+15)%30;
  const l=(32+2*(b%4)+2*f(c/4)-h-c%4)%7;
  const n=h+l-7*f((a+11*h+22*l)/451)+114;
  return new Date(Date.UTC(y,f(n/31)-1,n%31-1,12)).toISOString().slice(0,10);
}
function closureCandidate(date) {
  const d=new Date(date+'T12:00Z'),dow=d.getUTCDay(),md=date.slice(5);
  if(!Number.isFinite(+d)||dow===0||dow===6)return false;
  return md==='01-01'||md==='12-25'||(dow===1&&(md==='01-02'||md==='12-26'))||
    (dow===5&&(md==='12-24'||date===goodFriday(d.getUTCFullYear())));
}

function nyGapStamp(ms) {
  if(!Number.isSafeInteger(ms)||ms%300000||ms<0||ms>8640000000000000)return null;
  const p=Object.fromEntries(coverageClock.formatToParts(ms).map(v=>[v.type,v.value]));
  return {date:[p.year,p.month,p.day].join('-'),minute:Number(p.hour)*60+Number(p.minute)};
}

// Only one skipped weekday is supported. Four times, in epoch milliseconds:
// preceding NY daily close, most recent completed daily close, corresponding
// actual 5m exchange last bar close and the following exchange first bar open.
function validReferenceDate(s,market,date,previous=priorBusinessDay(date)) {
  if(date==='2026-12-28' && !Object.hasOwn(s,'prior_gap')){
    // Preserve already frozen recovery records from before the sender upgrade.
    const count={CL:51,NQ:45,ES:45,GC:51}[market];
    return s.prior_ny_date==='2026-12-24' && s.prior_ny_count===count &&
      s.avr_dates?.[9]==='2026-12-23' && validPriorCoverage(s);
  }
  if(s.prior_ny_date===previous)return !Object.hasOwn(s,'prior_gap');
  if(!closureCandidate(previous)||s.prior_ny_date!==priorBusinessDay(previous)||
    !Array.isArray(s.prior_gap)||s.prior_gap.length!==4||!validPriorCoverage(s))return false;
  const [ref,daily,last,first]=s.prior_gap, close=nyGapStamp(ref), end=nyGapStamp(daily), start=nyGapStamp(first);
  if(!close||!end||!start||ref>daily||daily!==last||last>=first||
     close.date!==s.prior_ny_date||start.date!==dayBefore(date)||start.minute!==1080)return false;
  if(s.prior_ny_count===78 ? close.minute!==1020 : ref!==Date.parse(s.prior_exchange_close))return false;
  // Some Good Fridays have trading only before the NY reference window.
  return ref===daily||(previous===goodFriday(Number(previous.slice(0,4)))&&
    end.date===previous&&end.minute>0&&end.minute<=570);
}

// ../../../docs/box-close/observations.mjs
const UD_EPSILON=1e-8;

function levels75({open,upper,lower}) {
  if (![open,upper,lower].every(Number.isFinite) || upper-open<=UD_EPSILON || open-lower<=UD_EPSILON) return null;
  return {upper,lower,upper75:open+.75*(upper-open),lower75:open-.75*(open-lower)};
}

function closeZone75(price,levels) {
  if (price>levels.upper+UD_EPSILON || price<levels.lower-UD_EPSILON) return 'X';
  if (price>=levels.upper75-UD_EPSILON) return 'U';
  if (price<=levels.lower75+UD_EPSILON) return 'D';
  return 'C';
}

function wickSide75({high,low},levels) {
  const upper=high>=levels.upper75-UD_EPSILON, lower=low<=levels.lower75+UD_EPSILON;
  return upper && lower ? 'B' : upper ? 'U' : lower ? 'D' : '';
}

function scanSessionBox({start,end,through,bounds,barAt}) {
  const last=Math.min(end,5*Math.floor(through/5));
  if (!Number.isFinite(last) || last<start+5) return {status:'waiting'};
  if (!barAt) return {status:'unavailable'};
  const levels=levels75(bounds);
  let touch75, zone75;
  for (let minute=start+5;minute<=last;minute+=5) {
    const bar=barAt(minute);
    if (!bar) return touch75 ? {status:'gap',touch75} : {status:'gap'};
    const upper=bar.high>bounds.upper+UD_EPSILON, lower=bar.low<bounds.lower-UD_EPSILON;
    if (levels) {
      zone75=closeZone75(bar.close,levels);
      if (!touch75) {
        const side=wickSide75(bar,levels);
        if (side) touch75={minute,side,zone:zone75,beforeBreach:!upper&&!lower};
      }
    }
    if (upper&&lower) return {status:'ambiguous',minute,...(touch75&&{touch75})};
    if (upper||lower) return {status:'breach',minute,bar,...(touch75&&{touch75})};
  }
  return {status:'unbreached',minute:last,...(touch75&&{touch75,zone75})};
}

// recovery.mjs
function lastHourRule(closes, avr) {
  const moves = closes.map(close => (close - closes[0]) / avr);
  const hi = Math.max(...moves), lo = Math.min(...moves), end = moves.at(-1);
  const bounce = lo <= -.08 && end-lo >= .08 && moves.indexOf(lo) < 12;
  const fade = hi >= .08 && hi-end >= .08 && moves.indexOf(hi) < 12;
  return bounce && fade ? (moves.indexOf(lo)<moves.indexOf(hi)?4:3) : bounce?3:fade?4:end>=.05?1:end<=-.05?2:5;
}

// Decode the sender's contiguous five-minute history. Only a checkpoint candle's
// open is consumed for that checkpoint. Later OHLC is never used in its forecast.
function recoverCandleSnapshots(evidence, {date, market, observedMs, known}) {
  if (!evidence || evidence.v !== 1 || !Array.isArray(evidence.bars) || !evidence.bars.length ||
      evidence.bars.length > 157 || !Number.isSafeInteger(evidence.base) || evidence.base <= 0) return [];
  const start = nyEpoch(datePlus(date,-1),'19:30');
  if (evidence.from !== start || evidence.from + evidence.bars.length * 300000 > observedMs) return [];
  const tick = PERSONAL_MARKETS[market];
  let base = evidence.base;
  const bars = [];
  for (const row of evidence.bars) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every(Number.isSafeInteger)) return [];
    const [o,h,l,c] = row.map(delta => Number(((base + delta) * tick).toFixed(2)));
    if (l <= 0 || h > 1e9 || h < Math.max(o,c) || l > Math.min(o,c)) return [];
    if (!bars.length && row[0] !== 0) return [];
    bars.push({o,h,l,c}); base += row[3];
  }
  const ref = evidence.reference;
  if (!ref || !Array.isArray(ref.avr_dates) || !(ref.avr > 0)) return [];
  const high = rows => Math.max(...rows.map(b => b.h));
  const low = rows => Math.min(...rows.map(b => b.l));
  const asia = bars.slice(0,78);
  const result = [];
  for (const cutoff of PERSONAL_CUTOFFS) {
    const stamp = nyEpoch(date,cutoff), index = (stamp-start)/300000;
    if (known.some(s => s.cutoff === cutoff) || !bars[index] || asia.length !== 78) continue;
    const past = bars.slice(0,index), open = bars[index].o;
    const rule = lastHourRule(past.slice(-13).map(bar => bar.c), ref.avr);
    const london = cutoff === '08:30' ? past.slice(90) : null;
    const candidate = {...ref,cutoff,as_of:new Date(stamp).toISOString(),ready:true,reference_price:open,
      open_1930:bars[0].o,range_high:Math.max(high(past),open),range_low:Math.min(low(past),open),
      last_hour_rule:rule,avr_count:10,avr_frozen_at:new Date(start).toISOString(),avr_override:false,
      asia_high:high(asia),asia_low:low(asia),asia_close:asia.at(-1).c,asia_complete:true,
      london_high:london?high(london):null,london_low:london?low(london):null,london_close:london?.at(-1).c??null,london_complete:!!london};
    result.push(normalizeSnapshot(candidate,{date,market,observedMs,tick,decisionOpen:false}));
  }
  return result;
}

// chart-candles.mjs

const candleWindows={'03:00':[180,300],'05:00':[300,510],'08:30':[510,960]};
const barMs=300000;

// An optional chart observation can never invalidate a good forecast packet.
function verifiedChartRows(input, research, {date,market,observedMs,lastPrice}) {
  if(!input || typeof input!=='object')return null;
  const count=(observedMs-nyEpoch(date,'03:00'))/barMs;
  if(!Number.isInteger(count) || count<1 || count>156)return null;
  const tick=PERSONAL_MARKETS[market], limit=1e9/tick;
  const goodTick=v=>Number.isSafeInteger(v) && v>0 && v<=limit;
  const rows=Array(count).fill(null), opens=input.opens;
  if(research && Array.isArray(opens) && opens.length<=count) {
    for(let i=0;i<opens.length;i++) {
      const o=opens[i], index=count-opens.length+i, j=index*3;
      const h=research[j],l=research[j+1],c=research[j+2];
      if(goodTick(o) && goodTick(h) && o>=l && o<=h)rows[index]=[o,h,l,c];
    }
  }
  const last=input.bar;
  if(Array.isArray(last) && last.length===4 && last.every(goodTick)) {
    const [o,h,l,c]=last, j=(count-1)*3;
    const agrees=!research || research[j]==null || (h===research[j] && l===research[j+1] && c===research[j+2]);
    if(agrees && l<=Math.min(o,c) && h>=Math.max(o,c) && c===Math.round(lastPrice/tick))rows[count-1]=last;
  }
  return rows.some(Boolean)?rows:null;
}

function privateChartQuery(url, now) {
  const q=url.searchParams, market=q.get('market'), date=q.get('date'), cutoff=q.get('cutoff'), have=q.get('have')??'';
  if(!Object.hasOwn(PERSONAL_MARKETS,market) || !Object.hasOwn(candleWindows,cutoff) || !validDate(date) ||
      date>nyDate(now) || !/^[012]{0,90}$/.test(have) || q.getAll('have').length>1 ||
      [...q.keys()].some(k=>!['market','date','cutoff','have'].includes(k)) ||
      ['market','date','cutoff'].some(k=>q.getAll(k).length!==1))return null;
  const [start,end]=candleWindows[cutoff];
  return have.length<=(end-start)/5 ? {market,date,cutoff,have,start,end} : null;
}

function privateChartWindow(packet,{market,date,cutoff,have,start,end}) {
  const result={schema:'sessionpath.private.candles.v1',market,date,cutoff,contract:market+'1!',through:start,bars:[]};
  const snapshot=packet?.snapshots?.find(s=>s.cutoff===cutoff);
  if(!snapshot || packet.market!==market || packet.session_date!==date || packet.source_symbol!==result.contract ||
      !packet.confirmed || packet.timeframe!=='5' || packet.backadjustment!=='off')return result;
  const tick=PERSONAL_MARKETS[market], research=packet.research_bars??[], full=packet.chart_candles??[];
  const through=Math.min(end, start+5*Math.floor((Date.parse(packet.observed_at)-nyEpoch(date,cutoff))/barMs));
  for(let t=start+5;t<=through;t+=5) {
    const i=(t-180)/5-1,j=i*3, slot=(t-start)/5-1;
    let row=full[i];
    if(!row) {
      if(!Number.isFinite(research[j]))continue;
      const h=research[j],l=research[j+1],c=research[j+2],o=t===start+5?Math.round(snapshot.reference_price/tick):null;
      row=[o!==null && o>=l && o<=h ? o:null,h,l,c];
    }
    if(Number(have[slot]??0)>=(row[0]===null?1:2))continue;
    result.bars.push([t,...row.map(v=>v===null?null:Number((v*tick).toFixed(2)))]);
  }
  result.through=Math.max(start,through);
  return result;
}

// validation.mjs
const PERSONAL_SCHEMA = 'sessionpath.personal.tradingview.v1';
const PERSONAL_AVR_PROFILE = 'continuous-prior10-0930-1600-frozen-before1930-v1';
const PERSONAL_MARKETS = Object.freeze({CL:0.01,NQ:0.25,ES:0.25,GC:0.1});
const PERSONAL_CUTOFFS = ['03:00','05:00','08:30'];
const DECISION_OPEN_TIMING = 'decision_open_v1';
class FeedError extends Error {
  constructor(code,status=400){super(code);this.code=code;this.status=status;}
}
const bad=(code)=>{throw new FeedError(code);};
const nyFormatter = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function nyParts(ms){return Object.fromEntries(nyFormatter.formatToParts(new Date(ms)).map(p=>[p.type,p.value]));}
function datePlus(date,days){return new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);}
function validDate(date){return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date;}
function weekday(date){return ![0,6].includes(new Date(date+'T12:00:00Z').getUTCDay());}
function previousWeekday(date){let prior=datePlus(date,-1);while(!weekday(prior))prior=datePlus(prior,-1);return prior;}
function nyDate(ms){const p=nyParts(ms);return `${p.year}-${p.month}-${p.day}`;}
function targetSessionDate(ms){const p=nyParts(ms),d=`${p.year}-${p.month}-${p.day}`;return Number(p.hour)*60+Number(p.minute)>=1170?datePlus(d,1):d;}
function nyEpoch(date,clock){
  const base=Date.parse(date+'T'+clock+':00Z'); let guess=base;
  for(let i=0;i<3;i++){const p=nyParts(guess);const represented=Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);guess+=base-represented;}
  return guess;
}
function instant(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))bad('INVALID_TIMESTAMP');const n=Date.parse(value);if(!Number.isFinite(n)||new Date(n).toISOString().replace('.000Z','Z')!==value.replace('.000Z','Z'))bad('INVALID_TIMESTAMP');return n;}
function keys(obj,allowed){if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!allowed.includes(k)))bad('UNEXPECTED_FIELDS');}
function price(value,tick){if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>1e9||Math.abs(value/tick-Math.round(value/tick))>0.00001)bad('INVALID_PRICE');return Number((Math.round(value/tick)*tick).toFixed(2));}
const snapshotKeys=['cutoff','as_of','reference_price','open_1930','range_high','range_low','prior_high','prior_low','prior_ny_date','prior_ny_count','avr','avr_count','avr_dates','avr_frozen_at','avr_override','last_hour_rule','asia_high','asia_low','asia_close','asia_complete','london_high','london_low','london_close','london_complete','ready','bbox_history','prior_exchange_close','prior_gap'];
const bboxHistoryKeys=['v','phases','first03','latest_minutes','attempts_up','attempts_down','earlier_close','inherited','past_high','past_low','last_hour_rv'];
// Same contiguous local chart segments as the historical research.
const bboxPhaseEnds=[120,180,300,510];
const bboxPhaseCounts={'03:00':2,'05:00':3,'08:30':4};
const sideMask=(upper,lower)=>(upper?1:0)|(lower?2:0);
function bboxSequenceMatches(prior,next){
  return prior.phases.every((phase,i)=>phase===null||phase===next.phases[i])&&
    (prior.first03===null||prior.first03===next.first03)&&
    prior.attempts_up<=next.attempts_up&&prior.attempts_down<=next.attempts_down&&
    (prior.earlier_close&next.earlier_close)===prior.earlier_close&&
    prior.past_high<=next.past_high&&prior.past_low>=next.past_low;
}
function normalizeBboxHistory(h,s,tick){
  keys(h,bboxHistoryKeys);
  const count=bboxPhaseCounts[s.cutoff];
  const validMask=value=>Number.isInteger(value)&&value>=0&&value<=3;
  if(h.v!==1||!Array.isArray(h.phases)||h.phases.length!==4||h.phases.some((phase,i)=>i<count?!validMask(phase):phase!==null))bad('INVALID_BBOX_HISTORY');
  const phases=[...h.phases];
  const overall=phases.slice(0,count).reduce((mask,phase)=>mask|phase,0);
  const rangeMask=(high,low)=>sideMask(high>s.prior_high,low<s.prior_low);
  if(phases[0]!==rangeMask(s.asia_high,s.asia_low))bad('INVALID_BBOX_ASIA_HISTORY');
  if(count===4&&(phases[2]|phases[3])!==rangeMask(s.london_high,s.london_low))bad('INVALID_BBOX_LONDON_HISTORY');
  if(count===2?h.first03!==null:!validMask(h.first03)||(h.first03&phases[2])!==h.first03)bad('INVALID_BBOX_FIRST_LONDON_BAR');
  const lastPhase=phases.findLastIndex(value=>value!==null&&value>0);
  if(lastPhase<0){
    if(h.latest_minutes!==null)bad('INVALID_BBOX_BREACH_TIME');
  }else {
    const lastClose=bboxPhaseEnds[count-1]-h.latest_minutes;
    const phaseStart=bboxPhaseEnds[lastPhase-1]??-270;
    if(!Number.isInteger(h.latest_minutes)||h.latest_minutes<0||h.latest_minutes%5||lastClose<=phaseStart||lastClose>bboxPhaseEnds[lastPhase])bad('INVALID_BBOX_BREACH_TIME');
  }
  const attemptLimit=2*(bboxPhaseEnds[count-1]+270)/5;
  for(const [attempts,bit] of [[h.attempts_up,1],[h.attempts_down,2]]){
    if(!Number.isInteger(attempts)||attempts<0||attempts>attemptLimit||(attempts>0&&!(overall&bit)))bad('INVALID_BBOX_ATTEMPTS');
  }
  const openSide=rangeMask(s.open_1930,s.open_1930);
  if(!validMask(h.earlier_close)||(h.earlier_close&overall)!==h.earlier_close||h.inherited!==openSide||
    (h.inherited&phases[0])!==h.inherited)bad('INVALID_BBOX_SIDE');
  const high=price(h.past_high,tick),low=price(h.past_low,tick);
  if(high<low||Math.max(high,s.reference_price)!==s.range_high||Math.min(low,s.reference_price)!==s.range_low||
    s.open_1930<low||s.open_1930>high||s.asia_high>high||s.asia_low<low||
    (count===4&&(s.london_high>high||s.london_low<low))||rangeMask(high,low)!==overall)bad('INVALID_BBOX_RANGE');
  if(typeof h.last_hour_rv!=='number'||!Number.isFinite(h.last_hour_rv)||h.last_hour_rv<0||
    h.last_hour_rv>Math.sqrt(12)*(high-low)+1e-5)bad('INVALID_BBOX_VOLATILITY');
  return {v:1,phases,first03:h.first03,latest_minutes:h.latest_minutes,attempts_up:h.attempts_up,
    attempts_down:h.attempts_down,earlier_close:h.earlier_close,inherited:h.inherited,
    past_high:high,past_low:low,last_hour_rv:h.last_hour_rv};
}
function normalizeSnapshot(s,{date,market,observedMs,tick,decisionOpen}){
  keys(s,snapshotKeys);
  const asOf = instant(s.as_of);
  if (!PERSONAL_CUTOFFS.includes(s.cutoff) || asOf !== nyEpoch(date,s.cutoff)) bad('INVALID_CUTOFF');
  // An exact-open packet may publish only its newest cutoff at this boundary.
  // Earlier snapshots and legacy senders keep the original completed-bar rule.
  if (decisionOpen ? observedMs !== asOf : observedMs < asOf + 300000) bad('INVALID_CUTOFF');
  if(!validDate(s.prior_ny_date)||!validReferenceDate(s,market,date,previousWeekday(date)))bad('INVALID_PRIOR_SESSION');
  if(s.ready!==true||s.avr_override!==false||s.avr_count!==10||!validPriorCoverage(s)||s.asia_complete!==true||!Number.isInteger(s.last_hour_rule)||s.last_hour_rule<1||s.last_hour_rule>5)bad('INCOMPLETE_SNAPSHOT');
  if(typeof s.avr!=='number'||!Number.isFinite(s.avr)||s.avr<=0||s.avr>1e9)bad('INVALID_AVR');
  const frozen=nyEpoch(datePlus(date,-1),'19:30');
  if(instant(s.avr_frozen_at)!==frozen)bad('INVALID_AVR_FREEZE');
  if(!Array.isArray(s.avr_dates)||s.avr_dates.length!==10||s.avr_dates.some((d,i)=>!validDate(d)||!weekday(d)||d>=date||(i>0&&d<=s.avr_dates[i-1])||nyEpoch(d,'16:00')>frozen))bad('INVALID_AVR_DATES');
  const result={cutoff:s.cutoff,as_of:new Date(instant(s.as_of)).toISOString()};
  for(const k of ['reference_price','open_1930','range_high','range_low','prior_high','prior_low'])result[k]=price(s[k],tick);
  if(result.prior_high<=result.prior_low||result.range_high<result.range_low||[result.open_1930,result.reference_price].some(v=>v<result.range_low||v>result.range_high))bad('INCONSISTENT_PRICES');
  Object.assign(result,{prior_ny_date:s.prior_ny_date,prior_ny_count:s.prior_ny_count,...(s.prior_exchange_close?{prior_exchange_close:s.prior_exchange_close}:{}),...(s.prior_gap?{prior_gap:[...s.prior_gap]}:{}),avr:s.avr,avr_count:10,avr_dates:[...s.avr_dates],avr_frozen_at:new Date(frozen).toISOString(),avr_override:false,last_hour_rule:s.last_hour_rule});
  for(const k of ['asia_high','asia_low','asia_close'])result[k]=price(s[k],tick);
  if(result.asia_high<=result.asia_low||result.asia_close<result.asia_low||result.asia_close>result.asia_high||result.asia_high>result.range_high||result.asia_low<result.range_low)bad('INCONSISTENT_ASIA');
  result.asia_complete=true;
  const londonReady=s.cutoff==='08:30';
  if(s.london_complete!==londonReady)bad('INVALID_LONDON_STATE');
  for(const k of ['london_high','london_low','london_close']){if(londonReady)result[k]=price(s[k],tick);else {if(s[k]!==null)bad('FUTURE_LONDON_VALUES');result[k]=null;}}
  if(londonReady&&(result.london_high<=result.london_low||result.london_close<result.london_low||result.london_close>result.london_high||result.london_high>result.range_high||result.london_low<result.range_low))bad('INCONSISTENT_LONDON');
  result.london_complete=londonReady;result.ready=true;
  if(market!=='GC'&&Object.hasOwn(s,'bbox_history')){
    // An invalid optional attestation must not disable ordinary Auto-fill.
    try{result.bbox_history=normalizeBboxHistory(s.bbox_history,result,tick);}
    catch(error){if(!(error instanceof FeedError))throw error;}
  }
  return result;
}
function normalizePacket(input,{now=Date.now()}={}){
  keys(input,['schema','token','market','source_symbol','timeframe','timezone','observed_at','sent_at','session_date','avr_profile','feed_type','backadjustment','snapshots','last_price','confirmed','checkpoint_timing','research_bars','recovery','chart']);
  if(input.schema!==PERSONAL_SCHEMA||!Object.hasOwn(PERSONAL_MARKETS,input.market)||input.source_symbol!==input.market+'1!'||input.timeframe!=='5'||input.timezone!=='America/New_York'||input.confirmed!==true||input.feed_type!=='continuous_front_contract'||input.backadjustment!=='off'||input.avr_profile!==PERSONAL_AVR_PROFILE)bad('INVALID_FEED');
  const observedMs=instant(input.observed_at),sentMs=instant(input.sent_at);
  if(observedMs%300000||observedMs>now+5000||now-observedMs>180000||sentMs<observedMs||sentMs>now+30000||now-sentMs>180000||sentMs-observedMs>180000)bad('STALE_TRANSPORT');
  if(!validDate(input.session_date)||input.session_date!==targetSessionDate(observedMs-1))bad('SESSION_DATE_MISMATCH');
  if(!Array.isArray(input.snapshots)||input.snapshots.length>3)bad('INVALID_SNAPSHOTS');
  const decisionOpen = Object.hasOwn(input,'checkpoint_timing');
  if (decisionOpen && (input.checkpoint_timing !== DECISION_OPEN_TIMING || input.snapshots.length === 0)) bad('INVALID_CHECKPOINT_TIMING');
  if (decisionOpen && observedMs > now) bad('STALE_TRANSPORT');
  const snapshots = input.snapshots.map((snapshot,index) => normalizeSnapshot(snapshot, {
    date: input.session_date,
    market: input.market,
    observedMs,
    tick: PERSONAL_MARKETS[input.market],
    decisionOpen: decisionOpen && index === input.snapshots.length - 1
  }));
  if (input.recovery && !decisionOpen && snapshots.length < 3) {
    try {
      const recovered = recoverCandleSnapshots(input.recovery,{date:input.session_date,market:input.market,observedMs,known:snapshots});
      const combined = [...snapshots,...recovered].sort((a,b)=>a.cutoff.localeCompare(b.cutoff));
      const shared = ['open_1930','prior_high','prior_low','prior_ny_date','prior_ny_count','prior_gap','avr','avr_dates','asia_high','asia_low','asia_close'];
      if (combined.every((s,i)=>s.cutoff===PERSONAL_CUTOFFS[i] && (!i ||
          shared.every(k=>JSON.stringify(s[k])===JSON.stringify(combined[0][k])) &&
          s.range_high>=combined[i-1].range_high && s.range_low<=combined[i-1].range_low))) snapshots.splice(0,snapshots.length,...combined);
    } catch (error) { if (!(error instanceof FeedError)) throw error; }
  }
  if(snapshots.some((s,i)=>i&&PERSONAL_CUTOFFS.indexOf(s.cutoff)<=PERSONAL_CUTOFFS.indexOf(snapshots[i-1].cutoff)))bad('DUPLICATE_OR_UNORDERED_CUTOFF');
  if(snapshots.length&&(!weekday(input.session_date)||nyDate(observedMs)!==input.session_date))bad('INVALID_SESSION_DATE');
  // Available snapshots are cumulative; a sender may omit a still-unready cutoff,
  // but must never skip an earlier ready cutoff and supply a later one.
  if(snapshots.some((s,i)=>s.cutoff!==PERSONAL_CUTOFFS[i]))bad('MISSING_EARLIER_CUTOFF');
  const shared=['open_1930','prior_high','prior_low','prior_ny_date','prior_ny_count','prior_gap','avr','avr_count','avr_dates','avr_frozen_at','asia_high','asia_low','asia_close'];
  if(snapshots.some((s,i)=>i&&(shared.some(k=>JSON.stringify(s[k])!==JSON.stringify(snapshots[0][k]))||s.range_high<snapshots[i-1].range_high||s.range_low>snapshots[i-1].range_low)))bad('INCONSISTENT_SNAPSHOT_SEQUENCE');
  let previousHistory=null;
  for(const snapshot of snapshots){
    if(!snapshot.bbox_history)continue;
    if(previousHistory&&!bboxSequenceMatches(previousHistory,snapshot.bbox_history))delete snapshot.bbox_history;
    else previousHistory=snapshot.bbox_history;
  }
  const tick=PERSONAL_MARKETS[input.market],lastPrice=price(input.last_price,tick);
  const researchBars=normalizeResearchBars(input.research_bars,{date:input.session_date,observedMs,tick,lastPrice});
  const chartRows=verifiedChartRows(input.chart,researchBars,{date:input.session_date,market:input.market,observedMs,lastPrice});
  return {schema:PERSONAL_SCHEMA,market:input.market,source_symbol:input.source_symbol,timeframe:'5',timezone:'America/New_York',confirmed:true,observed_at:new Date(observedMs).toISOString(),sent_at:new Date(sentMs).toISOString(),session_date:input.session_date,avr_profile:PERSONAL_AVR_PROFILE,feed_type:'continuous_front_contract',backadjustment:'off',snapshots,last_price:lastPrice,...(decisionOpen?{checkpoint_timing:DECISION_OPEN_TIMING}:{}),...(researchBars?{research_bars:researchBars}:{}),...(chartRows?{chart_candles:chartRows}:{})};
}

function normalizeResearchBars(values,{date,observedMs,tick,lastPrice}){
  if(!Array.isArray(values)||values.length===0||values.length>468||values.length%3)return null;
  const start=nyEpoch(date,'03:00'),end=nyEpoch(date,'16:00');
  const expected=(Math.min(observedMs,end)-start)/300000;
  if(expected!==values.length/3)return null;
  for(let i=0;i<values.length;i+=3){
    const [high,low,close]=[values[i],values[i+1],values[i+2]];
    if(high===null&&low===null&&close===null)continue;
    if(![high,low,close].every(x=>Number.isSafeInteger(x)&&x>0&&x*tick<=1e9)||high<close||close<low)return null;
  }
  if(observedMs<=end&&Math.abs(values.at(-1)*tick-lastPrice)>1e-7)return null;
  return values;
}

// dec28-recovery.mjs

// Dated TradingView replay. The Dec 7 sender gates both normal and recovery
// packets on a Friday reference. Christmas Friday had no NY session.
// Verified Dec 24 contiguous 09:30 to session.islastbar, then all 90 bars
// Dec 27 19:30 to Dec 28 02:55 NY on unadjusted extended continuous charts.
// Only derived checkpoint aggregates here. Decision opens come from each
// authenticated alert's chart rows. No substituted price or estimated bars.
const dec28Night = {
  // prior H/L, AVR, 19:30 open, Asia H/L/C, running H/L, last hour rule,
  // independently observed 03 open, [phase masks, close mask, inherited,
  // last hour RV, min up/down counts, armed edge at 02:55 close].
  CL:[81.25,80.34,1.268,80.24,81.38,79.89,81.14,82.18,79.89,4,81.31,[3,1,3,2,1.04928547,5,0,2]],
  NQ:[28389.5,28185.25,595.925,28120.25,28207.25,27996.5,28058,28207.25,27861,2,27908.25,[2,2,2,2,97.85288703,0,1,1]],
  ES:[7499.75,7457.75,118.525,7469.25,7482,7459,7467.25,7482,7443.5,2,7449.75,[0,2,2,0,14.04234667,0,2,1]],
  GC:[3663.4,3640.2,50.94,3635.2,3657.2,3597.5,3616.9,3657.2,3597.5,2,3607.5,null],
};
const dec28Dates=[10,11,14,15,16,17,18,21,22,23].map(day=>'2026-12-'+day);

// Same conservative count as Pine. Both high/low orderings remain possible.
function dec28Attempts(edge,count,armed,bars) {
  let state=(armed&edge)?[Infinity,count]:[count,Infinity];
  const step=([u,a],side)=>side===0?[Infinity,Math.min(u,a)]:
    side===edge?[Math.min(u,a+1),Infinity]:[u,a];
  for(const [o,h,l,c] of bars){
    const start=step(state,o);
    const x=step(step(start,h),l),y=step(step(start,l),h);
    state=step([Math.min(x[0],y[0]),Math.min(x[1],y[1])],c);
  }
  return Math.min(...state);
}
function dec28History(seed,completed,high,low,upper,lower) {
  const [asia,gap,closed,inherited,rv,up,down,armed]=seed;
  const sides=completed.map(bar=>bar.map(p=>p>upper?1:p<lower?2:0));
  const mask=([,h,l])=>(h===1?1:0)|(l===2?2:0);
  const phase=rows=>rows.length?rows.reduce((m,r)=>m|mask(r),0):null;
  // The last overnight candle breached on all three supported markets.
  let latest=0;
  sides.forEach((r,i)=>{if(mask(r))latest=i+1;});
  const hour=completed.slice(-12);
  const squares=hour.reduce((v,r,i)=>v+(r[3]-(i?hour[i-1][3]:r[0]))**2,0);
  return {v:1,phases:[asia,gap,phase(sides.slice(0,24)),phase(sides.slice(24))],
    first03:sides.length?mask(sides[0]):null,latest_minutes:(sides.length-latest)*5,
    attempts_up:dec28Attempts(1,up,armed,sides),attempts_down:dec28Attempts(2,down,armed,sides),
    earlier_close:sides.reduce((m,r)=>m|r[3],closed),inherited,past_high:high,past_low:low,
    last_hour_rv:hour.length?Number(Math.sqrt(squares).toFixed(8)):rv};
}

function recoverDec28(packet) {
  const {session_date:date,market,chart_candles:rows,snapshots}=packet;
  if(date!=='2026-12-28'||!rows?.[0]||snapshots.length>=3||packet.source_symbol!==market+'1!'||
     !Object.hasOwn(dec28Night,market)||packet.timeframe!=='5'||!packet.confirmed||
     packet.feed_type!=='continuous_front_contract'||packet.backadjustment!=='off')return [];
  const [prior_high,prior_low,avr,open_1930,asia_high,asia_low,asia_close,nightHi,nightLo,rule,verifiedOpen,history]=dec28Night[market];
  const tick=PERSONAL_MARKETS[market],observedMs=Date.parse(packet.observed_at);
  const px=n=>Number((n*tick).toFixed(2));
  if(px(rows[0][0])!==verifiedOpen)return [];
  const indexMarket=market==='NQ'||market==='ES';
  const ref={prior_high,prior_low,avr,open_1930,asia_high,asia_low,asia_close,asia_complete:true,
    prior_ny_date:'2026-12-24',prior_ny_count:indexMarket?45:51,
    prior_exchange_close:indexMarket?'2026-12-24T18:15:00.000Z':'2026-12-24T18:45:00.000Z',
    avr_dates:dec28Dates,avr_count:10,avr_override:false,avr_frozen_at:'2026-12-28T00:30:00.000Z'};
  const result=[];
  for(const [i,cutoff] of PERSONAL_CUTOFFS.entries()){
    const index=[0,24,66][i],stamp=nyEpoch(date,cutoff);
    if(observedMs<stamp+300000||!rows[index]||rows.slice(0,index).includes(null))break;
    const past=rows.slice(0,index).map(row=>row.map(px));
    const hi=Math.max(...past.map(r=>r[1])),lo=Math.min(...past.map(r=>r[2]));
    const h=Math.max(nightHi,hi),l=Math.min(nightLo,lo),open=px(rows[index][0]);
    const london=i===2;
    const s={...ref,ready:true,cutoff,as_of:new Date(stamp).toISOString(),reference_price:open,
      range_high:Math.max(h,open),range_low:Math.min(l,open),
      last_hour_rule:i?lastHourRule(past.slice(-13).map(r=>r[3]),avr):rule,
      london_complete:london,london_high:london?hi:null,london_low:london?lo:null,london_close:london?past.at(-1)[3]:null,
      ...(history?{bbox_history:dec28History(history,past,h,l,prior_high,prior_low)}:{})};
    if(snapshots[i]){
      if(Object.keys(s).some(k=>k!=='bbox_history'&&JSON.stringify(s[k])!==JSON.stringify(snapshots[i][k])))break;
      continue;
    }
    try{result.push(normalizeSnapshot(s,{date,market,observedMs,tick,decisionOpen:false}));}
    catch(error){if(error instanceof FeedError)break;throw error;}
  }
  return result;
}

// state.mjs

function addsBoundaryAtSameObservation(current,incoming){
  if (incoming.observedMs !== current.observedMs || incoming.packet.session_date !== current.packet.session_date || incoming.packet.checkpoint_timing !== DECISION_OPEN_TIMING) return false;
  const boundary = incoming.packet.snapshots.at(-1);
  return boundary?.as_of === incoming.packet.observed_at && !Object.hasOwn(current.snapshotHashes,boundary.cutoff);
}

function canAddBboxHistory(original,candidate){
  if(!original||original.bbox_history||!candidate?.bbox_history)return false;
  const {bbox_history,...candidateInputs}=candidate;
  return JSON.stringify(original)===JSON.stringify(candidateInputs);
}

function addsHistoryAtSameObservation(current,incoming){
  return incoming.observedMs===current.observedMs&&incoming.packet.session_date===current.packet.session_date&&
    incoming.packet.snapshots.some(candidate=>canAddBboxHistory(current.packet.snapshots.find(s=>s.cutoff===candidate.cutoff),candidate));
}
function addsResearchAtSameObservation(current,incoming){
  return incoming.observedMs===current.observedMs&&incoming.packet.session_date===current.packet.session_date&&
    ((incoming.packet.research_bars&&!current.packet.research_bars) ||
      incoming.packet.chart_candles?.some((row,i)=>row && !current.packet.chart_candles?.[i]));
}

function decideFeedUpdate(current,incoming){
  // A historical-feed correction must not stop a fresh transport heartbeat.
  // Snapshot immutability is enforced by retaining first-accepted values below.
  if(current&&incoming.observedMs<=current.observedMs&&!addsBoundaryAtSameObservation(current,incoming)&&!addsHistoryAtSameObservation(current,incoming)&&!addsResearchAtSameObservation(current,incoming))return {status:incoming.packetHash===current.packetHash||incoming.packetHash===current.reconciliation?.sourcePacketHash?'duplicate':'ignored'};
  if(current&&incoming.packet.session_date<current.packet.session_date)return {status:'ignored'};
  return {status:'accepted'};
}
const frozenCutoffs=['03:00','05:00','08:30'];
async function stateHash(value){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function initialProvenance(entry,cutoff,basis){
  return {sourceObservedAt:entry.packet.observed_at,receivedAt:entry.receivedAt,sourcePacketHash:entry.reconciliation?.sourcePacketHash??entry.packetHash,snapshotHash:entry.snapshotHashes[cutoff],basis};
}
async function reconcileFrozenCheckpoints(current,incoming){
  const sameDay=current?.packet.session_date===incoming.packet.session_date;
  const prior=new Map((sameDay?current.packet.snapshots:[]).map(snapshot=>[snapshot.cutoff,snapshot]));
  const supplied=new Map(incoming.packet.snapshots.map(snapshot=>[snapshot.cutoff,snapshot]));
  const snapshots=[],snapshotHashes={},checkpointProvenance={},retainedCutoffs=[],revisedCutoffs=[],missingCutoffs=[],addedCutoffs=[],historyAddedCutoffs=[],changedFields={};
  for(const cutoff of frozenCutoffs){
    const original=prior.get(cutoff),candidate=supplied.get(cutoff);
    if(original){
      const addingHistory=canAddBboxHistory(original,candidate);
      snapshots.push(addingHistory?candidate:original);
      snapshotHashes[cutoff]=addingHistory?incoming.snapshotHashes[cutoff]:current.snapshotHashes[cutoff];
      retainedCutoffs.push(cutoff);
      checkpointProvenance[cutoff]=current.checkpointProvenance?.[cutoff]??initialProvenance(current,cutoff,'legacy-receipt');
      if(addingHistory){
        historyAddedCutoffs.push(cutoff);
        checkpointProvenance[cutoff]={...checkpointProvenance[cutoff],bboxHistory:initialProvenance(incoming,cutoff,'enriched-matching-checkpoint')};
      }else if(!candidate)missingCutoffs.push(cutoff);
      else if(incoming.snapshotHashes[cutoff]!==current.snapshotHashes[cutoff]){
        revisedCutoffs.push(cutoff);
        changedFields[cutoff]=Object.keys(original).filter(key=>JSON.stringify(original[key])!==JSON.stringify(candidate[key]));
      }
    }else if(candidate){
      // The caller independently validated this fresh publisher packet before
      // storage. The first verified value for a NEW decision is kept verbatim,
      // including source corrections; never fabricate an older baseline into it.
      snapshots.push(candidate);snapshotHashes[cutoff]=incoming.snapshotHashes[cutoff];addedCutoffs.push(cutoff);
      checkpointProvenance[cutoff]=initialProvenance(incoming,cutoff,'first-received');
    }
  }
  // Keep transport timestamps and the reported quote when an authenticated
  // boundary or matching history enriches the same observation.
  const addingBoundary = current && addsBoundaryAtSameObservation(current,incoming);
  const sameObservation = current && (addingBoundary || addsHistoryAtSameObservation(current,incoming) || addsResearchAtSameObservation(current,incoming));
  const packet = sameObservation
    ? {...current.packet,...(addingBoundary?{checkpoint_timing:DECISION_OPEN_TIMING}:{}),snapshots}
    : {...incoming.packet,snapshots};
  const researchBars=(sameDay?current.packet.research_bars:null)||[];
  const suppliedBars=incoming.packet.research_bars||[];
  const length=Math.max(researchBars.length,suppliedBars.length);
  // A later delivery can fill gaps or extend coverage. Freeze the first H/L/C
  // to prevent a provider correction changing an already displayed first breach.
  if(length)packet.research_bars=Array.from({length},(_,i)=>researchBars[i]??suppliedBars[i]??null);
  const priorChart=(sameDay?current.packet.chart_candles:null)??[], newChart=incoming.packet.chart_candles??[];
  const chartLength=Math.max(priorChart.length,newChart.length);
  if(chartLength)packet.chart_candles=Array.from({length:chartLength},(_,i)=>{
    if(priorChart[i])return priorChart[i];
    const bar=newChart[i], j=i*3;
    if(!bar || (researchBars[j]!=null && bar.slice(1).some((v,k)=>v!==researchBars[j+k])))return null;
    return bar;
  });
  // Reconstruct only missing checkpoints, using the frozen, contiguous private
  // candles above. Record the recovery separately from direct sender receipts.
  for(const s of recoverDec28(packet)){
    snapshots.push(s);
    addedCutoffs.push(s.cutoff);
    snapshotHashes[s.cutoff]=await stateHash(s);
    checkpointProvenance[s.cutoff]={...initialProvenance(incoming,s.cutoff,'verified-overnight-replay-and-alert-candles'),snapshotHash:snapshotHashes[s.cutoff]};
  }
  const endpointCloses={...(sameDay?current.packet.endpoint_closes:null)};
  for(const cutoff of ['05:00','08:30']){
    const snapshot=snapshots.find(s=>s.cutoff===cutoff);
    if(nyEpoch(incoming.packet.session_date,cutoff)===incoming.observedMs)endpointCloses[cutoff]??=incoming.packet.last_price;
    if(cutoff==='08:30'&&snapshot?.london_complete)endpointCloses[cutoff]??=snapshot.london_close;
  }
  if(Object.keys(endpointCloses).length)packet.endpoint_closes=endpointCloses;
  const reconciliation={schema:'sessionpath.tradingview.reconciliation.v1',policy:'first-accepted-per-checkpoint',status:revisedCutoffs.length||missingCutoffs.length?'preserved_frozen':'aligned',sourceObservedAt:incoming.packet.observed_at,sourcePacketHash:incoming.packetHash,retainedCutoffs,revisedCutoffs,missingCutoffs,addedCutoffs,changedFields,...(historyAddedCutoffs.length?{historyAddedCutoffs}:{})};
  // The composite can contain first-accepted checkpoints from different source
  // revisions. Its own hash must describe the stored packet, not a rejected
  // replacement; per-cutoff provenance identifies each authenticated source.
  const packetHash=JSON.stringify(packet)===JSON.stringify(incoming.packet)?incoming.packetHash:await stateHash(packet);
  const transport = sameObservation ? current : incoming;
  return {...transport,packet,packetHash,snapshotHashes,checkpointProvenance,reconciliation};
}
// SQLite-backed Durable Objects also expose the transactional KV storage API.
// Keep frozen daily inputs separately from the live heartbeat. Neither record
// contains a token; unchanged five-minute heartbeats do not rewrite history.
const MAX_HISTORY_DATES=1024;
class PersonalFeedStore {
  constructor(storage,{historyLimit=MAX_HISTORY_DATES}={}){this.storage=storage;this.historyLimit=historyLimit;}
  async getLatest(){return (await this.storage.get('latest'))??null;}
  async getHistory(date){
    const saved=await this.storage.get('history:'+date);
    if(saved)return saved;
    const latest=await this.getLatest();
    return latest?.packet.session_date===date&&latest.packet.snapshots.length?latest:null;
  }
  async archive(tx,entry){
    if(!entry?.packet.snapshots.length)return;
    const date=entry.packet.session_date,key='history:'+date,prior=await tx.get(key);
    if(prior&&JSON.stringify(prior.snapshotHashes)===JSON.stringify(entry.snapshotHashes)&&
       JSON.stringify(prior.packet.endpoint_closes)===JSON.stringify(entry.packet.endpoint_closes)&&
       JSON.stringify(prior.packet.research_bars)===JSON.stringify(entry.packet.research_bars)&&
       JSON.stringify(prior.packet.chart_candles)===JSON.stringify(entry.packet.chart_candles))return;
    if(prior&&decideFeedUpdate(prior,entry).status!=='accepted')return;
    await tx.put(key,entry);
    if(prior)return;
    const dates=[...new Set([...(await tx.get('history-dates')??[]),date])].sort();
    while(dates.length>this.historyLimit)await tx.delete('history:'+dates.shift());
    await tx.put('history-dates',dates);
  }
  async accept(incoming){return this.storage.transaction(async tx=>{
    const current=await tx.get('latest'),result=decideFeedUpdate(current,incoming);
    if(result.status==='accepted'){
      const reconciled=await reconcileFrozenCheckpoints(current,incoming);
      // Upgrade old deployments lazily: save their last complete day before
      // the next session replaces it, even when the new packet is a heartbeat.
      await this.archive(tx,current);await this.archive(tx,reconciled);
      await tx.put('latest',reconciled);
    }
    return result;
  });}
}

// overnight-timing.mjs

const OVERNIGHT_STEP_MS = 300_000;
const OVERNIGHT_EPS = 1e-8;
const overnightMask = (high, low, upper, lower) =>
  Number(high > upper + OVERNIGHT_EPS) + 2 * Number(low < lower - OVERNIGHT_EPS);
const overnightSide = (price, upper, lower) => overnightMask(price, price, upper, lower);
const overnightFlag = value => Number.isInteger(value) && value >= 0 && value <= 3 ? value : null;

// The current sender supplies contiguous H/L/C from 03:00 when coverage is complete.
// Its 19:30–03:00 checkpoint supplies edge flags, but no sequence of within-window closes.
function summarizeOvernightTiming(packet) {
  if (!packet || !['CL', 'NQ', 'ES'].includes(packet.market) || !packet.snapshots.length) return null;
  const at03 = nyEpoch(packet.session_date, '03:00');
  const stamp = Date.parse(packet.observed_at);
  const elapsed = (stamp - at03) / OVERNIGHT_STEP_MS;
  if (!Number.isInteger(elapsed) || elapsed < 0) return null;
  const step = Math.min(174, 108 + elapsed);
  const window = step < 132 ? 2 : 3;
  const cutoff = window === 2 ? '03:00' : '05:00';
  const start = window === 2 ? 108 : 132;
  const opening = packet.snapshots.find(snapshot => snapshot.cutoff === cutoff);
  const { prior_high: upper, prior_low: lower, prior_ny_date: priorDate } = opening || packet.snapshots[0];
  const matching = packet.snapshots.filter(s => s.prior_high === upper && s.prior_low === lower && s.prior_ny_date === priorDate);
  const tick = PERSONAL_MARKETS[packet.market];
  const bars = packet.research_bars || [];
  function barAt(closeStep) {
    const index = (closeStep - 109) * 3;
    if (!Number.isFinite(bars[index])) return null;
    return bars.slice(index, index + 3).map(value => value * tick);
  }
  const phases = matching.find(s => s.bbox_history)?.bbox_history.phases;
  const asia = overnightFlag(phases?.[0]);
  const gap = overnightFlag(phases?.[1]);
  const night = asia === null || gap === null ? null : asia | gap;
  const early = matching.filter(s => s.cutoff !== '03:00')
    .map(s => overnightFlag(s.bbox_history?.phases?.[2])).find(v => v !== null);

  function scan(from, through) {
    let mask = 0;
    let complete = true;
    for (let close = from + 1; close <= through; close++) {
      const bar = barAt(close);
      if (!bar) { complete = false; continue; }
      mask |= overnightMask(bar[0], bar[1], upper, lower);
    }
    return { mask, complete };
  }

  function traces(through) {
    return [1, 2].map(edge => {
      let breached = Boolean(night & edge);
      let returnConfirmed = false;
      let armed = false;
      let freshWindow = null;
      for (let close = 109; close <= through; close++) {
        const bar = barAt(close);
        if (!bar) { armed = false; continue; }
        const wick = Boolean(overnightMask(bar[0], bar[1], upper, lower) & edge);
        // Test the wick first. A close back inside on this bar cannot arm
        // the same bar as a fresh attempt, regardless of its intrabar path.
        if (wick && armed) { freshWindow ??= close <= 132 ? 2 : 3; armed = false; }
        breached ||= wick;
        if (breached && overnightSide(bar[2], upper, lower) === 0) {
          returnConfirmed = true;
          armed = true;
        }
      }
      return { returnConfirmed, freshWindow };
    });
  }

  const active = scan(start, step);
  const earlyBars = window === 3 && early === undefined ? scan(108, 132) : null;
  const openingSide = opening ? overnightSide(opening.reference_price, upper, lower) : null;
  const price = step === start ? opening?.reference_price :
    elapsed <= 66 ? packet.last_price : packet.endpoint_closes?.['08:30'] ?? barAt(174)?.[2];
  const position = Number.isFinite(price) ? overnightSide(price, upper, lower) : null;
  return {
    version: 1, window, step, price: price ?? null, position, openingSide, lower, upper,
    past: [null, night, ...(window === 3 ? [early ?? (earlyBars?.complete ? earlyBars.mask : null)] : [])],
    activeMask: active.mask | (openingSide ?? 0) | (position ?? 0),
    activeComplete: openingSide !== null && active.complete,
    priorPaths: traces(start), observedPaths: traces(step),
  };
}

// remaining-expansion.mjs

function verifiedExpansionCheckpoints(packet, windows) {
  const bars = packet.research_bars;
  const tick = PERSONAL_MARKETS[packet.market];
  if (!Array.isArray(bars) || !tick) return null;
  const anchor = nyEpoch(packet.session_date, '03:00');
  const lastConfirmed = 180 + Math.floor((Date.parse(packet.observed_at) - anchor) / 300000) * 5;
  const range = {};
  for (const snapshot of packet.snapshots) {
    const window = windows[snapshot.cutoff];
    if (!window || !(snapshot.avr > 0)) continue;
    const [start, end] = window;
    const readings = [];
    let high = Math.round(snapshot.range_high / tick);
    let low = Math.round(snapshot.range_low / tick);
    for (let minute = start; minute < end && minute < lastConfirmed; minute += 5) {
      const index = ((minute - 180) / 5) * 3;
      const upper = bars[index];
      const lower = bars[index + 1];
      if (!Number.isSafeInteger(upper) || !Number.isSafeInteger(lower)) break;
      high = Math.max(high, upper);
      low = Math.min(low, lower);
      const at = minute + 5;
      if ((at - start) % 30 === 0) readings.push((high - low) * tick / snapshot.avr);
    }
    if (readings.length) range[snapshot.cutoff] = readings;
  }
  return Object.keys(range).length ? range : null;
}

// next-window-preview.mjs

const candleMs = 300_000;
const earlyLondonBars = 24;
const londonBars = 66;

function verifiedNextWindowObservation(packet) {
  const tick = PERSONAL_MARKETS[packet.market];
  const observed = Date.parse(packet.observed_at);
  const count = (observed - nyEpoch(packet.session_date, '03:00')) / candleMs;
  if (!tick || !Number.isInteger(count) || count < 0 || count >= londonBars) return null;

  const lateLondon = count >= earlyLondonBars;
  const cutoff = lateLondon ? '05:00' : '03:00';
  const snapshot = packet.snapshots.find(item => item.cutoff === cutoff);
  if (!snapshot || !Number.isFinite(packet.last_price)) return null;

  const from = lateLondon ? earlyLondonBars : 0;
  const bars = packet.research_bars || [];
  const closeTicks = Math.round(packet.last_price / tick);
  if (count > from && bars[3 * count - 1] !== closeTicks) return null;

  let high = Math.round(snapshot.range_high / tick);
  let low = Math.round(snapshot.range_low / tick);
  let londonHigh = -Infinity;
  let londonLow = Infinity;
  let completeLondon = true;
  for (let index = 0; index < count; index++) {
    const upper = bars[index * 3];
    const lower = bars[index * 3 + 1];
    if (!Number.isSafeInteger(upper) || !Number.isSafeInteger(lower)) {
      if (index >= from) return null;
      completeLondon = false;
      continue;
    }
    high = Math.max(high, upper);
    low = Math.min(low, lower);
    londonHigh = Math.max(londonHigh, upper);
    londonLow = Math.min(londonLow, lower);
  }
  if (closeTicks < low || closeTicks > high) return null;

  const result = {
    version:1, cutoff, as_of:packet.observed_at, close:packet.last_price,
    range_high:high * tick, range_low:low * tick,
  };
  if (lateLondon) {
    if (completeLondon) {
      result.london_high = londonHigh * tick;
      result.london_low = londonLow * tick;
    }
  } else {
    // At 05:00 its prior hour starts with the 04:00 close. Fill the unobserved
    // part of that hour with the latest close in the unchanged-price scenario.
    const hour = Array.from({length:13}, (_, index) => {
      const step = 12 + index;
      return step <= count ? bars[3 * step - 1] * tick : packet.last_price;
    });
    result.projected_last_hour_rule = lastHourRule(hour, snapshot.avr);
  }
  return result;
}

// bbox-return-path.mjs

const bboxCandleMs = 300_000;
const bboxCandleSide = (close, low, high) => close > high ? 1 : close < low ? -1 : 0;

function verifiedBBoxReturnPath(packet) {
  const tick = PERSONAL_MARKETS[packet.market];
  const observed = Date.parse(packet.observed_at);
  if (!(tick > 0) || !Number.isFinite(observed)) return null;
  const count = (observed - nyEpoch(packet.session_date, '03:00')) / bboxCandleMs;
  if (!Number.isInteger(count) || count <= 0 || count >= 156) return null;

  // The 05:00 close is still part of the first BBOX check window.
  const cutoff = count >= 66 ? '08:30' : count <= 24 ? '03:00' : '05:00';
  const snapshot = packet.snapshots.find(item => item.cutoff === cutoff) ??
    (cutoff === '08:30' ? packet.snapshots.at(-1) : null);
  if (!snapshot) return null;
  const {prior_low, prior_high} = snapshot;
  const low = Math.round(prior_low / tick);
  const high = Math.round(prior_high / tick);
  const close = Math.round(packet.last_price / tick);
  const bars = packet.research_bars;
  if (!(high > low && low > 0) || bars?.[3 * count - 1] !== close) return null;
  const side = bboxCandleSide(close, low, high);
  if (!side) return null;

  const opening = packet.snapshots.find(item => item.cutoff === '03:00' &&
    item.prior_high === prior_high && item.prior_low === prior_low);
  let earlierOutside = null;
  if (opening) {
    const mask = opening.bbox_history?.earlier_close;
    if (Number.isInteger(mask)) {
      earlierOutside = !!(mask & (side > 0 ? 1 : 2));
    } else if (opening.asia_complete && bboxCandleSide(Math.round(opening.asia_close / tick), low, high) === side) {
      earlierOutside = true;
    } else if (side > 0 ? opening.range_high <= prior_high : opening.range_low >= prior_low) {
      earlierOutside = false;
    }
  }
  const evidence = {as_of:packet.observed_at, prior_low, prior_high, side};
  let outsideSeen = earlierOutside === true;
  let complete = true;
  for (let index = 2; index < 3 * count - 1; index += 3) {
    const earlier = bars[index];
    if (!Number.isSafeInteger(earlier)) {
      complete = false;
      continue;
    }
    const position = bboxCandleSide(earlier, low, high);
    if (position === 0 && outsideSeen) return {...evidence, state:'outside_again'};
    if (position === side) outsideSeen = true;
  }
  // A missing close can hide a return. A proven repeat is still valid across
  // a gap because each of its required closes was actually observed.
  return complete ? {...evidence, state:'still_outside', since:earlierOutside === false ? '19:30' : '03:00'} : null;
}

// router.mjs
const PERSONAL_ORIGIN='https://wanhotrading.github.io';
const MAX_BODY_BYTES=16384;
const encoder=new TextEncoder();
function hasValidMarketQuery(url){return [...url.searchParams.keys()].every(k=>k==='market')&&url.searchParams.getAll('market').length===1&&Object.hasOwn(PERSONAL_MARKETS,url.searchParams.get('market'));}
const historyDateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
function hasValidHistoryQuery(url,current){
  const date=url.searchParams.get('date'),parts=Object.fromEntries(historyDateFormat.formatToParts(current).map(p=>[p.type,p.value])),today=`${parts.year}-${parts.month}-${parts.day}`;
  return [...url.searchParams.keys()].every(k=>k==='market'||k==='date')&&url.searchParams.getAll('market').length===1&&url.searchParams.getAll('date').length===1&&Object.hasOwn(PERSONAL_MARKETS,url.searchParams.get('market'))&&/^20\d{2}-\d{2}-\d{2}$/.test(date??'')&&Number.isFinite(Date.parse(date+'T00:00:00Z'))&&new Date(date+'T00:00:00Z').toISOString().slice(0,10)===date&&date<=today;
}
async function readHistory(market,date,env){
  const saved=await env.PERSONAL_FEEDS.getByName(market).getHistory(date);
  return {schema:'sessionpath.tradingview.history.v1',status:saved?.packet.snapshots.length?'ready':'unavailable',date,receivedAt:saved?.receivedAt??null,packet:publicPacket(saved?.packet),source:'TradingView personal Pine alert',validationBasis:'authenticated_pine_attestation',...checkpointMetadata(saved)};
}
// A source may revise historical candles when its alert runtime recalculates.
// Reads retain the first verified version of EACH decision checkpoint. A later
// checkpoint is verified on its own receipt, rather than being represented as
// part of one unchanged upstream packet. These receipts contain no credentials.
function checkpointMetadata(entry){
  return {snapshotPolicy:'first-accepted-per-checkpoint',checkpointProvenance:entry?.checkpointProvenance??null,reconciliation:entry?.reconciliation??null};
}
async function readSnapshot(market,env,current){
  const latest=await env.PERSONAL_FEEDS.getByName(market).getLatest();
  const stale=latest&&(current-latest.observedMs>480000||current-Date.parse(latest.receivedAt)>480000||latest.packet.session_date!==targetSessionDate(current));
  return {schema:'sessionpath.tradingview.read.v1',status:stale?'stale':latest?.packet.snapshots.length?'ready':'waiting',receivedAt:latest?.receivedAt??null,packet:publicPacket(latest?.packet,!stale),source:'TradingView personal Pine alert',validationBasis:'authenticated_pine_attestation',...checkpointMetadata(latest)};
}
function publicPacket(packet,includeLiveObservations=false){
  if(!packet)return null;
  const {research_bars,chart_candles,...published}=packet;
  const overnight = summarizeOvernightTiming(packet);
  const expansion = verifiedExpansionCheckpoints(packet,followupWindows);
  const preview = includeLiveObservations ? verifiedNextWindowObservation(packet) : null;
  const bboxReturn = includeLiveObservations ? verifiedBBoxReturnPath(packet) : null;
  return {...published,
    ...(research_bars?{research_through:180+5*(research_bars.length/3)}:{}),
    ...(expansion?{range_expansion:expansion}:{}),
    ...(overnight?{overnight_timing:overnight}:{}),
    ...(preview?{next_window_observation:preview}:{}),
    ...(bboxReturn?{bbox_return_path:bboxReturn}:{}),
  };
}
const followupWindows={'03:00':[180,300],'05:00':[300,510],'08:30':[510,960]};
function followupQuery(url,now){
  const query=url.searchParams;
  if(query.size!==5||['market','date','cutoff','upper','lower'].some(k=>query.getAll(k).length!==1))return null;
  const market=query.get('market'),date=query.get('date'),cutoff=query.get('cutoff');
  if(!Object.hasOwn(PERSONAL_MARKETS,market)||!validDate(date)||date>nyDate(now)||!Object.hasOwn(followupWindows,cutoff))return null;
  const read=name=>/^\d{1,10}(?:\.\d{1,8})?$/.test(query.get(name))?Number(query.get(name)):NaN;
  const upper=read('upper'),lower=read('lower');
  if(!(upper>lower&&lower>0&&upper<=1e9))return null;
  return {market,date,cutoff,upper,lower};
}
function verifiedFirstBreach(packet,{market,date,cutoff,upper,lower}){
  const range=followupWindows[cutoff];
  if(!packet||packet.session_date!==date||packet.market!==market||!range)return {status:'unavailable'};
  const snapshot=packet.snapshots.find(s=>s.cutoff===cutoff);
  if(!snapshot)return {status:'unavailable'};
  const [start,end]=range,bars=packet.research_bars,tick=PERSONAL_MARKETS[market];
  if(!bars?.length)return {status:'unavailable'};
  const through=Math.min(end,180+5*(bars.length/3));
  const result=scanSessionBox({start,end,through,bounds:{open:snapshot.reference_price,upper,lower},barAt(minute){
    const offset=3*((minute-180)/5-1);
    if(bars[offset]===null)return null;
    return {high:bars[offset]*tick,low:bars[offset+1]*tick,close:bars[offset+2]*tick};
  }});
  if(result.status!=='breach')return result;
  const {bar,...confirmed}=result;
  const {high,low,close}=bar,epsilon=1e-8,width=upper-lower;
  const up=high>upper+epsilon;
  const outside=close>upper+epsilon||close<lower-epsilon;
  const reaches=factor=>up?high>=lower+factor*width-epsilon:low<=upper-factor*width+epsilon;
  return {...confirmed,observation:{side:up?'U':'D',signalType:outside?'CLOSE_OUTSIDE':'WICK_ONLY',
    strengthPercent:outside?Math.max(0,100*(up?close-upper:lower-close)/width):null,
    alreadyReached:{reach120:reaches(1.2),reach130:reaches(1.3)}}};
}
async function sha256(value,cryptoImpl=globalThis.crypto){return Array.from(new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',encoder.encode(value)))).map(b=>b.toString(16).padStart(2,'0')).join('');}
async function authenticateToken(token,expectedHash,cryptoImpl=globalThis.crypto){
  if(typeof expectedHash!=='string'||!/^[a-f0-9]{64}$/.test(expectedHash))throw new FeedError('SERVICE_UNCONFIGURED',503);
  // Both buffers are fixed-size SHA-256 digests. Workers supplies a native
  // timing-safe comparison; tests inject Node's native equivalent.
  const supplied=await cryptoImpl.subtle.digest('SHA-256',encoder.encode(typeof token==='string'?token:''));
  const expected=Uint8Array.from(expectedHash.match(/../g),h=>parseInt(h,16));
  if(typeof cryptoImpl.subtle.timingSafeEqual!=='function')throw new FeedError('SERVICE_UNAVAILABLE',503);
  const equal=cryptoImpl.subtle.timingSafeEqual(supplied,expected);
  return equal&&typeof token==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(token);
}
async function boundedJSON(request){
  if(!/^application\/json(?:\s*;.*)?$/i.test(request.headers.get('content-type')??''))throw new FeedError('JSON_REQUIRED',415);
  const length=request.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY_BYTES))throw new FeedError('BODY_TOO_LARGE',413);
  if(!request.body)throw new FeedError('INVALID_JSON');
  const reader=request.body.getReader();const chunks=[];let bytes=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_BODY_BYTES){await reader.cancel();throw new FeedError('BODY_TOO_LARGE',413);}chunks.push(value);}}
  finally{reader.releaseLock();}
  const result=new Uint8Array(bytes);let offset=0;for(const c of chunks){result.set(c,offset);offset+=c.byteLength;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(result));}catch{throw new FeedError('INVALID_JSON');}
}
function createPersonalHandler({now=Date.now,cryptoImpl=globalThis.crypto}={}){
  return async function fetch(request,env){
    const headers=new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, max-age=0','CDN-Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
    const reply=(body,status=200)=>new Response(body===null?null:JSON.stringify(body),{status,headers});
    try{
      const url=new URL(request.url),origin=request.headers.get('Origin');
      if(origin&&origin!==PERSONAL_ORIGIN)throw new FeedError('ORIGIN_DENIED',403);
      if(origin===PERSONAL_ORIGIN)headers.set('Access-Control-Allow-Origin',origin);
      if(request.method==='OPTIONS'){
        const chartRead=url.pathname==='/api/candles',privateRead=url.pathname==='/api/snapshots'||chartRead,publicRead=url.pathname==='/api/autofill'&&env.PUBLIC_AUTOFILL_ENABLED==='true',historyRead=url.pathname==='/api/history'&&env.PUBLIC_AUTOFILL_ENABLED==='true';
        const queryValid=chartRead?privateChartQuery(url,now()):historyRead?hasValidHistoryQuery(url,now()):hasValidMarketQuery(url);
        if(origin!==PERSONAL_ORIGIN||(!privateRead&&!publicRead&&!historyRead)||!queryValid)throw new FeedError('ORIGIN_DENIED',403);
        const allowedHeaders=privateRead?['authorization']:[];
        if(request.headers.get('Access-Control-Request-Method')!=='GET'||(request.headers.get('Access-Control-Request-Headers')??'').split(',').some(x=>x.trim()&&!allowedHeaders.includes(x.trim().toLowerCase())))throw new FeedError('PREFLIGHT_DENIED',403);
        headers.set('Access-Control-Allow-Methods','GET');if(privateRead)headers.set('Access-Control-Allow-Headers','Authorization');headers.set('Access-Control-Max-Age','300');return reply(null,204);
      }
      if(url.pathname==='/health'&&request.method==='GET'&&!url.search)return reply({ok:true,service:'sessionpath-personal'});
      if(url.pathname==='/webhook'&&request.method==='POST'){
        if(url.search||request.headers.has('Authorization'))throw new FeedError('INVALID_REQUEST');
        const input=await boundedJSON(request);
        if(!await authenticateToken(input?.token,env.WRITE_TOKEN_HASH,cryptoImpl))throw new FeedError('UNAUTHORIZED',401);
        const receivedMs=now(),packet=normalizePacket(input,{now:receivedMs});
        const snapshotHashes=Object.fromEntries(await Promise.all(packet.snapshots.map(async s=>[s.cutoff,await sha256(JSON.stringify(s),cryptoImpl)])));
        const envelope={packet,receivedAt:new Date(receivedMs).toISOString(),observedMs:Date.parse(packet.observed_at),packetHash:await sha256(JSON.stringify(packet),cryptoImpl),snapshotHashes};
        const result=await env.PERSONAL_FEEDS.getByName(packet.market).accept(envelope);
        if(result.status==='conflict')throw new FeedError(result.code,409);
        return reply({status:result.status});
      }
      // This opt-in route deliberately shares the validated feed with everyone.
      // It never reads or forwards the private bearer/write credential.
      if(url.pathname==='/api/autofill'&&request.method==='GET'){
        if(env.PUBLIC_AUTOFILL_ENABLED!=='true')throw new FeedError('NOT_FOUND',404);
        if(!hasValidMarketQuery(url))throw new FeedError('INVALID_QUERY');
        return reply(await readSnapshot(url.searchParams.get('market'),env,now()));
      }
      if(url.pathname==='/api/history'&&request.method==='GET'){
        if(env.PUBLIC_AUTOFILL_ENABLED!=='true')throw new FeedError('NOT_FOUND',404);
        if(!hasValidHistoryQuery(url,now()))throw new FeedError('INVALID_QUERY');
        return reply(await readHistory(url.searchParams.get('market'),url.searchParams.get('date'),env));
      }
      if(url.pathname==='/api/followup'&&request.method==='GET'){
        if(env.PUBLIC_AUTOFILL_ENABLED!=='true')throw new FeedError('NOT_FOUND',404);
        const query=followupQuery(url,now());
        if(!query)throw new FeedError('INVALID_QUERY');
        const saved=await env.PERSONAL_FEEDS.getByName(query.market).getHistory(query.date);
        return reply({date:query.date,market:query.market,cutoff:query.cutoff,...verifiedFirstBreach(saved?.packet,query)});
      }
      if((url.pathname==='/api/snapshots'||url.pathname==='/api/candles')&&request.method==='GET'){
        const chartRead=url.pathname==='/api/candles';
        const query=chartRead?privateChartQuery(url,now()):hasValidMarketQuery(url);
        if(!query)throw new FeedError('INVALID_QUERY');
        const bearer=/^Bearer ([A-Za-z0-9_-]{32,256})$/.exec(request.headers.get('Authorization')??'');
        if(!await authenticateToken(bearer?.[1],env.READ_TOKEN_HASH,cryptoImpl))throw new FeedError('UNAUTHORIZED',401);
        if(chartRead){
          const entry=await env.PERSONAL_FEEDS.getByName(query.market).getHistory(query.date);
          return reply(privateChartWindow(entry?.packet,query));
        }
        return reply(await readSnapshot(url.searchParams.get('market'),env,now()));
      }
      throw new FeedError('NOT_FOUND',404);
    }catch(error){
      // No request, token, header, body, or exception strings are logged/echoed.
      return reply({error:error instanceof FeedError?error.code:'SERVICE_UNAVAILABLE'},error instanceof FeedError?error.status:503);
    }
  };
}

// worker.mjs
import {DurableObject} from 'cloudflare:workers';

export class PersonalFeed extends DurableObject {
  async getLatest(){return new PersonalFeedStore(this.ctx.storage).getLatest();}
  async getHistory(date){return new PersonalFeedStore(this.ctx.storage).getHistory(date);}
  async accept(envelope){return new PersonalFeedStore(this.ctx.storage).accept(envelope);}
}
export default {fetch:createPersonalHandler()};
