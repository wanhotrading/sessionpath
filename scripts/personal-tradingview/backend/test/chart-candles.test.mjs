import test from 'node:test';
import assert from 'node:assert/strict';
import {createPersonalHandler, sha256, PERSONAL_ORIGIN} from '../router.mjs';
import {privateChartQuery, privateChartWindow} from '../chart-candles.mjs';
import {PersonalFeedStore} from '../state.mjs';
import {normalizePacket} from '../validation.mjs';
import {fixture,FakeStorage,READ_TOKEN,WRITE_TOKEN,testCrypto} from './fixtures.mjs';
import {chartBars,readChartExport} from '../../../../docs/box-close/chart-candles.mjs';
import {privateCandleReader} from '../../../../docs/box-close/private-candles.mjs';

const {packet,now}=fixture({clock:'03:15',cutoffs:['03:00']});
const root='https://bridge.example';
const query='/api/candles?market=CL&date=2026-11-03&cutoff=03%3A00';
const candles=[[185,100,101,99,100.25],[190,100.75,102,100,101],[195,101.25,102,99,100]];
const research=candles.flatMap(([, ,h,l,c])=>[h,l,c].map(v=>Math.round(v*100)));
const legacy={...packet,research_bars:research};
const full={...legacy,chart:{opens:[10000,10075,10125],bar:[10125,10200,9900,10000]}};
const selection=privateChartQuery(new URL(root+query),now);
function service(){
  return (async()=>{
    const handle=createPersonalHandler({now:()=>now,cryptoImpl:testCrypto});
    const stores=new Map(), env={PUBLIC_AUTOFILL_ENABLED:'true',READ_TOKEN_HASH:await sha256(READ_TOKEN,testCrypto),
      WRITE_TOKEN_HASH:await sha256(WRITE_TOKEN,testCrypto),PERSONAL_FEEDS:{getByName(name){
        if(!stores.has(name))stores.set(name,new PersonalFeedStore(new FakeStorage()));return stores.get(name);
      }}};
    return {
      post:data=>handle(new Request(root+'/webhook',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}),env),
      get:(path,key,options={})=>handle(new Request(root+path,{...options,headers:{...(key?{authorization:'Bearer '+key}:{}),...options.headers}}),env)
    };
  })();
}
test('only an authenticated private read returns actual opens, with same-close upgrades and incremental delivery',async()=>{
  const s=await service();
  assert.equal((await s.post(legacy)).status,200);
  const getRows=async path=>(await (await s.get(path,READ_TOKEN)).json()).bars;
  assert.deepEqual(await getRows(query),candles.map((row,i)=>i?[row[0],null,...row.slice(2)]:row));
  assert.equal((await s.get(query)).status,401);
  assert.equal((await s.get(query,WRITE_TOKEN)).status,401);
  assert.equal((await s.get(query,READ_TOKEN,{headers:{origin:'https://unrelated.example'}})).status,403);
  const preflight=await s.get(query,null,{method:'OPTIONS',headers:{origin:PERSONAL_ORIGIN,
    'access-control-request-method':'GET','access-control-request-headers':'authorization'}});
  assert.equal(preflight.status,204);
  assert.deepEqual(await (await s.post(full)).json(),{status:'accepted'});
  assert.deepEqual(await getRows(query),candles);
  assert.deepEqual(await getRows(query+'&have=211'),candles.slice(1));
  assert.deepEqual(await getRows(query+'&have=222'),[]);
  assert.deepEqual(await getRows(query.replace('CL','NQ')),[]);
  assert.deepEqual(await getRows(query.replace('11-03','11-02')),[]);
  for(const path of ['/api/autofill?market=CL','/api/history?market=CL&date=2026-11-03','/api/snapshots?market=CL']){
    const res=await s.get(path,READ_TOKEN),body=await res.json();
    assert.equal(res.status,200);assert.equal(body.packet.snapshots[0].reference_price,100);
    for(const key of ['research_bars','chart_candles','chart','opens','token'])assert.ok(!(key in body.packet));
  }
  for(const suffix of ['&have=3','&have='+'2'.repeat(25),'&market=ES','&date=2026-11-01']){
    assert.equal((await s.get(query+suffix,READ_TOKEN)).status,400);
  }
});
test('incomplete chart enrichments preserve the frozen forecast and never invent missing prices',()=>{
  const base=normalizePacket(legacy,{now});
  const partial=normalizePacket({...legacy,chart:{opens:[null,10201,10125],bar:[10125,10300,9900,10000]}},{now});
  assert.deepEqual(partial.snapshots,base.snapshots);
  assert.deepEqual(partial.chart_candles,[null,null,[10125,10200,9900,10000]]);
  const compact=normalizePacket({...packet,chart:{bar:full.chart.bar}},{now});
  assert.deepEqual(privateChartWindow(compact,selection).bars,[candles[2]]);
  assert.deepEqual(normalizePacket({...legacy,chart:{bar:[1,2,3,4],opens:'bad'}},{now}),base);
  assert.deepEqual(privateChartWindow({...base,confirmed:false},selection).bars,[]);
});
test('private charts respect the 16:00 cutoff and suppress the still-open bar',()=>{
  const {packet:late,now:receipt}=fixture({clock:'16:00'});
  const last=normalizePacket({...late,chart:{bar:[10050,10100,9950,10000]}},{now:receipt});
  const window=privateChartQuery(new URL(root+query.replace('03%3A00','08%3A30')),receipt);
  assert.deepEqual(privateChartWindow(last,window).bars,[[960,100.5,101,99.5,100]]);
  assert.equal(privateChartWindow(last,window).through,960);
  assert.deepEqual(privateChartWindow(last,selection).bars,[]);
});
const context={date:packet.session_date,record:{contract:'CL1!',snapshot:packet.snapshots[0]},window:{minute:180,endMinute:300,cutoff:'03:00'},
  asOfMinute:195,packets:[packet]};
test('TradingView CSV uses actual five-minute opening stamps, verifies symbol/price and excludes future bars',()=>{
  const args={name:'NYMEX_CL1!, 5.csv',contract:'CL1!',snapshot:packet.snapshots[0],window:context.window,asOfMinute:190,tick:.01};
  const text='time,open,high,low,close,"Indicator, value"\n1793692800,100,101,99,100.25,0\n1793693100,100.75,102,100,101,0\n1793693400,101.25,102,99,100,0';
  const start=Date.parse(args.snapshot.as_of)/1000;
  const csv=text.replace('1793692800',String(start)).replace('1793693100',String(start+300)).replace('1793693400',String(start+600));
  const rows=readChartExport(csv,args);
  assert.deepEqual([...rows.keys()],[185,190]);assert.equal(rows.get(190).open,100.75);
  for(const options of [{name:'NYMEX_CLZ2026, 5.csv'},{name:'CME_ES1!, 5.csv'},{clockClose:()=>123}]){
    assert.throws(()=>readChartExport(csv,{...args,...options}));
  }
  assert.throws(()=>readChartExport(csv.replace('100.75','100.755'),args));
  assert.throws(()=>readChartExport(csv.replace(String(start+300),String(start+60)),args));
  const hlc={high:101,low:99,close:100};
  const combined=chartBars({...context,barAt:()=>hlc},rows,new Map([[190,{...hlc,open:null}]]));
  assert.deepEqual(combined.map(b=>b.open),[100,100.75,null]);
});
test('one owner request per new observation, sends only missing bars and clears on disconnect',async()=>{
  const calls=[],saved=new Map();let finished;
  const storage={setItem:(k,v)=>saved.set(k,v),getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)};
  const result={schema:'sessionpath.private.candles.v1',contract:'CL1!',market:'CL',date:context.date,cutoff:'03:00',through:195,bars:candles};
  const reader=privateCandleReader('CL',()=>finished?.(),{storage,now:()=>now,request:async(url,opts)=>{
    assert.equal(url.origin,'https://sessionpath-personal.jjj-jason2345.workers.dev');
    assert.equal(opts.headers.Authorization,'Bearer '+READ_TOKEN);assert.equal(opts.redirect,'error');
    assert.ok(!url.href.includes(READ_TOKEN));calls.push(url);return Response.json(result);
  }});
  reader.refresh(context);assert.equal(calls.length,0);
  const wait=()=>new Promise(resolve=>{finished=resolve;});
  let done=wait();assert.ok(reader.connect(READ_TOKEN));await done;
  assert.equal(reader.bars.get(190).open,100.75);assert.equal(calls.length,1);assert.equal(saved.size,1);
  reader.refresh(context);assert.equal(calls.length,1);
  done=wait();reader.refresh({...context,asOfMinute:200});await done;
  assert.equal(calls.at(-1).searchParams.get('have'),'222');
  reader.disconnect();assert.equal(reader.bars.size,0);assert.equal(saved.size,0);
});
