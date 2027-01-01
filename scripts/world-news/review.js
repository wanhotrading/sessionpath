// One ordered review per tab. A later analysis updates the displayed item in place.
export function breakingReview({show,render,finish,now}){
 const $=id=>document.getElementById(id);
 let queue=[],index=0,previous,opening=true;
 const seen=new Set(),active=()=>queue[index];
 const locked=[document.querySelector('header'),$('brief'),document.querySelector('.wire')];
 function draw(move){
  const row=active();if(!row)return;
  if(move)show(row);
  render(row);
  const more=index+1<queue.length;
  $('progress').textContent='Breaking  '+(index+1)+' / '+queue.length;
  $('nextAlert').textContent=more?'Next →':'Done';
  if(move){$('alert').scrollTop=0;$('nextAlert').focus({preventScroll:true})}
 }
 function add(rows){
  const busy=!!active();
  for(const row of rows){
   const key=row.title.toLowerCase().replace(/\s+/gu,' ').trim();
   if(!row.urgent||seen.has(key))continue;
   seen.add(key);queue.push(row);
  }
  if(!active())return;
  if(!busy){
   previous=document.activeElement;
   document.body.classList.add('reviewing');locked.forEach(n=>n.inert=true);
   $('alert').hidden=false;
  }
  draw(!busy);
 }
 $('nextAlert').onclick=()=>{
  index++;
  if(active()){draw(true);return}
  queue=[];index=0;$('alert').hidden=true;
  locked.forEach(n=>n.inert=false);document.body.classList.remove('reviewing');
  finish();previous?.focus({preventScroll:true});
 };
 return {
  update(items,sample){
   if(sample)return;
   const stamp=now(),limit=opening?3600000:300000;
   const current=new Map(items.map(i=>[i.id,i]));
   queue=queue.map(row=>current.get(row.id)||row);
   add(items.filter(i=>i.at<=stamp+2000&&stamp-i.at<limit));
   if(opening&&items.length)setTimeout(()=>opening=false,15000);
  },
  preview(rows){if(!active()){seen.clear();add(rows)}},
  active
 };
}
export function fullscreen(map,onDisplay){
 const button=document.getElementById('full');
 function display(on){
  if(document.body.classList.contains('cinema')===on)return;
  document.body.classList.toggle('cinema',on);
  button.setAttribute('aria-pressed',String(on));
  button.title=on?'Exit fullscreen (Esc)':'Fullscreen globe';
  button.setAttribute('aria-label',button.title);
  map.refresh();onDisplay(on);
 }
 button.onclick=async()=>{
  if(document.body.classList.contains('cinema')){
   display(false);if(document.fullscreenElement)await document.exitFullscreen();return;
  }
  if(document.getElementById('flat').getAttribute('aria-pressed')==='true')document.getElementById('globe').click();
  display(true);
  try{await document.documentElement.requestFullscreen?.()}catch{} // Keep the window-filling view if unsupported.
 };
 document.addEventListener('fullscreenchange',()=>display(!!document.fullscreenElement));
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&document.body.classList.contains('cinema')){
   display(false);e.stopImmediatePropagation();
  }
 },true);
}