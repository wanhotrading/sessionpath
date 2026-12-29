(()=>{
 const cover=document.getElementById('orbit'),title=cover.querySelector('.orbitTitle'),name=title.dataset.title;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const canvas=cover.querySelector('canvas'),ctx=canvas.getContext('2d');
 const width=canvas.width=innerWidth,height=canvas.height=innerHeight;
 for(let i=0;i<width*height/1100;i++){
  ctx.fillStyle='rgba(212,228,255,'+(.15+Math.random()*.58)+')';
  const size=.5+Math.random()**4*1.3;
  ctx.fillRect(Math.random()*width,Math.random()*height,size,size);
 }
 const start=performance.now();
 function type(t){
  const progress=reduced?1:Math.max(0,Math.min(1,(t-start)/815));
  title.firstChild.textContent=name.slice(0,Math.floor(name.length*progress));
  if(progress<1)requestAnimationFrame(type);
 }
 requestAnimationFrame(type);
 let done=false;
 function reveal(){
  if(done)return;
  done=true;clearTimeout(watchdog);
  cover.classList.add('leaving');setTimeout(()=>cover.remove(),reduced?0:560);
 }
 const watchdog=setTimeout(reveal,10000);
 window.addEventListener('world-painted',()=>{
  setTimeout(reveal,reduced?0:Math.max(0,1550-(performance.now()-start)));
 },{once:true});
 cover.addEventListener('click',reveal);
 document.addEventListener('keydown',event=>{if(event.key==='Escape')reveal()});
})();