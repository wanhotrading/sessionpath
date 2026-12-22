import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {validateStudy,validatePriorOpeningRange,prepareScenario,curve} from '../docs/bbox-timing/core.mjs';

const options={mode:'bbox',window:3,startPosition:'0',history:'custom',
  pattern:['any','any','breach'],edge:'either',priorPath:'any'};
const archiveRoot=new URL('../docs/bbox-timing/',import.meta.url);

for (const market of ['CL','NQ','ES']) {
  test(market+' opening-range categories partition the existing pending-risk curve',async()=>{
    const stem=market.toLowerCase();
    const bytes=gunzipSync(await readFile(new URL(stem+'-v2.bin',archiveRoot)));
    const archive=validateStudy(JSON.parse(bytes),market);
    const supplement=JSON.parse(await readFile(new URL(stem+'-prior-ny-opening-range.json',archiveRoot)));
    const digest=createHash('sha256').update(bytes).digest('hex');
    const directions=validatePriorOpeningRange(supplement,archive,digest);
    assert.throws(()=>validatePriorOpeningRange({...supplement,archiveSha256:'0'.repeat(64)},archive,digest),/match/);
    assert.throws(()=>validatePriorOpeningRange({...supplement,directions:[]},archive,digest),/match/);
    assert.throws(()=>validatePriorOpeningRange({...supplement,market:'GC'},archive,digest),/match/);
    assert.throws(()=>prepareScenario(archive,{...options,priorOpeningDirection:'upper'}),/required/);
    const summarize=(params,labels=directions)=>curve(prepareScenario(archive,params,labels));
    const base=summarize(options);
    assert.deepEqual(base,summarize({...options,priorOpeningDirection:'any'},[]));
    const categories=['none','upper','lower','both'].map(priorOpeningDirection=>summarize({...options,priorOpeningDirection}));
    const unmatched=base.map((point,i)=>point.n-categories.reduce((sum,series)=>sum+series[i].n,0));
    assert.ok(unmatched.every(n=>n>=0&&n<=directions.filter(direction=>direction===null).length));
    for (const [i,n] of unmatched.entries()) {
      if (n===0) assert.equal(base[i].k,categories.reduce((sum,series)=>sum+series[i].k,0));
    }
    const noMatches=summarize({...options,priorOpeningDirection:'none'},Array(archive.rows.length).fill(null));
    assert.ok(noMatches.every(point=>point.n===0&&point.p===null&&point.lo===null&&point.hi===null));
    const evening={...options,mode:'evening',edge:'upper',anchor:'first'};
    assert.deepEqual(summarize(evening),summarize({...evening,priorOpeningDirection:'upper'},[]));
    if (market==='CL') {
      assert.deepEqual([base[0].k,base[0].n],[190,282]);
      assert.deepEqual([categories[1][0].k,categories[1][0].n],[54,79]);
      assert.deepEqual([categories[0][0].k,categories[0][0].n],[8,9]);
      assert.deepEqual([categories[1][12].k,categories[1][12].n],[14,39]);
    }
  });
}
