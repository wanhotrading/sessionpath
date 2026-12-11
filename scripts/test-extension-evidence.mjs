import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readExtensionQuestion as parse} from '../docs/extension-evidence/question.mjs';
import {boxAt, extensionCounts, extensionReply, METHODS, wilson} from '../docs/extension-evidence/continuation.mjs';

const context={market:'CL',today:'2026-12-11'};
const base={market:'CL',method:'five',level:1.37,target:1.55,minute:375,asOf:'2026-12-11',side:'upper',mode:'touch',horizon:30};
const archive=(market,method)=>readFile(new URL('../docs/extension-evidence/'+market+'-'+method+'.json',import.meta.url),'utf8').then(JSON.parse);

test('arbitrary input, whole-width units, fixed deadlines and follow-ups',()=>{
  for(const [message,level,target,side] of [
    ['ES first touched 1.43725x downside at 06:15. Odds of 1.67291 within 20 min?',1.43725,1.67291,'lower'],
    ['ES first touched 1x upper at 06:15. Chance of 1.001x?',1,1.001,'upper'],
    ['NQ is 37% beyond the lower edge at 10:15. Chances of further expansion?',1.37,1.47,'lower'],
    ['NQ 137% of the box width on the upper side at 10:15. Odds of another 0.135x?',1.37,1.505,'upper'],
    ['GC tagged -0.735x at 09:45 NY, chances of -0.864x?',1.735,1.864,'lower'],
    ['Gold upper 0.47× beyond the edge at 0935, chances of 1.8x?',1.47,1.8,'upper']
  ]){
    const {query:q}=parse(message,context);
    assert.deepEqual([q.level,q.target,q.side],[level,target,side],message);
  }
  let p=parse('1.63217×',context);
  assert.match(p.message,/side.*time/);
  p=parse('lower at 9:45 AM',context,p.slots);
  assert.deepEqual([p.query.level,p.query.side,p.query.minute,p.query.target],[1.63217,'lower',585,1.73217]);
  p=parse('target 2.0015x by 10:05',context,p.slots);
  assert.equal(p.query.horizon,20);assert.equal(p.query.target,2.0015);assert.equal(p.query.deadline,605);
  p=parse('what about 45 minutes?',context,p.slots);
  assert.equal(p.query.horizon,45);assert.equal(p.query.deadline,undefined);
  assert.equal(parse('GC 08:30-16:00',context,p.slots),null);
  assert.equal(parse('CL 03-05',context),null);
  assert.equal(parse('what is an extension?',context),null);
  assert.match(parse('NQ 99% upper at 10:15 odds?',context).message,/percent/);
  assert.match(parse('ES touched 1.6x lower at 06:17, odds?',context).message,/06:20/);
  const late=parse('ES reached 1.49x at 08:25 upper, odds?',context);
  assert.match(late.message,/5 minutes left/);
  assert.equal(parse('by the box close',context,late.slots).query.horizon,'end');
  assert.equal(parse('CL 1.32x upper at 11:05. Odds?',{...context,nyMethod:'nyPriorExact'}).query.method,'nyPriorExact');
  assert.match(parse('CL 1.32x upper at 11:05. Odds?',{...context,nyMethod:'custom'}).message,/custom/);
  assert.equal(parse('ES 1.32x upper at 11:05. Odds?',{...context,nyMethod:'nyPriorExact'}).query.method,'nyOwnWide');
  assert.match(parse('CL reached 1.6x on the upper side at 11:05 on 2028-01-06, odds?',context).message,/valid New York/);
  assert.equal(parse('CL currently trading at 1.337x downside at 07:15, chances of 1.61x?',context).query.mode,'close');
  const reversed=parse('What are the odds of touching 1.9931x by 10:45 if CL is currently at 1.7329x upper at 10:15?',context);
  assert.deepEqual([reversed.query.level,reversed.query.target,reversed.query.minute,reversed.query.horizon],[1.7329,1.9931,615,30]);
  const longer={...context,archiveStart:'2016'};
  const reference=parse('CL first hit 1.37x upper at 06:15, odds?',longer);
  assert.match(reference.message,/starting in 2016/);
  assert.equal(parse('use the 2022 reference',longer,reference.slots).query.level,1.37);
});

test('one date each, exact decimals, candle ordering, no lookahead and sparse outcomes',()=>{
  const study={schema:1,market:'CL',method:'five',start:300,end:510,rows:[
    ['2022-01-01',10000,[14,13700,15,15499],[],[14,13801]],
    ['2022-01-02',10000,[14,13701,20,15500],[],[14,13700]],
    ['2022-01-03',10000,[14,15510],[],[14,13701]],
    ['2022-01-04',10000,[13,13710,17,15800],[],[14,13801]],
    ['2022-01-05',10000,[14,13700,15,15700],[],[14,13702]]
  ]};
  const q={...base,asOf:'2022-01-05'};
  const counts=(extra,wide=false)=>{
    const r=extensionCounts(study,{...q,...extra},{halfHour:wide});
    return [r.days,r.matched,r.already,r.n,r.hit];
  };
  assert.deepEqual(counts({}),[4,3,1,2,1]);
  assert.deepEqual(counts({target:1.54985}),[4,3,1,2,2]);
  assert.deepEqual(counts({level:1.37005}),[4,2,1,1,1]);
  assert.deepEqual(counts({mode:'close'}),[4,4,1,3,2]);
  assert.deepEqual(counts({},true),[4,4,1,3,2]);
  assert.deepEqual(counts({side:'lower'}),[4,0,0,0,0]);
  assert.deepEqual(counts({level:50,target:60}),[4,0,0,0,0]);
  assert.equal(wilson(0,0),null);
  assert.ok(Math.abs(wilson(1,4)[0]-.04559)<.0001);
  assert.match(extensionReply(study,q),/1 of 2 eligible days/);
  assert.match(extensionReply(study,{...q,side:'lower'}),/no estimate/i);
  assert.throws(()=>extensionCounts(study,{...q,method:'nyOwnWide'}),/does not match/);
});

test('all supported instruments and methods ship sorted, dated evidence',async()=>{
  for(const market of ['CL','NQ','ES','GC']) for(const method of Object.keys(METHODS)){
    const s=await archive(market,method);
    assert.equal(s.market,market);assert.equal(s.method,method);
    assert.ok(s.rows.length>1000);
    assert.equal(s.rows.at(-1)[0],['CL','NQ'].includes(market)?'2026-10-15':'2026-10-20');
    assert.ok(s.rows.every(([date,width],i)=>width>0 && (!i||s.rows[i-1][0]<date)));
  }
  const s=await archive('CL','five');
  const exact=extensionCounts(s,base), broader=extensionCounts(s,base,{halfHour:true});
  assert.deepEqual([exact.hit,exact.n,broader.hit,broader.n],[1,4,12,25]);
});

// Set SESSIONPATH_RESEARCH_OUTPUTS to independently compare the published data with original OHLC.
const source=process.env.SESSIONPATH_RESEARCH_OUTPUTS;
test('raw candle counts agree across levels, clocks, fit methods, directions and replay dates',{skip:!source},async()=>{
  const read=async name=>JSON.parse(await readFile(join(source,name.replace(/^outputs\//,'')),'utf8'));
  let checked=0;
  for(const folder of ['first-breach-study','es-first-breach-study','gc-first-breach-study']){
    const [raw,windows,origin]=await Promise.all(['normalized-sources.json','windows.json','source-audit.json'].map(name=>read(join(folder,name))));
    for(const [market,sourceDays] of Object.entries(raw)){
      const days=new Map(sourceDays.map(d=>[d.date,d]));
      const inputs=await read(origin.sources[market].forecastPath);
      const fit=new Map(inputs.map(f=>[f.date+'/'+f.variant,f]));
      for(const method of Object.keys(METHODS)){
        const study=await archive(market,method);
        const candles=[];
        for(const w of windows.filter(w=>w.market===market && w.start===study.start)){
          const f=fit.get(w.date+'/'+method);
          if(!f?.cases)continue;
          const bars=days.get(w.date).bars.slice((w.start+270)/5,(w.end+270)/5);
          const hi=bars[0][0]+Number(f.meanUp.toFixed(6)), lo=bars[0][0]-Number(f.meanDown.toFixed(6));
          if(hi>lo)candles.push({date:w.date,bars,hi,lo});
        }
        assert.equal(candles.length,study.rows.length);
        for(const [level,target] of [[1,1.137],[1.21853,1.47923],[1.37,1.55],[2.0241,2.22],[8.97,9.05]])
          for(const mode of ['touch','close']) for(const side of ['upper','lower']) for(const offset of [15,75]) {
            const q={...base,market,method,mode,side,level,target,minute:study.start+offset,
              asOf:offset===15?'2024-01-01':'2026-12-11',horizon:offset===15?15:'end'};
            assert.ok(boxAt(q.minute));
            const sig=offset/5-1, until=q.horizon==='end'?Infinity:sig+q.horizon/5;
            let hit=0,n=0,already=0;
            for(const {date,bars,hi,lo} of candles){
              if(date>=q.asOf)continue;
              const width=hi-lo, upper=side==='upper';
              const price=m=>upper?lo+m*width:hi-m*width;
              const crosses=(bar,m)=>upper?bar[1]>=price(m)-1e-9:bar[2]<=price(m)+1e-9;
              if(mode==='touch'){
                if(bars.findIndex(bar=>crosses(bar,level))!==sig)continue;
              }else{
                const close=bars[sig][3], bound=price(Math.min(target,level+.05));
                if(upper?close<price(level)-1e-9||close>=bound-1e-9:close>price(level)+1e-9||close<=bound+1e-9)continue;
              }
              if(bars.slice(0,sig+1).some(bar=>crosses(bar,target))){already++;continue;}
              n++;
              if(bars.slice(sig+1,until+1).some(bar=>crosses(bar,target)))hit++;
            }
            const actual=extensionCounts(study,q);
            assert.deepEqual([actual.hit,actual.n,actual.already],[hit,n,already],JSON.stringify(q));checked++;
          }
      }
    }
  }
  assert.equal(checked,960);
  console.log(checked+' extension comparisons agree with direct OHLC counts.');
});
