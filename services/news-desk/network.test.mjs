import test from 'node:test';
import assert from 'node:assert/strict';
import {extract,collectPublic} from '../../docs/news-network.mjs';
import {normalize,originalBatch} from '../../docs/news-expanded.mjs';
const t=Date.parse('2026-12-31T20:00:00Z');
const url='https://news.err.ee/rss',article='https://news.err.ee/123/test';
function feed(link=article,stamp=t){
 return '<rss><channel><item><title><![CDATA[Estonia &amp; the Baltic]]></title><link>'+link+'</link><pubDate>'+new Date(stamp).toUTCString()+'</pubDate></item></channel></rss>';
}
test('public scanner validates domain, age, timestamps and body size',async()=>{
 assert.equal(extract(feed(),url,t)[0].title,'Estonia & the Baltic');
 assert.throws(()=>extract(feed('https://news.err.ee.example.com/'),url,t));
 assert.throws(()=>extract(feed(article,t+1000000),url,t));
 assert.deepEqual(extract(feed(article,t-8*86400000),url,t),[]);
 await assert.rejects(collectPublic('unknown',()=>{throw Error('unexpected fetch')},t),/Unknown/);
 await assert.rejects(collectPublic('err',async()=>new Response(feed(),{headers:{'content-length':5000000}}),t));
});
test('a partial official outage still returns attributed primary releases',async()=>{
 const batch=await collectPublic('official',async url=>url.includes('federalreserve')?new Response(feed('https://www.federalreserve.gov/x')):new Response('',{status:503}),t);
 assert.equal(batch.unavailable.length,3);
 const items=normalize('official',batch,t);
 assert.equal(items[0].publisher,'Fed');
 assert.throws(()=>normalize('official',batch,t+300000));
 assert.deepEqual(originalBatch({source:{id:'official'},items:[...items,{id:'prior'}]}).items,[{id:'prior'}]);
 assert.equal(originalBatch({source:{id:'err'},items}),null);
});
test('Dot backup rejects third-party evidence and stale snapshots',()=>{
 const data={id:'dot',records:[{publisher:'White House',link:article,title:'Claim',pubDate:new Date(t).toISOString()}],checkedAt:t};
 assert.throws(()=>normalize('dot',data,t));
 data.records[0].link='https://www.whitehouse.gov/briefings-statements/test/';
 assert.equal(normalize('dot',data,t)[0].publisher,'White House');
});
