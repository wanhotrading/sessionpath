import {priceSide} from './model.mjs';
const windows={180:300,300:510,510:960};
const markets=['CL','NQ','ES','GC'];
const cache=new Map();
export async function loadMoves(market,start) {
  if(!markets.includes(market)||!Object.hasOwn(windows,start))throw Error('Invalid window');
  const id=market+'-'+start;
  if(!cache.has(id)){
    if(cache.size>=3)cache.delete(cache.keys().next().value);
    const req=(async()=>{
      const response=await fetch(new URL('./distance/'+id+'.bin?v=20261214a',import.meta.url),{credentials:'omit',signal:AbortSignal.timeout(24000)});
      if(!response.ok || !response.body)throw Error('Unavailable');
      const data=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
      if(data.market!==market||data.start!==start||data.end!==windows[start]||data.scale!==400||data.version!==1)throw Error('Wrong history');
      return data;
    })().catch(e=>{cache.delete(id);throw e});
    cache.set(id,req);
  }
  return cache.get(id);
}

// Never mix a partial training year containing the requested date into replay.
export function sample(data,year,date){
  if(!['2016','2022'].includes(year)||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Bad selection');
  let last='',n=0;
  const groups=[];
  for(const g of data.groups){
    if(!(g.first>last && g.first<=g.last && Number.isInteger(g.n) && g.n>0 && g.rows.length===(data.end-data.start)/5))throw Error('Bad history');
    last=g.last;
    if(g.first>=year && g.last<date){groups.push(g);n+=g.n;}
  }
  if(!n)return null;
  return {groups,n,first:groups[0].first,last:groups.at(-1).last,start:data.start,end:data.end,scale:data.scale};
}

// Each bin counts same-clock historical moves in units of 1/400 of that day's AVR.
// Paired minima/maxima keep an observation crossing both sides from counting twice.
export function project(pool,minute,price,avr,bounds){
  if(!pool||!Number.isFinite(minute)||minute%5||minute<pool.start||minute>=pool.end||
     ![price,avr,bounds?.upper,bounds?.lower].every(Number.isFinite)||avr<=0||bounds.upper<=bounds.lower)return [];
  const i=(minute-pool.start)/5, left=(pool.end-minute)/5;
  const hi=(bounds.upper+1e-8-price)*pool.scale/avr,lo=(bounds.lower-1e-8-price)*pool.scale/avr;
  const side=priceSide(price,bounds);
  const horizons=[...new Set([6,12,left].filter(h=>h<=left))];
  return horizons.map((h,j)=>{
    let above=0,below=0,exit=0,back=0,up=0,down=0;
    for(const g of pool.groups){
      const [span,close,path]=g.rows[i][j];
      if(span!==h||close.length%2||path.length%3)throw Error('Bad horizon');
      let a=0,b=0;
      for(let k=0;k<close.length;k+=2){
        const x=close[k],n=close[k+1];
        a+=n;
        if(x>hi)above+=n;
        else if(x<lo)below+=n;
      }
      for(let k=0;k<path.length;k+=3){
        const l=path[k],u=path[k+1],n=path[k+2];
        b+=n;
        if(u>hi)up+=n;
        if(l<lo)down+=n;
        if(u>hi||l<lo)exit+=n;
        if(side==='U'?l<=hi:side==='D'&&u>=lo)back+=n;
      }
      if(a!==g.n||b!==g.n)throw Error('Incomplete distribution');
    }
    const n=pool.n,inside=n-above-below;
    if(inside<0||above+below>exit||up<above||down<below)throw Error('Inconsistent counts');
    return {minute:minute+h*5,span:h*5,terminal:h===left,above,below,inside,exit,up,down,back,n,side};
  });
}

export function observations(ctx,signal){
  const {minute:start,endMinute:end}=ctx.window,op=ctx.record.snapshot.reference_price;
  const due=ctx.replay?start:Math.min(end,Math.floor(ctx.asOfMinute/5)*5);
  const points=[{t:start,price:op,side:'I'}],events=[];
  const touch=signal?.touch75;
  if(touch && ['U','D','B'].includes(touch.side)&&touch.minute%5===0&&touch.minute>start&&touch.minute<=due&&
     touch.minute<=signal.minute)events.push([touch.minute,({U:'Upper',D:'Lower',B:'Both'})[touch.side]+' 75%']);
  const breach=signal?.status==='breach'&&signal.minute>start&&signal.minute<=due&&signal.minute%5===0?signal:null;
  let outside=false,returned=false,rebroken=false,gap=false;
  const firstOutside=breach?.observation?.signalType==='CLOSE_OUTSIDE';
  for(let t=start+5;t<=due;t+=5){
    const bar=ctx.privateBars?.get(t)??ctx.barAt?.(t);
    const price=bar?.close??ctx.clockClose?.(t);
    const verified=Number.isFinite(price);
    let s=verified?priceSide(price,ctx.bounds):null;
    if(verified)points.push({t,price,side:s});
    if(breach && t===breach.minute){
      const known=breach.observation;
      if(known)s=firstOutside?known.side:'I';
      if(s==='I')events.push([t,'Wick outside']);
    }
    if(!s){
      if((breach&&t<breach.minute)||(signal?.status==='unbreached'&&t<=signal.minute))continue;
      gap=true;
      continue;
    }
    // With a gap we can verify a change of side, but cannot time the first such close.
    if(!outside&&s!=='I'){outside=true;events.push([t,(gap?'Observed ':'First close ')+(s==='U'?'above':'below')]);}
    else if(outside&&!returned&&s==='I'){returned=true;events.push([t,gap?'Back inside by this close':'Closed back inside']);}
    else if(returned&&!rebroken&&s!=='I'){rebroken=true;events.push([t,(gap?'Outside again by this close':'Broke out again')+' · '+(s==='U'?'upper':'lower')]);}
  }
  return {due,points,events:events.sort((a,b)=>a[0]-b[0]),gap,returned};
}
