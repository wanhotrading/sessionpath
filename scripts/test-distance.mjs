import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {project,sample,observations} from '../docs/box-close/distance.mjs';

const bounds={upper:101,lower:99};
for(const market of ['CL','NQ','ES','GC'])test(market+' · all horizons conserve counts in both forecast archives', async()=>{
  for(const start of [180,300,510]){
    const file=new URL('../docs/box-close/distance/'+market+'-'+start+'.bin',import.meta.url);
    const data=JSON.parse(gunzipSync(await readFile(file)));
    assert.equal(data.start,start);assert.equal(data.market,market);assert.equal(data.scale,400);
    const short=sample(data,'2022','2026-12-15'),long=sample(data,'2016','2026-12-15');
    assert.ok(long.n>short.n && short.n>1000);
    assert.equal(sample(data,'2016','2020-01-01'),null);
    assert.equal(sample(data,'2022','2022-10-01'),null);
    assert.throws(()=>sample(data,'2015','2026-01-01'));
    for(const [year,pool] of [['2022',short],['2016',long]]){
      assert.equal(pool.last,'2026-12-14');
      assert.equal(pool.first.slice(0,4),year);
      assert.ok(sample(data,year,'2026-12-14').last<'2026-01-01');
      for(let t=start;t<pool.end;t+=5){
        const h=project(pool,t,100,4,bounds);
        assert.deepEqual(h.map(z=>z.minute),[...[30,60].map(n=>t+n).filter(n=>n<pool.end),pool.end]);
        let prev=0;
        for(const row of h){
          assert.equal(row.above+row.inside+row.below,pool.n);
          assert.ok(row.exit>=row.above+row.below && row.exit>=prev && row.exit<=pool.n);
          assert.ok(row.exit<=row.up+row.down && row.exit>=Math.max(row.up,row.down));
          prev=row.exit;
        }
        const outside=project(pool,t,101.01,4,bounds).at(-1);
        assert.ok(outside.above>=h.at(-1).above && outside.below<=h.at(-1).below);
        assert.ok(outside.back>=pool.n-outside.above);
      }
      assert.deepEqual(project(pool,pool.end,100,4,bounds),[]);
      assert.deepEqual(project(pool,start,100,0,bounds),[]);
    }
  }
});
test('a path that crosses twice and ends on the edge counts as one exit, inside at the end',()=>{
  const g={n:3,rows:[[[3,[-400,1,0,1,401,1],[-401,410,1,0,0,1,0,401,1]]]]};
  const [v]=project({start:300,end:315,groups:[g],scale:400,n:3},300,100,1,bounds);
  assert.deepEqual([v.above,v.inside,v.below,v.up,v.down,v.exit],[1,2,0,2,1,2]);
});
test('verified close sequences keep the 75% wick, first break, return and repeat break separate',()=>{
  const ctx={window:{minute:300,endMinute:510},record:{snapshot:{reference_price:100}},bounds,
    asOfMinute:322,clockClose:t=>({305:101,310:101.1,315:100,320:98,325:103})[t]};
  const signal={minute:310,status:'breach',observation:{signalType:'CLOSE_OUTSIDE',side:'U'},touch75:{minute:305,side:'U'}};
  const obs=observations(ctx,signal);
  assert.deepEqual(obs.events,[[305,'Upper 75%'],[310,'First close above'],[315,'Closed back inside'],[320,'Broke out again · lower']]);
  assert.equal(obs.points.at(-1).t,320);
  assert.deepEqual(observations({...ctx,replay:true},signal).events,[]);
  const sparse=observations({...ctx,clockClose:t=>t===320?100:null},signal);
  assert.ok(sparse.gap && sparse.returned);
  assert.deepEqual(sparse.events.at(-1),[320,'Back inside by this close']);
  const missing=observations({...ctx,clockClose:()=>null},signal);
  assert.equal(missing.points.length,1);assert.ok(missing.gap&&!missing.returned);
});
