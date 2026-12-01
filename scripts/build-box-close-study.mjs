// node scripts/build-box-close-study.mjs PATH_TO_SESSIONPATH_RESEARCH_OUTPUTS
// Export dated classifications only. Replay filters these rows to strictly earlier dates.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import {levels75,closeZone75,wickSide75} from '../docs/box-close/observations.mjs';
const source = process.argv[2];
if (!source) throw Error('Supply the research outputs directory containing breach-timing-close.');
const read = file => readFile(path.join(source,file.replace(/^outputs\//,'')));
const audit = JSON.parse(await read('breach-timing-close/Research audit.json'));
async function original(file) {
  const bytes = await read(file);
  const expected = audit.inputs.find(r=>r.path===file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),expected?.sha256,file);
  return JSON.parse(bytes);
}
const target = new URL('../docs/box-close/',import.meta.url);
await mkdir(target,{recursive:true});
const otherNY = ['nyOwnExact','nyPriorWide','nyPriorExact'];
const halfHours={};
const epsilon = 1e-8;
const position = (p,lo,hi) => p>hi+epsilon?'U':p<lo-epsilon?'D':'I';
const beyond = (b,lo,hi) => b[1]>hi+epsilon || b[2]<lo-epsilon;
function describe(date,bars,start,upper,lower) {
  const first = bars.findIndex(b=>beyond(b,lower,upper));
  const at = first<0 ? 0 : start+(first+1)*5;
  let kind='-', movement=null;
  const endPrice=bars.at(-1)[3];
  if (first>=0) {
    const [,h,l,close]=bars[first];
    const up=h>upper+epsilon, down=l<lower-epsilon;
    if(up && down) kind='B';
    else {
      kind=(up?'U':'D')+(position(close,lower,upper)==='I'?'W':'C');
      if(first+1<bars.length) {
        const change=(endPrice-bars[first+1][0])*(up?1:-1);
        movement=change>epsilon?1:change < -epsilon?-1:0;
      }
    }
  }
  const clocks=(start===180?[270]:start===510?[600,780]:[]).map(t=>{
    const i=(t-start)/5, next=bars.slice(i,i+6);
    return [position(bars[i-1][3],lower,upper),+next.some(b=>beyond(b,lower,upper)),
      +next.some(b=>position(b[3],lower,upper)!=='I'),+bars.slice(i).some(b=>position(b[3],lower,upper)==='I')];
  });
  const completedCloses=bars.map(b=>position(b[3],lower,upper)).join('');
  const row=[date,position(endPrice,lower,upper),at,kind,movement,clocks,completedCloses];
  const inner=levels75({open:bars[0][0],upper,lower});
  if(inner){
    const sides=bars.map(([,high,low])=>wickSide75({high,low},inner));
    const first75=sides.findIndex(Boolean);
    const closeZones=bars.map(bar=>closeZone75(bar[3],inner)).join('');
    row.push([first75<0?0:start+(first75+1)*5,sides[first75]||'',closeZones]);
  }
  return row;
}
function summarize75(series,start,end){
  const slots=Array.from({length:(end-start)/30},(_,i)=>[start+30*i,0,0,0,0]);
  for(const row of series){
    const at=row[7]?.[0];
    if(!at || at>=end || row[2] && row[2]<=at)continue;
    const slot=slots[Math.floor((at-5-start)/30)];
    slot[1]++;slot[2+'UID'.indexOf(row[1])]++;
  }
  return slots;
}
for(const folder of ['first-breach-study','es-first-breach-study','gc-first-breach-study']){
  const prefix='outputs/'+folder+'/';
  const [raw,windows,origin]=await Promise.all(['normalized-sources.json','windows.json','source-audit.json'].map(p=>original(prefix+p)));
  for(const [market,sourceDays] of Object.entries(raw)){
    const forecasts=await original(origin.sources[market].forecastPath);
    const byDate=new Map(forecasts.map(f=>[f.date+'/'+f.variant,f]));
    const days=new Map(sourceDays.map(d=>[d.date,d]));
    const methods={three:[],five:[],nyOwnWide:[],nyOwnExact:[],nyPriorWide:[],nyPriorExact:[]};
    for(const w of windows.filter(w=>w.market===market)){
      const day=days.get(w.date);
      const bars=day.bars.slice((w.start+270)/5,(w.end+270)/5);
      assert.ok(day.contract===w.contract && bars.length===(w.end-w.start)/5 && bars.every(b=>b?.length===4 && b.every(Number.isFinite)));
      // All four NY methods use the same audited complete-candle date universe.
      for(const method of w.start===510?[w.variant,...otherNY]:[w.variant]){
        const f=byDate.get(w.date+'/'+method);
        if(!f?.cases && method!==w.variant)continue;
        assert.ok(f.contract===w.contract && f.mode==='earlier-only' && f.cohortDates.length===f.cases && f.cohortDates.every(d=>d<w.date));
        const upper=bars[0][0]+Number(f.meanUp.toFixed(6)),lower=bars[0][0]-Number(f.meanDown.toFixed(6));
        const row=describe(w.date,bars,w.start,upper,lower);
        if(method===w.variant){
          assert.ok(Math.abs(upper-w.upper)<epsilon && Math.abs(lower-w.lower)<epsilon);
          assert.equal(row[2],w.first_index<0?0:w.start+(w.first_index+1)*5);
          assert.equal(row[3],!w.breached?'-':w.ambiguous?'B':w.side+(w.signal_type==='CLOSE_OUTSIDE'?'C':'W'));
        }
        methods[method].push(row);
      }
    }
    for(const rows of Object.values(methods)){
      rows.sort((a,b)=>a[0].localeCompare(b[0]));
      assert.ok(rows.every((r,i)=>i===0||r[0]>rows[i-1][0]));
    }
    const file={schema:1,market,methods};
    await writeFile(new URL(market+'.json',target),JSON.stringify(file)+'\n');
    halfHours[market]=Object.fromEntries(Object.entries(methods).map(([method,rows])=>
      [method,method==='three'?summarize75(rows,180,300):method==='five'?summarize75(rows,300,510):summarize75(rows,510,960)]));
    console.log(market,Object.fromEntries(Object.entries(methods).map(([k,v])=>[k,v.length])));
  }
}
const summary={schema:1,threshold:0.75,timeZone:'America/New_York',
  columns:['blockStartMinute','windows','closeAbove','closeInside','closeBelow'],
  inclusion:'First wick at 75% before a full-edge breach and before the box ends.',markets:halfHours};
await writeFile(new URL('ud75-half-hours.json',target),JSON.stringify(summary)+'\n');
