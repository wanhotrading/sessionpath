import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedFirstBreach} from '../router.mjs';
import {scanSessionBox,levels75} from '../../../../docs/box-close/observations.mjs';

const date='2026-11-27';
const bounds={open:100,upper:110,lower:92};
const args={market:'CL',date,cutoff:'03:00',upper:bounds.upper,lower:bounds.lower};
function fixture(prices){
  const bars=prices.flatMap(bar=>bar?bar.map(price=>Math.round(price*100)):[null,null,null]);
  return {market:'CL',session_date:date,research_bars:bars,snapshots:[{cutoff:'03:00',reference_price:100}]};
}
const read=bars=>verifiedFirstBreach(fixture(bars),args);
test('75% uses the decision open and separately measures each side',()=>{
  assert.deepEqual(levels75(bounds),{upper:110,lower:92,upper75:107.5,lower75:94});
  assert.equal(levels75({...bounds,open:110}),null);
  assert.deepEqual(read([[107.49,94.01,100]]),{status:'unbreached',minute:185});
  const bar=[106,94,95],next=[108,94.5,107.5];
  const first={minute:185,side:'D',zone:'C',beforeBreach:true};
  assert.deepEqual(read([bar]),{status:'unbreached',minute:185,touch75:first,zone75:'C'});
  assert.deepEqual(read([bar,next]),{status:'unbreached',minute:190,touch75:first,zone75:'U'});
  assert.deepEqual(read([bar,null]),{status:'gap',touch75:first});
  assert.deepEqual(read([null,next]),{status:'gap'});
});
test('a simultaneous full breach cannot produce an advance 75% signal, and existing breach data remains',()=>{
  const both=read([[111,91,101]]);
  assert.deepEqual(both,{status:'ambiguous',minute:185,touch75:{minute:185,side:'B',zone:'C',beforeBreach:false}});
  const hit=read([[108,96,108],[111,99,110.5]]);
  assert.equal(hit.status,'breach');
  assert.equal(hit.observation.signalType,'CLOSE_OUTSIDE');
  assert.deepEqual(hit.touch75,{minute:185,side:'U',zone:'U',beforeBreach:true});
  assert.ok(!Object.hasOwn(hit,'bar'));
  const exact=read([[110,93,110]]);
  assert.equal(exact.status,'unbreached');
  assert.equal(exact.touch75.side,'B');
  assert.equal(exact.touch75.beforeBreach,true);
});
test('the archive scan excludes the still-open candle and uses the same wick rules',()=>{
  const observations={185:{high:107,low:95,close:100},190:{high:110,low:96,close:98}};
  const scan=through=>scanSessionBox({start:180,end:300,through,bounds,barAt:t=>observations[t]});
  assert.deepEqual(scan(189),{status:'unbreached',minute:185});
  assert.deepEqual(scan(190),{status:'unbreached',minute:190,touch75:{minute:190,side:'U',zone:'C',beforeBreach:true},zone75:'C'});
});
