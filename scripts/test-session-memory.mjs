import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {memoryState,targetLevel,progress,summarize,interval} from '../docs/session-memory/model.mjs';
import {lateReference} from '../docs/session-memory/panel.mjs';
const date='2026-12-30';
function example(){
  const source={cutoff:'03:00',as_of:date+'T08:00:00Z',range_high:78.78,range_low:77.85,
    open_1930:78.11,reference_price:78.10,avr:1.232,asia_complete:true,asia_high:78.77,asia_low:77.85};
  const s={...source,cutoff:'05:00',as_of:date+'T10:00:00Z',reference_price:77.14,range_low:77.06};
  return {date,asOfMinute:320,window:{cutoff:'05:00',minute:300,endMinute:510},
    record:{snapshot:s,contract:'CL1!'},previousRecord:{snapshot:source,contract:'CL1!'},
    packets:[{market:'CL',source_symbol:'CL1!',session_date:date,observed_at:date+'T10:20:00Z',research_through:320,last_price:77.31,
      snapshots:[source,s],range_expansion:{'03:00':[1.01/1.232,1.02/1.232,1.02/1.232,1.72/1.232]}}]};
}
const cl=()=>JSON.parse(readFileSync(new URL('../docs/session-memory/CL.json',import.meta.url))).windows[300].L;
test('CL sample, target rounding, prior move and late expansion are distinct',()=>{
  const s=memoryState(example(),'CL',77.13);
  const history=JSON.parse(readFileSync(new URL('../docs/range-expansion/CL.json',import.meta.url)));
  assert.equal(Math.round(1000*lateReference(history,date,s)),39);
  assert.deepEqual(s.sides,['L']);assert.equal(targetLevel(s,'L'),76.75);
  assert.equal(Math.round(1000*s.moves.L),641);assert.equal(Math.round(1000*s.late),568);
  const x=summarize(cl(),date,300,{stage:0,time:320});
  assert.deepEqual(x.opening,[191,124,58,55]);assert.deepEqual(x.current,[118,51,22,26]);
  assert.deepEqual(summarize(cl(),date,300,{stage:0,time:300}).late,[28,21,11,6]);
});
test('exclude later records, the same date and incompatible stages',()=>{
  const rows=[['2025-01-02',2,5,0,0],['2025-02-01',0,0,0,1],[date,1,1,1,1],['2027-01-01',0,0,0,0]];
  for(const [time,stage,want] of [[300,0,[2,1,1,0]],[310,1,[1,1,1,0]],[310,0,[1,0,0,0]],[325,2,[1,1,1,0]]])
    assert.deepEqual(summarize(rows,date,300,{time,stage}).current,want);
  assert.equal(interval(0,0),null);
});
test('no mixing markets, dates, anchors or unverified decision-open extremes',()=>{
  for(const change of [x=>x.date='2026-12-29',x=>x.asOfMinute=295,x=>x.record.contract='GC1!',
    x=>x.previousRecord.snapshot.avr=1.3,x=>x.previousRecord.snapshot.open_1930=76,
    x=>x.record.snapshot.reference_price=77.06,x=>{x.packets=[];delete x.previousRecord;}]){
    const ctx=example();change(ctx);assert.equal(memoryState(ctx,'CL',77.13),null);
  }
  const x=example();x.packets[0].session_date='2026-12-29';assert.equal(memoryState(x,'CL',77.13).late,null);
});
test('wick equality, first break, exact quarter-AVR target, and future candles',async()=>{
  const x=example(),s=memoryState(x,'CL',77.13);
  const bars=[77.06,77.05,76.76,76.75];
  x.barAt=t=>({low:bars[(t-305)/5],high:77.40,close:77.13});
  for(const [time,stage] of [[300,0],[305,0],[310,1],[315,1],[320,2]]){
    x.asOfMinute=time;const v=await progress(x,'CL',77.13,s,'L');
    assert.equal(v.time,time);assert.equal(v.stage,stage);
  }
});
test('only ask for second hit after the first, reject interrupted coverage',async()=>{
  const x=example(),s=memoryState(x,'CL',77.13);
  const checks=[];
  const read=async(d,w,b,t)=>{checks.push(b.lower);return {minute:t,status:'breach',observation:{side:'D'}};};
  assert.equal((await progress(x,'CL',77.13,s,'L',read)).stage,2);
  assert.equal(checks[0],77.06);assert.ok(Math.abs(checks[1]-76.755)<1e-7);
  assert.equal(await progress(x,'CL',77.13,s,'L',async()=>({status:'gap'})),null);
});
test('Asia handoff, both sides, and NY rolls use the correct prior inputs',()=>{
  const x=example(),s=x.previousRecord.snapshot;
  s.asia_high=78.25;s.asia_low=78.20;
  const h=memoryState({...x,record:x.previousRecord,window:{minute:180,endMinute:300}},'CL',78);
  assert.deepEqual(h.sides,['H','L']);assert.equal(targetLevel(h,'H'),79.09);
  const ny={...x,previousRecord:x.record,record:{contract:'CL1!',snapshot:{...x.record.snapshot,cutoff:'08:30',as_of:date+'T13:30:00Z',range_high:79.9}},
    asOfMinute:510,window:{minute:510,endMinute:960}};
  assert.deepEqual(memoryState(ny,'CL',78).sides,['H']);
});
for(const market of ['CL','NQ','ES','GC'])test(market+' archive has ordered thresholds and distinct dates',()=>{
  const study=JSON.parse(readFileSync(new URL('../docs/session-memory/'+market+'.json',import.meta.url)));
  assert.equal(study.market,market);
  for(const [t,n] of [[180,24],[300,42],[510,90]])for(const side of ['H','L']){
    const rows=study.windows[t][side];
    for(const [i,[day,a,b,c,d]] of rows.entries()){
      assert.ok(!i||day>rows[i-1][0]);assert.ok(a>=0&&a<=n&&b>=0&&b<=n);
      assert.ok(!b||(a&&a<=b));assert.ok(!c||a);assert.ok([0,1].includes(d));
    }
  }
});