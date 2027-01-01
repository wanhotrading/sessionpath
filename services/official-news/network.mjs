import {publishers,collectPublic} from '../../docs/news-network.mjs';
export default {
 async fetch(request,env,ctx){
  const url=new URL(request.url),id=url.pathname.slice(1);
  if(request.method!=='GET'||!publishers.some(p=>p[0]===id))return new Response('Not found',{status:404});
  const key=url.origin+'/'+id,cache=caches.default,hit=await cache.match(key);
  if(hit)return hit;
  const headers={'Access-Control-Allow-Origin':'*','Cache-Control':'public, max-age=50','X-Content-Type-Options':'nosniff'};
  try{
   const data=await collectPublic(id);
   const result=Response.json(data,{headers});
   ctx.waitUntil(cache.put(key,result.clone()));
   return result;
  }catch{return Response.json({id,error:'Upstream unavailable'},{status:503,headers})}
 }
};