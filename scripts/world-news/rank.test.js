import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lastHour,packet,parseRanks} from './rank.js';
test('rolling window ignores view filters and excludes older and future stories',()=>{
 const now=4000000;
 const rows=lastHour([0,1,3600000,3599999,-1].map(ms=>({at:now-ms})),now);
 assert.deepEqual(rows.map(i=>i.at),[now,now-1,now-3599999]);
 assert.deepEqual(lastHour([],now),[]);
});
test('only matched replies can order a private snapshot',()=>{
 const rows=[{at:1,title:'消息',source:'financialjuice',id:'private-id',token:'private-token'},{at:2,title:'Oil',source:'cnbc'}];
 const file=packet(rows,5000,'test',{},false);
 assert.match(file,/消息/);assert.doesNotMatch(file,/private-id|private-token/);
 const parse=(order,batch='test')=>parseRanks(JSON.stringify({batch,order,summary:'OK'}),{batch:'test',rows});
 assert.throws(()=>parse([1,1]));assert.throws(()=>parse([1,2],'other'));assert.throws(()=>parse([1,3]));
 assert.equal(parse([2,1]).ranked[0].item,rows[1]);
});