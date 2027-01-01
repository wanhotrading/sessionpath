import test from 'node:test';
import assert from 'node:assert/strict';
import {metadata,excerpt,safeMetadata,addRSSMedia,imageURL} from '../../docs/story-media.mjs';
import {collectPublic,edge} from '../../docs/news-network.mjs';
import {normalize,NEWS_SOURCES,originalBatch,loadNewsSource} from '../../docs/news-expanded.mjs';
import {sampleSession} from '../../docs/reader/sample.mjs';
import {storyKey,figures,headline,linkReports,topic,watchFor,deck} from '../../docs/news-cards.mjs';

const now=Date.now(),pub=new Date(now).toUTCString(),title='Report from the coast';
const thumb='https://ichef.bbci.co.uk/ace/standard/240/report.jpg',lead='https://ichef.bbci.co.uk/ace/standard/960/report.jpg';
const rss='<rss><channel><item><title>'+title+'</title><link>https://www.bbc.com/world/story</link><pubDate>'+pub+'</pubDate>'+
 '<description><![CDATA[<p>Two ports reopen &amp; three remain closed.</p><script>bad()</script>]]></description>'+
 '<media:credit>Staff &amp; agency</media:credit><media:thumbnail width="240" height="140" url="'+thumb+'"/><media:content url="'+lead+'" width="960"/>'+
 '<media:content url="https://not-a-publisher.com/fake.jpg" width="1024"/></item></channel></rss>';
test('public wire preserves photo, thumbnail, credit and plain-language excerpt',async()=>{
 const data=await collectPublic('bbc',async()=>new Response(rss),now);
 const [i]=normalize('bbc',data,now);
 assert.equal(i.detail,'Two ports reopen & three remain closed.');
 assert.deepEqual(i.image,{src:lead,small:thumb,width:960,credit:'Staff & agency'});
 assert.equal(i.title,title);
 assert.equal(i.publisher,'BBC World');
 assert.equal(imageURL(thumb,'bbc'),thumb);
 assert.equal(metadata('<media:thumbnail url="'+thumb+'" width="1" height="2"/>',title,'bbc').image,undefined);
 assert.equal(metadata('<description>&lt;img src=&quot;'+thumb+'?a=1&amp;b=2&quot;&gt;</description>',title,'bbc').image.src,thumb+'?a=1&b=2');
});
test('recheck image origin and path even when a relay supplies the record',()=>{
 const bad=[thumb.replace('https','http'),thumb.replace('.uk/','.uk.other.tld/'),thumb.replace('240/report.jpg','240/report.svg'),
  thumb.replace('://','://auth@'),thumb.replace('.uk/','.uk:9876/'),thumb.replace('report.jpg','pixel.gif'),'file:///C:/image.jpg','data:image/png,xyz','javascript:alert("x")',thumb+'?'+('a'.repeat(1601))];
 for(const src of bad)assert.equal(imageURL(src,'bbc'),'');
 for(const id of ['financialjuice','cnbc','official','__proto__','unknown','abcnews'])assert.equal(imageURL(lead,id),'');
 assert.deepEqual(safeMetadata({title,image:{src:bad[0]},detail:title,outlet:'Unknown'},'bbc'),{});
 assert.equal(safeMetadata({title,image:{src:lead,small:bad[0]}},'bbc').image.small,'');
 assert.equal(metadata('<media:credit>not an image</media:credit>',title,'bbc').image,undefined);
});
test('RSS excerpts strip duplicate headline, HTML, boilerplate and malformed text',()=>{
 assert.equal(excerpt(title,title),'');
 assert.equal(excerpt('  <b>'+title+'</b>  — Extra coverage. Continue reading…',title),'Extra coverage.');
 assert.equal(excerpt('&#9999999;&#xDFFF;',title),'');
 assert.equal(excerpt('https://example.com/',title),'');
 assert.ok(excerpt('Measured volumes along the shipping channel '.repeat(90),title).length<=461);
 assert.ok(excerpt('報道有最新進展。'.repeat(90),title).length<=191);
 assert.deepEqual(metadata('<source url="https://news.google.com/">A &amp; B</source><description>other report</description>',title,'straits'),{outlet:'A & B'});
 assert.equal(headline({outlet:'A & B',title:'Shipping - A & B'}),'Shipping');
});
test('legacy RSS enriches exact links only. Omitted items never shift picture association',()=>{
 const img='https://s.abcnews.com/images/International/city.jpg';
 const group=[{title:'A',url:'https://abcnews.go.com/a'},{title:'B',url:'https://abcnews.go.com/b'}];
 const row=id=>'<item><link>https://abcnews.go.com/'+id+'</link><description>The '+id+' report</description><media:content url="'+img+'"/></item>';
 addRSSMedia(group,'<rss>'+row('c')+row('b')+'</rss>','abcnews');
 assert.equal(group[0].detail,undefined);
 assert.equal(group[1].detail,'The b report');
 assert.equal(group[1].image.src,img);
 assert.deepEqual(originalBatch({source:{id:'abcnews'},items:[{...group[1],outlet:'X'},{...group[0],supplement:true}]}).items,[{title:'B',url:'https://abcnews.go.com/b'}]);
});
test('WallstreetCN enrichment cannot add premium or omitted titles, and optional data can fail',async()=>{
 const source=NEWS_SOURCES.find(s=>s.id==='wallstreetcn');
 const rows=[1,2,3].map(id=>({id,title:'測試'+id,uri:'https://wallstreetcn.com/articles/'+id,display_time:Math.floor(now/1000),is_priced:id===2}));
 const data={code:20000,mode:'rss',data:{items:rows}};
 const bonus={id:source.id,checkedAt:now,records:rows.map(r=>({link:r.uri,title:r.id===3?'別的消息':r.title,detail:'補充消息'}))};
 for(const mode of ['missing','stale','ok','retained']){
  const fetchImpl=async url=>{
   if(url===source.url)return Response.json(data);
   assert.equal(url,edge+source.id);
   if(mode==='missing'||mode==='retained')return new Response('',{status:503});
   return Response.json({...bonus,checkedAt:now-(mode==='stale'?300000:0)});
  };
  const result=await loadNewsSource(source,{now:()=>now,fetchImpl,direct:mode==='ok'});
  assert.equal(result.source.status,'ok');
  assert.equal(result.items.length,2);
  assert.equal(result.items.find(i=>i.title==='測試1')?.detail,mode==='ok'||mode==='retained'?'補充消息':undefined);
  assert.equal(result.items.find(i=>i.title==='測試3')?.detail,undefined);
  assert.ok(!result.items.some(i=>i.title==='測試2'));
 }
});
test('display extracts only explicitly labeled data, with signs and units',()=>{
 assert.deepEqual(figures({title:'US core CPI ACTUAL 0.2% (FORECAST 0.3%, PREVIOUS 0.4%)'}),['0.2%','0.3%','0.4%']);
 assert.deepEqual(figures({title:'US jobs Actual: -14K Forecast: 100K Previous: 140K'}),['-14K','100K','140K']);
 assert.equal(figures({title:'Crude 2.5% 3.5% 1%'}),undefined);
 assert.equal(figures({title:'Actual 4.2 Previous 3.4'}),undefined);
 assert.equal(figures({title:'Actual 2 Forecast 3 Previous 4 Actual 0 Forecast 0'}),undefined);
});
test('related reports have shared terms and are never serialized with the original story',()=>{
 globalThis.window={newsText:s=>s,expandedNames:{bbc:'BBC World'}};
 try{
  const rows=['Tanker traffic through Hormuz falls after shipping closure','Hormuz shipping closure affects tanker traffic','Tanker traffic through Hormuz falls after shipping closure','Fed decision on interest rates','Tanker traffic through Hormuz falls again'].map((title,k)=>({id:k,title,source:'bbc',at:now-(k===4?86405000:k)}));
  rows[1].detail='Additional shipping report.';
  linkReports(rows);
  assert.deepEqual(rows[0].related.map(i=>i.id),[1]);
  assert.equal(rows[3].related.length,0);
  assert.equal(deck({source:'financialjuice',title:'Follow-up message'})[0],'Headline only');
  assert.equal(deck({source:'wallstreetcn',title:'測試快訊'})[0],'僅標題');
  assert.equal(JSON.stringify(rows).includes('related'),false);
  assert.deepEqual(rows[1].coverageInfo,['1 related report','BBC World']);
  assert.equal(JSON.stringify(rows).includes('coverageInfo'),false);
  assert.equal(topic(rows[0])[2],'Shipping');
  assert.match(deck(rows[0])[0],/Related/);
  assert.match(watchFor(rows[3]),/policy/);
  assert.match(watchFor({title:'Monthly exports rise in Germany'}),/value or volume/);
  assert.doesNotMatch(watchFor({title:'Terminal traffic increases'}),/disrupt|resume/);
 }finally{delete globalThis.window}
});
test('Reader can render a sample event whose items refer back to the same story',()=>{
 const demo=sampleSession();
 const event=demo.impacts[0],item=event.items[0];
 assert.ok(demo.items.includes(item));
 item.impact=event;
 const initial=storyKey(item);
 assert.equal(initial.includes('publishedAt'),false);
 event.brief.summary='Updated report';
 assert.notEqual(storyKey(item),initial);
});
