import {nyEpoch,PERSONAL_MARKETS,PERSONAL_CUTOFFS,normalizeSnapshot,FeedError} from './validation.mjs';
import {lastHourRule} from './recovery.mjs';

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

export function recoverDec28(packet) {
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
