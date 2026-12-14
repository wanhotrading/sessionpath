// The public snapshot can include the new decision open. The study excludes it.
// Use the prior wick record, or require independent evidence when the open ties
// a published extreme. Never silently move a level to the decision open.
const EPS=1e-8;
const same=(a,b)=>Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b)<EPS;
export function frozenLevels(snapshot,close,barAt,start) {
  function read(key) {
    const past=snapshot.bbox_history?.['past_'+key];
    const bound=snapshot['range_'+key];
    if (Number.isFinite(past)) return past;
    if (!same(bound,snapshot.reference_price) ||
        [close,snapshot['asia_'+key],snapshot['london_'+key]].some(v=>same(v,bound))) return bound;
    // An archived contract may have the entire prior session locally.
    if (!barAt || !Number.isInteger(start)) return null;
    const values=[];
    for (let t=-265;t<=start;t+=5) {
      const x=barAt?.(t)?.[key];
      if (!Number.isFinite(x)) return null;
      values.push(x);
    }
    return (key==='high'?Math.max:Math.min)(...values);
  }
  return {H:read('high'),L:read('low')};
}

export function observedCandles(context,market,close) {
  const {record:{snapshot,contract},date,window,asOfMinute,barAt,privateBars,packets}=context;
  const {minute:start,endMinute:end,cutoff}=window;
  const levels=frozenLevels(snapshot,close,barAt,start);
  const due=Math.min(end,Math.floor(asOfMinute/5)*5);
  const reached={};
  let time=start,last=close;
  for (let t=start+5;t<=due;t+=5) {
    const b=privateBars?.get(t)??barAt?.(t);
    if (!b || ![b.high,b.low,b.close].every(Number.isFinite) || b.high<b.close || b.low>b.close) break;
    if (Number.isFinite(levels.H) && b.high>levels.H+EPS) reached.H??=t;
    if (Number.isFinite(levels.L) && b.low<levels.L-EPS) reached.L??=t;
    time=t;
    last=b.close;
  }
  const local={time,due,levels,close:last,reached,source:time===start?'Checkpoint':barAt?'Archive':'Chart'};
  if (time===due || contract!==market+'1!' || barAt) return local;
  let best=local;
  for (const p of packets??[]) {
    if (p?.market!==market || p.source_symbol!==contract || p.session_date!==date ||
        p.checkpoint_timing || !Number.isFinite(p.last_price)) continue;
    const frozen=p.snapshots?.find(s=>s.cutoff===cutoff);
    if (!frozen || !['as_of','range_high','range_low','reference_price','avr'].every(k=>frozen[k]===snapshot[k])) continue;
    const t=start+(Date.parse(p.observed_at)-Date.parse(snapshot.as_of))/60000;
    if (!Number.isInteger(t) || t%5 || (t>asOfMinute && !(context.replay && due===end)) || t>960 || t<=best.time ||
        !Number.isInteger(p.research_through) || p.research_through<Math.min(t,end)) continue;
    // When reviewing a finished window, a later heartbeat can confirm coverage
    // through its end. Never show that later price as its closing price.
    if (t>end && due===end) {
      best={...local,time:end,close:null,remote:true,source:'TradingView'};
    } else if(t<=due && p.research_through===t) {
      best={...local,time:t,close:p.last_price,remote:true,source:'TradingView'};
    }
  }
  return best;
}

// Ask the existing strict-breach service about one side at a time. Its first
// breach of the opposite side must never mask a subsequent break on this side.
// The unused edge is outside the feed's price domain. No private bars leave
// the chart and no price series is reconstructed from these flags.
export async function confirmSide(obs,side,context,readFirstBreach) {
  const level=obs.levels[side];
  if (!Number.isFinite(level) || level<=0) return {issue:'Prior extreme unverified'};
  if (obs.reached[side]) return {hit:obs.reached[side]};
  if (obs.remote) {
    const upper=side==='H';
    const bounds=upper?{upper:level,lower:0.000001}:{upper:1000000000,lower:level};
    const result=await readFirstBreach(context.date,context.window,bounds,obs.time);
    if (result.status==='breach' && result.observation?.side===(upper?'U':'D') &&
        result.minute<=obs.time && result.minute>context.window.minute) return {hit:result.minute};
    if (!(result.status==='unbreached' && result.minute>=obs.time))
      return {issue:result.status==='gap'?'Missing candle history':'Waiting for wick verification'};
  }
  if (obs.time===context.window.endMinute) return {held:true};
  if (!Number.isFinite(obs.close)) return {issue:'Waiting for a verified close'};
  const gap=(side==='H'?1:-1)*(level-obs.close)/context.record.snapshot.avr;
  if (!Number.isFinite(gap) || gap < -EPS) return {issue:'Close and wick data disagree'};
  return {gap:Math.max(0,gap)};
}
