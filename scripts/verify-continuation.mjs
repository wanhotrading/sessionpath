// Optional study cross-check and expanded walk-forward evaluation.
// node scripts/verify-continuation.mjs [path/to/pending-predictions.csv]
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ends,estimate,bands} from '../docs/continuation/model.mjs';
const markets = ['CL','NQ','ES','GC'];
const data = Object.fromEntries(markets.map(m=>[m,JSON.parse(readFileSync(new URL('../docs/continuation/'+m+'.json',import.meta.url))).windows]));
if (process.argv[2]) {
  const lines=readFileSync(process.argv[2],'utf8').trim().split(/\r?\n/).slice(1);
  for (const line of lines) {
    const [market,date,s,side,state,t,n,gap,actual,,,p]=line.split(',');
    const start=+s,time=+t,rows=data[market][start];
    const path=rows.find(row=>row[0]===date)[side==='H'?2:3];
    assert.equal(Number(path.length<=(ends[start]-start)/5),+actual);
    const a=estimate(rows,{start,side,state,date,time,gap:+gap});
    assert.equal(a.all.n,+n);
    assert.ok(Math.abs(a.probability-p)<1e-8,line+' vs '+a.probability);
  }
  console.log('Reproduced',lines.length,'chronological forecasts.');
}
const groups=new Map();
function score(name,actual,base,p) {
  const g=groups.get(name)??{n:0,hits:0,baseline:0,model:0};
  g.n++;
  g.hits+=actual;
  g.baseline+=(base-actual)**2;
  g.model+=(p-actual)**2;
  groups.set(name,g);
}
for(const market of markets) for(const [key,rows] of Object.entries(data[market])) {
  const start=+key,end=ends[start];
  for (const [date,state,h,l] of rows) {
    if (date<'2024-01-01') continue;
    for (const [side,path] of [['H',h],['L',l]]) {
      const actual=Number(path.length<=(end-start)/5);
      for(let i=0;i<path.length && start+5*i<end;i++) {
        const time=start+5*i,gap=[0,...bands][+path[i]];
        const q={date,start,time,side,gap,state};
        const a=estimate(rows,q);
        if (a.probability===null) continue;
        const b=estimate(rows,{...q,state:null});
        const broad=(b.all.hits+1)/(b.all.n+2);
        // Clock and opening state without distance, evaluated on identical cases.
        let n=0,k=0;
        if(start!==180) for (const row of rows) {
          if(row[0]>=date) break;
          const prior=row[side==='H'?2:3];
          if(row[1]!==state || prior.length<=i) continue;
          n++;k+=Number(prior.length<=(end-start)/5);
        }
        const base=(k+20*broad)/(n+20);
        score('5min pooled',actual,base,a.probability);
        score('5min '+start,actual,base,a.probability);
        if(time===780 && market==='CL')score('13:00 CL',actual,base,a.probability);
        if(a.next30!=null) score('30min horizon vs clock',Number(path.length<=i+6),(a.all.soon+1)/(a.all.n+2),a.next30);
      }
    }
  }
}
for (const [key,g] of groups) console.log(key,g.n,g.hits,'baseline',g.baseline/g.n,'model',g.model/g.n);
