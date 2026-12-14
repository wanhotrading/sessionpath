import {estimate,minimum,bands} from './model.mjs';
import {confirmSide,observedCandles} from './observations.mjs';
import {clock,priceSide} from '../box-close/model.mjs';

const pc=value=>(100*value).toFixed(1)+'%';
const chance=value=>value<.001?'<0.1%':value>.999?'>99.9%':pc(value);
const stateLabel={INSIDE:'inside',ABOVE_U:'above U',BELOW_D:'below D'};
function node(tag,text,cls) {
  const x=document.createElement(tag);
  if(cls) x.className=cls;
  x.textContent=text;
  return x;
}
function bandText(i) {
  const lower=i?bands[i-1]*100:0;
  return i===bands.length?'≥100% AVR':lower+'–<'+bands[i]*100+'% AVR';
}

export function mountContinuation(market,readFirstBreach) {
  const root=node('section','','followup-reading pending-continuation');
  const content=node('div','');
  content.setAttribute('role','status');
  const info=node('details','','box-close-details');
  const sample=node('div','','compact-note');
  info.append(node('summary','How these odds update'),
    node('p','The targets are the high and low from 19:30 NY up to the window open. A wick must pass the level. An equal price only touches it. Each side counts once and both can break.','compact-note'),
    node('p','Each completed five-minute candle updates the chance of a first break by the end of this window. We compare earlier days at the same time when that side still held, using the close’s distance in AVR and the previous box close when available.','compact-note'),
    node('p','The counts are raw outcomes by window end. We blend each distance group with 20 cases at the broader rate, then do the same for the previous box group. Small groups lean more on the broader history. The next 30 minutes are part of the total.','compact-note'),sample);
  root.append(node('h3','Remaining chance of a new high or low'),content,info);
  let loading,revision=0,scope='',rendered='',lastPublic=null;
  const price=p=>Number.isFinite(p)?p.toFixed(market==='GC'?1:2):'—';
  function data() {
    loading??=fetch(new URL('./'+market+'.json',import.meta.url),{signal:AbortSignal.timeout(12000)})
      .then(r=>r.ok?r.json():null).then(v=>{
        if (v?.version!==1 || v.market!==market) throw Error('Study mismatch');
        return v.windows;
      }).catch(()=>{loading=null;return null;});
    return loading;
  }
  async function update(context,close) {
    const token=++revision;
    const {date,window,record,priorBounds,replay}=context;
    root.hidden=!record;
    if(!record) {scope='';rendered='';content.replaceChildren();return;}
    const {minute:start,endMinute:end}=window;
    const {snapshot,contract}=record;
    const state=start>180 && priorBounds && Number.isFinite(close) ?
      ({U:'ABOVE_U',D:'BELOW_D',I:'INSIDE'})[priceSide(close,priorBounds)]:null;
    let obs=observedCandles(context,market,close);
    const key=JSON.stringify([date,contract,start,snapshot.as_of,snapshot.avr,obs.levels,state,replay]);
    if(scope!==key) {
      scope=key;rendered='';sample.textContent='';lastPublic=null;
      content.replaceChildren(node('p','Checking the completed candles…','compact-note'));
    }
    // A delayed or incomplete heartbeat should not rewind an already verified
    // public reading. Private chart candles are released on disconnect.
    if (lastPublic && lastPublic.time>obs.time && lastPublic.time<=obs.due)
      obs={...lastPublic,due:obs.due};
    const [history,high,low]=await Promise.all([data(),confirmSide(obs,'H',context,readFirstBreach),confirmSide(obs,'L',context,readFirstBreach)]);
    if (revision===token && obs.remote && !high.issue && !low.issue) lastPublic=obs;
    if (revision!==token) return;
    const rows=history?.[start];
    const next=JSON.stringify([key,obs,high,low,!!rows]);
    if (next===rendered) return;
    rendered=next;
    const delayed=obs.due>obs.time;
    const status=(replay?'Replay · ':'')+(delayed?'Last verified ':'')+clock(obs.time)+' NY'+
      (Number.isFinite(obs.close)?' · Close '+price(obs.close):'')+' · '+obs.source;
    const heading=node('p',status,'research-state');
    const detail=node('p',contract+' · '+date+' · '+(state?'Previous close '+stateLabel[state]:
      start===180?'Time and distance':'Previous box unavailable · time and distance only'),'compact-note');
    content.replaceChildren(heading,detail);
    if(delayed) content.append(node('p','Waiting for completed candles through '+clock(obs.due)+' NY. Odds are frozen.','compact-note pending-delay'));
    const grid=node('div','','research-metrics');
    const through=rows?.findLast(row=>row[0]<date)?.[0];
    sample.textContent=through?'Earlier dates through '+through+'.':'';
    for(const [side,check] of [['H',high],['L',low]]) {
      const card=node('article','','research-stat');
      card.dataset.side=side;
      grid.append(card);
      card.append(node('span',(side==='H'?'Above ':'Below ')+price(obs.levels[side])+' by '+clock(end)));
      const message=(text,note)=>card.append(node('strong',text),node('small',note));
      if(check.hit) {
        card.dataset.result='reached';
        message('Reached',clock(check.hit)+' NY · first break confirmed');
      } else if(check.held) message('Held','No break by '+clock(end)+' NY');
      else if(check.issue) message('—',check.issue);
      else if(!rows) message('—','Study unavailable. Retrying…');
      else {
        const a=estimate(rows,{date,start,time:obs.time,side,state,gap:check.gap});
        if(a?.probability==null) {
          message('—','Fewer than '+minimum+' earlier days still pending');
          continue;
        }
        const {matches,all}=a;
        card.dataset.result='pending';
        message(chance(a.probability),pc(check.gap)+' AVR away'+(a.next30!=null?' · Next 30 min '+chance(a.next30):''));
        const matchText=matches.n?matches.hits+'/'+matches.n+' similar days broke':'No exact matches';
        card.append(node('small',matchText+(matches.n<30?' · small sample':'')));
        if(matches.n<30) {
          const wider=a.useState && a.distance.n?a.distance:all;
          card.append(node('small','Blended with '+wider.hits+'/'+wider.n+
            (wider===all?' across all distances':' in this distance band')));
        }
        const extra=node('p',(side==='H'?'High':'Low')+' · '+bandText(a.band)+' away · '+a.distance.hits+'/'+a.distance.n+
          ' broke at this distance · '+all.hits+'/'+all.n+' across all distances','compact-note');
        sample.append(extra);
      }
    }
    content.append(grid);
    if(start===180 && rows) {
      const past=rows.filter(r=>r[0]<date);
      if(past.length>=minimum) {
        const rate=i=>chance((past.filter(r=>r[i].length<=(end-start)/5).length+1)/(past.length+2));
        content.append(node('p','At 03:00 · High '+rate(2)+' · Low '+rate(3)+' · '+past.length+' earlier dates','compact-note'));
      }
    }
  }
  return {root,update};
}
