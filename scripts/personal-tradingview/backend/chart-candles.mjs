import {nyEpoch,nyDate,validDate,PERSONAL_MARKETS} from './validation.mjs';

const candleWindows={'03:00':[180,300],'05:00':[300,510],'08:30':[510,960]};
const barMs=300000;

// An optional chart observation can never invalidate a good forecast packet.
export function verifiedChartRows(input, research, {date,market,observedMs,lastPrice}) {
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

export function privateChartQuery(url, now) {
  const q=url.searchParams, market=q.get('market'), date=q.get('date'), cutoff=q.get('cutoff'), have=q.get('have')??'';
  if(!Object.hasOwn(PERSONAL_MARKETS,market) || !Object.hasOwn(candleWindows,cutoff) || !validDate(date) ||
      date>nyDate(now) || !/^[012]{0,90}$/.test(have) || q.getAll('have').length>1 ||
      [...q.keys()].some(k=>!['market','date','cutoff','have'].includes(k)) ||
      ['market','date','cutoff'].some(k=>q.getAll(k).length!==1))return null;
  const [start,end]=candleWindows[cutoff];
  return have.length<=(end-start)/5 ? {market,date,cutoff,have,start,end} : null;
}

export function privateChartWindow(packet,{market,date,cutoff,have,start,end}) {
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
