import {createServer} from 'node:http';
import {timingSafeEqual,randomBytes} from 'node:crypto';

const site='https://wanhotrading.github.io';
const valid=(a,b)=>a.length===b.length && timingSafeEqual(a,b);
export function newsRelay({readKey,pairedKey,port=4187}) {
  const clients=new Set(), sources=new Map();
  let brief={},discord='connecting';
  function send(res,event,data){
    if(res.destroyed || res.writableLength>4*1024*1024){res.destroy();clients.delete(res);return;}
    res.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');
  }
  function notice(){
    if(brief.hour?.version!==1)return brief;
    const {ranked,...hour}=brief.hour;
    return {hour,impacts:[]};
  }
  function broadcast(event,data){for(const res of clients)send(res,event,data);}
  const server=createServer((req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    const deny=code=>{res.writeHead(code);res.end();};
    if(req.headers.host!=='127.0.0.1:'+server.address().port)return deny(403);
    const origin=req.headers.origin;
    if(origin && origin!==site)return deny(403);
    if(req.url==='/pair' && req.method==='GET'){
      const nonce=randomBytes(18).toString('base64');
      res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'");
      res.setHeader('Content-Type','text/html;charset=utf-8');
      res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>SessionPath · News</title>
        <style>body{background:#131d34;color:#eef3ff;font:16px/1.55 system-ui;padding:24px;max-width:32em;margin:auto}h1{font-size:24px}button{cursor:pointer;font:inherit;background:#c9b9ff;color:#10162a;border:0;border-radius:12px;padding:10px 22px}label{display:block;margin:22px 0}</style>
        <h1>Connect SessionPath News</h1><p>Allow wanhotrading.github.io to read FinancialJuice headlines and private market briefs from this PC?</p>
        <label><input type="checkbox" id="remember"> Remember on this browser</label>
        <button id="allow">Allow access</button>
        <script nonce="${nonce}">document.querySelector('#allow').onclick=()=>{
          if(!window.opener)return;
          window.opener.postMessage({type:'sessionpath-news-pair',token:'${pairedKey}',remember:document.querySelector('#remember').checked},'${site}');
          window.close();
        }</script>`);
      return;
    }
    if(origin){res.setHeader('Access-Control-Allow-Origin',site);res.setHeader('Vary','Origin');}
    if(req.method==='OPTIONS'){
      res.setHeader('Access-Control-Allow-Methods','GET');
      res.setHeader('Access-Control-Allow-Headers','Authorization');
      res.setHeader('Access-Control-Allow-Private-Network','true');return deny(204);
    }
    const auth=Buffer.from(req.headers.authorization||'');
    if(req.method!=='GET'||![readKey,pairedKey].some(k=>k && valid(auth,Buffer.from('Bearer '+k))))return deny(401);
    if(req.url==='/health'){
      res.setHeader('Content-Type','application/json');
      return res.end(JSON.stringify({discord,hour:brief.hour?.status,end:brief.hour?.end,impacts:brief.impacts?.map(i=>i.status),
        sources:[...sources.values()].map(({source,items})=>[source.id,source.status,items.length,source.latestAt])}));
    }
    const region=req.url.match(/^\/v1\/news\/coverage\/([A-Z]{2})\/(local|us)$/);
    const summary=req.url.match(/^\/v1\/news\/excerpts\/(abcnews|cnbc)$/);
    if(region||summary){
      res.setHeader('Content-Type','application/json');
      const pending=region?import('./coverage.mjs').then(m=>m.coverage(region[1],region[2]==='us'))
        :import('./excerpts.mjs').then(m=>m.excerpts(summary[1]));
      return pending.then(data=>res.end(JSON.stringify(data))).catch(()=>deny(503));
    }
    if(req.url==='/v1/news/codex'&&brief.hour?.version===1){
      res.setHeader('Content-Type','application/json');
      return res.end(JSON.stringify(brief));
    }
    if(req.url!=='/v1/news/events')return deny(404);
    if(clients.size>=12)return deny(503);
    res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive'});
    res.on('close',()=>clients.delete(res));clients.add(res);
    send(res,'hello',{discord});
    for(const result of sources.values())send(res,'source',result);
    send(res,'brief',notice());
  });
  const timer=setInterval(()=>broadcast('heartbeat',{discord}),15000);timer.unref();
  return {
    listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server.address().port));}),
    close(){clearInterval(timer);server.closeAllConnections();server.close();},
    status(value){discord=value;broadcast('heartbeat',{discord});},
    push(value){brief=value;broadcast('brief',notice());},
    source(result){
      const {source}=result;
      // The browser derives link labels. Do not stream the old rule engine's evidence blobs.
      const items=result.items.map(({id,title,publisher,detail,image,outlet,url,publishedAt,receivedAt,categories,source,transport,markets,eventKey,sources,analysis})=>
        ({id,title,publisher,detail,image,outlet,url,publishedAt,receivedAt,categories,source,transport,markets,eventKey,sources,
          analysis:{priority:analysis?.priority,rule_ids:analysis?.rule_ids,is_correction:analysis?.is_correction,
            event_type:analysis?.event_type,source_name:source,rationale:sources?analysis.rationale:undefined}}));
      const payload={source,items};
      if(source.status==='ok'||items.length||!sources.has(source.id))sources.set(source.id,payload);
      else sources.get(source.id).source=source;
      broadcast('source',payload);
    }
  };
}
