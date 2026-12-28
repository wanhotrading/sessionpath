import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixtures.mjs';
import {normalizePacket,PERSONAL_MARKETS} from '../validation.mjs';
import {reconcileFrozenCheckpoints} from '../state.mjs';
import {validatePersonalRead} from '../../../../docs/tradingview-live-core.mjs';
const date='2026-12-28';

function transport(market,open,count,change=()=>{},day=date){
  const stamp=Date.parse(day+'T08:00Z')+count*300000, iso=new Date(stamp).toISOString();
  const {packet:p}=fixture({market,clock:'03:05',date:day,cutoffs:[]});
  const tick=PERSONAL_MARKETS[market],base=Math.round(open/tick);
  const bars=Array.from({length:count},(_,i)=>[base+i,base+i+2,base+i-2,base+i+1]);
  change(bars);
  Object.assign(p,{observed_at:iso,sent_at:iso,last_price:bars.at(-1)[3]*tick,
    chart:{opens:bars.map(r=>r[0])},research_bars:bars.flatMap(r=>r.slice(1))});
  return {packet:normalizePacket(p,{now:stamp}),observedMs:stamp,receivedAt:iso,packetHash:'fixture',snapshotHashes:{}};
}

for(const [m,o,avr,prior,rule] of [['CL',81.31,1.268,51,4],['NQ',27908.25,595.925,45,2],
    ['ES',7449.75,118.525,45,2],['GC',3607.5,50.94,51,2]]){
  test(m+' Dec 28 replays only verified decisions and preserves their real open',async()=>{
    let entry=null;
    for(const [count,n] of [[1,1],[24,1],[25,2],[66,2],[67,3]]){
      const incoming=transport(m,o,count);
      entry=await reconcileFrozenCheckpoints(entry,incoming);
      const p=validatePersonalRead({schema:'sessionpath.tradingview.read.v1',status:'ready',
        packet:entry.packet,receivedAt:entry.receivedAt},{market:m,now:incoming.observedMs});
      assert.equal(p.snapshots.length,n);
      assert.equal(p.snapshots[0].last_hour_rule,rule);
      for(const [j,s] of p.snapshots.entries()){
        assert.equal(s.reference_price,Number((o+[0,24,66][j]*PERSONAL_MARKETS[m]).toFixed(2)));
        assert.equal(s.avr,avr);
        assert.equal(s.prior_ny_count,prior);
        assert.equal(s.prior_ny_date,'2026-12-24');
        assert.equal(!!s.bbox_history,m!=='GC');
        assert.equal(s.london_complete,j===2);
        assert.ok(entry.snapshotHashes[s.cutoff]);
        assert.equal(entry.checkpointProvenance[s.cutoff].basis,'verified-overnight-replay-and-alert-candles');
      }
    }
    const revised=await reconcileFrozenCheckpoints(entry,transport(m,o,68,b=>{b[24][0]++;}));
    assert.deepEqual(revised.packet.snapshots,entry.packet.snapshots);
    const corrupted=structuredClone(entry.packet);
    corrupted.snapshots[0].prior_ny_date='2026-12-25';
    assert.throws(()=>validatePersonalRead({schema:'sessionpath.tradingview.read.v1',status:'ready',
      packet:corrupted,receivedAt:entry.receivedAt},{market:m,now:entry.observedMs}));
  });
}
test('No date leakage, silent gaps, substituted opens or post-decision price leakage',async()=>{
  const read=async p=>(await reconcileFrozenCheckpoints(null,p)).packet.snapshots;
  assert.deepEqual(await read(transport('CL',81.31,25,()=>{},'2026-12-29')),[]);
  assert.deepEqual(await read(transport('CL',80.10,25)),[]);
  assert.equal((await read(transport('CL',81.31,67,b=>{b[15]=[null,null,null,null];}))).length,1);
  assert.equal((await read(transport('CL',81.31,67,b=>{b[24][0]=null;}))).length,1);
  const plain=await read(transport('CL',81.31,25));
  const changed=await read(transport('CL',81.31,25,b=>{b[24][1]+=1000;b[24][2]-=1000;}));
  assert.deepEqual(changed,plain);
});
