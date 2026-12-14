import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {estimate,bandOf,ends} from '../docs/continuation/model.mjs';
import {confirmSide,observedCandles,frozenLevels} from '../docs/continuation/observations.mjs';
const study=m=>JSON.parse(readFileSync(new URL('../docs/continuation/'+m+'.json',import.meta.url)));
test('the shipped study has ordered, unique dates and two valid paths per window',()=>{
  let n=0;
  for(const m of ['CL','NQ','ES','GC']){
    const {market,windows}=study(m);
    assert.equal(market,m);
    for(const [key,end] of Object.entries(ends)){
      let prev='';
      for(const [date,state,...paths] of windows[key]){
        assert.ok(prev<date);
        prev=date;
        assert.ok(key==='180'?state==='NONE':['INSIDE','ABOVE_U','BELOW_D'].includes(state));
        assert.equal(paths.length,2);
        for(const path of paths){
          assert.match(path,/^[0-7]+$/);
          assert.ok(path.length<=(end-key)/5+1);
        }
        n++;
      }
    }
  }
  assert.equal(n,14025);
});
test('13:00 CL lower example, whole pending group and example-specific prior',()=>{
  const rows=study('CL').windows[510];
  const active=rows.filter(r=>r[1]==='BELOW_D' && r[3].length>54);
  assert.equal(active.length,63);
  assert.equal(active.filter(r=>r[3].length<=90).length,5);
  const q={date:'2026-12-14',start:510,side:'L',state:'BELOW_D',time:780,gap:.10};
  const a=estimate(rows,q);
  assert.equal(a.band,2);
  assert.equal(a.matches.n,active.filter(r=>r[3][54]==='2').length);
  const b=(a.all.hits+1)/(a.all.n+2);
  const d=(a.distance.hits+20*b)/(a.distance.n+20);
  assert.equal(a.probability,(a.matches.hits+20*d)/(a.matches.n+20));
  assert.equal(bandOf(.05-1e-14),1);
});
test('no current/future dates, no earlier breaks, no partial 30-minute horizon',()=>{
  const rows=study('NQ').windows[300];
  const q={date:'2025-02-10',start:300,side:'H',state:'INSIDE',time:480,gap:.15};
  const past=rows.filter(r=>r[0]<q.date && r[2].length>36);
  const a=estimate(rows,q);
  assert.deepEqual(a,estimate(past,q));
  assert.equal(a.all.n,past.length);
  assert.equal(a.next30,a.probability);
  assert.equal(estimate(rows,{...q,time:485}).next30,null);
  assert.equal(estimate(rows,{...q,date:rows[5][0]}).probability,null);
  assert.equal(estimate(rows,{...q,time:510}),null);
  for(const time of [300,330,400,455]){
    const x=estimate(rows,{...q,time});
    assert.ok(x.next30<=x.probability);
  }
});
const s={as_of:'2026-11-27T10:00:00.000Z',cutoff:'05:00',range_high:105,range_low:95,reference_price:100,avr:10};
const ctx={date:'2026-11-27',window:{minute:300,endMinute:510,cutoff:'05:00'},record:{contract:'CL1!',snapshot:s},asOfMinute:319};
const packet={market:'CL',source_symbol:'CL1!',session_date:ctx.date,observed_at:'2026-11-27T10:15:00.000Z',last_price:99,research_through:315,snapshots:[s]};
test('exclude the decision open, distinguish touches and strict breaks, preserve a wick after reversal',async()=>{
  assert.equal(frozenLevels({...s,reference_price:105},104).H,null);
  assert.equal(frozenLevels({...s,reference_price:105,bbox_history:{past_high:104}},104).H,104);
  const bars=new Map([[305,{high:105,low:95,close:101}],[310,{high:105.01,low:94.99,close:102}],[315,{high:103,low:99,close:100}]]);
  const a=observedCandles({...ctx,privateBars:bars},'CL',100);
  assert.deepEqual(a.reached,{H:310,L:310});
  assert.deepEqual(await confirmSide(a,'H',ctx),{hit:310});
  assert.equal(a.time,315);
  bars.delete(310);
  const b=observedCandles({...ctx,privateBars:bars},'CL',100);
  assert.equal(b.time,305);
  assert.equal(b.due,315);
  assert.deepEqual(b.reached,{});
  assert.deepEqual(await confirmSide({...b,time:510},'L',ctx),{held:true});
});
test('public verification uses aligned symbol, time and frozen snapshot, separately on each side',async()=>{
  const read=p=>observedCandles({...ctx,packets:[p]},'CL',100);
  const a=read(packet);
  assert.equal(a.time,315);
  for(const bad of [{market:'GC'},{session_date:'2026-11-26'},{source_symbol:'NQ1!'},{research_through:310},
    {observed_at:'2026-11-27T10:20:00.000Z',research_through:320},{checkpoint_timing:'decision_open_v1'},
    {snapshots:[{...s,range_high:107}]}])assert.equal(read({...packet,...bad}).time,300);
  const later={...packet,observed_at:'2026-11-27T18:00:00.000Z',research_through:780};
  const ended=observedCandles({...ctx,asOfMinute:510,replay:true,packets:[later]},'CL',100);
  assert.equal(ended.time,510);
  assert.equal(ended.close,null);
  const service=async(date,win,bounds)=>bounds.upper===105?{status:'breach',minute:305,observation:{side:'U'}}:{status:'unbreached',minute:315};
  assert.deepEqual(await confirmSide(a,'H',ctx,service),{hit:305});
  assert.deepEqual(await confirmSide(a,'L',ctx,service),{gap:.4});
  for(const response of [{status:'unbreached',minute:310},{status:'gap'},{status:'breach',minute:320,observation:{side:'D'}}])
    assert.ok((await confirmSide(a,'L',ctx,async()=>response)).issue);
});
