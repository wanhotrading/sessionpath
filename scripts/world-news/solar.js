// Solar declination and equation of time, NOAA Global Monitoring Division.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
const rad=Math.PI/180, {sin,cos,PI}=Math;
export function sunAt(ms){
 const year=new Date(ms).getUTCFullYear(),start=Date.UTC(year,0,1);
 const gamma=2*PI*(ms-start-43200000)/(Date.UTC(year+1,0,1)-start);
 const eq=229.18*(.000075+.001868*cos(gamma)-.032077*sin(gamma)-.014615*cos(2*gamma)-.040849*sin(2*gamma));
 const dec=.006918-.399912*cos(gamma)+.070257*sin(gamma)-.006758*cos(2*gamma)+.000907*sin(2*gamma)-.002697*cos(3*gamma)+.00148*sin(3*gamma);
 return [((180-ms%86400000/240000-eq/4+540)%360)-180,dec/rad];
}
// Build one world-space texture per minute so spin and zoom only need a lookup.
export function illumination(redraw){
 const canvas=document.createElement('canvas'),w=canvas.width=4096,h=canvas.height=2048;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 let source,minute,output;
 const image=new Image();
 function update(){
  const now=Date.now(),m=Math.floor(now/60000);
  if(!source||minute===m||document.hidden)return;
  minute=m;
  const [lon,lat]=sunAt(now),a=sin(lat*rad),b=cos(lat*rad);
  const longitude=Float32Array.from({length:w},(_,x)=>cos((x+.5)/w*2*PI-PI-lon*rad));
  const data=output.data;
  for(let y=0;y<h;y++){
   const phi=PI*(.5-(y+.5)/h),u=a*sin(phi),v=b*cos(phi);
   for(let x=0,k=y*w*4;x<w;x++,k+=4){
    const light=u+v*longitude[x];
    if(light>.23){data[k+3]=0;continue}
    const t=Math.min(1,(.23-light)/.43),fade=t*t*(3-2*t);
    const glow=4*fade*(1-fade);
    data[k]=Math.max(3,source[k]*1.17)+glow*39;
    data[k+1]=Math.max(9,source[k+1]*1.11)+glow*12;
    data[k+2]=Math.max(21,source[k+2]*1.12)+glow*15;
    data[k+3]=Math.round(201*fade);
   }
  }
  ctx.putImageData(output,0,0);redraw();
 }
 image.onload=()=>{
  ctx.drawImage(image,0,0,w,h);
  source=ctx.getImageData(0,0,w,h).data;
  output=ctx.createImageData(w,h);night.pixels=new Uint32Array(output.data.buffer);
  update();
 };
 const night={canvas};image.src='night.jpg';
 setInterval(update,30000);document.addEventListener('visibilitychange',update);
 return night;
}