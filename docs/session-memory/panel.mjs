import {clock,memoryState,targetLevel,summarize,interval,progress} from './model.mjs';
import {loadExpansionStudy} from '../range-expansion/panel.mjs?v=box-chart-1';
import {avrBand,earlierExpansionCounts,expansionOdds,expansionStage} from '../range-expansion/model.mjs?v=remaining-avr-1';

export function lateReference(history,date,state){
  if(!history||state.beforeLate===null||state.from<180)return null;
  const counts=earlierExpansionCounts(history,date,state.from).at(-1);
  return expansionOdds(counts,avrBand(state.beforeLate),
    history.conditioning[expansionStage(state.from,state.start-30)])[1]?.probability??null;
}
const make=(tag,cls,text='')=>{
  const n=document.createElement(tag);
  n.className=cls;n.textContent=text;return n;
};
const note=t=>make('p','compact-note',t);
const pct=x=>(x*100).toFixed(1)+'%';
const pp=x=>(100*x).toFixed(1)+' pp';
const odds=(k,n)=>n<30?(n?k+'/'+n:'—'):pct(k/n);
function draw(state,side,obs,rows,date,market,reference){
  const high=side==='H',word=high?'high':'low',dir=high?'above':'below';
  const fmt=p=>p.toFixed(market==='GC'?1:2);
  const edge=fmt(state.bounds[side]),target=fmt(targetLevel(state,side));
  const {opening,current,late}=summarize(rows,date,state.start,obs);
  const [n,a,b,c]=current;
  const part=make('div','memory-side');
  const prev=clock(state.from)+'–'+clock(state.start);
  const move=prev+' · '+word+' extended '+pp(state.moves[side])+' of AVR';
  const recent=state.late!==null&&state.late>=.25-1e-8;
  const when=clock(obs.time)+' NY';
  part.append(make('p','research-state',move));
  if(recent)part.append(note('Last 30 min · range added '+pp(state.late)+
    (Number.isFinite(reference)?' · '+clock(state.start-30)+' estimate for ≥25 pp was '+pct(reference):'')));
  const ended=obs.time===state.end;
  const status=obs.stage===2?'25% reached':obs.stage===1?'new '+word+' only':'prior '+word+' intact';
  const stamp=obs.time===state.start?'At window open':status;
  part.append(note((obs.due>obs.time?'Last verified ':'')+when+' · '+stamp+
    (ended?' · Window ended':' · '+n+' similar dates'+(n<30?' · small sample':'')+' · by '+clock(state.end))));
  const grid=make('div','research-metrics');
  function card(label,k,hit,isClose=false){
    const tile=make('div','research-stat');
    let value,small;
    if(hit){value='Reached';small=clock(hit)+' NY';}
    else if(ended){
      const last=obs.close;
      value=isClose?(!Number.isFinite(last)?'Unknown':(high?last>state.bounds.H:last<state.bounds.L)?'Yes':'No'):'Missed';
      small='Window ended';
    }else{
      value=odds(k,n);small=n>=30?k+'/'+n+' dates':n?'Count only':'No matches';
    }
    tile.append(make('span','',label),make('strong','',value),make('small','',small));
    grid.append(tile);
  }
  card('New '+word+' past '+edge,a,obs.first);
  card('Extra 25% AVR · '+target,b,obs.targetHit);
  card('Close '+dir+' '+edge,c,null,true);
  part.append(grid);
  const more=make('details','box-close-details');
  more.append(make('summary','','At open & sample details'));
  if(opening[0])more.append(note('At '+clock(state.start)+' · '+opening[1]+'/'+opening[0]+' new '+word+'s · '+
    opening[2]+'/'+opening[0]+' reached another 25% of AVR · '+opening[3]+'/'+opening[0]+' closed '+dir+' the prior '+word+'.'));
  if(recent&&late[0])more.append(note('Also added ≥25 pp in the last half hour · '+late[2]+'/'+late[0]+
    ' reached the extra 25% level'+(late[0]<30?' · small sample':'')+'.'));
  if(!ended&&n>=30&&obs.stage<2)more.append(note('25% extension · approximate 95% interval '+interval(b,n).map(pct).join('–')+'.'));
  more.append(note(market+' · '+date+' · '+prev+' NY. The running '+word+' moved from '+fmt(state.anchor[side])+' to '+edge+
    '. Each comparison day extended this side by ≥25 percentage points of AVR. Both sides can qualify.'));
  more.append(note('Historical frequencies · 2022–Oct 2026, earlier dates only. Matches use the same five-minute mark and levels reached so far. A wick must pass the prior extreme. The next level is another 25% of AVR beyond it, rounded outward to a tick. The close uses the original extreme.'));
  more.append(note('The sample ignores current distance, currency moves and news. Use it alongside the live odds. It does not change the box or code.'));
  part.append(more);return part;
}
export function mountMemory(root,market,read){
  let pending,priorStudy,revision=0,scope='',shown='',verified=0;
  function study(){
    pending??=fetch(new URL('./'+market+'.json?v=1',import.meta.url),{credentials:'omit',signal:AbortSignal.timeout(10000)})
      .then(r=>r.ok?r.json():null).then(d=>{
        if(d?.version!==1||d.market!==market||!d.windows)throw Error('Missing history');
        return d.windows;
      }).catch(e=>{pending=null;throw e;});
    return pending;
  }
  return async(context,close)=>{
    const id=++revision;
    if(!context.record){root.hidden=true;root.replaceChildren();scope=shown='';return;}
    const state=memoryState(context,market,close);
    const key=JSON.stringify([context.date,context.record.contract,context.record.snapshot.as_of,context.replay,state]);
    const title=()=>make('h3','','Session memory');
    if(scope!==key){
      verified=0;scope=key;shown='';root.hidden=false;
      root.replaceChildren(title(),note(!state?'Previous range unavailable for this checkpoint.':!state.sides.length?
        clock(state.from)+'–'+clock(state.start)+' NY · Neither side added 25 pp of AVR.':'Checking the previous move…'));
    }
    if(!state?.sides.length)return;
    try{
      const lateStudy=state.late>=.25-1e-8?
        (priorStudy??=loadExpansionStudy(market).catch(()=>{priorStudy=null;return null;})):null;
      const [data,history,...values]=await Promise.all([study(),lateStudy,...state.sides.map(side=>progress(context,market,close,state,side,read))]);
      if(id!==revision)return;
      if(values.some(v=>!v)){
        root.replaceChildren(title(),note('Waiting for verified five-minute levels.'));shown='';return;
      }
      if(values[0].time<verified){
        root.replaceChildren(title(),note('Waiting for current five-minute coverage.'));shown='';return;
      }
      const marker=JSON.stringify([values,!!history]);
      if(shown===marker)return;
      const open=[...root.querySelectorAll('details')].map(d=>d.open);
      const reference=lateReference(history,context.date,state);
      const parts=state.sides.map((side,i)=>draw(state,side,values[i],data[state.start][side],context.date,market,reference));
      parts.forEach((part,i)=>{part.querySelector('details').open=!!open[i];});
      root.replaceChildren(title(),...parts);
      verified=values[0].time;shown=marker;
    }catch{
      if(id===revision){root.replaceChildren(title(),note('Session memory temporarily unavailable.'));shown='';}
    }
  };
}
