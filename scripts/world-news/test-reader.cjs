// Run with the same Chrome and playwright-core as scripts/test-dashboard-release.cjs.
// The Sample reader is self-contained. Browser requests cannot reach a real news service.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'../../docs'),origin='https://news.sessionpath.test/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{
   const url=route.request().url();
   if(!url.startsWith(origin))return route.abort();
   const name=decodeURIComponent(new URL(url).pathname).slice(1);
   const file=path.resolve(root,name+(name.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.abort();
   // GitHub Pages inserts this extra stylesheet after the application styles.
   if(name==='reader/')return route.fulfill({contentType:'text/html',body:fs.readFileSync(file,'utf8')
     .replace('</head>','<link rel="stylesheet" href="../dropdown-motion.css"></head>')});
   await route.fulfill({path:file,...file.endsWith('.mjs')?{contentType:'text/javascript'}:{}});
  });
  await p.goto(origin+'reader/?sample=1');
  assert.deepEqual(errors,[]);
  await p.waitForSelector('#list .row .cardBody');
  assert.ok(await p.isVisible('#story .newsStats'));
  const count=await p.locator('#list .row').count();
  assert.ok(count>0);
  for(const width of [320,360,390,415,480,650,800,820,1024,1280,1440,1869]){
   await p.setViewportSize({width,height:844});
   const hits=await p.evaluate(()=>['.filter','#density'].map(selector=>{
    const r=document.querySelector(selector).getBoundingClientRect();
    return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button,select')?.id;
   }));
   assert.deepEqual(hits,['source','density'],'Control hit areas at '+width+'px');
   await p.click('#density');
   const compact=await p.getAttribute('#density','aria-pressed');
   assert.equal(await p.locator('#list .storyVisual').count(),compact==='true'?0:count);
  }
  await p.setViewportSize({width:390,height:844});
  await p.click('#source');
  await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');
  await p.waitForFunction(()=>document.getElementById('source').value!=='');
  assert.ok(await p.locator('#list .row').count()<count);
  await p.locator('#list .pick').first().click();
  assert.ok(await p.isVisible('#story h2'));
  await p.click('#back');assert.ok(await p.isVisible('#list'));
  assert.deepEqual(errors,[]);
  console.log('Sample story, release stylesheet, source picker, compact toggle and mobile navigation passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
