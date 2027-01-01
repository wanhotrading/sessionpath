// Flag artwork stays inside the projected border. Keep islands grouped with nearby
// mainland polygons while fitting remote territories independently.
import {geoPath} from 'd3-geo';
const alpha=.60;
const secondary={'Kosovo':'XK','Somaliland':'SO','N. Cyprus':'CY'};
function cluster(id,lng,lat){
 switch(id){
  case 'US':return lat>50?'alaska':lat<24&&lng<-130?'hawaii':'main';
  case 'FR':return lng<-58?'caribbean':lng<-40?'guiana':lng>30?'indian':'main';
  case 'ES':return lat<32?'canary':'main';
  case 'PT':return lng<-20?'azores':lng<-12?'madeira':'main';
  case 'AU':return lat<-48?'south':lng>155?'east':lat>-15&&lng<125?'islands':'main';
  case 'NZ':return lat>-25?'north':lng<0?'east':lat<-48?'south':'main';
  case 'NO':return lat>74?'north':lng<0?'west':'main';
  case 'GB':return lat>59?'north':'main';
  case 'RU':return lng>0&&lng<24?'baltic':lat>77?'arctic':'main';
  case 'ZA':return lat<-40?'islands':'main';
  case 'EC':return lng<-88?'galapagos':'main';
  case 'CL':return lng<-90?'west':'main';
  case 'IN':return lng>91&&lat<16?'east':'main';
  case 'JP':return lat<30?'south':lng>141&&lat<35?'east':'main';
  case 'CN':return lat<17?'south':'main';
  case 'CA':return lat>73?'north':'main';
  default:return 'main';
 }
}
function prepare(world,lookup){
 const parts=new Map();
 for(const f of world.features){
  const geo=f.geometry;
  if(!geo||!['MultiPolygon','Polygon'].includes(geo.type))continue;
  for(const rings of geo.type==='Polygon'?[geo.coordinates]:geo.coordinates){
   const [lon,lat]=rings[0][0];
   const id=lookup[f.id]||secondary[f.properties.name]||(f.properties.name==='Indian Ocean Ter.'?(lon>102?'CX':'CC'):null);
   if(!id||id==='AQ')continue;
   const key=id+'-'+cluster(id,lon,lat);
   if(!parts.has(key))parts.set(key,{id,shape:{type:'MultiPolygon',coordinates:[]}});
   parts.get(key).shape.coordinates.push(rings);
  }
 }
 return [...parts.values()];
}
function piece(id){
 return {id,path:new Path2D(),l:Infinity,t:Infinity,r:-Infinity,b:-Infinity};
}
export function makePlates(world,low,all,by,flag,refresh){
 const lookup=Object.fromEntries(all.filter(c=>c.code).map(c=>[c.code,c.id]));
 const detailed=prepare(world,lookup),quick=prepare(low,lookup);
 const bitmaps={};
 // Decode once, then reuse on every redraw. Redraw the whole layer together.
 const loaded=[...new Set(detailed.concat(quick).map(part=>part.id))].map(id=>{
  const img=bitmaps[id]=flag(id);return img.decode();
 });
 Promise.allSettled(loaded).then(refresh);
 let paths=[];
 function project(projection,flat,cx,w,h,moving){
  paths=[];
  let current,parts,id;
  function include(x,y){
   if(x<current.l)current.l=x;if(x>current.r)current.r=x;
   if(y<current.t)current.t=y;if(y>current.b)current.b=y;
  }
  const sink={
   moveTo(x,y){
    // On a flat map keep halves cut by the date line separate.
    const side=flat&&x<cx?0:1;
    current=parts[side]??=piece(id);
    current.path.moveTo(x,y);include(x,y);
   },
   lineTo(x,y){current.path.lineTo(x,y);include(x,y)},
   closePath(){current.path.closePath()}
  };
  const draw=geoPath(projection,sink);
  for(const part of moving?quick:detailed){
   id=part.id;parts=[];draw(part.shape);
   const [left,right]=parts;
   if(left&&right&&Math.max(left.r,right.r)-Math.min(left.l,right.l)<Math.PI*projection.scale()){
    left.path.addPath(right.path);
    left.l=Math.min(left.l,right.l);left.t=Math.min(left.t,right.t);
    left.r=Math.max(left.r,right.r);left.b=Math.max(left.b,right.b);
    parts.pop();
   }
   for(const s of parts){
    if(!s||s.r<0||s.b<0||s.l>w||s.t>h||s.r-s.l<.25||s.b-s.t<.25)continue;
    paths.push(s);
   }
  }
 }
 function artwork(ctx,s,opacity){
  const img=bitmaps[s.id];
  if(!img?.naturalWidth)return;
  const width=s.r-s.l,height=s.b-s.t;
  // Fill the outline, preserving enough height for horizontal stripes.
  const fw=Math.max(width,height*.87),fh=Math.max(height,width*.38);
  ctx.save();ctx.clip(s.path,'evenodd');ctx.globalAlpha=opacity;
  ctx.drawImage(img,s.l+(width-fw)/2-.25,s.t+(height-fh)/2-.25,fw+.5,fh+.5);
  ctx.restore();
 }
 function paint(ctx,zoom,opacity=alpha){
  ctx.save();
  for(const s of paths)artwork(ctx,s,opacity);
  ctx.lineWidth=zoom>2?.8:.56;ctx.strokeStyle='rgba(238,235,215,.55)';
  for(const s of paths)ctx.stroke(s.path);
  ctx.restore();
 }
 function solid(ctx,c,selected,urgent=false,featured=false){
  if(!c)return;
  for(const s of paths){
   if(s.id!==c.id)continue;
   ctx.save();
   if(selected){
    ctx.shadowColor='rgba(0,0,0,.87)';ctx.shadowBlur=9;ctx.shadowOffsetY=6;
    ctx.fillStyle='#231607';ctx.fill(s.path,'evenodd');ctx.shadowColor='transparent';
    ctx.fillStyle='#714217';
    const amount=Math.min(5,(s.b-s.t)*.13);
    for(let i=0;i<amount;i++){ctx.translate(0,-Math.min(1,amount-i));ctx.fill(s.path,'evenodd')}
   }
   artwork(ctx,s,1);
   if(featured&&!urgent){
    ctx.shadowColor='white';ctx.shadowBlur=10;ctx.lineJoin='round';
    ctx.strokeStyle='#ffffffb0';ctx.lineWidth=3.8;ctx.stroke(s.path);
    ctx.shadowBlur=3;ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke(s.path);
    ctx.restore();continue;
   }
   if(urgent){ctx.shadowColor='#ff1616';ctx.shadowBlur=12;ctx.strokeStyle='#ff1500';ctx.lineWidth=5;ctx.stroke(s.path)}
   ctx.lineWidth=urgent?2.7:selected?1.75:1.4;ctx.strokeStyle=urgent?'#ff413b':selected?'#ffce78':'#fff4ce';ctx.stroke(s.path);
   ctx.restore();
  }
 }
 function hit(ctx,x,y){
  for(const s of paths){
   if(x<s.l||x>s.r||y<s.t||y>s.b)continue;
   if(ctx.isPointInPath(s.path,x,y,'evenodd'))return by[s.id];
  }
 }
 // Build flight artwork without replacing the interactive hit-test geometry.
 function atlas(ctx,p,w,h){
  const saved=paths;
  try{project(p,true,w/2,w,h,true);paint(ctx,1)}
  finally{paths=saved}
 }
 return {project,paint,solid,hit,atlas,ready:Promise.allSettled(loaded)};
}