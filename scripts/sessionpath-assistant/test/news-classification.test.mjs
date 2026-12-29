import {strict as assert} from 'node:assert';
import {generateKeyPairSync,sign} from 'node:crypto';
const {handleNews}=await import('../news-brief.mjs');
const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const env={NEWS_SIGNER:JSON.stringify(publicKey.export({format:'jwk'})),OPENAI_API_KEY:'test',ASSISTANT_QUOTA:{get:()=>({reserveNews:()=>true}),idFromName:()=>0}};
for(const kind of ['hourly','breaking']){
 const now=Date.now(),end=kind==='breaking'?now:Math.floor(now/3600000)*3600000;
 const body=JSON.stringify({issued:now,end,kind,rows:[['cnbc',end-5000,'OPEC cuts output']]});
 const req=new Request('https://fixture.local/api/news-brief',{method:'POST',body,headers:{'x-news-signature':sign('sha256',Buffer.from(body),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64')}});
 const send=async(u,opt)=>{
  const r=JSON.parse(opt.body);assert.equal(r.model,'gpt-6.2-sol');assert.equal(r.reasoning.effort,'high');
  assert.equal(r.tools,undefined);assert(r.text.format.schema.required.includes('picks'));
  const p={row:0,level:'High',assets:['Crude','X'],terms:['OPEC','unknown'],why:'Supply could tighten.'};
  const a={crude:'Supply could tighten.',indices:'Costs may rise.',classifications:['5|Noise|-','0|Supply|OIBFDG','0|Noise|-','0|fake|A'],summary:'test',markets:'test',currencies:'test',headwinds:'test',tailwinds:'test',uncertainty:'test',picks:[{...p,row:7},{...p,terms:['not found']},p,p]};
  return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(a)}]}]});
 };
 const result=await handleNews(req,env,{now,send});assert.equal(result.status,200);
 const {brief}=await result.json();assert.equal(brief.picks.length,1);assert.deepEqual(brief.picks[0].terms,['OPEC']);assert.deepEqual(brief.picks[0].assets,['Crude']);assert.equal(brief.classifications.length,1);assert.equal(brief.classifications[0].assets.length,6);if(kind==='breaking')assert.equal(brief.indices,'Costs may rise.');console.log(kind,'passed');
}
{
 const now=Date.now(),body=JSON.stringify({kind:'health',issued:now});
 const req=new Request('https://fixture.local/api/news-brief',{method:'POST',body,headers:{'x-news-signature':sign('sha256',Buffer.from(body),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64')}});
 const response=await handleNews(req,env,{now,send:async(u,o)=>{assert.equal(o.method,'GET');assert(u.endsWith('/models/gpt-6.2-sol'));return new Response('private',{status:403})}});
 assert.deepEqual(await response.json(),{access:403});
}