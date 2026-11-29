import { methodIds } from '../ny-timing-core.mjs';

export const clock = minute => [Math.floor(minute/60),minute%60].map(x=>String(x).padStart(2,'0')).join(':');
const EPS = 1e-8;
export const priceSide = (price,box) => price>box.upper+EPS?'U':price<box.lower-EPS?'D':'I';
export const clockMarks = start => start===180?[270]:start===510?[600,780]:[];
export const studyMethod = (start,nyMethod) => start===180?'three':start===300?'five':start===510 && Object.hasOwn(methodIds,nyMethod)?methodIds[nyMethod]:null;
const count = (rows,predicate) => rows.reduce((n,row)=>n+Number(predicate(row)),0);
const rate = (label,k,n) => ({label,k,n});
// Each dated row contains the box-end side, first breach completion minute (0 if none),
// first side/type (UC/DC outside, UW/DW wick, B both), next-open direction, and clock snapshots.
// A snapshot contains the side, a wick / outside close in the next half-hour, and any later inside close.
export function earlierRows(data,market,method,date) {
  if(data?.market!==market || data.schema!==1 || !Array.isArray(data.methods?.[method]))throw Error('Wrong market or study');
  return data.methods[method].filter(row=>row[0]<date);
}
export function firstKind(signal,bounds) {
  if(signal?.status!=='breach')return null;
  if(signal.observation) {
    const {side,signalType}=signal.observation;
    return ['U','D'].includes(side) && ['CLOSE_OUTSIDE','WICK_ONLY'].includes(signalType)?side+(signalType==='CLOSE_OUTSIDE'?'C':'W'):null;
  }
  const bar=signal.bar;
  if(!bar || ![bar.high,bar.low,bar.close].every(Number.isFinite))return null;
  const up=bar.high>bounds.upper+EPS, down=bar.low<bounds.lower-EPS;
  if(up===down)return null;
  return (up?'U':'D')+(priceSide(bar.close,bounds)==='I'?'W':'C');
}
function endpointRates(rows,kind) {
  const n=rows.length, inside=count(rows,r=>r[1]==='I');
  if(!kind)return [rate('Close inside',inside,n),rate('Close outside either edge',n-inside,n)];
  const side=kind[0],same=count(rows,r=>r[1]===side);
  return [rate('Close inside',inside,n),rate(side==='U'?'Close above upper edge':'Close below lower edge',same,n),
    rate(side==='U'?'Close below opposite edge':'Close above opposite edge',n-inside-same,n)];
}
export function boxEndOutlook(rows,{signal,kind,start,end}) {
  if(!kind)return {metrics:endpointRates(rows,null)};
  const at=signal.minute;
  if(!Number.isInteger(at)||at<=start||at>=end||at%5)return {metrics:[]};
  const cohort=rows.filter(r=>r[3]===kind && r[2]<end);
  const bucket=Math.floor((at-5)/30)*30;
  const slice=cohort.filter(r=>Math.floor((r[2]-5)/30)*30===bucket);
  const same=count(slice,r=>r[1]===kind[0]);
  const timing=[rate('Close inside',count(slice,r=>r[1]==='I'),slice.length),rate('Close on breakout side',same,slice.length)];
  if(kind[1]==='C')timing.push(rate('Move farther from next bar open',count(slice,r=>r[4]===1),slice.length));
  timing.push(rate(kind[0]==='U'?'Close below opposite edge':'Close above opposite edge',count(slice,r=>r[1]!==kind[0] && r[1]!=='I'),slice.length));
  return {metrics:endpointRates(cohort,kind),outside:rate('Close outside either edge',count(cohort,r=>r[1]!=='I'),cohort.length),bucket,timing};
}
// A price at a later time cannot establish the side at the snapshot.
export function observationSide(t,exact,signal,bounds) {
  if(Number.isFinite(exact))return priceSide(exact,bounds);
  if(signal?.status==='unbreached' && signal.minute>=t)return 'I';
  if(['breach','ambiguous'].includes(signal?.status) && signal.minute>t)return 'I';
  if(signal?.status==='breach' && signal.minute===t){
    const kind=firstKind(signal,bounds);
    if(kind)return kind[1]==='W'?'I':kind[0];
  }
  return null;
}
export function fixedClockReference(rows,{t,start,side,signal}) {
  const index=clockMarks(start).indexOf(t);
  if(index<0)return [];
  // If the exact side is unavailable, show the two hypothetical populations and label each one.
  const inside=side==='I', outside=side==='U'||side==='D';
  const results=[];
  const untouched=signal?.status==='unbreached' && signal.minute>=t ||
    ['breach','ambiguous'].includes(signal?.status) && signal.minute>t;
  if(!outside) {
    const set=rows.filter(r=>r[5][index][0]==='I' && (!untouched || r[2]===0 || r[2]>t));
    results.push({label:untouched?'No earlier wick breach':inside?'Inside at the snapshot':'If inside at the snapshot',metrics:[
      rate('Wick outside by '+clock(t+30),count(set,r=>r[5][index][1]),set.length),
      rate('Five-minute close outside by '+clock(t+30),count(set,r=>r[5][index][2]),set.length)
    ]});
  }
  if(!inside){
    const set=rows.filter(r=>outside?r[5][index][0]===side:r[5][index][0]!=='I');
    results.push({label:outside?(side==='U'?'Already above the upper edge':'Already below the lower edge'):'If already outside at the snapshot',metrics:[
      rate('Close inside by box end at least once',count(set,r=>r[5][index][3]),set.length),
      rate('Finish inside at box end',count(set,r=>r[1]==='I'),set.length)
    ]});
  }
  return results;
}
export function knownFinish({exact,signal,kind,end,bounds}) {
  if(Number.isFinite(exact))return priceSide(exact,bounds);
  if(signal?.minute!==end)return null;
  if(signal.status==='unbreached')return 'I';
  return kind ? (kind[1]==='W'?'I':kind[0]) : null;
}
