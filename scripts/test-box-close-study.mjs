import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {boxEndOutlook,earlierRows,firstKind,fixedClockReference,knownFinish,observationSide,studyMethod} from '../docs/box-close/model.mjs';

const windows=[['three',180,300],['five',300,510],['nyOwnWide',510,960]];
// Counts from the independently audited November 29 by-market study.
// Per window: all, ending outside, first candle closes outside, those ending outside.
const expected={
 CL:[[1171,521,450,288],[1171,483,436,256],[1154,464,406,243]],
 NQ:[[1149,455,410,248],[1149,451,403,230],[1125,479,425,267]],
 ES:[[1200,472,421,251],[1200,472,422,245],[1176,500,437,269]],
 GC:[[1158,427,378,233],[1158,397,370,210],[1142,417,359,210]]
};
const combined=[];
for (const market of Object.keys(expected)) {
  const data=JSON.parse(await readFile(new URL('../docs/box-close/'+market+'.json',import.meta.url)));
  test(market+' open, first confirmed candle and replay date match the audited archive',()=>{
    windows.forEach(([method,start,end],i)=>{
      const rows=earlierRows(data,market,method,'2026-11-29');
      const open=boxEndOutlook(rows,{start,end});
      const sides=['UC','DC'].map(kind=>boxEndOutlook(rows,{start,end,kind,signal:{minute:start+30}}));
      assert.deepEqual([open.metrics[1].n,open.metrics[1].k,sides[0].outside.n+sides[1].outside.n,sides[0].outside.k+sides[1].outside.k],expected[market][i]);
      for(const s of sides) assert.equal(s.metrics.reduce((n,m)=>n+m.k,0),s.outside.n);
      const earlier=earlierRows(data,market,method,rows[20][0]);
      assert.deepEqual(earlier, rows.slice(0,20));
      assert.deepEqual(earlierRows(data,market,method,rows[0][0]),[]);
    });
    assert.throws(()=>earlierRows(data,'wrong market','three','2026-11-29'));
    for(const name of ['Own Exact','Own Wide','Prior Exact','Prior Wide']){
      const rows=data.methods[studyMethod(510,name)];
      assert.ok(rows.length>1000 && rows.every(r=>r[5].length===2 && r[2]<=960));
    }
    assert.equal(studyMethod(510,'Custom'),null);
    assert.equal(studyMethod(510,null),null);
  });
  combined.push(data.methods);
}
test('04:30 same-side finish and movement from entry have different denominators from a snapshot',()=>{
  const rows=combined.flatMap(m=>m.three);
  const both=['UC','DC'].map(kind=>boxEndOutlook(rows,{start:180,end:300,kind,signal:{minute:275}}));
  assert.deepEqual([0,1,2].map(i=>both.reduce((n,r)=>n+r.timing[i].k,0)),[48,115,81]);
  assert.equal(both.reduce((n,r)=>n+r.timing[1].n,0),163);
  assert.equal(boxEndOutlook(rows,{start:180,end:300,kind:'DC',signal:{minute:270}}).bucket,240);
  assert.deepEqual(boxEndOutlook(rows,{start:180,end:300,kind:'DC',signal:{minute:300}}).metrics,[]);
});
test('NY fixed time, fresh breaks and sided results reproduce separate source counts',()=>{
  const rows=combined.flatMap(m=>m.nyOwnWide);
  const at13=fixedClockReference(rows,{start:510,t:780,side:null});
  assert.deepEqual(at13[1].metrics.map(r=>[r.k,r.n]),[[524,1513],[290,1513]]);
  const recent=['UC','DC'].map(kind=>boxEndOutlook(rows,{start:510,end:960,signal:{minute:785},kind}));
  assert.equal(recent.reduce((s,r)=>s+r.timing[0].k,0),33);
  assert.equal(recent.reduce((s,r)=>s+r.timing[0].n,0),53);
  const at10=fixedClockReference(rows,{start:510,t:600,side:'I',signal:{status:'unbreached',minute:605}});
  assert.deepEqual(at10[0].metrics.map(r=>[r.k,r.n]),[[532,3285],[368,3285]]);
  const down=boxEndOutlook(rows,{start:510,end:960,kind:'DC',signal:{minute:605}});
  assert.deepEqual(down.timing.map(r=>[r.k,r.n]),[[51,132],[79,132],[70,132]]);
});
test('boundary touches, wicks, late arrivals, ambiguous and final candles',()=>{
  const bounds={upper:100,lower:90};
  const wick={status:'breach',minute:605,bar:{high:101,low:91,close:100}};
  assert.equal(firstKind(wick,bounds),'UW');
  assert.equal(observationSide(600,null,wick,bounds),'I');
  assert.equal(observationSide(605,null,wick,bounds),'I');
  assert.equal(observationSide(780,null,wick,bounds),null);
  assert.equal(observationSide(780,88,wick,bounds),'D');
  assert.equal(firstKind({status:'ambiguous',minute:605},bounds),null);
  assert.equal(knownFinish({end:960,kind:'DC',signal:{status:'breach',minute:960},bounds}),'D');
  assert.equal(knownFinish({end:960,kind:'UW',signal:{status:'breach',minute:960},bounds}),'I');
  assert.equal(knownFinish({end:960,signal:{status:'unbreached',minute:960},bounds}),'I');
  assert.equal(knownFinish({end:960,signal:{status:'gap'},bounds}),null);
  assert.equal(knownFinish({end:960,exact:90,signal:{status:'gap'},bounds}),'I');
});
