import {fitCoverage,headline,preview,visual,sourceLabel} from '../../docs/news-cards.mjs';
import {annotate} from './broadcast.js';
import {illumination,sunAt} from './solar.js';
import {geoPath,geoOrthographic,geoEquirectangular,geoDistance} from 'd3-geo';
import {feature} from 'topojson-client';
import atlas from 'world-atlas/countries-50m.json';
import rough from 'world-atlas/countries-110m.json';
import {makePlates} from './plates.js';
import flags from './flags.json';
import {all,by} from './geo.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b)),rad=Math.PI/180,wrap=x=>((x+540)%360+360)%360-180;
const $=s=>document.getElementById(s);
export function flag(id){
 const img=new Image();img.alt='';img.src=flags[id];img.className='flag';return img;
}
export function mount(onSelect,onOpen,onStop){
 const box=$('stage'),base=$('sphere'),top=$('topLayer'),bg=base.getContext('2d'),ctx=top.getContext('2d'),cards=$('cards'),tip=$('tip');
 const world=feature(atlas,atlas.objects.countries),low=feature(rough,rough.objects.countries);
 const plates=makePlates(world,low,all,by,flag,()=>schedule());
 const night=illumination(()=>{schedule();cacheFlight()});
 let flying=false,flightMap,cacheTask,flightPixels,featured=false;
 // Composite the stable layers once per solar update. While travelling only
 // the camera changes, so the entire map needs just one texture lookup.
 function cacheFlight(){
  if(!pixels||!night.pixels||cacheTask)return;
  cacheTask=true;
  plates.ready.then(()=>{
   const prepare=()=>{
    if(motion||flying){setTimeout(prepare,300);return}
    const surface=flightMap??document.createElement('canvas');
    const size=2048;
    surface.width=size;surface.height=size/2;
    const g=surface.getContext('2d',{willReadFrequently:true});
    g.drawImage(tex,0,0,size,size/2);
    g.fillStyle='#04153139';g.fillRect(0,0,size,size/2);
    plates.atlas(g,geoEquirectangular().scale(size/(2*Math.PI)).translate([size/2,size/4]),size,size/2);
    g.drawImage(night.canvas,0,0,size,size/2);
    flightPixels=new Uint32Array(g.getImageData(0,0,size,size/2).data.buffer);
    flightMap=surface;cacheTask=false;
   };
   if(window.requestIdleCallback)window.requestIdleCallback(prepare,{timeout:1200});else setTimeout(prepare,100);
  });
 }
 const shade=document.createElement('canvas'),sh=shade.getContext('2d');
 const cinema=()=>document.body.classList.contains('cinema')&&!document.body.classList.contains('reviewing')&&$('panel').hidden;
 let tilt=0;
 let urgent=false,flagsReady=false,announced=false;
 plates.ready.then(()=>{flagsReady=true;schedule()});
 const picker=document.createElement('canvas').getContext('2d');
 const tex=document.createElement('canvas'),texture=tex.getContext('2d',{willReadFrequently:true}),img=new Image();
 const tw=4096,th=2048;tex.width=tw;tex.height=th;
 let pixels,w,h,dpr=1,p,r,x,y,lon=wrap(sunAt(Date.now())[0]+62),lat=19,zoom=1,flat=false,country,hover,head,groups=[],pinPoints=[],pending=false,motion=false,timeout,frame,links=[],lift=false;
 img.onload=()=>{texture.drawImage(img,0,0,tw,th);pixels=new Uint32Array(texture.getImageData(0,0,tw,th).data.buffer);schedule();cacheFlight()};
 img.src=window.earthSrc||'earth.jpg';
 const center=()=>[lon,lat];
 const visible=pos=>flat||geoDistance(pos,center())<1.544;
 const project=pos=>{const [a,b]=p(pos);return [a,b]};
 function setup(){
  const panel=$('panel'),shift=!panel.hidden&&w>640?Math.min(175,w*.2):0;
  x=w/2+shift;y=h/2+5;
  r=(flat?Math.min(w/6.35,(h-40)/3.18):Math.min(w*.448,h*.43))*zoom;
  if(cinema()&&!flat)y=h*.44+r*Math.sin(tilt*rad);
  if(flat){
   lat=clamp(lat,-Math.max(0,90-(h-60)/2/r/rad),Math.max(0,90-(h-60)/2/r/rad));
   p=geoEquirectangular().rotate([-lon,0]).center([0,lat]);
  }else p=geoOrthographic().rotate([-lon,-lat]).clipAngle(90);
  base.setAttribute('aria-label', 'Earth centered at '+lat.toFixed(2)+', '+lon.toFixed(2)+' · Zoom '+zoom.toFixed(2));
  p.scale(r).translate([x,y]).precision(.35);
 }
 function trace(obj,fill,stroke,width=1){
  ctx.beginPath();geoPath(p,ctx)(obj);
  if(fill){ctx.fillStyle=fill;ctx.fill()}
  if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
 }
 function globe(){
  const fast=flying&&flightMap;
  const scale=fast?Math.min(.65,Math.sqrt(190000/(w*h))):motion?.59:Math.min(dpr,1.42),W=Math.round(w*scale),H=Math.round(h*scale);
  if(base.width!==W||base.height!==H){base.width=W;base.height=H}
  bg.setTransform(1,0,0,1,0,0);bg.clearRect(0,0,W,H);
  bg.scale(scale,scale);
  if(!flat){
   // A short blue scattering falloff outside the limb, attenuated on the night side.
   const g=bg.createRadialGradient(x,y,r*.998,x,y,r*1.115);
   for(const [n,c] of [[0,'#e3faff'],[.038,'#9bdeff'],[.095,'#4aa8ffbf'],[.21,'#2585fe72'],[.5,'#1460e527'],[1,'#0c4ade00']])g.addColorStop(n,c);
   bg.fillStyle=g;bg.fillRect(0,0,w,h);
   const [sunLon,sunLat]=sunAt(Date.now()),dl=(sunLon-lon)*rad;
   const dx=Math.sin(dl)*Math.cos(sunLat*rad);
   const dy=Math.cos(sunLat*rad)*Math.cos(dl)*Math.sin(lat*rad)-Math.sin(sunLat*rad)*Math.cos(lat*rad);
   const d=Math.max(.01,Math.hypot(dx,dy)),ax=r*dx/d,ay=r*dy/d;
   const mask=bg.createLinearGradient(x-ax,y-ay,x+ax,y+ay);
   mask.addColorStop(0,'#0004');mask.addColorStop(.43,'#0007');mask.addColorStop(.6,'#000e');mask.addColorStop(1,'#000');
   bg.globalCompositeOperation='destination-in';bg.fillStyle=mask;bg.fillRect(0,0,w,h);bg.globalCompositeOperation='source-over';
  }
  bg.save();bg.beginPath();geoPath(p,bg)({type:'Sphere'});bg.clip();bg.fillStyle='#123453';bg.fillRect(0,0,w,h);
  let shadow;
  if(flat&&pixels){
   const left=x-r*Math.PI,topY=y+r*(lat*rad-Math.PI/2),sw=r*2*Math.PI;
   for(let k=-1;k<=1;k++)bg.drawImage(fast||tex,left+(k-lon/360)*sw,topY,sw,sw/2);
  }else if(pixels){
   const R=r*scale,X=x*scale,Y=y*scale,s=Math.sin(lat*rad),c=Math.cos(lat*rad);
   const l=Math.max(0,Math.floor(X-R)),t=Math.max(0,Math.floor(Y-R)),width=Math.min(W,Math.ceil(X+R))-l,height=Math.min(H,Math.ceil(Y+R))-t;
   if(width>0&&height>0){
    // Reuse a viewport-sized buffer as the projected sphere grows and shrinks.
    if(fast&&(!globe.flight||globe.flight.width!==W||globe.flight.height!==H))globe.flight=bg.createImageData(W,H);
    const layer=fast?globe.flight:bg.createImageData(width,height),out=new Uint32Array(layer.data.buffer);
    if(fast)out.fill(0);
    const veil=!fast&&night.pixels?bg.createImageData(width,height):null,over=veil&&new Uint32Array(veil.data.buffer);
    for(let j=0;j<height;j++){
     const v=(Y-t-j-.5)/R,a=1-v*v;if(a<=0)continue;
     const half=Math.sqrt(a)*R;
     for(let i=Math.max(0,Math.ceil(X-half-l-.5)),right=Math.min(width,X+half-l-.5);i<right;i++){
      const u=(i+l+.5-X)/R,z=Math.sqrt(Math.max(0,a-u*u));
      const tx=(tw*(.5+lon/360+Math.atan2(u,z*c-v*s)/(2*Math.PI)))&(tw-1);
      const ty=Math.min(th-1,th*(.5-Math.asin(clamp(v*c+z*s,-1,1))/Math.PI)|0);
      out[j*layer.width+i]=fast?flightPixels[(ty>>1)*2048+(tx>>1)]:pixels[ty*tw+tx];
      if(over)over[j*width+i]=night.pixels[ty*tw+tx];
     }
    }
    if(!globe.buf)globe.buf=document.createElement('canvas');
    const b=globe.buf;if(b.width!==layer.width||b.height!==layer.height){b.width=layer.width;b.height=layer.height}b.getContext('2d').putImageData(layer,0,0);
    if(veil){
     if(shade.width!==width||shade.height!==height){shade.width=width;shade.height=height}
     sh.putImageData(veil,0,0);shadow=[shade,l/scale,t/scale,width/scale,height/scale];
    }
    bg.drawImage(b,0,0,width,height,l/scale,t/scale,width/scale,height/scale);
   }
  }
  bg.fillStyle=flat?'#03122d55':'#04153139';bg.fillRect(0,0,w,h);
  if(!fast){
   plates.project(p,flat,x,w,h,motion);
   plates.paint(bg,zoom,cinema() ? .075 : .6);
  }
  if(shadow)bg.drawImage(...shadow);
  if(!fast&&flat&&night.pixels){
   const left=x-r*Math.PI,top=y+r*(lat*rad-Math.PI/2),sw=r*2*Math.PI;
   for(let k=-1;k<=1;k++)bg.drawImage(night.canvas,left+(k-lon/360)*sw,top,sw,sw/2);
  }
  if(!flat){
   const air=bg.createRadialGradient(x,y,r*.78,x,y,r);
   for(const [n,c] of [[0,'#185cc200'],[.7,'#2371df0d'],[.92,'#248aff32'],[.98,'#53baff85'],[1,'#c6eeffdc']])air.addColorStop(n,c);
   bg.fillStyle=air;bg.fillRect(0,0,w,h);
  }
  bg.restore();
 }
 function outline(){
  if(hover&&(!lift||hover!==country))plates.solid(ctx,hover,false);
  if(!country||!lift)return;
  if(country.channel&&!cinema()&&visible(country.pos)){const [a,b]=project(country.pos);ctx.save();ctx.strokeStyle=urgent?'#ff4838':'white';ctx.lineWidth=3;ctx.beginPath();ctx.arc(a,b,12,0,7);ctx.stroke();ctx.restore()}
  ctx.save();
  for(const id of links){
   const b=by[id];if(!b)continue;
   ctx.setLineDash([4,5]);trace({type:'LineString',coordinates:[country.pos,b.pos]},null,id==='US'?'#ffd171':'#ff9017',1.6);ctx.setLineDash([]);
   if(visible(b.pos)){
    const [ax,ay]=p(b.pos);ctx.fillStyle='#ffdc7a';ctx.beginPath();ctx.arc(ax,ay,4,0,7);ctx.fill();label(b.n,ax,ay-13);
   }
  }
  plates.solid(ctx,country,true,urgent,featured);ctx.restore();
  if(visible(country.pos)&&!cinema()){
   const pt=p(country.pos);
   label(country.n.toUpperCase(),pt[0],pt[1]-14);
  }
 }
 function label(text,x,y){
  ctx.save();ctx.fillStyle='white';ctx.strokeStyle='#03111ab3';ctx.lineWidth=3;ctx.font='bold 11px Segoe UI, sans-serif';ctx.textAlign='center';
  ctx.strokeText(text,x,y);ctx.fillText(text,x,y);ctx.restore();
 }
 let showCards=true;
 $('showCards').onclick=()=>{
  showCards=!showCards;
  $('showCards').textContent=showCards?'Hide cards':'Show cards';
  $('showCards').setAttribute('aria-expanded',String(showCards));
  overlay();
 };
 function overlay(){
  ctx.clearRect(0,0,w,h);pinPoints=[];
  if(!cinema()||flying||!country||!head||!lift)$('sceneMap').hidden=true;
  if(flying&&flightMap){
   if(cards.childElementCount){cards.replaceChildren();cards.dataset.key=''}
   return;
  }
  outline();
  if(cinema()&&!flying&&lift&&country&&head)annotate(head,country,project,visible,w,h);
  if(document.body.classList.contains('cinema')||document.body.classList.contains('reviewing'))return;
  const used=[],chosen=[];
  const controls=$('motion');
  const minY=Math.max(matchMedia('(max-width:830px)').matches?48:65,controls.offsetTop+controls.offsetHeight+8);
  for(const [c,rows] of groups){
   if(!visible(c.pos))continue;
   const [a,b]=project(c.pos);if(a<5||b<4||a>w-5||b>h-6)continue;
   const focus=rows.find(i=>i.id===head?.id),i=focus||rows[0];
   if(pinPoints.some(q=>Math.hypot(q.a-a,q.b-b)<12)&&!focus)continue;
   pinPoints.push({a,b,c,i});
   const color=focus?'#ffda67':rows.some(v=>v.urgent||v.pick?.level==='High')?'#ff5349':'#ff9d24';
   for(const [radius,alpha] of [[13,.18],[8,.36],[4.3,1]]){
    ctx.globalAlpha=alpha;ctx.beginPath();ctx.arc(a,b,radius,0,7);ctx.fillStyle=color;ctx.fill();
   }
   ctx.strokeStyle='#fff';ctx.lineWidth=1.2;ctx.stroke();
   if(!showCards||motion||!$('panel').hidden||chosen.length>=(w<550?1:w<800?2:3))continue;
   if(head&&!focus&&chosen.length===0&&head.ids.some(k=>by[k]&&visible(by[k].pos)))continue;
   if(chosen.some(q=>q.i.id===i.id||(a>=q.left-12&&a<=q.left+q.cw+12&&b>=q.topY-12&&b<=q.topY+q.ch+12)))continue;
   // Keep the center clear. Favor the closest edge with no other card or control.
   const narrow=w<615||h<415;
   const cw=Math.round(narrow?Math.min(w*.62,254):clamp(w*.30,245,310)),ch=narrow?194:224;
   const gap=w<550?7:12;
   let best;
   for(const side of [-1,1]){
    const left=side<0?gap:w-cw-gap;
    const floor=h-ch-(side<0?54:matchMedia('(max-width:830px)').matches?122:188);
    const nearest=side<0?left+cw:left;
    for(const topY of [minY,floor,clamp(b-ch/2,minY,floor),minY+ch+12,floor-ch-12]){
     if(topY<minY||topY>floor||used.some(([l,t])=>Math.abs(l-left)<cw+6&&Math.abs(t-topY)<ch+8))continue;
     if(chosen.some(q=>q.a>=left-12&&q.a<=left+cw+12&&q.b>=topY-12&&q.b<=topY+ch+12))continue;
     const dx=Math.max(left-a,a-left-cw,0),dy=Math.max(topY-b,b-topY-ch,0);
     if(Math.hypot(dx,dy)<19)continue;
     const centerDist=Math.hypot(Math.max(0,Math.abs(left+cw/2-x)-cw/2),Math.max(0,Math.abs(topY+ch/2-y)-ch/2));
     const overlap=flat?0:clamp(r-centerDist,0,cw);
     const score=Math.hypot(a-nearest,b-topY-ch/2)+overlap*1.9;
     if(!best||score<best.score)best={c,i,left,topY,cw,color,a,b,ch,score};
    }
   }
   if(best){used.push([best.left,best.topY]);chosen.push(best)}
  }
  if(!head&&!country&&!motion){
   ctx.save();ctx.globalCompositeOperation='destination-over';
   for(const q of chosen)plates.solid(ctx,q.c,false,false,true);
   ctx.restore();
  }
  const key=chosen.map(o=>[o.c.id,o.i.id,o.left,o.topY,o.cw,o.color,o.i.title,o.i.detail,o.i.image?.src,o.i.age,o.i.coverageInfo,o.i.related?.[0]?.id].join('|')).join();
  if(cards.dataset.key!==key){
   cards.dataset.key=key;
   cards.replaceChildren(...chosen.map(({c,i,left,topY,cw,color,ch})=>{
    const card=document.createElement('button');card.className='mapCard';card.style.cssText='left:'+left+'px;top:'+topY+'px;width:'+cw+'px;--accent:'+color;
    const title=document.createElement('strong'),text=document.createElement('span');
    title.append(flag(c.id),c.n);const time=document.createElement('time');time.textContent=i.age;title.append(time);
    const name=sourceLabel(i,window.expandedNames);
    const full=window.newsText(headline(i));
    card.setAttribute('aria-label',c.n+' · '+full);
    card.title=full;
    card.classList.toggle('is-narrow',ch<200);
    const group=document.createElement('span');group.className='mapLead';
    text.className='mapHeadline';text.textContent=full;
    group.append(text,visual(i,'map',name));
    card.append(title,group);
    {
     const extra=preview(i);
     if(extra)card.append(extra);
     else{
      const credit=document.createElement('span');credit.className='mapByline';
      credit.textContent=name+'  ·  Open report ↗';card.append(credit);
     }
    }
    card.onclick=()=>onOpen(i,c);return card;
   }));
   fitCoverage(cards,[...cards.children].map((box,n)=>({box,item:chosen[n].i,heading:box.querySelector('.mapHeadline'),copy:box.querySelector('.newsDeck,.newsStats')})),'globe');
  }
  for(const [index,q] of chosen.entries()){
   const drawn=cards.children[index]?.offsetHeight||q.ch;
   const ex=clamp(q.a,q.left,q.left+q.cw),ey=clamp(q.b,q.topY+6,q.topY+drawn-6);
   ctx.beginPath();ctx.moveTo(q.a,q.b);ctx.lineTo(ex,ey);
   ctx.strokeStyle='#08080880';ctx.lineWidth=2.4;ctx.stroke();
   ctx.strokeStyle=q.color;ctx.lineWidth=1.1;ctx.stroke();
  }
 }

 function schedule(fast=false){
  if(fast){hover=null;tip.hidden=true;motion=true;clearTimeout(timeout);timeout=setTimeout(()=>{motion=false;schedule()},140)}
  if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;setup();globe();overlay();
   if(!announced&&w&&h&&pixels&&night.pixels&&flagsReady&&!motion&&!flying){
    announced=true;window.dispatchEvent(new Event('world-painted'));
   }});
 }
 function resize(){
  w=box.clientWidth;h=box.clientHeight;dpr=Math.min(devicePixelRatio||1,2);
  top.width=w*dpr;top.height=h*dpr;ctx.scale(dpr,dpr);schedule();
 }
 new ResizeObserver(resize).observe(box);resize();
 function fly(c,level){
  cancelAnimationFrame(frame);const a=lon,b=lat,dl=wrap(c.pos[0]-a),z=zoom,start=performance.now();
  const movie=cinema()&&head&&country&&!flat,fromTilt=tilt,toTilt=movie?Math.min(level>=4?55:level>=2?43:25,84+c.pos[1]):0;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A pending refresh (panel closing or map mode changing) must not render
  // the detailed world directly before the first animated frame.
  flying=!reduced;
  function move(t){
   const f=reduced?1:clamp((t-start)/(movie?1450:620),0,1),v=f*f*(3-2*f);
   tilt=fromTilt+(toTilt-fromTilt)*v;
   lon=wrap(a+dl*v);lat=b+(c.pos[1]-toTilt-b)*v;
   zoom=z+(level-z)*v-(movie?Math.sin(Math.PI*v)*Math.max(0,Math.min(z,level)-1)*.76:0);
   flying=f<1;
   if(!flying){clearTimeout(timeout);motion=false}
   schedule(flying);
   if(f<1)frame=requestAnimationFrame(move);
  }frame=requestAnimationFrame(move);
 }
 const pointers=new Map();let last,dragged=false,pinch=0;
 const point=e=>{const r=top.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
 function hit(a,b){
  if(flying)return null;
  const place=plates.hit(picker,a,b);
  return place||pinPoints.find(q=>Math.hypot(q.a-a,q.b-b)<8)?.c;
 }
 top.onpointerdown=e=>{
  if(flying){flying=false;schedule()}
  onStop();cancelAnimationFrame(pointerFrame);cancelAnimationFrame(frame);tip.hidden=true;hover=null;top.setPointerCapture(e.pointerId);
  last=point(e);pointers.set(e.pointerId,last);dragged=pointers.size>1;pinch=0;
 };
 let pointerFrame;
 top.onpointermove=e=>{
  const [a,b]=point(e);
  if(!pointers.has(e.pointerId)){
   if(e.pointerType==='touch'||motion)return;
   cancelAnimationFrame(pointerFrame);
   pointerFrame=requestAnimationFrame(()=>{
    if(pointers.size||flying)return;
    const c=hit(a,b);tip.hidden=!c;
    if(c){
     tip.textContent=c.n+' · '+(groups.find(g=>g[0]===c)?.[1].length||0)+' stories';
     tip.style.left=clamp(a+11,4,w-186)+'px';tip.style.top=clamp(b+15,5,h-50)+'px';
    }
    top.style.cursor=c?'pointer':'grab';if(c!==hover){hover=c;overlay()}
   });return;
  }
  pointers.set(e.pointerId,[a,b]);
  if(pointers.size===2){
   const [u,v]=pointers.values(),d=Math.hypot(u[0]-v[0],u[1]-v[1]);if(pinch)zoom=clamp(zoom*d/pinch,.7,28);pinch=d;last=[a,b];schedule(true);return;
  }
  const dx=a-last[0],dy=b-last[1];if(!dragged&&Math.hypot(dx,dy)<4)return;
  dragged=true;last=[a,b];lon=wrap(lon-dx/r/rad/(flat?1:Math.max(.38,Math.cos(lat*rad))));lat=clamp(lat+dy/r/rad,-89,89);schedule(true);
 };
 top.onpointerleave=()=>{cancelAnimationFrame(pointerFrame);tip.hidden=true;hover=null;if(p)overlay()};
 top.onpointerup=e=>{pointers.delete(e.pointerId);last=[...pointers.values()][0];if(!dragged){const c=hit(...point(e));if(c)onSelect(c)}};
 top.onpointercancel=()=>pointers.clear();
 const change=k=>{flying=false;onStop();cancelAnimationFrame(frame);zoom=clamp(zoom*k,.7,28);schedule(true)};
 top.onwheel=e=>{
  e.preventDefault();const [a,b]=point(e),before=p.invert([a,b]);
  change(Math.exp(clamp(-e.deltaY*.0016,-.43,.43)));setup();
  const after=p.invert([a,b]);
  if(before&&after&&(flat||Math.hypot(a-x,b-y)<r*.92)){
   lon=wrap(lon+wrap(before[0]-after[0]));lat=clamp(lat+before[1]-after[1],-89,89);
  }
 };
 $('plus').onclick=()=>change(1.42);$('minus').onclick=()=>change(1/1.42);
 function reset(){tilt=0;onStop();fly({pos:flat?[0,0]:[wrap(sunAt(Date.now())[0]+62),19]},1)}
 return {reset,mode(v){flat=v;reset()},set(rows,active){
  head=active;const m=new Map();
  for(const i of rows)for(const id of i.ids){if(!m.has(id))m.set(id,[]);m.get(id).push(i)}
  groups=[...m].map(([id,rows])=>[by[id],rows]).sort(([a],[b])=>Number(active?.ids.includes(b.id)||false)-Number(active?.ids.includes(a.id)||false));
  cards.dataset.key='!';if(p&&!flying)overlay();
 },focus(c,level=1.6,connections=[],selected=true){
  featured=!!c&&!!head;
  lift=selected||featured;
  country=c;hover=null;links=connections;tip.hidden=true;
  if(c){if(!cinema())tilt=0;fly(c,flat?Math.max(level*2.1,1):level)}
  else{cancelAnimationFrame(frame);flying=false;schedule()}
 },breaking(value,c){urgent=value;featured=false;country=c;hover=null;lift=!!c;links=[];schedule()},refresh:schedule};
}