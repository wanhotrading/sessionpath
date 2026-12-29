import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sign,generateKeyPairSync} from 'node:crypto';
import {rssRecords} from './collector.mjs';
import {newsRelay} from './relay.mjs';
import {NewsEngine,selectHour} from './engine.mjs';
import {NEWS_SOURCES,filterNews,normalizeRSSRecords,normalizeWallstreetCN} from '../../docs/news-feed.mjs';
import {discordFeedResult} from '../../docs/news-discord.mjs';
import {breakingTopic} from '../../docs/news-breaking.mjs';
import {collectNewsAlerts,createNewsAlertState} from '../../docs/news-alerts.mjs';
import {newsRequest,handleNews,reserveNews} from '../../scripts/sessionpath-assistant/news-brief.mjs';

const end=Date.parse('2026-12-15T13:00:00Z'),now=end+90_000;
const source={id:'financialjuice',status:'ok',fetchedAt:new Date(now).toISOString()};
const post=(title,ms=now,index=0)=>({id:'financialjuice:discord:123456789012345678:'+index,source:source.id,transport:'discord',title,
  url:'https://discord.com/channels/123456789012345679/123456789012345677/123456789012345678#headline-'+index,
  publishedAt:new Date(ms).toISOString(),categories:[]});
const shock='ECB cuts rates by 50 bps';
test('60-second public reads, no forced topics, untrusted URLs and paid stories still blocked',()=>{
  for(const s of NEWS_SOURCES.filter(s=>!s.paused))assert.equal(s.pollMs,60000);
  const xml='<rss><channel><item><title><![CDATA[Morning room opens]]></title><pubDate>'+new Date(now).toUTCString()+'</pubDate><link>https://www.cnbc.com/test</link></item></channel></rss>';
  const rows=normalizeRSSRecords(rssRecords(xml),{source:'cnbc',now});
  assert.equal(rows.length,1);assert.deepEqual(rows[0].categories,[]);
  assert.equal(filterNews(rows).length,1);
  assert.equal(normalizeRSSRecords(rssRecords(xml.replace('www.cnbc.com','invalid.example')),{source:'cnbc',now}).length,0);
  const record={title:'Morning room opens',id:1,display_time:now};
  assert.equal(normalizeWallstreetCN({code:20000,data:{items:[record,{...record,id:2,is_priced:true}]}},{now}).length,1);
  assert.throws(()=>rssRecords('<!DOCTYPE rss><rss/>'));
});
test('multi-line Discord, untagged headlines and source authentication survive default feed and alerts',()=>{
  const packet={version:1,status:{connected:true},records:[post('Room opens'),post(shock,now,1),{...post('fake',now,2),transport:'rss'}]};
  const {items}=discordFeedResult(packet,{now});
  assert.equal(filterNews(items).length,2);
  const first=collectNewsAlerts(createNewsAlertState(),{sources:[source],items:[items[0]]},{now,includeContext:true});
  assert.equal(first.newItems.length,0);
  const next=collectNewsAlerts(first.state,{sources:[source],items},{now,includeContext:true});
  assert.deepEqual(next.newItems.filter(breakingTopic).map(i=>i.title),[shock]);
  assert.equal(collectNewsAlerts(next.state,{sources:[source],items},{now,includeContext:true}).newItems.length,0);
});
test('only reported surprises and urgent developments interrupt normal collection',()=>{
  for(const title of [shock,'BREAKING: currency peg abandoned','US CPI YoY ACTUAL 4.1% (FORECAST 3.7%) $MACRO','OPEC cuts output by 1 million bpd'])assert.ok(breakingTopic({title}),title);
  for(const title of ['Room opens','ECB may cut rates','US CPI forecast 3.2%','Fed preview','ECB cuts rates?'])assert.equal(breakingTopic({title}),'');
});
test('completed hour is half open, compact, deduplicated, fair across sources, and contains no message identifiers',()=>{
  const {rows}=selectHour([post('first',end-3600000),post('old',end-3600001),post('future',end),post('FIRST',end-1)],end);
  assert.equal(rows.length,1);
  assert.equal(rows[0][2],'FIRST');
  const lots=Array.from({length:700},(_,i)=>({...post('別'.repeat(200)+i,end-1),source:'wallstreetcn'}));
  const batch=selectHour([post('One https://discord.com/private',end-300000),...lots],end);
  assert.ok(batch.rows.some(r=>r[2]==='One'));assert.ok(Buffer.byteLength(JSON.stringify(batch.rows))<49000);
  assert.doesNotMatch(JSON.stringify(batch.rows),/discord.com|123456789/);
});
test('minute collection never calls GPT, one completed hour, immediate breaks grouped, no replay on restart',async()=>{
  let time=now;const jobs=[];
  const options={now:()=>time,analyze:async j=>{jobs.push(j);return {brief:{summary:'test'}};}};
  const engine=new NewsEngine(options);
  const base={source,items:[post('Room opens',end-10),post('BREAKING: prior event',now,1)]};
  engine.accept(base);assert.equal(jobs.length,0);
  await engine.tick();assert.equal(jobs.length,1);assert.equal(jobs[0].kind,'hourly');
  for(let i=0;i<55;i++){engine.accept(base);await engine.tick();time+=60000;}
  assert.equal(jobs.length,1);
  const batch={source,items:[post(shock,time,2),post('BREAKING: news',time,3)]};
  engine.accept(batch);engine.accept(batch);time+=2100;await engine.tick();
  assert.equal(jobs[1].kind,'breaking');assert.equal(jobs[1].rows.length,2);
  const next=new NewsEngine({...options,state:engine.state});next.accept(batch);await next.tick();
  assert.equal(jobs.length,2);
  time+=360000;await next.tick();assert.equal(jobs.length,3);assert.equal(jobs[2].kind,'hourly');
});
test('empty windows are free, provider failure does not trigger minute retries',async()=>{
  let count=0;const engine=new NewsEngine({now:()=>now,analyze:async()=>{count++;throw Error();}});
  engine.accept({source,items:[]});await engine.tick();assert.equal(engine.state.hour.status,'empty');assert.equal(count,0);
  engine.state.hour=null;engine.accept({source,items:[post('Test',end-1)]});await engine.tick();await engine.tick();
  assert.equal(count,1);assert.equal(engine.state.hour.status,'unavailable');
});
function memory(){
  const db=new Map();return {transaction:fn=>fn({get:k=>db.get(k),put:(k,v)=>db.set(k,v)})};
}
test('signed-only worker, high effort, no tools, no replays, bounded output, isolated quotas',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const db=memory(),env={NEWS_SIGNER:JSON.stringify(publicKey.export({format:'jwk'})),OPENAI_API_KEY:'fixture',
    ASSISTANT_QUOTA:{idFromName:n=>n,get:()=>({reserveNews:job=>reserveNews(db,job,now)})}};
  const req=(data,good=true)=>{
    const body=JSON.stringify(data),sig=sign('sha256',Buffer.from(body),{key:privateKey,dsaEncoding:'ieee-p1363'});
    return new Request('https://example.com/api/news-brief',{method:'POST',body,headers:{'Content-Length':String(Buffer.byteLength(body)),'X-News-Signature':good?sig.toString('base64'):'fake'}});
  };
  let calls=0;
  const send=async (url,options)=>{
    calls++;const payload=JSON.parse(options.body);assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(payload.model,'gpt-6.2-sol');assert.equal(payload.reasoning.effort,'high');assert.equal(payload.store,false);
    assert.ok(!payload.tools);assert.equal(payload.max_output_tokens,3209); // 3,200 base plus one classification
    assert.equal(newsRequest('hourly',Array(400).fill(data.rows[0])).max_output_tokens,6800);
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"summary":"test"}'}]}]});
  };
  const data={kind:'hourly',issued:now,end,rows:[['financialjuice',end-30000,'Noise']]};
  const check=(d,valid)=>handleNews(req(d,valid),env,{now,send});
  assert.equal((await check(data,false)).status,403);
  assert.equal((await check({...data,issued:now-100000})).status,400);
  assert.equal((await check({...data,rows:[['dot',end,'Oops']]})).status,400);
  assert.equal(calls,0);assert.equal((await check(data)).status,200);assert.equal((await check(data)).status,429);assert.equal(calls,1);
  assert.deepEqual(newsRequest('breaking',[]).text.format.schema.required,['summary','crude','indices','markets','currencies','headwinds','tailwinds','uncertainty','picks','classifications']);
  for(let i=0;i<6;i++)assert.ok(await reserveNews(db,{kind:'breaking',hash:String(i)},now+i*25000));
  assert.equal(await reserveNews(db,{kind:'breaking',hash:'new'},now+180000),false);
  assert.equal(await reserveNews(db,{kind:'breaking',hash:'0'},now+7200000),false);
});
test('private relay checks origins, credentials and returns a push stream',async t=>{
  const relay=newsRelay({readKey:'sample',pairedKey:'pair',port:0});t.after(()=>relay.close());
  const port=await relay.listen(),url='http://127.0.0.1:'+port+'/v1/news/events';
  assert.equal((await fetch(url)).status,401);
  assert.equal((await fetch(url,{headers:{origin:'https://untrusted.example',Authorization:'Bearer sample'}})).status,403);
  const r=await fetch(url,{headers:{Authorization:'Bearer pair'}});
  assert.equal(r.status,200);const reader=r.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value),/event: hello/);await reader.cancel();
});

test('publisher routes require pairing and reject arbitrary URLs',async t=>{
  const relay=newsRelay({readKey:'sample',pairedKey:'pair',port:0});t.after(()=>relay.close());
  const base='http://127.0.0.1:'+await relay.listen()+'/v1/news/';
  assert.equal((await fetch(base+'coverage/JP/us')).status,401);
  const headers={Authorization:'Bearer pair'};
  assert.equal((await fetch(base+'excerpts/custom',{headers})).status,404);
  assert.equal((await fetch(base+'coverage/JP/us?url=x',{headers})).status,404);
  assert.equal((await fetch(base+'coverage/JP/local',{headers:{...headers,Origin:'https://example.org'}})).status,403);
});
