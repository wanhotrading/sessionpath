import {boxEndOutlook,clock,clockMarks,earlierRows,firstKind,fixedClockReference,knownFinish,observationSide,studyMethod} from './model.mjs';
import {mountLandmarkGraph} from './curve.mjs';
import {verifiedLandmark} from './landmarks.mjs';

const node=(tag,cls,text)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(text)el.textContent=text;
  return el;
};
const percent=r=>(100*r.k/r.n).toFixed(1)+'%';
const sample=r=>r.k.toLocaleString('en-US')+'/'+r.n.toLocaleString('en-US');
const sampleText=r=>r.n ? percent(r)+' · '+sample(r)+(r.n<30?' · small sample':'') : 'No earlier cases';
const finishLabels={I:'Inside the box',U:'Above the upper edge',D:'Below the lower edge'};
const messages={
  gap:'First breach unverified · gap in candle history.',
  ambiguous:'The first candle crossed both edges. Its direction is unknown.',
  unavailable:'First breach unverified · candle history unavailable.',
  checking:'Checking the first completed breach.',
  waiting:'Before the first completed candle.',
};
async function loadStudy(market) {
  const response=await fetch(new URL('./'+market+'.json?v=landmarks-1',import.meta.url),{credentials:'omit',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('Study unavailable');
  return response.json();
}
function detailLine(label,metrics){
  const part=node('div','box-close-reference');
  part.append(node('strong','',label));
  for(const r of metrics)part.append(node('p','compact-note',r.label+' · '+sampleText(r)));
  return part;
}

export function mountBoxClose(detail,market,load=loadStudy) {
  let scope='',view='',revision=0,loading,retryAt=0,selected='',rows,lastVerifiedSignal=null;
  const graph=mountLandmarkGraph();
  const status=text=>detail.replaceChildren(node('p','followup-status',text));
  function identity(ctx){
    if(!ctx.record || !Number.isFinite(ctx.bounds?.upper) || !Number.isFinite(ctx.bounds?.lower) || ctx.bounds.upper<=ctx.bounds.lower)return '';
    return [ctx.date,ctx.record.contract,ctx.window.minute,ctx.bounds.upper,ctx.bounds.lower,ctx.bounds.nyResearchMethod].join('|');
  }
  function begin(ctx){
    const next=identity(ctx);
    if(next===scope && (next || detail.childElementCount))return;
    scope=next;view='';lastVerifiedSignal=null;revision++;
    if(!next){status('Waiting for a verified SessionPath box.');return;}
    status('Loading box-close history…');
    void update(ctx,{status:'checking'});
  }
  async function update(ctx,signal){
    if(!scope || identity(ctx)!==scope)return;
    const {bounds,date,window}=ctx;
    const start=window.minute,end=window.endMinute,asOf=ctx.replay?start:ctx.asOfMinute;
    const recorded=ctx.replay && signal?.minute<=Math.min(ctx.asOfMinute,end)?signal:null;
    const recordedKind=firstKind(recorded,bounds);
    const recordedEnd=ctx.replay && ctx.asOfMinute>=end?knownFinish({exact:ctx.clockClose?.(end),signal:recorded,kind:recordedKind,end,bounds}):null;
    if(signal?.minute>Math.min(end,asOf))signal={status:'unavailable'};
    if(asOf<=start)signal={status:'waiting'};
    let savedReading=false;
    if(!ctx.replay && asOf>start){
      if(['breach','unbreached','ambiguous'].includes(signal?.status))lastVerifiedSignal=signal;
      else if(lastVerifiedSignal?.minute<=asOf){signal=lastVerifiedSignal;savedReading=true;}
    }
    const method=studyMethod(start,bounds.nyResearchMethod);
    const ended=asOf>=end;
    const kind=firstKind(signal,bounds);
    const observed=verifiedLandmark(ctx,signal,kind);
    const fixed=clockMarks(start).filter(t=>t<=asOf);
    const snapshots=fixed.map(t=>observationSide(t,ctx.clockClose?.(t),signal,bounds));
    const actual=ended?knownFinish({exact:ctx.clockClose?.(end),signal,kind,end,bounds}):null;
    const key=JSON.stringify([scope,signal?.status,signal?.minute,kind,observed,savedReading,ended,actual,fixed,snapshots,Boolean(ctx.replay),recorded?.status,recorded?.minute,recordedKind,recordedEnd]);
    if(key===view)return;
    const endedText=actual?clock(end)+' NY close · '+finishLabels[actual]:clock(end)+' NY window ended · final close unverified.';
    if(method && Date.now()<retryAt){status((ended?endedText+' ':'')+'Box-close history is temporarily unavailable.');return;}
    view=key; const rev=++revision;
    if(!method){
      status((ended?endedText+' ':'')+'No box-close study for this custom New York box.');
      return;
    }
    try {
      loading??=load(market).catch(error=>{loading=null;retryAt=Date.now()+15_000;throw error;});
      const study=await loading;
      if(rev!==revision)return;
      if(selected!==date+'/'+method){
        rows=earlierRows(study,market,method,date);
        selected=date+'/'+method;
      }
      if(!rows.length){status((ended?endedText+' ':'')+'No earlier studied boxes for this market, window and date.');return;}
      const outlook=boxEndOutlook(rows,{start,end,signal,kind});
      const title=ended?endedText:kind?(kind[0]==='U'?'Upper':'Lower')+' first breach · '+(kind[1]==='C'?'closed outside':'wick outside, closed inside')+' at '+clock(signal.minute):
        observed.t>start?'No wick breach through '+clock(observed.t)+' NY':'Window-open odds';
      const state=signal?.status==='unbreached'?'No wick breach through '+clock(signal.minute)+' NY.':messages[signal?.status];
      const open=detail.querySelector('.box-close-timing')?.open===true;
      const reviewOpen=detail.querySelector('.box-close-review')?.open===true;
      const context=[market,date,'Box ends '+clock(end)+' NY',start===510?bounds.nyResearchMethod:''].filter(Boolean).join(' · ');
      for(const child of [...detail.children])if(child!==graph.root)child.remove();
      if(graph.root.parentNode!==detail)detail.append(graph.root);
      graph.root.before(node('p','research-state',title),node('p','compact-note',context));
      if(!ended && !kind && state && signal?.status!=='unbreached')graph.root.before(node('p','compact-note',state));
      if(savedReading&&!ended)graph.root.before(node('p','compact-note','Using the last verified breach observation.'));
      graph.update({rows,start,end,key:scope+'|'+Boolean(ctx.replay),replay:ctx.replay},observed);
      if(ctx.replay && (recorded || recordedEnd)){
        const review=node('details','box-close-details box-close-review');review.open=reviewOpen;
        review.append(node('summary','','Review the recorded window'));
        if(recordedKind && recorded.minute<end){
          const label=(recordedKind[0]==='U'?'Upper':'Lower')+' first breach at '+clock(recorded.minute)+' NY · '+(recordedKind[1]==='C'?'closed outside':'wick outside, closed inside');
          review.append(detailLine(label,boxEndOutlook(rows,{start,end,signal:recorded,kind:recordedKind}).metrics));
        }
        if(recorded?.status==='unbreached')review.append(node('p','compact-note','No wick breach through '+clock(recorded.minute)+' NY.'));
        if(recorded?.status==='ambiguous')review.append(node('p','compact-note',messages.ambiguous));
        if(ctx.asOfMinute>=end)review.append(node('p','compact-note',clock(end)+' NY close · '+(finishLabels[recordedEnd]||'unverified')));
        detail.append(review);
      }
      if(!outlook.timing && !fixed.length)return;
      const more=node('details','box-close-details box-close-timing');more.open=open;
      more.append(node('summary','','Timing detail'));
      if(outlook.timing){
        more.append(detailLine('At the first breach · all breach times',outlook.metrics));
        const entry=clock(outlook.bucket)+'–'+clock(outlook.bucket+30)+' NY · first breach candle opened';
        more.append(detailLine(entry,outlook.timing));
        if(kind[1]==='C')more.append(node('p','compact-note','Movement starts at the next candle’s open and ends at the box close, before costs.'));
      }
      fixed.forEach((t,i)=>{
        if(!snapshots[i])more.append(node('p','compact-note',clock(t)+' NY close unverified · both historical cases shown.'));
        for(const ref of fixedClockReference(rows,{t,start,side:snapshots[i],signal})){
          more.append(detailLine(clock(t)+' NY · '+ref.label,ref.metrics));
        }
      });
      detail.append(more);
    }catch{
      if(rev!==revision)return;
      view='';
      status((ended?endedText+' ':'')+'Box-close history is temporarily unavailable.');
    }
  }
  return {begin,update};
}
