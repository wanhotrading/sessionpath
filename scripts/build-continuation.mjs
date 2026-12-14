// node scripts/build-continuation.mjs <raw-study-dir> <running-extremes-dir>
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {bandOf,ends} from '../docs/continuation/model.mjs';

const [raw,study]=process.argv.slice(2);
const files = JSON.parse(readFileSync(join(study,'audit.json'))).hashes;
const hashes = new Map(Object.entries(files).map(([p,h])=>[p.replaceAll('\\','/'),h]));
// The study ledger has only simple symbols, ISO dates, labels and numbers.
const [head,...lines]=readFileSync(join(study,'continuation_days.csv'),'utf8').trim().split(/\r?\n/);
const fields=head.split(',');
const ledger=lines.map(line=>{
  const values=line.split(',');
  assert.equal(values.length,fields.length);
  return Object.fromEntries(fields.map((key,i)=>[key,values[i]]));
});
let checked=0;
for (const prefix of ['','es-','gc-']) {
  const name=prefix+'first-breach-study/normalized-sources.json';
  const bytes=readFileSync(join(raw,name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),hashes.get(name));
  for (const [market,days] of Object.entries(JSON.parse(bytes))) {
    const history=new Map(days.map(day=>[day.date,day]));
    const windows={};
    for (const [window,end] of Object.entries(ends)) {
      const dates=new Map();
      const start=Number(window);
      for (const item of ledger.filter(x=>x.market===market && x.start===window)) {
        const {date,contract,state,side}=item;
        const {bars,avr,contract:symbol}=history.get(date);
        assert.equal(contract,symbol);
        assert.ok(avr>0 && Math.abs(avr-item.avr)<1e-7);
        const sign=side==='H'?1:-1;
        const price=bar=>sign*bar[sign===1?1:2];
        const first=(start+270)/5;
        const level=Math.max(...bars.slice(0,first).map(price));
        assert.ok(Math.abs(level-sign*(side==='H'?item.running_high:item.running_low))<1e-7);
        const row=dates.get(date)??[date,state,'',''];
        const column=side==='H'?2:3;
        assert.equal(row[1],state);
        assert.equal(row[column],'');
        let hit=null;
        for (let t=start;t<=end;t+=5) {
          const bar=bars[first-1+(t-start)/5];
          assert.ok(bar.every(Number.isFinite));
          if (t>start && price(bar)>level+1e-8) {hit=t-start; break;}
          const gap=(level-sign*bar[3])/avr;
          assert.ok(gap>=-1e-8);
          if(t===start) assert.ok(Math.abs(gap-item.distance_avr)<1e-8);
          row[column]+=bandOf(gap);
        }
        assert.equal(hit,item.first_min?Number(item.first_min):null);
        assert.equal(Number(hit!==null),+item.new);
        dates.set(date,row);
        checked++;
      }
      windows[window]=[...dates.values()].sort((a,b)=>a[0].localeCompare(b[0]));
      assert.ok(dates.size>0 && windows[window].every(row=>row[2] && row[3]));
    }
    const data={version:1,market,windows};
    writeFileSync(new URL('../docs/continuation/'+market+'.json',import.meta.url),JSON.stringify(data)+'\n');
    console.log(market,Object.values(windows).map(a=>[a.length,a.at(-1)[0]]));
  }
}
assert.equal(checked,ledger.length);
console.log('Verified',checked,'side paths');
