import {SaxesParser} from 'saxes';
import {NEWS_SOURCES,loadNewsSource} from '../../docs/news-expanded.mjs';
import {normalizeRSSRecords} from '../../docs/news-feed.mjs';
import {createNewsPoller} from '../../docs/news-poller.mjs';
import {connectDiscordNews} from '../../docs/news-discord.mjs';

// XML only. No URL resolution or external DTDs.
export function rssRecords(xml) {
  const parser=new SaxesParser(), records=[];
  let record,field,root;
  parser.on('doctype',()=>{throw Error('Unexpected DTD');});
  parser.on('opentag',({name})=>{
    root??=name;
    if(name==='item')record={};
    else if(record && ['title','description','link','guid','pubDate'].includes(name))field=name;
  });
  const text=t=>{if(field)record[field]=(record[field]||'')+t;};
  parser.on('text',text);parser.on('cdata',text);
  parser.on('closetag',({name})=>{
    if(name===field)field=null;
    if(name==='item'){records.push(record);record=null;}
  });
  parser.write(xml).close();
  if(root!=='rss')throw Error('Missing RSS');
  return records;
}

export function collect(accessKey,onResult,onDiscord){
  const poller=createNewsPoller({sources:NEWS_SOURCES,loadSource:(source,opts)=>
    loadNewsSource(source,{...opts,direct:true,readRSS:(xml,options)=>normalizeRSSRecords(rssRecords(xml),options)}),onResult});
  poller.start();
  const discord=connectDiscordNews({accessKey,onResult,onStatus:onDiscord});
  return ()=>{poller.stop();discord.stop();};
}
