import {clock} from './model.mjs';

const ns = 'http://www.w3.org/2000/svg';
function attributes(element,values) {
  for(const [name,value] of Object.entries(values))element.setAttribute(name,value);
}
function mark(parent, tag, attrs, text) {
  const el = document.createElementNS(ns, tag);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

export function mountPricePlot(svg, format, tick, choose) {
  let frame, selection, scale, pointer;
  const listeners = new AbortController();
  const clamp = (v,lo,hi) => Math.min(hi,Math.max(lo,v));
  const plot = mark(svg,'g',{});
  const candles = mark(svg,'g',{'pointer-events':'none'});
  const candleNodes = new Map();
  const cursor = mark(svg,'g',{class:'price-crosshair','pointer-events':'none'});
  const vertical = mark(cursor,'line',{}), horizontal = mark(cursor,'line',{});
  const dot = mark(cursor,'circle',{r:3.5});

  function position(value) {
    selection = value;
    if (!scale || !value) return;
    const {x,y,left,right,top,bottom} = scale;
    const px = x(value.time), py = y(value.price);
    cursor.setAttribute('visibility',py >= top && py <= bottom ? 'visible' : 'hidden');
    for (const [el, attrs] of [[vertical,{x1:px,x2:px,y1:top,y2:bottom}],[horizontal,{x1:left,x2:right,y1:py,y2:py}],[dot,{cx:px,cy:py}]]) {
      for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
    }
  }

  function draw() {
    const width = Math.floor(svg.clientWidth);
    if (!frame || width < 100) return;
    const {points,bars=[],upper,lower,open,start,end} = frame;
    const labelWidth=Math.max(...[upper,open,lower].map(p=>format(p).length))*7+35;
    const height = Math.max(140,Math.floor(svg.clientHeight)), left=6, right=width-labelWidth, top=17, bottom=height-26;
    const values = points.map(p=>p[1]).concat([upper,lower]);
    for (const bar of bars) values.push(bar.high,bar.low);
    if(Number.isFinite(frame.extra))values.push(frame.extra);
    const pad = Math.max((Math.max(...values)-Math.min(...values))*.22, tick*4);
    const low = Math.min(...values)-pad, high = Math.max(...values)+pad;
    const x = t => left+(t-start)/(end-start)*(right-left);
    const y = p => bottom-(p-low)/(high-low)*(bottom-top);
    scale = {x,y,low,high,top,bottom,left,right,start,end,height,width};
    svg.setAttribute('viewBox',[0,0,width,height].join(' '));
    plot.replaceChildren();
    for (const [hi,lo,css] of [[upper,open,'up'],[open,lower,'down']]) {
      mark(plot,'rect',{x:left,y:y(hi),width:right-left,height:Math.max(0,y(lo)-y(hi)),class:'price-band '+css});
    }
    const last = points.at(-1)[0];
    if (last < end) {
      mark(plot,'rect',{x:x(last),y:top,width:right-x(last),height:bottom-top,class:'price-future'});
      mark(plot,'line',{x1:x(last),x2:x(last),y1:top,y2:bottom,class:'price-asof'});
    }
    const edges=[[upper,'U','up'],[open,'Open','open'],[lower,'D','down']];
    const labelY=edges.map(([p])=>y(p));
    for(let i=1;i<labelY.length;i++)labelY[i]=Math.max(labelY[i],labelY[i-1]+14);
    labelY[2]=Math.min(labelY[2],bottom);
    for(let i=1;i>=0;i--)labelY[i]=Math.min(labelY[i],labelY[i+1]-14);
    for (const [i,[p,label,css]] of edges.entries()) {
      mark(plot,'line',{x1:left,x2:right,y1:y(p),y2:y(p),class:'price-edge '+css,'data-edge':css,'data-level':p});
      if(Math.abs(labelY[i]-y(p))>1)mark(plot,'line',{x1:right,x2:right+5,y1:y(p),y2:labelY[i],class:'price-edge '+css});
      mark(plot,'text',{x:right+6,y:labelY[i]+4,class:'price-axis '+css},label+' '+format(p));
    }
    const barByTime=new Map(bars.map(bar=>[bar.time,bar]));
    for(const [minute,entry] of candleNodes) {
      if(!barByTime.has(minute)) {entry.group.remove();candleNodes.delete(minute);}
    }
    const half=Math.min(13,Math.max(.65,(x(start+5)-x(start))*.32));
    for(const bar of bars) {
      let entry=candleNodes.get(bar.time);
      if(!entry) {
        const group=mark(candles,'g',{'data-minute':bar.time});
        entry={group,wick:mark(group,'line',{}),body:mark(group,'rect',{}),closeTick:mark(group,'line',{})};
        candleNodes.set(bar.time,entry);
      }
      const px=x(bar.time),yh=y(bar.high),yl=y(bar.low),yc=y(bar.close);
      const full=Number.isFinite(bar.open),yo=full?y(bar.open):yc;
      const kind=full?(bar.close>bar.open?'up':bar.close<bar.open?'down':'flat'):'hlc';
      const geometry=[kind,px,half,yh,yl,yc,yo].join('|');
      if(entry.geometry===geometry)continue;
      entry.geometry=geometry;
      entry.group.setAttribute('class','price-candle '+kind);
      attributes(entry.wick,{x1:px,x2:px,y1:yh,y2:yl});
      attributes(entry.body,{x:px-half,y:Math.min(yo,yc),width:2*half,height:Math.max(1,Math.abs(yo-yc)),visibility:full?'visible':'hidden'});
      attributes(entry.closeTick,{x1:px,x2:px+half,y1:yc,y2:yc,visibility:full?'hidden':'visible'});
    }
    let line='';
    for (let i=0;i<points.length;i++) {
      const [t,p]=points[i];
      if(barByTime.has(t))continue;
      const connected=i>0 && t-points[i-1][0]===5 && !barByTime.has(points[i-1][0]);
      line+=(connected?'L':'M')+x(t)+' '+y(p)+' ';
      if (!connected || i===points.length-1 || points[i+1][0]-t!==5 || barByTime.has(points[i+1][0])) {
        mark(plot,'circle',{cx:x(t),cy:y(p),r:i===0?3:2.6,class:'price-point','data-minute':t});
      }
    }
    mark(plot,'path',{d:line,fill:'none',class:'price-trace'});
    const count=width<440?3:width<850?5:9;
    const times=new Set([start,...Array.from({length:count-2},(_,i)=>Math.round((start+(end-start)*(i+1)/(count-1))/15)*15),end]);
    for (const t of times) {
      mark(plot,'text',{x:x(t),y:height-5,'text-anchor':t===start?'start':t===end?'end':'middle',class:'price-axis'},clock(t));
    }
    position(selection);
  }
  function inspect(e) {
    if (!scale) return;
    const rect=svg.getBoundingClientRect();
    const {width,height,left,right,top,bottom,high,low,start,end}=scale;
    const px=(e.clientX-rect.left)*width/rect.width, py=(e.clientY-rect.top)*height/rect.height;
    if(px<left || px>right || py<top || py>bottom)return;
    const time=clamp(Math.round((start+(px-left)/(right-left)*(end-start))/5)*5,start,end);
    const price=Number((Math.round((high-(py-top)/(bottom-top)*(high-low))/tick)*tick).toFixed(4));
    choose(time,price);
  }
  svg.addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse')svg.setPointerCapture(e.pointerId);inspect(e);},{signal:listeners.signal});
  svg.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse' && !svg.hasPointerCapture(e.pointerId))return;
    pointer=e;
    if(!svg.hasAttribute('data-moving')){
      svg.setAttribute('data-moving','');
      requestAnimationFrame(()=>{svg.removeAttribute('data-moving');if(!listeners.signal.aborted)inspect(pointer);});
    }
  },{signal:listeners.signal});
  const observer=new ResizeObserver(draw);
  observer.observe(svg);
  return {draw(data){frame=data;draw();}, position,
    destroy(){listeners.abort();observer.disconnect();plot.remove();candles.remove();cursor.remove();}};
}
