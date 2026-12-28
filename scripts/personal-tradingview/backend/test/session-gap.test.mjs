import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizePacket,nyEpoch,datePlus,weekday} from '../validation.mjs';
import {fixture} from './fixtures.mjs';
import {validatePersonalRead} from '../../../../docs/tradingview-live-core.mjs';
import {closureCandidate,validReferenceDate} from '../../../../docs/prior-ny-coverage.mjs';

function gapCase(market,date,prior,short=null,early=null){
  const {packet,now}=fixture({market,date,clock:'08:35'});
  let d=prior;
  const dates=[];
  for(let i=0;dates.length<10;i++,d=datePlus(d,-1)){
    if(weekday(d)&&!(short&&i===0))dates.unshift(d);
  }
  const end=nyEpoch(prior,short??'17:00'), last=early??end;
  for(const s of packet.snapshots){
    Object.assign(s,{prior_ny_date:prior,prior_ny_count:short?(end-nyEpoch(prior,'09:30'))/300000:78,
      avr_dates:dates,prior_gap:[end,last,last,nyEpoch(datePlus(date,-1),'18:00')]});
    if(short)s.prior_exchange_close=new Date(end).toISOString();
  }
  return {packet,now};
}
function read({packet,now}){
  const p=normalizePacket(packet,{now});
  return validatePersonalRead({schema:'sessionpath.tradingview.read.v1',packet:p,receivedAt:new Date(now).toISOString(),status:'ready'},{market:p.market,now});
}
for(const market of ['CL','NQ','ES','GC']){
  test(market+' confirms short Christmas reference, full New Year and Good Friday including DST',()=>{
    for(const args of [
      ['2026-12-28','2026-12-24',market==='CL'||market==='GC'?'13:45':'13:15'],
      ['2027-01-04','2026-12-31'],['2027-12-27','2027-12-23'],
      ['2027-03-29','2027-03-25'],['2028-12-26','2028-12-22'],
      ['2023-01-03','2022-12-30'],['2022-12-27','2022-12-23'],
      ['2026-04-06','2026-04-02',null,nyEpoch('2026-04-03','09:15')]]){
      const a=gapCase(market,...args);
      const result=read(a);
      assert.equal(result.snapshots.length,3);
      for(const s of result.snapshots){
        assert.deepEqual(s.prior_gap,a.packet.snapshots[0].prior_gap);
        assert.equal(s.prior_ny_date,args[1]);
        assert.equal(s.avr_dates.includes(args[1]),!args[2]);
      }
    }
  });
  test(market+' gap proof is required even when the calendar anticipates a closure',()=>{
    for(const change of [s=>delete s.prior_gap,s=>s.prior_gap.pop(),s=>s.prior_gap[0]-=300000,
      s=>s.prior_gap[1]+=300000,s=>s.prior_gap[2]-=300000,s=>s.prior_gap[3]+=300000,
      s=>s.prior_gap[3]=null,s=>s.prior_ny_count=77]){
      const c=gapCase(market,'2027-01-04','2026-12-31');
      change(c.packet.snapshots[0]);
      assert.throws(()=>read(c));
      assert.equal(validReferenceDate(c.packet.snapshots[0],market,c.packet.session_date),false);
    }
  });
}
test('ordinary missing Friday, partial holiday, two missing weekdays and missed post-open bar are not closures',()=>{
  for(const args of [['2027-01-11','2027-01-07'],['2027-01-19','2027-01-15'],
    ['2027-01-04','2026-12-30'],['2027-03-29','2027-03-25',null,nyEpoch('2027-03-26','09:35')]]){
    assert.throws(()=>read(gapCase('ES',...args)),/INVALID_PRIOR_SESSION/);
  }
  for(const d of ['2027-12-31','2027-01-18','2027-11-25','2027-07-05','2027-04-02'])assert.equal(closureCandidate(d),false);
});
test('holiday proof survives the backup history route and requires a contiguous opening candle',()=>{
  const c=gapCase('CL','2027-01-04','2026-12-31');
  const reference=Object.fromEntries(['prior_ny_date','prior_gap','prior_high','prior_low','prior_ny_count','avr','avr_dates'].map(k=>[k,c.packet.snapshots[0][k]]));
  c.packet.snapshots=[];
  c.packet.recovery={v:1,base:10000,from:nyEpoch('2027-01-03','19:30'),reference,bars:Array.from({length:157},()=>[0,1,-1,0])};
  assert.equal(read(c).snapshots.length,3);
  c.packet.recovery.bars[50]=null;
  assert.equal(read(c).snapshots.length,0);
});
