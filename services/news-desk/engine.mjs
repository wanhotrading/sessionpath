import {breakingTopic,headlineKey} from '../../docs/news-breaking.mjs';

const HOUR=3600000, MINUTE=60000;
export const hourEnd=now=>Math.floor(now/HOUR)*HOUR;
export function compact(item) {
  const title=item.title.replace(/https?:\/\/\S+|<[@#][^>]*>/gu,'').replace(/\s+/gu,' ').trim().slice(0,500);
  return [item.source,Date.parse(item.publishedAt),title];
}

// Round robin within the byte limit so a busy ticker cannot drown out Discord.
export function selectHour(items,end) {
  const sources=new Map(), keys=new Set(), rows=[];
  for(const item of items.toSorted((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt))) {
    const row=compact(item), key=headlineKey(row[2]);
    if(!key || keys.has(key) || !(row[1]>=end-HOUR && row[1]<end))continue;
    keys.add(key);
    if(!sources.has(row[0]))sources.set(row[0],[]);
    sources.get(row[0]).push(row);
  }
  let size=0;
  while(sources.size && rows.length<400){
    for(const [id,queue] of sources){
      const row=queue.shift();
      if(!queue.length)sources.delete(id);
      const bytes=Buffer.byteLength(JSON.stringify(row))+1;
      if(size+bytes<=48000 && rows.length<400){rows.push(row);size+=bytes;}
    }
  }
  return {rows:rows.sort((a,b)=>a[1]-b[1]),total:keys.size};
}

export class NewsEngine {
  constructor({state={},save=()=>{},publish=()=>{},analyze,now=Date.now}) {
    this.state={history:[],seen:[],impacts:[],...state};
    this.publish=publish;this.save=save;this.analyze=analyze;this.now=now;
    this.ready=new Set();this.queue=new Map();this.active=false;
  }
  emit(){
    this.save(this.state);
    const {hour,impacts}=this.state;
    this.publish({hour,impacts});
  }
  accept({source,items}) {
    const now=this.now(), baseline=!this.ready.has(source.id);
    if(source.status==='ok')this.ready.add(source.id);
    const history=new Map(this.state.history.filter(i=>i.source!=='financialjuice'||source.id!=='financialjuice'||source.status!=='ok').map(i=>[i.id,i]));
    const seen=new Map(this.state.seen.filter(([,t])=>now-t<2*HOUR));
    for(const item of items){
      const stamp=Date.parse(item.publishedAt);
      if(!(stamp>=now-2*HOUR && stamp<=now+300000))continue;
      const {id,source:publisher,title,publishedAt}=item;
      history.set(id,{id,source:publisher,title,publishedAt});
      if(stamp<now-4*MINUTE || stamp>now || source.status!=='ok')continue;
      const key=headlineKey(title), topic=breakingTopic(item);
      if(!topic || !key || seen.has(key))continue;
      seen.set(key,now);
      if(!baseline && compact(item)[2])this.queue.set(id,item);
    }
    this.state.seen=[...seen].slice(-1500);
    this.state.history=[...history.values()].filter(i=>Date.parse(i.publishedAt)>=now-2*HOUR)
      .sort((a,b)=>a.publishedAt.localeCompare(b.publishedAt)).slice(-4000);
    this.save(this.state);
    if(this.queue.size && !this.flushAt)this.flushAt=now+1800;
  }
  async tick(){
    const now=this.now();
    const end=hourEnd(now);
    // Wait for the final minute's requests. Never replay a backlog after downtime.
    if(now-end>=75_000 && this.state.hour?.end!==end && this.ready.size){
      const {rows,total}=selectHour(this.state.history,end);
      const hour={end,count:rows.length,total,status:rows.length?'pending':'empty',sources:[...new Set(rows.map(r=>r[0]))]};
      this.state.hour=hour;this.emit();
      if(rows.length)void this.run('hourly',rows,end,hour);
    }
    if(!this.queue.size || this.active || now<this.flushAt)return;
    const batch=[...this.queue.values()].filter(i=>now-Date.parse(i.publishedAt)<=5*MINUTE);
    this.queue.clear();this.flushAt=0;
    if(!batch.length)return;
    const selected=batch.slice(0,12);
    this.active=true;
    const alert={at:now,items:selected.map(({id,title,source,publishedAt})=>({id,title,source,publishedAt})),status:'pending'};
    this.state.impacts=[alert,...this.state.impacts.filter(i=>now-i.at<24*HOUR)].slice(0,24);
    this.emit();
    try {await this.run('breaking',selected.map(compact),now,alert);}
    finally{this.active=false;}
  }
  async run(kind,rows,end,record) {
    try {
      const result=await this.analyze({kind,end,issued:kind==='breaking'?end:this.now(),rows});
      Object.assign(record,{status:'ready',brief:result.brief});
    } catch(e) {record.status=e.status===429?'limited':'unavailable';}
    this.emit();
  }
}
