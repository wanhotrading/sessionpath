// A separate historical reading. Never feed these frequencies back into box construction.
import {frozenLevels,observedCandles,confirmSide} from '../continuation/observations.mjs';
export const previousStart = {180:120,300:180,510:300};
export const ticks = {CL:.01,NQ:.25,ES:.25,GC:.1};
const EPS=1e-8, fields=['as_of','reference_price','avr','range_high','range_low'];
const sign=side=>side==='H'?1:-1;
const clockNY=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
function stamp(s,date,t){
  return s?.cutoff===clock(t) && Number.isFinite(Date.parse(s.as_of)) &&
    Date.parse(s.as_of)%60000===0 && clockNY.format(Date.parse(s.as_of))===date+' '+clock(t);
}
function same(a,b){return a&&b&&fields.every(f=>a[f]===b[f]);}
export function memoryState(context,market,close){
  const {window,record,previousRecord,date,barAt}=context;
  const start=window?.minute, from=previousStart[start], s=record?.snapshot;
  if(!from||!ticks[market]||!stamp(s,date,start)||!(s.avr>0)||!Number.isFinite(s.avr)||
    !record.contract?.startsWith(market)||context.asOfMinute<start)return null;
  const bounds=frozenLevels(s,close,barAt,start);
  if(!Number.isFinite(bounds.H)||!Number.isFinite(bounds.L)||bounds.L<=0||bounds.H<=bounds.L)return null;
  const packets=(context.packets??[]).filter(p=>p?.market===market && p.source_symbol===record.contract &&
    p.session_date===date && same(p.snapshots?.find(v=>v.cutoff===s.cutoff),s));
  let anchor,late=null,beforeLate=null;
  if(start===180){
    if(!s.asia_complete)return null;
    anchor={H:s.asia_high,L:s.asia_low};
  }else{
    const prior=previousRecord?.contract===record.contract?previousRecord.snapshot:null;
    const prev=stamp(prior,date,from)?prior:packets.flatMap(p=>p.snapshots).find(v=>stamp(v,date,from));
    if(!prev||!stamp(prev,date,from)||prev.avr!==s.avr||prev.open_1930!==s.open_1930)return null;
    anchor={H:prev.range_high,L:prev.range_low};
    const n=(start-from)/30;
    for(const p of packets){
      const values=p.range_expansion?.[prev.cutoff];
      if(!same(p.snapshots.find(v=>v.cutoff===prev.cutoff),prev)||!Number.isInteger(p.research_through)||p.research_through<start||
         !Array.isArray(values)||values.length<n||!values.slice(0,n).every((x,i)=>Number.isFinite(x)&&
           x+EPS>=(i?values[i-1]:(anchor.H-anchor.L)/s.avr))||
         Math.abs(values[n-1]-(bounds.H-bounds.L)/s.avr)>EPS)continue;
      beforeLate=values[n-2];late=Math.max(0,values[n-1]-beforeLate);break;
    }
  }
  if(!Number.isFinite(anchor.H)||!Number.isFinite(anchor.L)||anchor.H<=anchor.L||
    bounds.H+EPS<anchor.H||bounds.L-EPS>anchor.L)return null;
  const moves={H:(bounds.H-anchor.H)/s.avr,L:(anchor.L-bounds.L)/s.avr};
  const sides=['H','L'].filter(k=>moves[k]>=.25-EPS);
  return {from,start,end:window.endMinute,anchor,bounds,moves,sides,late,beforeLate,avr:s.avr,tick:ticks[market]};
}
export function targetLevel(state,side){
  const count=Math.ceil(state.avr*.25/state.tick-EPS);
  return Number((state.bounds[side]+sign(side)*count*state.tick).toFixed(6));
}
export async function progress(context,market,close,state,side,read){
  const obs=observedCandles(context,market,close);
  const base={time:obs.time,due:obs.due,close:obs.close};
  if(obs.time===state.start)return {...base,stage:0};
  const first=await confirmSide(obs,side,context,read);
  if(first.issue)return null;
  if(!first.hit)return {...base,stage:0};
  const target=targetLevel(state,side);
  // The service tests strict wick crosses. A half tick inside the rounded target includes equality.
  const boundary=target-sign(side)*state.tick/2;
  let targetHit;
  if(obs.remote){
    const q=await confirmSide({...obs,reached:{},levels:{...obs.levels,[side]:boundary}},side,context,read);
    if(q.issue)return null;
    targetHit=q.hit;
  }else{
    for(let t=state.start+5;t<=obs.time;t+=5){
      const bar=context.privateBars?.get(t)??context.barAt?.(t);
      if(!bar)return null;
      if(sign(side)*((side==='H'?bar.high:bar.low)-boundary)>0){targetHit=t;break;}
    }
  }
  if(targetHit&&targetHit<first.hit)return null;
  return {...base,stage:targetHit?2:1,first:first.hit,targetHit};
}
export function summarize(rows,date,start,obs){
  const index=(obs.time-start)/5;
  if(!Number.isInteger(index)||index<0||!Array.isArray(rows))throw Error('Missing memory study');
  const earlier=rows.filter(r=>r[0]<date);
  const matched=earlier.filter(([,first,target])=>
    (target&&target<=index?2:first&&first<=index?1:0)===obs.stage);
  const counts=days=>[days.length,...[1,2,3].map(i=>days.reduce((n,r)=>n+Number(r[i]>0),0))];
  return {opening:counts(earlier),current:counts(matched),late:counts(matched.filter(r=>r[4]===1))};
}
export function interval(k,n){
  if(!n)return null;
  const z=1.96,p=k/n,a=p+z*z/(2*n),b=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n),d=1+z*z/n;
  return [Math.max(0,(a-b)/d),Math.min(1,(a+b)/d)];
}
