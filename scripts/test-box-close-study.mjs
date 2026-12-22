import { test } from 'node:test';
import './test-extension-evidence.mjs';
import './test-continuation.mjs';
import './test-distance.mjs';
import './test-bbox-prior-opening-range.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {breakSample} from '../docs/london-range-reminder.mjs';
import {boxEndOutlook,earlierRows,firstKind,fixedClockReference,knownFinish,observationSide,studyMethod} from '../docs/box-close/model.mjs';
import {firstTouchOdds,landmarkCurve,verifiedLandmark} from '../docs/box-close/landmarks.mjs';
import {chartPoints,chartRanges,chartScenario,closingCases,bboxScenario,minimumPrinted,rememberChartCloses} from '../docs/box-close/chart-scenario.mjs';

test('London range reminder counts each day once and removes earlier breaks',()=>{
  assert.deepEqual(breakSample('CL',300),{broken:144,stillInside:146,rate:'98.6%'});
  assert.deepEqual(breakSample('CL',330),{broken:55,stillInside:57,rate:'96.5%'});
  assert.deepEqual(breakSample('CL',505),{broken:1,stillInside:3,rate:'33.3%'});
  for(const t of [295,302,510]) assert.equal(breakSample('CL',t),null);
});

const researchRoot = process.env.SESSIONPATH_RESEARCH_OUTPUTS;
test('every London reminder count agrees with the original five-minute candles',{skip:!researchRoot},async()=>{
  for(const folder of ['first-breach-study','es-first-breach-study','gc-first-breach-study']){
    const read = async path=>JSON.parse(await readFile(join(researchRoot,folder,path),'utf8'));
    const windows = await read('windows.json');
    for(const [market,days] of Object.entries(await read('normalized-sources.json'))){
      // Same eligibility as the 05:00 continuation study, which uses a prior 03:00 box.
      const dates = new Set(windows.filter(w=>w.market===market && w.start===180).map(w=>w.date));
      const counts = Array.from({length:42},()=>({broken:0,stillInside:0}));
      for(const {date,bars} of days){
        if(!dates.has(date)) continue;
        const span = (a,b)=>bars.slice(a,b).reduce(([h,l],[,hi,lo])=>[Math.max(h,hi),Math.min(l,lo)],[-Infinity,Infinity]);
        const [priorHigh,priorLow] = span(0,90), [high,low] = span(90,114);
        if(high>priorHigh || low<priorLow) continue;
        const [endHigh,endLow] = span(114,156);
        for(const [index,count] of counts.entries()){
          const [seenHigh,seenLow] = span(114,114+index);
          if(seenHigh>high || seenLow<low) break;
          count.stillInside++;
          if(endHigh>high || endLow<low) count.broken++;
        }
      }
      for(const [i,count] of counts.entries()){
        const {broken,stillInside} = breakSample(market,300+5*i);
        assert.deepEqual({broken,stillInside},count,market+' at minute '+(300+5*i));
      }
    }
  }
});

test('verified chart closes survive instrument switches and reloads, isolated by market, contract, date and replay',()=>{
  const values=new Map(), storage=()=>({getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)});
  const ctx={date:'2026-12-07',window:{minute:300,endMinute:510},record:{contract:'CL1!',snapshot:{reference_price:100}},
    asOfMinute:320,clockClose:t=>({305:101,315:99,320:102})[t]};
  const collect=rememberChartCloses('CL',storage);
  const first=collect(ctx);assert.deepEqual(first,[[300,100],[305,101],[315,99],[320,102]]);
  const fresh=rememberChartCloses('CL',storage), empty={...ctx,clockClose:()=>null};
  assert.deepEqual(fresh(empty),first);
  assert.deepEqual(fresh({...empty,asOfMinute:310}),first.slice(0,2));
  assert.deepEqual(fresh({...empty,replay:true}),[[300,100]]);
  assert.deepEqual(fresh({...empty,date:'2026-12-08'}),[[300,100]]);
  assert.deepEqual(fresh({...empty,record:{...ctx.record,contract:'CLZ2026'}}),[[300,100]]);
  assert.deepEqual(rememberChartCloses('ES',storage)(empty),[[300,100]]);
  assert.deepEqual(rememberChartCloses('CL',()=>{throw Error('Disabled');})(ctx),first);
});

test('a projected drop preserves the verified earlier high, and an earlier cursor cannot see a later extreme',()=>{
  const ctx={window:{minute:300,endMinute:330},record:{snapshot:{range_low:95,range_high:105}},asOfMinute:320,
    barAt:t=>t===305?{low:97,high:106}:t===325?{low:70,high:140}:null};
  const confirmed=new Map([[315,{low:94,high:110}],[325,{low:60,high:150}]]);
  const p=chartRanges(ctx,[[300,100],[310,108]],confirmed);
  assert.deepEqual(p[1],{low:95,high:106});
  assert.deepEqual(p[2],{low:95,high:108});
  assert.deepEqual(p[6],{low:94,high:110});
  assert.equal(minimumPrinted(p[6],90,20,.8),1);
  assert.equal(minimumPrinted(p[6],101,20,.9),.9);
});

test('price-chart replay counts confirmed returns and repeat breaks using only candles through the cursor',()=>{
  const start=300;
  const rows=['DDIII','DDIDI','DDDDD','IIIIU'].map((path,i)=>['2026-01-0'+(i+1),path.at(-1),i===3?325:305,i===3?'UC':'DC',0,[],path]);
  const scenario={kind:'DC',at:305};
  const at=(minute,side,route,sc=scenario)=>closingCases(rows,{start,minute,side,route,scenario:sc});
  assert.deepEqual(at(315,'I','returned'),{U:0,I:2,D:0,n:2});
  assert.equal(at(320,'I','returned').n,1);
  assert.equal(at(320,'D','again').n,1);
  assert.equal(at(320,'D','held').n,1);
  assert.equal(at(315,'I','any',{...scenario,known:{time:310,side:'I'}}).n,0);
  assert.equal(at(310,'D','any',{kind:'DC',at:315}).n,0);
  const bounds={upper:105,lower:95};
  const breach={status:'breach',minute:310,observation:{side:'D',signalType:'CLOSE_OUTSIDE'}};
  assert.deepEqual(chartScenario({start,minute:305,bounds,signal:breach,assumed:'auto'}),{untouched:305});
  assert.deepEqual(chartScenario({start,minute:315,bounds,signal:breach,assumed:'auto'}),{kind:'DC',at:310});
  const points=chartPoints({window:{minute:start,endMinute:325},record:{snapshot:{reference_price:100}},asOfMinute:315,
    clockClose:t=>({310:96,315:99,320:108})[t]});
  assert.deepEqual(points,[[300,100],[310,96],[315,99]]);
  const snap={prior_low:97,prior_high:108,avr:10};
  assert.deepEqual(bboxScenario({date:'2026-01-15',minute:315,price:97,bounds,snapshot:snap}),{inside:true});
  assert.equal(bboxScenario({date:'2026-01-15',minute:315,price:96,bounds,snapshot:snap}).group,3);
  assert.equal(bboxScenario({date:'2026-01-15',minute:315,price:94,bounds,snapshot:snap}).group,1);
});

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
test('published 75% half-hours match the audited overnight and NY count files',async()=>{
  const study=JSON.parse(await readFile(new URL('../docs/box-close/ud75-half-hours.json',import.meta.url)));
  assert.deepEqual(Object.keys(study.markets).sort(),['CL','ES','GC','NQ']);
  assert.deepEqual(study.markets.CL.three.map(row=>row[1]),[382,268,134,40]);
  assert.deepEqual(study.markets.NQ.five.map(row=>row[1]),[242,199,152,93,94,49,46]);
  assert.deepEqual(study.markets.ES.nyOwnWide.find(row=>row[0]===570),[570,215,81,86,48]);
  assert.deepEqual(study.markets.GC.nyPriorWide[0].slice(0,2),[510,158]);
  for(const market of Object.values(study.markets))for(const rows of Object.values(market)){
    assert.ok(rows.every((r,i)=>r[1]===r[2]+r[3]+r[4] && (!i || r[0]===rows[i-1][0]+30)));
  }
});

test('75% probabilities shrink once for the close zone and once for verified touch history',()=>{
  const r=(finish,at,zone)=>['2026-01-01',finish,finish==='I'?0:315,'-',null,[],'III',[at,at?'U':'',zone]];
  const rows=[...Array(24).fill(r('I',0,'CCC')),...Array(6).fill(r('D',310,'UUX')),...Array(10).fill(r('U',305,'UUX'))];
  const fresh=firstTouchOdds(rows,300,315,305,'U');
  const reference=.4, zone=(16+50*reference)/66;
  assert.equal(fresh.matched,10);
  assert.equal(fresh.reference,40);
  assert.ok(Math.abs(fresh.probabilities.outside-(10+50*zone)/60)<1e-12);
  assert.ok(Math.abs(fresh.probabilities.outside+fresh.probabilities.I-1)<1e-12);
  const reached=landmarkCurve(rows,300,315,'untouched','any',{zone:'U',fresh:false});
  assert.equal(reached[2].estimate75.matched,16);
  assert.equal(reached[3].estimate75,undefined);
  assert.equal(firstTouchOdds(rows.slice(0,29),300,315,305,'U'),undefined);
});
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
  assert.deepEqual(down.timing.map(r=>[r.k,r.n]),[[51,132],[79,132],[70,132],[2,132]]);
});

test('the 07:30 CL risk set distinguishes finishing inside from surviving without a wick',()=>{
  const rows=combined[0].five,curve=landmarkCurve(rows,300,510);
  const point=curve.find(p=>p.t===450);
  assert.deepEqual(point,{t:450,n:399,U:30,I:346,D:23,outside:53,untouched:258});
  assert.deepEqual(curve[0],{t:300,n:1171,U:272,I:688,D:211,outside:483,untouched:258});
  assert.equal(curve.at(-1).untouched,curve.at(-1).n);
  for(const methods of combined)for(const [name,rows] of Object.entries(methods)){
    const [start,end]=name==='three'?[180,300]:name==='five'?[300,510]:[510,960];
    for(const row of rows){
      assert.equal(row[6].length,(end-start)/5);assert.match(row[6],/^[UID]+$/);assert.equal(row[6].at(-1),row[1]);
      const before=row[2]?(row[2]-5-start)/5:row[6].length;
      assert.ok(!/[UD]/.test(row[6].slice(0,before)));
    }
    for(const p of landmarkCurve(rows,start,end)){
      assert.equal(p.U+p.I+p.D,p.n);assert.equal(p.U+p.D,p.outside);assert.ok(p.untouched<=p.I);
    }
  }
});
test('each post-breach landmark uses only the first event and the close known at that timestamp',()=>{
  const rows=[['a','U',305,'UC',null,[],'UIU'],['b','D',310,'DC',null,[],'IDD'],['c','I',310,'B',null,[],'III'],['d','I',0,'-',null,[],'III']];
  const just=landmarkCurve(rows,300,315,'UC','U');
  assert.equal(just[0].n,0);assert.equal(just[1].U,1);assert.equal(just[2].n,0);
  assert.equal(landmarkCurve(rows,300,315,'UC','I')[2].U,1);
  assert.equal(landmarkCurve(rows,300,315,'anyBreach','any')[2].n,2);
  assert.equal(landmarkCurve(rows,300,315)[2].n,1);
  const ctx={window:{minute:300,endMinute:510},bounds:{upper:110,lower:90},asOfMinute:453,clockClose:t=>t===440?90:null};
  const breach={status:'breach',minute:325};
  assert.deepEqual(verifiedLandmark(ctx,breach,'UC'),{t:440,kind:'UC',side:'I'});
  assert.deepEqual(verifiedLandmark({...ctx,clockClose:()=>null},breach,'UC'),{t:325,kind:'UC',side:'U'});
  assert.deepEqual(verifiedLandmark(ctx,{status:'unbreached',minute:450},null),{t:450,kind:'untouched',side:'any'});
  for(const signal of [{status:'gap'},{status:'unbreached',minute:460}])assert.equal(verifiedLandmark(ctx,signal,null).t,300);
  assert.equal(verifiedLandmark({...ctx,replay:true},breach,'UC').t,300);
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
