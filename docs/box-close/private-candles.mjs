import {validCandle} from './chart-candles.mjs';

const sessionKey='sessionpath-private-candles-read-v1';
const receiver='https://sessionpath-personal.jjj-jason2345.workers.dev';

// Keep chart credentials and observations separate from the public Auto-fill connection.
export function privateCandleReader(market, onChange, {storage,request=fetch,now=Date.now}={}) {
  try {storage??=sessionStorage;} catch { /* Session storage is optional. */ }
  let token='';
  try {token=storage?.getItem(sessionKey)||'';} catch { /* In-memory access still works. */ }
  let cursor='', context=null, pending=null, lastRead='', attemptedUpdate='', lastAttempt=0, verified=false, message='';
  const bars=new Map();
  function clearWork(){
    pending?.abort();pending=null;lastRead='';attemptedUpdate='';lastAttempt=0;bars.clear();
  }
  function clearToken(){
    token='';verified=false;
    try {storage?.removeItem(sessionKey);} catch { /* Storage may be disabled. */ }
  }
  function refresh(ctx) {
    context=ctx;
    const id=ctx?[market,ctx.date,ctx.record.contract,ctx.window.cutoff,ctx.replay].join('|'):'';
    if(cursor!==id){cursor=id;clearWork();}
    if(!token || !ctx || ctx.record.contract.split(':').at(-1)!==market+'1!' || pending)return;
    const {minute:start,endMinute:end,cutoff}=ctx.window;
    const stamp=ctx.packets?.find(p=>p?.market===market && p.session_date===ctx.date)?.observed_at??'';
    const update=[cursor,stamp,Math.min(end,Math.floor(ctx.asOfMinute/5)*5)].join('|');
    if(update===lastRead || (update===attemptedUpdate && now()-lastAttempt<10000))return;
    attemptedUpdate=update;lastAttempt=now();
    const controller=new AbortController();pending=controller;
    const timer=setTimeout(()=>controller.abort(),10000);
    const target=new URL('/api/candles',receiver);
    const known=Array.from({length:(end-start)/5},(_,i)=>{
      const bar=bars.get(start+5*(i+1)); return bar ? (bar.open===null?'1':'2') : '0';
    }).join('').replace(/0+$/,'');
    target.search=new URLSearchParams({market,date:ctx.date,cutoff,...(known?{have:known}:{})}).toString();
    const expectedToken=token;
    void (async()=>{
      try{
        const res=await request(target,{headers:{Authorization:'Bearer '+expectedToken},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
        if(pending!==controller)return;
        if(res.status===401){clearToken();bars.clear();message='Read key declined.';return;}
        if(!res.ok)throw Error();
        const body=await res.json();
        if(pending!==controller)return;
        if(body.schema!=='sessionpath.private.candles.v1' || body.market!==market || body.date!==ctx.date ||
           body.cutoff!==cutoff || body.contract!==market+'1!' || !Array.isArray(body.bars) || body.bars.length>(end-start)/5 ||
           !Number.isInteger(body.through) || body.through%5 || body.through<start || body.through>end)throw Error();
        const valid=[];
        for(const row of body.bars){
          if(!Array.isArray(row) || row.length!==5)throw Error();
          const [time,open,high,low,close]=row;
          if(!Number.isInteger(time) || time%5 || time<=start || time>body.through ||
             !validCandle(open===null?close:open,high,low,close))throw Error();
          valid.push([time,{open,high,low,close}]);
        }
        for(const [t,bar] of valid)bars.set(t,bar);
        verified=true;lastRead=update;message='Private candle feed connected.';
        try {storage?.setItem(sessionKey,expectedToken);} catch { /* In-memory only. */ }
      }catch{if(pending===controller)message='Private candle feed unavailable. It will retry.';}
      finally{
        clearTimeout(timer);
        if(pending===controller){pending=null;onChange();}
      }
    })();
  }
  return {
    refresh,bars,
    get connected(){return !!token && verified;},
    get active(){return !!token;},
    get message(){return message;},
    connect(value){
      if(!/^[A-Za-z0-9_-]{32,256}$/.test(value))return false;
      clearWork();clearToken();token=value;message='Connecting to your private candle feed…';
      refresh(context);return true;
    },
    disconnect(){clearWork();clearToken();message='Private candle feed disconnected.';onChange();}
  };
}
