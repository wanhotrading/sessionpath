// A landmark is the instant a five-minute candle has completed. The clock is NY local time.
import {priceSide} from './model.mjs';

export const outcomes = [
  ['U','Close above upper edge'],['I','Close inside'],['D','Close below lower edge'],
  ['outside','Close outside either edge'],['untouched','No wick breach all window']
];
export const conditions = {
  untouched:'No wick breach yet', anyBreach:'Any single-sided first breach', UC:'Upper first breach · closed above', UW:'Upper first breach · closed inside',
  DC:'Lower first breach · closed below', DW:'Lower first breach · closed inside'
};
export const positions = {any:'Any close',U:'Above the box',I:'Inside the box',D:'Below the box'};
export const zones75 = {U:'Close in upper 75–100%',C:'Close in center',D:'Close in lower 75–100%'};
const outcomesForShrinkage=['U','I','D','untouched'];
const shrinkWeight=50;

const totals=()=>({n:0,U:0,I:0,D:0,untouched:0});
function countFinish(tally,row){
  tally.n++;
  tally[row[1]]++;
  if(!row[2])tally.untouched++;
}

function pointAt(rows,start,end,t,kind,side,profile){
  const p={t,...totals(),outside:0};
  const index=(t-start)/5-1;
  const adjust=kind==='untouched' && t>start && t<end && Object.hasOwn(zones75,profile?.zone);
  const reference=adjust?totals():null, closeZone=adjust?totals():null, touched=adjust?totals():null;
  for(const row of rows){
    const first=row[2];
    if(kind==='untouched'){
      if(first && first<=t)continue;
    }else{
      if(!first || first>t || row[3]==='B' || (kind!=='anyBreach' && row[3]!==kind))continue;
      if(side!=='any' && row[6]?.[index]!==side)continue;
    }
    countFinish(p,row);
    const inner=adjust?row[7]:null;
    if(!inner)continue;
    countFinish(reference,row);
    if(inner[2][index]!==profile.zone)continue;
    countFinish(closeZone,row);
    if(inner[0] && (profile.fresh?inner[0]===t:inner[0]<=t))countFinish(touched,row);
  }
  p.outside=p.U+p.D;
  if(reference?.n>=30){
    const probabilities={};
    for(const id of outcomesForShrinkage){
      const byZone=(closeZone[id]+shrinkWeight*reference[id]/reference.n)/(closeZone.n+shrinkWeight);
      probabilities[id]=(touched[id]+shrinkWeight*byZone)/(touched.n+shrinkWeight);
    }
    probabilities.outside=probabilities.U+probabilities.D;
    p.estimate75={probabilities,matched:touched.n,reference:reference.n};
  }
  return p;
}

export function landmarkCurve(rows,start,end,kind='untouched',side='any',profile=null) {
  if(!Object.hasOwn(conditions,kind)||!Object.hasOwn(positions,side))throw Error('Unknown box condition');
  return Array.from({length:(end-start)/5+1},(_,i)=>pointAt(rows,start,end,start+5*i,kind,side,profile));
}

export function firstTouchOdds(rows,start,end,t,zone){
  return pointAt(rows,start,end,t,'untouched','any',{zone,fresh:true}).estimate75;
}

export function verifiedLandmark(ctx,signal,kind) {
  const {minute:start,endMinute:end}=ctx.window;
  const opening={t:start,kind:'untouched',side:'any'};
  if(ctx.replay || !Number.isFinite(ctx.asOfMinute))return opening;
  const cap=Math.min(end,5*Math.floor(ctx.asOfMinute/5));
  if(signal?.status==='unbreached' && Number.isFinite(signal.minute) && signal.minute<=ctx.asOfMinute){
    return {...opening,t:Math.max(start,Math.min(cap,5*Math.floor(signal.minute/5)))};
  }
  if(!kind || !Number.isInteger(signal?.minute) || signal.minute>cap || signal.minute<=start)return opening;
  // Price must come from the close at the displayed time. Never carry a later quote back to an earlier tick.
  for(let t=cap;t>signal.minute;t-=5){
    const close=ctx.clockClose?.(t);
    if(Number.isFinite(close))return {t,kind,side:priceSide(close,ctx.bounds)};
  }
  return {t:signal.minute,kind,side:kind[1]==='W'?'I':kind[0]};
}
