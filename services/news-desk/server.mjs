import {originalBatch} from '../../docs/news-expanded.mjs';
import {parseArgs,parseEnv} from 'node:util';
import {mkdirSync,readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {generateKeyPairSync,randomBytes,sign,createPublicKey} from 'node:crypto';
import {collect} from './collector.mjs';
import {NewsEngine} from './engine.mjs';
import {newsRelay} from './relay.mjs';

const {values}=parseArgs({options:{codex:{type:'boolean'},listener:{type:'string'},state:{type:'string'},init:{type:'boolean'},health:{type:'boolean'},dry:{type:'boolean'}}});
if(!values.listener || !values.state)throw Error('Set --listener and --state directories.');
const stateDir=resolve(values.state);
mkdirSync(stateDir,{recursive:true,mode:0o700});
const configFile=join(stateDir,'credentials.json'),stateFile=join(stateDir,'wire.json');
if(values.init && !existsSync(configFile)){
  const {privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const pem=privateKey.export({format:'pem',type:'pkcs8'});
  writeFileSync(configFile,JSON.stringify({pem,token:'spn_'+randomBytes(32).toString('base64url')}),{flag:'wx',mode:0o600});
}
const {pem,token}=JSON.parse(readFileSync(configFile,'utf8'));
if(values.init){
  console.log(JSON.stringify(createPublicKey(pem).export({format:'jwk'})));
  process.exit(0);
}
if(values.health){
  const r=await fetch('http://127.0.0.1:4187/health',{redirect:'error',headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(3000)});
  if(!r.ok)throw Error('Health check failed');
  console.log(JSON.stringify(await r.json()));process.exit(0);
}

const readKey=parseEnv(readFileSync(join(values.listener,'.env'),'utf8')).RELAY_ACCESS_KEY;
if(!readKey || readKey.length<32)throw Error('FinancialJuice read key unavailable.');
const wire=newsRelay({readKey,pairedKey:token});
await wire.listen();
const state=existsSync(stateFile)?JSON.parse(readFileSync(stateFile,'utf8')):{};
if(values.codex){
  const {archive}=await import('./codex-archive.mjs');
  const db=archive(stateDir);
  if(state.history?.length)db.collect({source:{id:'cache',status:'restored'},items:state.history});
  let revision;
  function refresh(){
    const current=db.revision();
    if(current===revision)return;
    revision=current;
    wire.push(db.read());
  }
  refresh();
  setInterval(refresh,3000);
  collect(readKey,result=>{
    wire.source(result);
    db.collect(result);
  },status=>{
    wire.status(status);
    db.collect({source:{id:'financialjuice',status:status==='connected'?'ok':status},items:[]});
  });
}else{
  async function analyze(job){
    if(values.dry)throw Error('Dry run');
    const body=JSON.stringify(job);
    const signature=sign('sha256',Buffer.from(body),{key:pem,dsaEncoding:'ieee-p1363'}).toString('base64');
    const r=await fetch('https://sessionpath-assistant.jjj-jason2345.workers.dev/api/news-brief',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-News-Signature':signature},
      body,signal:AbortSignal.timeout(110000)
    });
    const value=await r.json().catch(()=>({}));
    console.log(JSON.stringify({at:new Date(),kind:job.kind,count:job.rows.length,status:r.status,
      error:value.error,provider:value.status,usage:value.usage}));
    if(!r.ok || !value.brief?.summary)throw Object.assign(Error('Brief unavailable'),{status:r.status});
    return value;
  }

  for(const entry of [state.hour,...state.impacts||[]])if(entry?.status==='pending')entry.status='unavailable';
  function save(data){
    if(values.dry)return;
    writeFileSync(stateFile+'.tmp',JSON.stringify(data),{mode:0o600});
    renameSync(stateFile+'.tmp',stateFile);
  }
  const engine=new NewsEngine({state,save,analyze,publish:wire.push});
  engine.emit();
  const started=Date.now();
  collect(readKey,result=>{
    wire.source(result);
    const batch=originalBatch(result);if(batch)engine.accept(batch);
  },wire.status);
  setInterval(()=>{
    if(Date.now()-started>=12_000 && !values.dry)void engine.tick();
  },1000);
}
