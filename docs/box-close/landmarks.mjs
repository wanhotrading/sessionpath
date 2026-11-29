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

export function landmarkCurve(rows,start,end,kind='untouched',side='any') {
  if(!Object.hasOwn(conditions,kind)||!Object.hasOwn(positions,side))throw Error('Unknown box condition');
  const points=[];
  for(let t=start;t<=end;t+=5){
    const p={t,n:0,U:0,I:0,D:0,outside:0,untouched:0};
    const index=(t-start)/5-1;
    for(const row of rows){
      const first=row[2];
      if(kind==='untouched'){
        if(first && first<=t)continue;
      }else{
        if(!first || first>t || row[3]==='B' || (kind!=='anyBreach' && row[3]!==kind))continue;
        if(side!=='any' && row[6]?.[index]!==side)continue;
      }
      p.n++;p[row[1]]++;
      if(!first)p.untouched++;
    }
    p.outside=p.U+p.D;
    points.push(p);
  }
  return points;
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
