// Run with the audited outputs directory, e.g. node scripts/build-session-memory.mjs ../../outputs
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {bandOf} from '../docs/continuation/model.mjs';
const source = process.argv[2];
if(!source)throw Error('Pass the audited outputs directory');
const root = new URL('../docs/session-memory/',import.meta.url);
const inputs = JSON.parse(readFileSync(new URL('../range-expansion/validation.json',root))).sources;
const minutes = [[120,180,300],[180,300,510],[300,510,960]];
const T = m => (m+270)/5;
const eps = 1e-8;
const totals=[];
function sample(day,previous,start,end){
  const {avr,bars,date}=day;
  if(!(avr>0)||bars.length<T(end))return;
  const slice=bars.slice(0,T(end));
  if(!slice.every(b=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&
     b[1]>=Math.max(b[0],b[3])&&b[2]<=Math.min(b[0],b[3])))return;
  const pre=slice.slice(0,T(start)), future=slice.slice(T(start));
  const high=arr=>Math.max(...arr.map(b=>b[1]));
  const low=arr=>Math.min(...arr.map(b=>b[2]));
  const past=pre.slice(0,T(previous));
  // The Asia close ends at 02:00. A decision snapshot at 03:00/05:00 also includes its own open.
  if(previous!==120)past.push(Array(4).fill(pre[T(previous)][0]));
  const earlier=pre.slice(0,-6);
  const late=high(pre)-low(pre)-(high(earlier)-low(earlier))>=avr*.25-eps;
  return ['H','L'].map((side,i)=>{
    const sign=i?-1:1;
    const edge=i?low(pre):high(pre), anchor=i?low(past):high(past);
    const move=sign*(edge-anchor)/avr;
    const excursion=future.map(b=>sign*(b[i+1]-edge)/avr);
    const first=excursion.findIndex(x=>x>eps)+1;
    const target=excursion.findIndex(x=>x>=.25-eps)+1;
    const finish=Number(sign*(future.at(-1)[3]-edge)>eps);
    assert.ok((!target||(first&&target>=first))&&(!finish||first));
    const band=bandOf(Math.max(0,sign*(edge-pre.at(-1)[3])/avr));
    return {date,side,move,late,first,target,finish,band};
  });
}
// On earlier dates only, compare the distance-band mean with a partially pooled
// estimate for previously extended edges. One observation per eligible date and side.
function audit(rows,market,start,side) {
  const past=Array.from({length:8},()=>[0,0,0,0]);
  let n=0,base=0,extra=0;
  for(const r of rows) {
    const [N,H,M,K]=past[r.band];
    const y=Number(r.target>0);
    if(r.move>=.25-eps && r.date>='2024-01-01' && N>=20) {
      const p=(H+1)/(N+2),q=(K+30*p)/(M+30);
      base+=(p-y)**2;extra+=(q-y)**2;n++;
    }
    past[r.band][0]++;past[r.band][1]+=y;
    if(r.move>=.25-eps){past[r.band][2]++;past[r.band][3]+=y;}
  }
  totals.push({market,start,side,n,base,extra});
}
for(const {archive,sha256} of inputs){
  const bytes=readFileSync(join(source,archive,'normalized-sources.json'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256);
  for(const [market,days] of Object.entries(JSON.parse(bytes))){
    const windows={};
    assert.ok(['CL','ES','NQ','GC'].includes(market));
    for(const [prior,start,end] of minutes){
      const cases=days.map(day=>sample(day,prior,start,end)).filter(Boolean);
      assert.ok(cases.length>500 && cases.every((r,i)=>!i||cases[i-1][0].date<r[0].date));
      windows[start]={};
      for(const [i,side] of ['H','L'].entries()){
        const rows=cases.map(c=>c[i]);
        audit(rows,market,start,side);
        // Date, first five-minute breach, first quarter-AVR extension, close past edge,
        // and a flag for 25pp total range added in the last 30 minutes of the previous window.
        const events=rows.filter(r=>r.move>=.25-eps);
        windows[start][side]=events.map(r=>[r.date,r.first,r.target,r.finish,Number(r.late)]);
        if(market==='CL'&&start===300&&side==='L')
          for(const set of [events,events.filter(r=>r.late)]) console.log('CL low',set.length,...['first','target','finish'].map(k=>set.filter(r=>r[k]).length));
      }
    }
    writeFileSync(new URL(market+'.json',root),JSON.stringify({version:1,market,windows})+'\n');
  }
}
for(const m of ['CL','NQ','ES','GC','all']){
  for(const s of [180,300,510,'all']){
    const group=totals.filter(row=>(m==='all'||m===row.market)&&(s==='all'||s===row.start));
    const score=k=>group.reduce((total,r)=>total+r[k],0);
    const n=score('n');
    console.log(m,s,n,...['base','extra'].map(k=>(score(k)/n).toFixed(5)));
  }
}
console.log('CL breakdown',totals.filter(r=>r.start===300&&r.market==='CL'));
