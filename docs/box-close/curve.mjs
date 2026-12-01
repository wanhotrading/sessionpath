import {clock} from './model.mjs';
import {conditions,positions,outcomes,landmarkCurve,zones75} from './landmarks.mjs?v=ud75-1';

const svgNS='http://www.w3.org/2000/svg';
const make=(tag,cls='',text='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el;};
function shape(tag,attributes){
  const el=document.createElementNS(svgNS,tag);
  for(const [name,value] of Object.entries(attributes))el.setAttribute(name,String(value));
  return el;
}
function picker(label,options){
  const field=make('label','bc-field',label), select=make('select');
  for(const [key,title] of Object.entries(options))select.add(new Option(title,key));
  field.append(select);return {field,select};
}
const format=n=>n.toLocaleString('en-US');
const probability=(point,id)=>point.estimate75?.probabilities[id]??(point.n?point[id]/point.n:null);
const percent=value=>value===null?'—':(100*value).toFixed(1)+'%';

export function mountLandmarkGraph(){
  if(!document.getElementById('box-close-curve-styles')){
    const link=document.createElement('link');link.id='box-close-curve-styles';link.rel='stylesheet';link.href=new URL('./curve.css?v=ud75-1',import.meta.url).href;document.head.append(link);
  }
  const root=make('section','bc-chart');root.setAttribute('aria-label','Probabilities by observation time');
  const top=make('div','bc-toolbar'), title=make('h4','','Probabilities by time'), reset=make('button','quiet','Follow observation');
  reset.type='button';top.append(title,reset);
  const state=make('p','bc-state'), scope=make('p','compact-note bc-scope');
  const frame=make('div','bc-frame'), axis=make('div','bc-yaxis');axis.setAttribute('aria-hidden','true');
  for(const value of ['100%','50%','0%'])axis.append(make('span','',value));
  const svg=shape('svg',{viewBox:'0 0 600 130',preserveAspectRatio:'none',role:'slider',tabindex:0,'aria-label':'Observation time, five-minute NY closes','aria-orientation':'horizontal'});
  for(const y of [5,65,125])svg.append(shape('line',{x1:0,x2:600,y1:y,y2:y,class:'bc-grid'}));
  const paths=shape('g',{}),cursor=shape('g',{}),guide=shape('line',{y1:5,y2:125,class:'bc-guide'});
  cursor.append(guide);svg.append(paths,cursor);frame.append(axis,svg);
  const xaxis=make('div','bc-xaxis');xaxis.setAttribute('aria-hidden','true');
  const settings=make('details','box-close-details bc-settings'), summary=make('summary','','Explore conditions');
  const fields=make('div','bc-fields'),kindField=picker('First breach by observation',conditions),sideField=picker('Close at observation',positions);
  fields.append(kindField.field,sideField.field);settings.append(summary,fields);
  const sample=make('p','compact-note bc-sample');
  const metrics=make('div','research-metrics bc-metrics');
  const series=outcomes.map(([id,label])=>{
    const tile=make('article','research-stat'),name=make('span','bc-outcome',label),value=make('strong'),count=make('small');
    tile.dataset.outcome=id;tile.append(name,value,count);metrics.append(tile);
    const path=shape('path',{'data-outcome':id,class:'bc-line'}),dot=shape('circle',{'data-outcome':id,r:3.3,class:'bc-dot'});
    paths.append(path);cursor.append(dot);return {id,label,path,dot,value,count};
  });
  root.append(top,state,scope,frame,xaxis,metrics,sample,settings);
  let context,signature,points=[],custom=null,active=0,latest,drag=null;

  function selectPoint(index){
    if(!points.length)return;
    active=Math.max(0,Math.min(points.length-1,index));
    const point=points[active],x=600*active/(points.length-1),time=clock(point.t)+' NY';
    const mode=custom?'Historical scenario':context.replay||latest.t===context.start?'Window-open reference':'Verified observation';
    state.textContent=mode+' · '+time+(point.t===context.end?' · window end':'');
    const {kind,side,profile75}=custom??latest;
    scope.textContent=point.estimate75?(profile75.fresh?'First 75% touch at observation':'75% reached by observation')+' · '+zones75[profile75.zone]:
      kind==='untouched'?'Each time uses dates still untouched at that time.':conditions[kind]+' by each time · '+positions[side].toLowerCase()+' at observation.';
    reset.hidden=!custom;kindField.select.value=kind;sideField.select.value=side;sideField.field.hidden=kind==='untouched';
    const estimate=point.estimate75;
    sample.textContent=estimate?format(estimate.matched)+' exact matches · estimate weighted toward '+format(estimate.reference)+' earlier unbreached windows':
      point.n?format(point.n)+' earlier windows'+(point.n<30?' · small sample':''):'No earlier windows match at this time.';
    guide.setAttribute('x1',x);guide.setAttribute('x2',x);
    for(const line of series){
      const value=probability(point,line.id);
      line.value.textContent=percent(value);
      line.count.textContent=estimate?'Adjusted estimate':point.n?format(point[line.id])+'/'+format(point.n)+' windows':'No cases';
      line.dot.style.display=point.n && !(kind!=='untouched'&&line.id==='untouched')?'':'none';
      line.dot.setAttribute('cx',x);line.dot.setAttribute('cy',value===null?125:125-120*value);
    }
    svg.setAttribute('aria-valuenow',String(point.t));
    svg.setAttribute('aria-valuetext',time+(point.n?' · '+outcomes.slice(0,3).map(([id,label])=>label+' '+percent(probability(point,id))).join(', '):' · no matching cases'));
  }
  function draw(){
    const sel=custom??latest;
    const key=[sel.kind,sel.side,sel.profile75?.zone,sel.profile75?.fresh].join('/');
    if(signature!==key){
      signature=key;points=landmarkCurve(context.rows,context.start,context.end,sel.kind,sel.side,sel.profile75);
      for(const line of series){
        let d='',connected=false;
        for(let i=0;i<points.length;i++){
          const p=points[i];
          if(!p.n){connected=false;continue;}
          d+=(connected?'L':'M')+(600*i/(points.length-1)).toFixed(2)+' '+(125-120*probability(p,line.id)).toFixed(2);connected=true;
        }
        line.path.setAttribute('d',d);line.path.style.display=sel.kind!=='untouched'&&line.id==='untouched'?'none':'';
      }
    }
    selectPoint(Math.round((sel.t-context.start)/5));
  }
  function setTime(index){
    index=Math.max(0,Math.min(points.length-1,index));
    custom={...(custom??latest),t:points[index].t};selectPoint(index);
  }
  function pointer(event){
    const rect=svg.getBoundingClientRect();if(rect.width)setTime(Math.round((event.clientX-rect.left)/rect.width*(points.length-1)));
  }
  svg.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0||!points.length)return;
    drag=event.pointerId;svg.setPointerCapture(drag);svg.focus({preventScroll:true});pointer(event);
  });
  svg.addEventListener('pointermove',event=>{if(event.pointerId===drag)pointer(event);});
  svg.addEventListener('pointerup',event=>{if(event.pointerId===drag)pointer(event);});
  svg.addEventListener('lostpointercapture',()=>{drag=null;});
  svg.addEventListener('keydown',event=>{
    const next={ArrowLeft:active-1,ArrowDown:active-1,ArrowRight:active+1,ArrowUp:active+1,Home:0,End:points.length-1}[event.key];
    if(points.length&&next!==undefined){event.preventDefault();setTime(next);}
  });
  fields.addEventListener('change',()=>{
    const kind=kindField.select.value,side=kind==='untouched'?'any':sideField.select.value;
    custom={t:points[active].t,kind,side};draw();
  });
  reset.addEventListener('click',()=>{custom=null;draw();svg.focus({preventScroll:true});});
  return {root,update(next,observed){
    if(!context||context.key!==next.key||context.rows!==next.rows){
      custom=null;signature=null;settings.open=false;
      const mid=next.start+Math.round((next.end-next.start)/10)*5;
      xaxis.replaceChildren(...[next.start,mid,next.end].map(t=>make('span','',clock(t))));
      svg.setAttribute('aria-valuemin',String(next.start));svg.setAttribute('aria-valuemax',String(next.end));
    }
    context=next;latest=observed;draw();
  }};
}
