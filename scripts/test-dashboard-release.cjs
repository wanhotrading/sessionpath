// Run against the built Pages candidate using the same history the site ships.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const {spawn} = require('node:child_process');
const {mkdtemp,readFile,symlink,rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join,resolve} = require('node:path');
const base = 'http://127.0.0.1:18763/sessionpath/';
const cases = [
  ['CL','',85.66,2.214,'SP6'],['NQ','',26717.5,801.3,'SPNQ'],
  ['ES','es/',7320.5,157.8,'SPES'],['GC','gc/',3701.6,69.48,'SPGC']
];
async function checkComparison(page) {
  // Preview indexes are built in the publish job. Use its four real CL records
  // here while exercising the candidate's own historical data and dashboard.
  const examples = [
    ['2026-03-25', 'charts/captures/CL/2026-03-25-CLK2026-overview.png', 'Up finish'],
    ['2026-01-09', 'charts/captures/CL/2026-01-09-CLG2026-overview.png', 'Down finish'],
    ['2025-01-15', 'charts/783.png', 'Up finish'],
    ['2022-08-05', 'charts/153.png', 'Up then pullback'],
  ];
  await page.route('**/charts/previews/v1/CL/index.json', route => route.fulfill({json: {
    version: 1, market: 'CL', images: examples.map(([date,src]) => ({date,src})),
  }}));
  const open = page.getByRole('button', {name:'Compare similar days'});
  const dialog = page.getByRole('dialog', {name:'Compare similar days'});
  const close = dialog.getByRole('button', {name:'Close comparison'});
  await open.click();
  await dialog.getByText('Select a Session paths outcome to find similar days.').waitFor();
  await close.click();
  await dialog.waitFor({state:'hidden'});
  await page.getByRole('checkbox', {name:'Explore sequences'}).check();
  await page.getByRole('combobox', {name:'ASIA observed outcome'}).selectOption('UP_FINISH');
  await page.getByRole('combobox', {name:'LONDON observed outcome'}).selectOption('DROP_RECOVERY');
  await page.getByText('4 matching windows · small sample', {exact:true}).waitFor();
  await open.click();
  const all = dialog.getByText('All New York outcomes. 4 of 4 matched days have screenshots.');
  await all.waitFor();
  const cards = dialog.getByRole('button', {name:/^Enlarge chart for/});
  assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label'))),
    examples.map(([date,,outcome]) => 'Enlarge chart for ' + date + ' · ' + outcome));
  await dialog.getByRole('checkbox', {name:'Show only New York · Up finish'}).check();
  await dialog.getByText('New York · Up finish on 2 of 4 matching days. 2 of 2 matched days have screenshots.').waitFor();
  assert.equal(await cards.count(), 2);
  await close.click();
  await dialog.waitFor({state:'hidden'});
  await open.click();
  await all.waitFor();
  await close.click();
  await dialog.waitFor({state:'hidden'});
}
async function checkAvrComparison(page, market, card) {
  const open = card.getByRole('button', {name:'Compare days by AVR', exact:true});
  await open.waitFor();
  if (market !== 'NQ') return;

  // Limit chart availability to a few known rows while using the shipped AVR history.
  const dates = ['2022-04-11', '2025-05-15', '2025-08-22', '2026-05-08', '2025-01-02', '2022-08-30', '2022-08-19'];
  const images = [...dates.toReversed(), '2022-01-03', '2026-11-27'].map(date => ({
    date, src:'charts/avr-test/' + date + '.png',
  }));
  await page.route('**/charts/previews/v1/NQ/index.json', route => route.fulfill({json:{version:1,market,images}}));
  await page.route('**/gallery-index.json*', route => route.fulfill({json:{}}));
  await page.route('**/public-screenshots.json', route => route.fulfill({json:{version:1,NQ:[]}}));
  const dialog = page.getByRole('dialog', {name:'Compare days by AVR'});
  await open.click();
  await dialog.getByText(/05:00–08:30 NY · 2026-11-27 · 77\.1% AVR printed/).waitFor();
  await dialog.getByText(/7 of 95 matched days have screenshots\.$/).waitFor();
  assert.match(await card.locator(':scope > .forecast-context').innerText(), /95 matched dates · 75–<100%/);
  assert.equal(await dialog.getByRole('checkbox').count(), 0);
  const cards = dialog.locator('.quick-comparison-card time');
  assert.deepEqual(await cards.allTextContents(), dates.slice(0,6));
  await dialog.getByRole('button', {name:'Next six matched charts'}).click();
  assert.deepEqual(await cards.allTextContents(), dates.slice(6));

  await page.setViewportSize({width:390,height:844});
  const last = dialog.getByRole('button', {name:'Enlarge chart for 2022-08-19 · 76.4% → 82.6% AVR'});
  await last.click();
  await dialog.getByText(/2022-08-19 · 76\.4% → 82\.6% AVR/).waitFor();
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.keyboard.press('Escape');
  assert.ok(await last.evaluate(el => document.activeElement === el));
  await dialog.getByRole('button', {name:'Close comparison'}).click();
  await dialog.waitFor({state:'hidden'});
  assert.ok(await open.evaluate(el => document.activeElement === el));
  await page.setViewportSize({width:1280,height:720});
  console.log('NQ AVR comparison uses its 95-day sample, orders the available charts by AVR, and supports keyboard and mobile review.');
}

async function checkExtensionChat(page,market) {
  const input=page.getByRole('textbox',{name:'Ask Session elf',exact:true});
  const answer=page.locator('#sp-chat-panel .sp-chat-assistant').last();
  const send=async text=>{await input.fill(text);await input.press('Enter');};
  const calls=[];
  const watch=req=>{if(/\/api\/(?:chat|chart)$/.test(req.url()))calls.push(req.url());};
  page.on('request',watch);
  try {
    const sample={CL:[1,4],NQ:[2,6],ES:[2,3],GC:[2,3]}[market];
    await send('1.37x');
    await answer.filter({hasText:/side.*completed candle time/}).waitFor();
    await send('upper at 06:15 NY, target 1.55x within 30 minutes');
    await answer.filter({hasText:sample[0]+' of '+sample[1]+' eligible days'}).waitFor();
    assert.ok((await answer.innerText()).includes(market+' · 05:00–08:30 mean box · upper side'));
    await send(market+' first touched 123.4567x lower at 06:15. Odds of another 0.25x?');
    await answer.filter({hasText:/No eligible historical days/}).waitFor();
    assert.ok((await answer.innerText()).includes('123.7067×'));
    assert.deepEqual(calls,[]);
    await page.getByRole('button',{name:'Close conversation',exact:true}).click();
    console.log(market+' Elf handles arbitrary decimal levels, clarification and zero evidence.');
  } finally {page.off('request',watch);}
}

async function checkRestoredNQArchive(context) {
  const page = await context.newPage();
  try {
    await page.clock.setFixedTime(new Date('2026-12-04T16:04:00Z'));
    await page.goto(base+'?instrument=NQ',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => document.documentElement.dataset.startup === 'ready');
    await page.getByRole('checkbox',{name:'Explore sequences'}).check();
    await page.getByRole('combobox',{name:'ASIA observed outcome'}).selectOption('DOWN_FINISH');
    await page.getByRole('combobox',{name:'LONDON observed outcome'}).selectOption('DROP_RECOVERY');
    await page.getByText('6 matching windows · small sample',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Compare similar days',exact:true}).click();
    const dialog = page.getByRole('dialog',{name:'Compare similar days'});
    await dialog.getByText('All New York outcomes. 6 of 6 matched days have screenshots.',{exact:true}).waitFor();
    const cards = dialog.locator('.quick-comparison-card');
    assert.deepEqual(await cards.locator('time').allTextContents(), [
      '2026-07-28','2026-01-07','2025-07-22','2025-02-05','2025-01-27','2023-12-05',
    ]);
    const widths = await cards.locator('img').evaluateAll(nodes =>
      Promise.all(nodes.map(async img => { await img.decode(); return img.naturalWidth; })));
    assert.ok(widths.every(width => width >= 800));
    await dialog.getByRole('checkbox',{name:'Show only New York · Down then bounce'}).check();
    await dialog.getByText(/2 of 2 matched days have screenshots\.$/).waitFor();
    assert.deepEqual(await cards.locator('time').allTextContents(),['2025-07-22','2025-01-27']);
    console.log('NQ Session paths opens all six original screenshots for the reported filters.');
  } finally { await page.close(); }
}

async function checkBboxReturnPath(context) {
  const {fixture} = await import('./personal-tradingview/backend/test/fixtures.mjs');
  const {packet:{snapshots,session_date:date}} = fixture();
  const {prior_low, prior_high} = snapshots.at(-1);
  const page = await context.newPage();
  let response = {schema:'sessionpath.tradingview.read.v1',status:'waiting',packet:null};
  const observe = async (clock, side, state, manual = false) => {
    const observed = date + 'T' + clock + ':00.000Z';
    const latest = side > 0 ? prior_high + .01 : side < 0 ? prior_low - .01 : prior_low;
    const packet = {
      schema:'sessionpath.personal.tradingview.v1', market:'CL', source_symbol:'CL1!',
      timezone:'America/New_York', timeframe:'5', confirmed:true, session_date:date,
      feed_type:'continuous_front_contract', backadjustment:'off',
      avr_profile:'continuous-prior10-0930-1600-frozen-before1930-v1',
      last_price:latest, observed_at:observed, sent_at:observed, snapshots,
    };
    if (state) packet.bbox_return_path = {
      as_of:observed, prior_low, prior_high, side, state,
      ...(state === 'still_outside' ? {since:'03:00'} : {}),
    };
    await page.clock.setFixedTime(new Date(Date.parse(observed) + 60_000));
    response = {schema:'sessionpath.tradingview.read.v1',status:'ready',packet,receivedAt:observed};
    if (manual) await page.getByRole('button',{name:'Check now',exact:true}).click();
    else await page.evaluate(packet=>document.dispatchEvent(new CustomEvent('sessionpath:verified-checkpoints',{detail:packet})),packet);
    return packet;
  };
  try {
    await page.clock.setFixedTime(new Date(date+'T16:06:00Z'));
    await page.route(url => url.searchParams.has('sessionpath-clock'), route=>route.abort());
    await page.route('**/api/autofill?*', route=>route.fulfill({json:response,headers:{'access-control-allow-origin':'*'}}));
    await page.goto(base+'?instrument=CL',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => document.documentElement.dataset.startup === 'ready');
    const bbox = page.locator('.bbox-check-panel');
    const status = bbox.locator('.bbox-break-path');
    const first = status.getByText('Still outside on the first break',{exact:true});
    const repeat = status.getByText('Outside again after a return',{exact:true});
    await observe('16:05',-1,'still_outside',true);
    await first.waitFor();
    assert.match(await status.innerText(), /Since 03:00 NY/);
    await bbox.getByRole('img',{name:'Remaining chance of a close inside the BBOX'}).waitFor();

    await observe('16:10',0,null);
    await status.waitFor({state:'hidden'});
    await bbox.getByText(/Returned inside the BBOX on the 11:10 NY close/).waitFor();
    const outside = await observe('16:15',-1,'outside_again');
    await repeat.waitFor();
    await bbox.getByRole('img',{name:'Remaining chance of a close inside the BBOX'}).waitFor();
    await page.evaluate(packet=>document.dispatchEvent(new CustomEvent('sessionpath:verified-checkpoints',{detail:packet})),{
      ...outside,bbox_return_path:{...outside.bbox_return_path,prior_high:prior_high+1},
    });
    await status.waitFor({state:'hidden'});

    await observe('16:20',1,'still_outside');
    await first.waitFor();
    await bbox.getByText('BBOX · Above',{exact:true}).waitFor();
    await page.clock.setFixedTime(new Date(date+'T16:31:00Z'));
    await status.waitFor({state:'hidden'});
    await bbox.getByText(/Waiting for a fresh verified close/).waitFor();
    console.log('BBOX shows first and repeated breaks, clears a confirmed return and a stale reading, and follows the current edge.');
  } finally { await page.close(); }
}

async function checkPriorOpeningRange(page) {
  await page.getByRole('link',{name:'Explore study',exact:true}).click();
  const dialog=page.locator('#overnight-study-dialog');
  const frame=dialog.frameLocator('iframe');
  const select=frame.getByLabel('Prior NY 09:30–10:30 range breakout');
  const sample=frame.locator('#sample');
  const baseline=frame.locator('#prior-opening-baseline');
  const requestPattern='**/cl-prior-ny-opening-range.json*';
  const failLoad=route=>route.fulfill({status:503});
  await sample.filter({hasText:'190 / 282 dates · 95%'}).waitFor();
  assert.equal(await select.inputValue(),'any');
  await page.route(requestPattern,failLoad);
  await select.selectOption('upper');
  await frame.locator('#error').filter({hasText:'labels are unavailable'}).waitFor();
  await page.unroute(requestPattern,failLoad);
  await frame.getByRole('button',{name:'Retry',exact:true}).click();
  await sample.filter({hasText:'54 / 79 dates · 95%'}).waitFor();
  assert.match(await baseline.innerText(),/Any prior NY direction at 05:00 NY · 67.4% · 190 \/ 282/);
  const graph=frame.locator('#graph');
  for (let i=0;i<12;i++) await graph.press('ArrowRight');
  await sample.filter({hasText:'14 / 39 dates · 95%'}).waitFor();
  assert.match(await baseline.innerText(),/06:00 NY · 41.0% · 64 \/ 156/);
  await graph.press('Home');
  await select.selectOption('none');
  await sample.filter({hasText:'8 / 9 dates · small sample · 95%'}).waitFor();
  await frame.getByRole('button',{name:'Evening high or low',exact:true}).click();
  assert.ok(await select.isHidden()&&await baseline.isHidden());
  await frame.getByRole('button',{name:'BBOX breach',exact:true}).click();
  await select.selectOption('any');
  await graph.press('Home');
  await sample.filter({hasText:'190 / 282 dates · 95%'}).waitFor();
  assert.ok(await baseline.isHidden());
  await dialog.getByRole('button',{name:'Close study'}).click();
  console.log('Prior NY opening-range filter, retry, observation comparison and unset baseline verified.');
}

async function checkReplayReturn(context) {
  const {fixture} = await import('./personal-tradingview/backend/test/fixtures.mjs');
  const {packet:{token, ...packet}} = fixture({clock:'03:15',cutoffs:['03:00']});
  const {records} = JSON.parse(await readFile(resolve('docs/assistant-historical-inputs.json'), 'utf8'));
  const live = records.find(row => row.market === 'CL' && row.date === packet.session_date && row.snapshot.cutoff === '03:00');
  Object.assign(packet.snapshots[0], live.snapshot);
  packet.last_price = live.snapshot.reference_price;
  const replayDate = '2026-11-02';
  const archived = records.find(row => row.market === 'CL' && row.date === replayDate && row.snapshot.cutoff === '08:30');
  const queries = [];
  const page = await context.newPage();
  const goToReplay = async () => {
    await page.evaluate(({market,contract,date,snapshot}) => {
      document.querySelector('#replay-date').value = date;
      const replay = document.querySelector('#replay-toggle');
      replay.checked = true;
      replay.dispatchEvent(new Event('change',{bubbles:true}));
      document.dispatchEvent(new CustomEvent('sessionpath:verified-replay-checkpoint',{detail:{market,contract,date,snapshot}}));
    }, archived);
    const historical = page.locator('#window-0830');
    await historical.waitFor();
    const back = historical.getByRole('button',{name:'Back to today',exact:true});
    await back.waitFor();
    await page.locator('#sessionpath-price-chart[data-date="'+replayDate+'"][data-cutoff="08:30"] [data-content]:visible').waitFor();
    assert.ok((await back.boundingBox()).y < 240, 'Replay exit is at the top of the mobile forecast card');
    return back;
  };
  try {
    await page.setViewportSize({width:390,height:844});
    await page.clock.setFixedTime(new Date('2026-11-03T08:17:00Z'));
    await page.route('**/api/autofill?*', route=>route.fulfill({
      json:{schema:'sessionpath.tradingview.read.v1',status:'ready',packet,receivedAt:packet.sent_at},
      headers:{'access-control-allow-origin':'*'},
    }));
    await page.route('**/api/chat', route=>{
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type'};
      if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
      const {message,context}=route.request().postDataJSON();
      queries.push([message,context.window,context.date]);
      return route.fulfill({headers,json:{ok:true,action:'forecast',market:'CL',window:context.window,concept:null,
        date:null,message:'Reading the forecast.',interpreter:'rules'}});
    });
    await page.goto(base+'?instrument=CL',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => document.documentElement.dataset.startup === 'ready');
    const today = page.locator('#window-0300');
    await today.locator('.session-board-source').filter({hasText:/TradingView.*03:00 NY/}).waitFor();
    const back = await goToReplay();
    const ny = page.locator('#window-0830');
    const nyArchive = ny.getByRole('combobox',{name:'Forecast archive'});
    const nyCopy = ny.getByRole('button',{name:'Copy forecast code'});
    await nyArchive.selectOption('2016');
    await ny.locator('.session-board-match-count').filter({hasText:/[1-9]\d* before 2022/}).waitFor();
    await nyCopy.click();
    const olderNY = (await page.evaluate(()=>navigator.clipboard.readText())).split('|');
    assert.equal(Number(olderNY[3]),archived.snapshot.reference_price);
    assert.equal(Number(olderNY[10]),Number(archived.snapshot.avr.toFixed(6)));
    assert.ok(olderNY.includes('NY1:CUSTOM'));
    await nyArchive.selectOption('2022');
    await ny.locator('.session-board-match-count').filter({hasText:/matched days/,hasNotText:'before 2022'}).waitFor();
    await back.click();
    await today.waitFor();
    await page.locator('#session-board-back-today').waitFor({state:'hidden'});
    assert.equal(await page.locator('#trading-date').inputValue(),packet.session_date);

    await goToReplay();
    const query = "today's box code CL";
    await page.getByRole('textbox',{name:'Ask Session elf',exact:true}).fill(query);
    await page.getByRole('button',{name:'Send',exact:true}).click();
    const chat = page.locator('#sp-chat-panel');
    const retry = chat.getByRole('button',{name:'Back to today',exact:true});
    await retry.waitFor();
    assert.ok(await page.locator('#replay-toggle').isChecked());
    await retry.click();
    const field = chat.locator('textarea.sp-chat-code');
    await field.waitFor();
    const code = (await field.inputValue()).split('|');
    assert.ok(code[0].startsWith('SP6'));
    assert.equal(Number(code[1]),Date.parse(live.snapshot.as_of));
    assert.equal(Number(code[3]),live.snapshot.reference_price);
    assert.deepEqual(queries,[[query,'08:30-16:00',replayDate],[query,'03:00-05:00',null]]);
    await today.waitFor();
    assert.equal(await page.locator('#replay-toggle').isChecked(),false);
    console.log('Replay exit is visible on mobile and in chat. The chat retry requests the actual current window and copies the verified CL open.');
  } finally { await page.close(); }
}

async function checkNextWindowPreview(page, market) {
  const {records} = JSON.parse(await readFile(resolve('docs/assistant-historical-inputs.json'),'utf8'));
  const date = '2026-11-27';
  const snapshots = records.filter(record => record.market === market && record.date === date).map(record => record.snapshot);
  const emit = async (observed, index, changed = 0) => {
    const snapshot = snapshots[index];
    const tick = {CL:.01,NQ:.25,ES:.25,GC:.1}[market];
    const close = Number((snapshot.reference_price+tick*changed).toFixed(4));
    const through = (Date.parse(observed) - Date.parse(date+'T05:00:00Z')) / 60_000;
    await page.evaluate(packet=>document.dispatchEvent(new CustomEvent('sessionpath:verified-checkpoints',{detail:packet})),{
      market, session_date:date, source_symbol:market+'1!', observed_at:observed, last_price:close,
      snapshots:snapshots.slice(0,index+1), research_through:through,
      next_window_observation:{version:1,cutoff:snapshot.cutoff,as_of:observed,close,
        range_high:Math.max(snapshot.range_high,close),range_low:Math.min(snapshot.range_low,close),
        projected_last_hour_rule:5,london_high:snapshot.range_high,london_low:snapshot.range_low},
    });
    return close.toLocaleString('en-US',{maximumFractionDigits:2});
  };
  const early = page.locator('#window-0300');
  const late = page.locator('#window-0500');
  const toNY = late.getByRole('button',{name:'Hold to peek 08:30–16:00',exact:true});
  // Other pages in this browser context share its clock. Restore the 05:00 window
  // and send an expired observation before checking that the preview is disabled.
  await page.clock.setFixedTime(new Date(date+'T11:36:00Z'));
  await emit(date+'T11:25:00.000Z',1);
  assert.ok(await toNY.isDisabled(), market+' stale preview');

  if (market === 'CL') {
    await page.clock.setFixedTime(new Date(date+'T09:02:00Z'));
    const first = await emit(date+'T09:00:00.000Z',0);
    await page.locator('#sessionpath-price-chart[data-cutoff="03:00"]').getByText(/Last confirmed close 04:00 NY/).waitFor();
    const button = early.getByRole('button',{name:'Hold to peek 05:00–08:30',exact:true});
    const preview = early.locator('.next-window-preview');
    await button.hover();
    await page.mouse.down();
    await preview.getByText(/Based on the 04:00 NY close/).waitFor();
    await preview.getByText('Mean added range',{exact:true}).waitFor();
    assert.equal(await preview.locator('[data-reading="open"]').innerText(),first);
    assert.ok(await early.getByRole('button',{name:'Copy forecast code'}).isHidden());
    assert.match(await preview.locator('.next-window-sample').innerText(),/matched days$/);
    await page.clock.setFixedTime(new Date(date+'T09:06:00Z'));
    const second = await emit(date+'T09:05:00.000Z',0,20);
    assert.equal(await preview.locator('[data-reading="open"]').innerText(),first);
    await page.mouse.move(0,0);
    await page.mouse.up();
    await preview.waitFor({state:'hidden'});
    assert.ok(await early.getByRole('button',{name:'Copy forecast code'}).isEnabled());
    const decisionOpen = await early.locator('.session-board-check dd').first().evaluate(el =>
      (el.querySelector('.forecast-text-readable') ?? el).textContent);
    assert.equal(decisionOpen,String(snapshots[0].reference_price));

    await page.setViewportSize({width:390,height:844});
    await button.scrollIntoViewIfNeeded();
    assert.ok(await page.locator('#sessionpath-price-chart').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const bounds = await button.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2}]});
    await preview.getByText(/Based on the 04:05 NY close/).waitFor();
    assert.equal(await preview.locator('[data-reading="open"]').innerText(),second);
    assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await preview.waitFor({state:'hidden'});
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await cdp.detach();
    await page.setViewportSize({width:1280,height:720});
    await page.clock.setFixedTime(new Date(date+'T11:36:00Z'));
  }

  await emit(date+'T11:35:00.000Z',1,1);
  const preview = late.locator('.next-window-preview');
  await toNY.focus();
  await page.keyboard.down('Space');
  await preview.getByText(/Based on the 06:35 NY close/).waitFor();
  await preview.getByText('Mean added range',{exact:true}).waitFor();
  assert.match(await preview.locator('[data-reading="upper"]').innerText(),/^[\d,.]+$/);
  assert.ok(await late.getByRole('button',{name:'Copy forecast code'}).isHidden());
  await page.keyboard.up('Space');
  await preview.waitFor({state:'hidden'});
  assert.equal(await toNY.getAttribute('aria-pressed'),'false');
  assert.ok(await late.getByRole('button',{name:'Copy forecast code'}).isEnabled());
    const chart=page.locator('#sessionpath-price-chart');
    const snap=snapshots[1], tick={CL:.01,NQ:.25,ES:.25,GC:.1}[market];
    const move=Math.ceil((snap.range_high+snap.avr-snap.reference_price)/tick);
    const high=Number((snap.reference_price+move*tick).toFixed(4));
    const proposed=Number((Math.floor((snap.range_low-.25*snap.avr)/tick)*tick).toFixed(4));
    await page.clock.setFixedTime(new Date(date+'T11:41:00Z'));
    await emit(date+'T11:40:00.000Z',1,move);
    await chart.getByText(/Last confirmed close 06:40 NY/).waitFor();
    await chart.locator('summary').click();
    await chart.locator('[data-time]').selectOption('420');
    await chart.locator('input[data-price]').fill(String(proposed));
    await chart.locator('input[data-price]').press('Tab');
    await chart.locator('[data-printed]').fill('1');
    await chart.locator('[data-printed]').press('Tab');
    const minimum=(100*(high-proposed)/snap.avr).toFixed(1)+'%';
    const rangeReading=await chart.locator('[data-expansion]').innerText();
    assert.ok(rangeReading.includes('at least '+minimum+' AVR'),market+' expects '+minimum+' from '+high+' to '+proposed+' · '+rangeReading+' · '+await chart.locator('[data-selection]').innerText());
    await chart.locator('[data-printed]').fill('');
    await chart.locator('[data-printed]').press('Tab');
    await chart.locator('[data-expansion]').filter({hasText:/no further expansion.*add ≥25 pp/}).waitFor();
    await chart.getByRole('button',{name:'Latest observation'}).click();
    await chart.locator('summary').click();
  console.log(market+' next-window hold preview and restored verified forecast checked.');
}

async function checkLondonReminder(page,market) {
  const {verifiedFirstBreach} = await import('./personal-tradingview/backend/router.mjs');
  const {records} = JSON.parse(await readFile(resolve('docs/assistant-historical-inputs.json'),'utf8'));
  const date = '2026-11-27';
  const snapshots = records.filter(r=>r.market===market && r.date===date).slice(0,2).map(r=>r.snapshot);
  const [early,late] = snapshots;
  const tick = {CL:.01,NQ:.25,ES:.25,GC:.1}[market];
  const high = Math.max(early.reference_price,late.reference_price) + 5*tick;
  const low = Math.min(early.reference_price,late.reference_price) - 5*tick;
  const close = late.reference_price;
  // Synthetic, nested London range with both extrema inside the overnight bounds.
  for (const s of snapshots) {
    s.range_high = high + 10*tick;
    s.range_low = low - 10*tick;
  }
  const alert = page.locator('.london-range-reminder');
  const packet = {market,session_date:date,source_symbol:market+'1!',last_price:close,snapshots};
  const bars = Array.from({length:24},()=>[high,low,close].map(v=>Math.round(v/tick))).flat();
  const pattern = '**/api/followup?**';
  let checks = 0;
  await page.route(pattern,route=>{
    const q = Object.fromEntries(new URL(route.request().url()).searchParams);
    if(q.cutoff!=='03:00') return route.fallback();
    checks++;
    const result = verifiedFirstBreach({...packet,research_bars:bars},{...q,upper:+q.upper,lower:+q.lower});
    return route.fulfill({json:{market,date,cutoff:q.cutoff,...result},headers:{'access-control-allow-origin':'*'}});
  });
  const emit = async (minute,upper=high,lower=low,lag=0) => {
    const at = Date.parse(date+'T05:00:00Z') + minute*60000;
    await page.clock.setFixedTime(new Date(at+60000));
    const observed = new Date(at-lag*60000).toISOString();
    await page.evaluate(detail=>document.dispatchEvent(new CustomEvent('sessionpath:verified-checkpoints',{detail})),{
      ...packet, observed_at:observed,research_through:minute-lag,
      next_window_observation:{version:1,cutoff:'05:00',as_of:observed,close,
        range_high:late.range_high,range_low:late.range_low,london_high:upper,london_low:lower},
    });
  };
  try {
    const starts = {CL:'98.6%',NQ:'96.2%',ES:'97.6%',GC:'95.4%'};
    await emit(300,late.range_high+tick);
    assert.ok(await alert.isHidden());
    const start = market==='CL' ? 300 : 305;
    await emit(start);
    await alert.filter({hasText:starts[market]}).waitFor({timeout:5000});
    assert.equal(checks,start===300 ? 0 : 2);
    await emit(330);
    await alert.filter({hasText:'intact at 05:30 NY'}).waitFor({timeout:5000});
    if(market==='CL') assert.match(await alert.innerText(),/55\/57 .*96\.5%/);
    await emit(335,high,low,5);
    assert.ok(await alert.isHidden());
    await emit(335);
    assert.ok(await alert.isVisible());
    await emit(340,high+(market==='CL'?tick:0),low-(market==='CL'?0:tick));
    assert.ok(await alert.isHidden());
    await emit(345);
    assert.ok(await alert.isHidden(),'a return inside cannot undo a wick breach');
    assert.equal(checks,start===300 ? 0 : 2);
    console.log(market+' conditional London range reminder, stale data and one-tick breach verified.');
  } finally { await page.unroute(pattern); }
}

async function checkNyExtensions(page, market, path) {
  await page.getByRole('button', {name:'Open tools', exact:true}).click();
  const tools = page.getByRole('dialog', {name:'Tools', exact:true});
  await tools.getByRole('link', {name:'08:30–16:00 NY box extensions', exact:true}).click();
  await page.waitForURL(url => url.pathname === '/sessionpath/'+path+'ny-sessionpath-extension.html');
  assert.equal(new URL(page.url()).searchParams.get('instrument'), market);
  await page.getByRole('heading', {name:'NY SessionPath · 1.20×–1.50×', exact:true}).waitFor();

  const dataPath = path ? path + 'data/' + market.toLowerCase() + '/ny-sessionpath-extension-data.json' : 'ny-sessionpath-extension-data.json';
  const {groups} = JSON.parse(await readFile(resolve('docs',dataPath),'utf8'));
  const baseline = groups.find(group => group.market === market && group.method === 'nyOwnWide' &&
    group.minFit === 50 && group.cohort === 'ALL');
  const hitCount = rate => (100*rate.k/rate.n).toFixed(1)+'% ('+rate.k.toLocaleString('en-US')+'/'+rate.n.toLocaleString('en-US')+')';
  for (const multiple of [1.2,1.3,1.5]) {
    const result = baseline.levels.find(level => level.multiple === multiple);
    const level = (table) => page.locator(table+' tr').filter({
      has:page.getByRole('cell', {name:multiple.toFixed(2)+'×', exact:true})
    });
    const wholeWindow = level('#unconditional').getByRole('cell').nth(3);
    const pending = level('#pending-results').getByRole('cell').nth(4);
    await wholeWindow.waitFor();
    assert.ok((await wholeWindow.innerText()).includes(hitCount(result.either)), market+' whole-window '+multiple);
    assert.ok((await pending.innerText()).includes(hitCount(result.afterConfirmation.all.pendingHit)),
      market+' after confirmation '+multiple);
  }

  await page.getByRole('link', {name:'Tail event · NY behaviour', exact:true}).click();
  const extensions = page.getByRole('link', {name:'08:30–16:00 NY box extensions', exact:true});
  await page.waitForFunction(expected => {
    const link = document.getElementById('ny-extension-link');
    return link && new URL(link.href).searchParams.get('instrument') === expected;
  }, market);
  assert.ok(await extensions.isVisible(), market+' Tail event link');
  console.log(market+' Tail event links and 08:30–16:00 NY extension results verified.');
}
async function checkBoxEnd(page,market) {
  const section=page.locator('.followup-reading').filter({has:page.getByRole('heading',{name:'Inside or outside',exact:true})});
  const touchAlert=page.locator('#research-followup .box-ud75-alert');
  const outlook=section.locator('.sp-distance');
  await outlook.locator('.sp-distance-sample[data-archive="2022"]').waitFor();
  assert.equal(await outlook.locator('.sp-distance-grid').count(),2);
  assert.equal(await outlook.locator('.sp-distance-grid').first().locator('tbody tr').count(),3);
  await section.locator('.sp-legacy-close>summary').click();
  await section.getByText('Window-open odds',{exact:true}).waitFor();
  assert.ok(await touchAlert.isHidden());
  const rate=section.locator('.research-stat').filter({has:page.getByText('Close outside either edge',{exact:true})});
  const openExpected={CL:['41.2%','483/1,171'],NQ:['39.3%','451/1,149'],ES:['39.3%','472/1,200'],GC:['34.3%','397/1,158']}[market];
  await rate.getByText(openExpected[0],{exact:true}).waitFor();
  assert.ok((await rate.innerText()).includes(openExpected[1]));
  const graph=section.getByRole('region',{name:'Probabilities by observation time'});
  const slider=graph.getByRole('slider');
  const cell=(id)=>graph.locator('article[data-outcome="'+id+'"]');
  await slider.focus();await slider.press('End');
  for(let i=0;i<12;i++)await slider.press('ArrowLeft');
  assert.match(await slider.getAttribute('aria-valuetext'),/07:30 NY/);
  const counts={CL:[30,346,23,53,258,399],NQ:[46,368,31,77,271,445],ES:[62,417,41,103,304,520],GC:[47,464,52,99,327,563]}[market];
  for(const [i,id] of ['U','I','D','outside','untouched'].entries()){
    assert.equal(await cell(id).locator('strong').innerText(),(100*counts[i]/counts[5]).toFixed(1)+'%');
    assert.match(await cell(id).innerText(),new RegExp(counts[i]+'/'+counts[5]+' windows'));
  }
  const rect=await slider.boundingBox();await slider.click({position:{x:rect.width*.5,y:rect.height*.45}});
  assert.match(await slider.getAttribute('aria-valuetext'),/06:45 NY/);
  await graph.getByRole('button',{name:'Follow observation'}).click();
  assert.match(await slider.getAttribute('aria-valuetext'),/05:00 NY/);
  const {records}=JSON.parse(await readFile(resolve('docs/assistant-historical-inputs.json'),'utf8'));
  const date='2026-11-27';
  const snapshots=records.filter(r=>r.market===market && r.date===date).map(r=>r.snapshot);
  const frozen=snapshots.find(s=>s.cutoff==='05:00');
  const printed=(frozen.range_high-frozen.range_low)/frozen.avr;
  await page.route('**/api/followup?*',route=>{
    const q=new URL(route.request().url()).searchParams;
    if(+q.get('upper')===1e9 && +q.get('lower')===frozen.range_low)
      return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{market,date,cutoff:'05:00',status:'unbreached',minute:395}});
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{
    market,date,cutoff:'05:00',status:'breach',minute:335,touch75:{minute:330,side:'U',zone:'U',beforeBreach:true},
    observation:{side:'U',signalType:'CLOSE_OUTSIDE',strengthPercent:2,
      alreadyReached:{reach120:false,reach130:false}}
  }});});
  await page.evaluate(packet=>document.dispatchEvent(new CustomEvent('sessionpath:verified-checkpoints',{detail:packet})),{
    market,session_date:date,source_symbol:market+'1!',observed_at:'2026-11-27T11:35:00.000Z',research_through:395,
    last_price:frozen.reference_price,snapshots,range_expansion:{'05:00':[printed+.03,printed+.06,printed+.09]}
  });
  await section.getByText('Upper first breach · closed outside at 05:35',{exact:true}).waitFor();
  await outlook.locator('.sp-distance-head[data-time="395"]').waitFor();
  await outlook.locator('.sp-distance-events').filter({hasText:/05:30.*Upper 75%/}).waitFor();
  assert.match(await outlook.innerText(),/First close above/);
  await outlook.locator('.sp-distance-trail svg').press('End');
  assert.match(await outlook.locator('.sp-distance-caption').innerText(),/06:35 NY/);
  const pending=page.locator('.pending-continuation');
  await pending.locator('[data-side="H"][data-result="reached"]').filter({hasText:/05:35 NY/}).waitFor({timeout:9000});
  await pending.locator('[data-side="L"][data-result="pending"]').filter({hasText:/Next 30 min/}).waitFor({timeout:9000});
  assert.match(await pending.innerText(),/06:35 NY .*TradingView/);
  await touchAlert.waitFor();
  assert.match(await touchAlert.innerText(),/^Upper 75% reached at 05:30 NY · \d+\.\d% close outside at touch$/);
  await graph.getByText('Verified observation · 06:35 NY',{exact:true}).waitFor();
  assert.match(await graph.locator('.bc-scope').innerText(),/inside the box at observation/);
  await graph.getByText('Explore conditions',{exact:true}).click();
  await graph.getByLabel('First breach by observation').selectOption('anyBreach');
  assert.match(await graph.locator('.bc-scope').innerText(),/Any single-sided first breach/);
  await slider.press('Home');await graph.getByText('No earlier windows match at this time.',{exact:true}).waitFor();
  await graph.getByRole('button',{name:'Follow observation'}).click();
  await section.getByText('Timing detail',{exact:true}).click();
  await section.getByText('05:30–06:00 NY · first breach candle opened',{exact:true}).waitFor();
  assert.ok((await section.innerText()).includes('Move farther from next bar open'));
  if(market==='CL'){
    const first=section.locator('.box-close-reference').filter({has:page.getByText('At the first breach · all breach times',{exact:true})});
    assert.match(await first.innerText(),/58\.9% · 129\/219/);assert.match(await first.innerText(),/5\.0% · 11\/219/);
  }
  const original=page.locator('.followup-reading').filter({has:page.getByRole('heading',{name:'After the first breach',exact:true})});
  await original.getByText('Close back inside within 20 minutes',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  const fits=await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1);
  assert.ok(fits,market+' closing card fits the mobile panel');
  assert.ok(await pending.evaluate(el=>el.scrollWidth<=el.clientWidth+1),market+' remaining odds fit on mobile');
  await page.setViewportSize({width:1280,height:720});
  const states=await page.evaluate(async({market,base})=>{
    const {mountBoxClose}=await import(new URL('box-close/card.mjs',base).href);
    const host=document.createElement('div'), card=mountBoxClose(host,market);
    const ctx={record:{contract:market+'1!'},date:'2026-11-27',window:{minute:510,endMinute:960},
      bounds:{upper:100,lower:90,nyResearchMethod:'Own Wide'},asOfMinute:785,clockClose:t=>t===780?105:null};
    async function read(context,signal){card.begin(context);await card.update(context,signal);return host.textContent;}
    const wick={status:'breach',minute:605,observation:{side:'D',signalType:'WICK_ONLY'}};
    return [await read(ctx,wick),await read({...ctx,clockClose:()=>null},wick),
      await read({...ctx,asOfMinute:960,clockClose:t=>t===960?95:null},wick),
      await read({...ctx,asOfMinute:960,clockClose:()=>null},wick),
      await read({...ctx,bounds:{...ctx.bounds,nyResearchMethod:'Custom'}},wick),
      await read({...ctx,date:'2022-01-03'},{status:'waiting'}),
      await read({...ctx,replay:true,asOfMinute:960,clockClose:t=>t===960?95:null},wick),
      host.querySelector('details')?.open];
  },{market,base});
  assert.match(states[0],/wick outside, closed inside/);
  assert.match(states[0],/13:00 NY · Already above the upper edge/);
  assert.match(states[1],/13:00 NY close unverified/);
  assert.match(states[2],/16:00 NY close · Inside the box/);
  assert.match(states[3],/final close unverified/);
  assert.match(states[4],/custom New York box/);
  assert.match(states[5],/No earlier studied boxes/);
  assert.match(states[6],/^Window-open odds/);
  assert.match(states[6],/Review the recorded window.*16:00 NY close · Inside the box/);
  assert.equal(states[7],false);
  const recovery=await page.evaluate(async({market,base})=>{
    const {mountBoxClose}=await import(new URL('box-close/card.mjs',base).href);
    const root=document.createElement('div'),mounted=mountBoxClose(root,market);
    const ctx={record:{contract:market+'1!'},date:'2026-11-27',window:{minute:300,endMinute:510},bounds:{upper:110,lower:90},asOfMinute:452};
    async function show(context,signal){mounted.begin(context);await mounted.update(context,signal);return [root.querySelector('.bc-state').textContent,root.querySelector('article[data-outcome="I"] strong').textContent];}
    return [await show(ctx,{status:'unbreached',minute:450}),await show({...ctx,asOfMinute:460},{status:'gap'}),await show({...ctx,date:'2026-11-28'},{status:'gap'})];
  },{market,base});
  const insideAt0730=(100*counts[1]/counts[5]).toFixed(1)+'%';
  assert.deepEqual(recovery[0],['Verified observation · 07:30 NY',insideAt0730]);
  assert.deepEqual(recovery[1],recovery[0]);assert.match(recovery[2][0],/Window-open reference · 05:00 NY/);
  const inner=await page.evaluate(async({market,base})=>{
    const {mountBoxClose}=await import(new URL('box-close/card.mjs',base).href);
    const root=document.createElement('div'), alert=document.createElement('p');
    const card=mountBoxClose(root,market,undefined,alert);
    const ctx={record:{contract:market+'1!'},date:'2026-11-27',window:{minute:300,endMinute:510},
      bounds:{upper:110,lower:90},asOfMinute:331};
    const touch={minute:330,side:'D',zone:'D',beforeBreach:true};
    const update=async(context,signal)=>{card.begin(context);await card.update(context,signal);return {
      label:alert.textContent, hidden:alert.hidden, scope:root.querySelector('.bc-scope')?.textContent,
      outside:root.querySelector('article[data-outcome="outside"] strong')?.textContent
    };};
    return [await update(ctx,{status:'unbreached',minute:330,touch75:touch,zone75:'D'}),
      await update({...ctx,asOfMinute:346},{status:'unbreached',minute:345,touch75:touch,zone75:'C'}),
      await update({...ctx,asOfMinute:351},{status:'gap'}),
      await update({...ctx,replay:true},{status:'unbreached',minute:330,touch75:touch,zone75:'D'}),
      await update({...ctx,date:'2026-11-28'},{status:'waiting'})];
  },{market,base});
  assert.equal(inner[0].label,'Lower 75% reached at 05:30 NY · '+inner[0].outside+' close outside at touch');
  assert.match(inner[0].scope,/First 75% touch/);
  assert.equal(inner[1].label,inner[0].label);
  assert.match(inner[1].scope,/75% reached by observation · Close in center/);
  assert.deepEqual(inner[2],inner[1]);
  assert.equal(inner[3].hidden,true);assert.equal(inner[4].hidden,true);
  const expansion=page.getByRole('region',{name:'Remaining expansion',exact:true});
  await expansion.getByText(/^Verified checkpoint · 06:30 NY/).waitFor();
  assert.ok((await expansion.locator('.remaining-expansion-status').innerText()).includes(((printed+.09)*100).toFixed(1)+'% AVR printed'));
  const expansionNumbers=await expansion.locator('.remaining-expansion-value strong').allTextContents();
  assert.equal(expansionNumbers.length,2);
  for(const text of expansionNumbers)assert.match(text,/^\d+(\.\d+)?%$/);
  assert.equal(await page.locator('#window-0500 .context-metric:visible').count(),2);
  const expansionSlider=expansion.getByRole('slider');
  await expansionSlider.press('End');
  assert.match(await expansionSlider.getAttribute('aria-valuetext'),/08:30 NY.*100\.0%.*0\.0%/);
  await expansion.getByRole('button',{name:'Latest checkpoint',exact:true}).click();
  assert.match(await expansionSlider.getAttribute('aria-valuetext'),/^06:30 NY/);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await expansion.evaluate(el=>el.scrollWidth<=el.clientWidth+1),market+' expansion graph fits mobile');
  await page.setViewportSize({width:1280,height:720});
  console.log(market+' remaining expansion, verified cutoff, keyboard inspection and mobile sizing verified.');
  console.log(market+' window-open odds, automatic first breach, 20-minute return and mobile timing detail verified.');
}
async function checkTypingTransition(browser) {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  const artRequests = [];
  context.on('request', request => {
    if (new URL(request.url()).pathname.includes('/assets/transitions/')) artRequests.push(request.url());
  });
  try {
    const page = await context.newPage();
    await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin
      ? route.continue() : route.abort());
    // Record actual rendered prefixes even when the browser finishes typing before the test resumes.
    await page.addInitScript(() => {
      window.typedPrefixes = [];
      new MutationObserver(() => {
        const text = document.getElementById('loading-typed');
        if (text?.textContent && text.checkVisibility()) window.typedPrefixes.push(text.textContent);
      }).observe(document, {subtree:true, childList:true, characterData:true});
    });
    let resume;
    const gate = new Promise(resolve => { resume = resolve; });
    const holdStartup = async route => { await gate; await route.continue(); };
    await page.route('**/app-v5.js*', holdStartup);
    await page.goto(base, {waitUntil:'commit'});
    try {
      const title = page.locator('#loading-typed');
      await page.waitForFunction(() => document.getElementById('loading-typed')?.textContent === 'SessionPath center');
      assert.ok(await title.isVisible());
      const brandBounds = await page.locator('.loading-brand').boundingBox();
      assert.ok(brandBounds.width > 1 && brandBounds.height > 1);
      assert.equal(await page.locator('#sessionpath-loading img').count(),0);
      assert.ok(await page.evaluate(() => window.typedPrefixes.some(text => text !== 'SessionPath center' && 'SessionPath center'.startsWith(text))));
    } finally { resume(); }
    await page.locator('#sessionpath-loading').waitFor({state:'hidden',timeout:90000});
    await page.unroute('**/app-v5.js*',holdStartup);
    await page.getByRole('combobox',{name:'Market',exact:true}).selectOption('ES');
    await page.waitForFunction(() => document.getElementById('loading-title')?.dataset.fullTitle === 'S&P 500');
    await page.waitForURL(url => url.pathname.endsWith('/es/') && url.searchParams.get('instrument')==='ES');
    await page.locator('#sessionpath-loading').waitFor({state:'hidden',timeout:90000});
    assert.equal(await page.locator('#loading-typed').textContent(),'S&P 500');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto(base+'?instrument=NQ',{waitUntil:'domcontentloaded'});
    assert.equal(await page.locator('#loading-typed').textContent(),'Nasdaq 100');
    await page.locator('#sessionpath-loading').waitFor({state:'hidden',timeout:90000});
    assert.deepEqual(artRequests,[]);
  } finally {await context.close();}
}
async function checkDiscordMacro(page, market) {
  const desk = page.getByRole('dialog', {name:'Market catalysts'});
  await page.getByRole('button', {name:'News', exact:true}).click();
  const unclassified = desk.getByRole('link', {name:discordUnclassifiedTitle, exact:true});
  await desk.getByRole('link', {name:discordMacroTitles[0], exact:true}).waitFor();
  // An unclassified FinancialJuice message used to be deliberately hidden.
  // All verified headlines must now appear by default on every market.
  await unclassified.waitFor({timeout:10000});
  await desk.getByRole('combobox', {name:'Source', exact:true}).selectOption('financialjuice');
  await unclassified.waitFor();
  for (const title of discordMacroTitles) {
    await desk.getByRole('link', {name:title, exact:true}).waitFor({timeout:10000});
  }
  assert.equal(await desk.locator('.news-category-macro').count(), discordMacroTitles.length, market);
  await desk.getByRole('searchbox').fill('audio');
  assert.equal(await desk.locator('.news-headline').count(),1);
  await desk.getByRole('searchbox').fill('');
  assert.equal(await desk.locator('.news-headline').count(),discordMacroTitles.length+1);
  await page.keyboard.press('Escape');
  await desk.waitFor({state:'hidden'});
}
const discordMacroTitles = [
  'UK SERVICES PMI ACTUAL 50.1 (FORECAST 50.0) $MACRO',
  "ECB's Example: We are watching inflation.",
  'EUROZONE PPI MOM ACTUAL 0.1% $MACRO',
  'EUROZONE PPI YOY ACTUAL 0.2% $MACRO',
  'US CHALLENGER LAYOFFS ACTUAL 1K (FORECAST -) $MACRO',
];
const discordUnclassifiedTitle = 'Morning audio room opens in ten minutes';
function mockDiscordMacro(route) {
  const headers = {
    'access-control-allow-origin': new URL(base).origin,
    'access-control-allow-methods': 'GET, OPTIONS',
    'access-control-allow-headers': 'Authorization',
    'access-control-allow-private-network': 'true',
  };
  if (route.request().method() === 'OPTIONS') return route.fulfill({status:204,headers});
  const ids = ['123456789012345671','123456789012345672','123456789012345673','123456789012345673','123456789012345674'];
  ids.push('123456789012345675');
  const records = [...discordMacroTitles, discordUnclassifiedTitle].map((title,i) => {
    const part = i === 3 ? 1 : 0;
    return {
      id: 'financialjuice:discord:'+ids[i]+':'+part, source:'financialjuice', transport:'discord',
      title, url:'https://discord.com/channels/123456789012345676/123456789012345677/'+ids[i]+'#headline-'+part,
      publishedAt:'2026-11-27T11:30:00.000Z', receivedAt:'2026-11-27T11:35:00.000Z',
    };
  });
  const packet = {version:1, status:{connected:true}, baseline:true, records};
  return route.fulfill({headers,contentType:'text/event-stream',body:'event: feed\ndata: '+JSON.stringify(packet)+'\n\n'});
}
async function checkCandleChart(page,chart,market,open) {
  const size=await chart.evaluate(el=>({width:el.getBoundingClientRect().width,
    grid:el.parentElement.querySelector('.session-board-grid').getBoundingClientRect().width,
    height:el.querySelector('svg').getBoundingClientRect().height}));
  assert.ok(size.width>=size.grid-2 && size.height>=310,market+' chart spans both columns');
  const dialog=chart.locator('dialog');
  const tick={CL:.01,NQ:.25,ES:.25,GC:.1}[market];
  const price=n=>Number((open+n*tick).toFixed(3));
  const key='private-chart-browser-test-only-000000000';
  let requests=0;
  const pattern='https://sessionpath-personal.jjj-jason2345.workers.dev/api/candles?**';
  await page.route(pattern,route=>{
    const req=route.request(),url=new URL(req.url());
    assert.equal(req.headers().authorization,'Bearer '+key);
    assert.equal(url.searchParams.get('market'),market);
    requests++;
    return route.fulfill({json:{schema:'sessionpath.private.candles.v1',market,contract:market+'1!',cutoff:'05:00',
      date:'2026-11-27',through:315,bars:[[305,open,price(4),price(-3),price(2)],[310,price(3),price(5),open,price(1)],
        [315,null,price(3),price(-2),open]]}});
  });
  try {
    await chart.getByRole('button',{name:'Candle data'}).click();
    assert.equal(requests,0);
    await dialog.getByLabel('Private candle read key').fill(key);
    await dialog.getByRole('button',{name:'Connect privately'}).click();
    await dialog.getByText('Private candle feed connected.').waitFor();
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    const pending=page.locator('.pending-continuation');
    await pending.filter({hasText:/Last verified 05:15 NY .*Chart/}).waitFor({timeout:8000});
    assert.equal(await pending.locator('[data-result="pending"]').count(),2);
    const prior=await pending.innerText();
    for(const kind of ['up','down','hlc'])assert.equal(await chart.locator('g.price-candle.'+kind).count(),1);
    assert.equal(await chart.locator('g.price-candle.hlc rect').getAttribute('visibility'),'hidden');
    await chart.locator('summary').click();
    await chart.locator('[data-time]').selectOption('310');
    assert.match(await chart.locator('[data-bar]').innerText(),/05:05–05:10 NY · O /);
    assert.equal(await pending.innerText(),prior,'chart inspection cannot rewrite the observation');
    await chart.getByRole('button',{name:'Latest observation'}).click();
    await chart.locator('summary').click();
    await chart.getByRole('button',{name:'Candle data'}).click();
    await dialog.getByRole('button',{name:'Disconnect private candles'}).click();
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await chart.locator('g.price-candle').count(),0);
    await pending.filter({hasText:/Last verified 05:00 NY .*Checkpoint/}).waitFor({timeout:8000});
    assert.equal(requests,1);
  } finally {await page.unroute(pattern);}
}
async function checkCotPanel(page, market) {
  const packet = JSON.parse(await readFile(resolve('docs/data/cot/cot-positioning.json'), 'utf8'));
  const snapshot = packet.markets[market];
  const dialog = page.getByRole('dialog', {name:'Positioning bias'});
  await page.getByRole('button', {name:'Open tools', exact:true}).click();
  await page.getByRole('button', {name:'Open COT bias', exact:true}).click();
  await dialog.locator('.cot-panel-status').filter({hasText:new RegExp('^' + market + ' · Positions as of')}).waitFor();
  assert.equal(await dialog.locator('.cot-participant').count(), 5);
  await dialog.locator('.cot-open-interest .cot-rank').filter({hasText:/^P\d/}).waitFor();
  assert.equal(await dialog.locator('.cot-rank-legend .cot-rank').count(), 5);
  assert.ok(await dialog.locator('.cot-ratio-grid .cot-rank').first().isVisible());
  await dialog.locator('.cot-participant-details summary').first().click();
  assert.ok(await dialog.getByText('Flow rank · 52 reports', {exact:true}).first().isVisible());
  const link = dialog.getByRole('link', {name:/Download .* history/});
  const url = new URL(await link.getAttribute('href'));
  assert.equal(url.searchParams.get('v'), snapshot.snapshotDate);
  assert.equal(url.pathname.split('/').at(-1), packet.historyWorkbooks[market]);
  const download = await page.request.get(url.href);
  assert.ok(download.ok());
  assert.equal((await download.body()).subarray(0, 4).toString('hex'), '504b0304');
  if (market !== 'CL') {
    const other = market === 'NQ' ? 'ES' : 'NQ';
    await dialog.locator(`button[data-cot-market="${other}"]`).click();
    assert.match(await dialog.locator('.cot-panel-status').innerText(), new RegExp('^' + other + ' ·'));
    assert.equal(await link.getAttribute('href'), url.href);
  }
  await page.route('**/data/cot/cot-positioning.json', route => route.abort());
  try {
    await dialog.getByRole('button', {name:'Reload snapshot'}).click();
    await dialog.getByText(/Reload failed; showing the saved snapshot/).waitFor();
    assert.ok(await link.isVisible());
  } finally { await page.unroute('**/data/cot/cot-positioning.json'); }
  await dialog.getByRole('button', {name:'Close positioning bias'}).click();
  await page.getByRole('button', {name:'Close tools', exact:true}).click();
  console.log(market + ' COT percentiles, workbook and saved-snapshot fallback verified.');
}

async function checkMarket(browser,[market,path,open,avr,prefix]){
  const context=await browser.newContext({timezoneId:'America/New_York',permissions:['clipboard-read','clipboard-write']});
  try {
    const page=await context.newPage();
    await page.clock.setFixedTime(new Date('2026-11-27T11:36:00Z'));
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin===new URL(base).origin || ['blob:','data:'].includes(url.protocol))return route.continue();
      if(url.pathname==='/api/autofill' || url.pathname==='/api/history'){
        const live=url.pathname==='/api/autofill';
        const body=live?{schema:'sessionpath.tradingview.read.v1',status:'waiting',packet:null}:
          {schema:'sessionpath.tradingview.history.v1',status:'unavailable',date:'2026-11-27',packet:null};
        return route.fulfill({json:body,headers:{'access-control-allow-origin':'*'}});
      }
      return route.abort();
    });
    await context.addInitScript(() => sessionStorage.setItem('sessionpath-discord-read-key-v1', 'fictional-browser-test-key-for-sessionpath'));
    await page.route('http://127.0.0.1:4186/v1/financialjuice/events', mockDiscordMacro);
    await page.goto(base+path+'?instrument='+market,{waitUntil:'domcontentloaded'});
    const titles = {CL:'Crude oil',NQ:'Nasdaq 100',ES:'S&P 500',GC:'Gold'};
    assert.equal(await page.locator('#loading-title').getAttribute('aria-label'),titles[market]);
    assert.equal(await page.locator('#sessionpath-loading img').count(),0);
    const card=page.locator('#window-0500');
    const copy=card.getByRole('button',{name:'Copy forecast code'});
    await card.locator('.session-board-source').filter({hasText:/TradingView.*1!.*05:00 NY.*2026-11-27/}).waitFor({timeout:90000});
    assert.equal(await page.locator('.session-board-window:visible').count(),1);
    assert.match(await card.locator('h2').innerText(),/05:00–08:30/);
    const values=await card.locator('.session-board-check dd').evaluateAll(cells=>cells.map(cell=>(cell.querySelector('.forecast-text-readable')??cell).textContent));
    assert.deepEqual(values.map(v=>Number(v.replaceAll(',',''))),[open,avr]);
    const containment=await card.locator('.session-board-containment dd').evaluate(cell=>(cell.querySelector('.forecast-text-readable')??cell).textContent);
    assert.match(containment,/^\d+(\.\d+)?%$/);
    await card.getByText('Mean added range',{exact:true}).waitFor();
    await page.waitForFunction(()=>!document.querySelector('#window-0500 .session-board-export button').disabled);
    await copy.click();
    const code=(await page.evaluate(()=>navigator.clipboard.readText())).trim().split('|');
    assert.ok(code[0].startsWith(prefix),market+' code prefix '+code[0]);
    assert.equal(Number(code[1]),Date.parse('2026-11-27T10:00:00Z'));
    assert.equal(Number(code[2]),Date.parse('2026-11-27T13:30:00Z'));
    assert.equal(Number(code[3]),open);
    const chart=page.locator('#sessionpath-price-chart');
    const chartState=await chart.evaluate(el=>({...el.dataset}));
    assert.equal(chartState.date,'2026-11-27');
    assert.equal(chartState.cutoff,'05:00');
    for(const [name,value] of [['upper',open+Number(code[4])],['lower',open-Number(code[5])],['open',open]]) {
      assert.equal(Number(chartState[name]),value,market+' price chart '+name);
    }
    await checkCandleChart(page,chart,market,open);
    await chart.locator('summary').click();
    await chart.locator('[data-time]').selectOption('435');
    await chart.locator('[data-price]').fill(String(open));
    await chart.locator('[data-price]').press('Tab');
    await chart.locator('[data-breach]').selectOption('DC');
    await chart.locator('[data-first]').selectOption('420');
    await chart.locator('[data-route]').selectOption('returned');
    assert.match(await chart.locator('[data-selection]').innerText(),/What if · 07:15 NY.*inside the box/);
    await chart.locator('[data-close]').filter({hasText:/Outside|No matching earlier windows/}).waitFor();
    assert.match(await chart.locator('[data-condition]').innerText(),/lower outside close at 07:00/);
    await chart.getByRole('button',{name:'Latest observation'}).click();
    await chart.locator('summary').click();
    await copy.click();
    assert.deepEqual((await page.evaluate(()=>navigator.clipboard.readText())).trim().split('|'),code);
    for(const name of ['BBOX return probability','Continuation & first breach','Session paths']){
      assert.ok(await page.getByRole('heading',{name,exact:true}).first().isVisible(),market+' '+name);
    }
    console.log(market+' 05:00 NY, open '+open+', AVR '+avr+', containment and copied code verified.');
    const archive = card.getByRole('combobox',{name:'Forecast archive'});
    assert.equal(await archive.inputValue(),'2022');
    await card.locator('.session-board-volatility').filter({hasText:/recent range/}).waitFor();
    await archive.selectOption('2016');
    await page.locator('.sp-distance-sample[data-archive="2016"]').filter({hasText:/2016-/}).waitFor();
    await card.locator('.session-board-match-count').filter({hasText:/[1-9]\d* before 2022/}).waitFor();
    await copy.click();
    const expanded = (await page.evaluate(()=>navigator.clipboard.readText())).trim().split('|');
    assert.deepEqual(expanded.slice(0,4),code.slice(0,4));
    assert.equal(expanded[10],code[10]);
    assert.notDeepEqual(expanded,code);
    await archive.selectOption('2022');
    await page.locator('.sp-distance-sample[data-archive="2022"]').filter({hasText:/2022-/}).waitFor();
    await card.locator('.session-board-match-count').filter({hasNotText:'before 2022'}).waitFor();
    await copy.click();
    assert.deepEqual((await page.evaluate(()=>navigator.clipboard.readText())).trim().split('|'),code);
    await checkAvrComparison(page,market,card);
    await checkDiscordMacro(page,market);
    await checkBoxEnd(page,market);
    await checkExtensionChat(page,market);
    if(market==='CL') {
      await checkPriorOpeningRange(page);
      await checkComparison(page);
      await checkBboxReturnPath(context);
      await checkReplayReturn(context);
    }
    await checkNextWindowPreview(page,market);
    await checkLondonReminder(page,market);
    if(market!=='GC') await checkCotPanel(page,market);
    await checkNyExtensions(page,market,path);
    if(market==='NQ') await checkRestoredNQArchive(context);
  } finally {await context.close();}
}
(async()=>{
 const dir=await mkdtemp(join(tmpdir(),'sessionpath-release-'));
 let server,browser;
 try{
   await symlink(resolve('docs'),join(dir,'sessionpath'),process.platform==='win32'?'junction':'dir');
   server=spawn(process.env.PYTHON||'python3',['-m','http.server','18763','--bind','127.0.0.1','--directory',dir],{stdio:'ignore'});
   for(let i=0;i<50;i++){try{if((await fetch(base,{method:'HEAD'})).ok)break;}catch{} await new Promise(resolve=>setTimeout(resolve,100));}
   browser=await chromium.launch({channel:'chrome',headless:true});
   await checkTypingTransition(browser);
   for(const sample of cases)await checkMarket(browser,sample);
 }finally{await browser?.close();server?.kill();await rm(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
