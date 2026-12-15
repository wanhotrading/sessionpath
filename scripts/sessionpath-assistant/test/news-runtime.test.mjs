import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {generateKeyPairSync,sign} from 'node:crypto';
import {Miniflare} from 'miniflare';

test('bundled worker serializes simultaneous signed hour submissions independently of chat',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  let requests=0;
  const mf=new Miniflare({
    modules:true,scriptPath:fileURLToPath(new URL('../worker.bundle.mjs',import.meta.url)),
    compatibilityDate:'2026-08-06',
    durableObjects:{ASSISTANT_QUOTA:{className:'AssistantQuota',useSQLite:true}},
    bindings:{OPENAI_API_KEY:'fixture',NEWS_SIGNER:JSON.stringify(publicKey.export({format:'jwk'}))},
    outboundService:async req=>{
      requests++;const payload=await req.json();
      assert.equal(payload.model,'gpt-6.2-sol');assert.equal(payload.reasoning.effort,'high');
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"summary":"Test brief"}'}]}]});
    }
  });
  try{
    const now=Date.now(),end=Math.floor(now/3600000)*3600000;
    const body=JSON.stringify({issued:now,end,kind:'hourly',rows:[['financialjuice',end-90000,'Hourly item · 測試']]});
    const signature=sign('sha256',Buffer.from(body),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64');
    const submit=(value)=>mf.dispatchFetch('https://session.test/api/news-brief',{method:'POST',headers:{'Content-Type':'application/json','X-News-Signature':value},body});
    assert.equal((await submit('fake')).status,403);
    const responses=await Promise.all([submit(signature),submit(signature),submit(signature)]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,429,429]);assert.equal(requests,1);
    const brief=await responses.find(r=>r.status===200).json();assert.equal(brief.brief.summary,'Test brief');
    const chat=await mf.dispatchFetch('https://session.test/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'CL 03-05 range',context:{market:'GC',window:'08:30-16:00'}})});
    assert.equal(chat.status,200);assert.equal((await chat.json()).market,'CL');
  }finally{await mf.dispose();}
});
