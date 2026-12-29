import {mountUnreadNews} from './news-queue.mjs?v=brief-20261215';
import {mountNewsTicker, withMarketLabels} from './news-ticker.mjs?v=headline-markets-20261124';
import {createNewsPoller} from './news-poller.mjs?v=juice-paused-20261022';
import {breakingTopic} from './news-breaking.mjs?v=brief-20261215';
import {connectLocalNews, localOrigin, pairedKey, impactText} from './news-local.mjs?v=brief-20261215';
import {NEWS_SOURCES, loadNewsSource, safeNewsURL, formatNewsTime} from './news-feed.mjs?v=brief-20261215';
import {createNewsAlertState, collectNewsAlerts, serializeNewsAlertState} from './news-alerts.mjs?v=brief-20261215';
import {createNewsWhistle} from './news-whistle.mjs?v=recorded-twitter-20261023';
import {prepareTraditionalNews, traditionalNewsText, matchesNewsSearch} from './news-traditional.mjs?v=20261023';
import {connectDiscordNews,discordConnectionView,DISCORD_SESSION_KEY} from './news-discord.mjs?v=brief-20261215';

const ALERT_PREFS_KEY = 'sessionpath-news-alert-prefs-v1';
const ALERT_STATE_KEY = 'sessionpath-news-alert-seen-v1';
const STALE_MS = 20 * 60_000;
const SOURCE_NAMES = Object.fromEntries(NEWS_SOURCES.map(source => [source.id,source.id === 'wallstreetcn' ? 'WallstreetCN · 華爾街見聞' : source.name]));
const ACTIVE_SOURCE_COUNT = NEWS_SOURCES.filter(source => !source.paused).length;
function filterDisplayNews(items, filters) {
  return items.filter(item => (filters.source === 'all' || item.source === filters.source) && matchesNewsSearch(item,filters.search));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function displayNewsHeadline(item) {
  return withMarketLabels(traditionalNewsText(item), item.markets);
}

function storedJSON(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}

function safeHeadlineUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function newsTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Time unavailable';
  try { return formatNewsTime(value); }
  catch {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date(value)) + ' ET';
  }
}

export function setupNewsDesk() {
  if (document.getElementById('news-desk-toggle')) return;
  const ticker = mountNewsTicker();

  const filters = {source:'all', search:''};
  const savedPreferences = storedJSON(ALERT_PREFS_KEY);
  const preferences = {alerts: savedPreferences?.alerts !== false, sound: savedPreferences?.sound !== false};
  let alertState = createNewsAlertState(storedJSON(ALERT_STATE_KEY), {resume:true});
  const whistle = createNewsWhistle();
  let reopenUnread = false;
  const storedAudit = storedJSON('sessionpath-news-audit-v1');
  let audit = Array.isArray(storedAudit) ? storedAudit.filter(entry => !['abcnews','financialjuice'].includes(entry.analysis?.source_name)).slice(-300) : [];
  let feed = null;
  let poller = null;
  let lastWhistleAt = 0;
  let lastListSignature = null;
  let loading = false;
  let failed = false;
  let backdropPointerDown = false;
  let discord = null;
  let discordReadKey = '';
  let discordState = 'disconnected';
  try {discordReadKey=sessionStorage.getItem(DISCORD_SESSION_KEY) || '';}catch{}

  let privateKey='', stopLocal=null, localConnected=false, pairing=null;
  let hour=null, impacts=new Map(), latestImpact=null;
  try {privateKey=sessionStorage.getItem(pairedKey)||localStorage.getItem(pairedKey)||'';}catch{}
  const {trigger} = ticker;
  const launch=element('button','sp-news-open','News ↗');
  launch.type='button';
  launch.id='world-news-launch';
  launch.title='Open SessionPath World News in a new tab';
  launch.addEventListener('click',()=>window.open(new URL('./world/',import.meta.url).href,'_blank'));
  trigger.textContent='Alerts';
  trigger.parentElement.style.gridTemplateColumns='auto auto minmax(0, 1fr) auto';
  trigger.before(launch);
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'news-desk');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.title = 'All headlines and hourly market briefs';

  const dialog = element('dialog', 'news-desk');
  dialog.id = 'news-desk';
  dialog.setAttribute('aria-labelledby', 'news-desk-title');
  dialog.setAttribute('aria-describedby', 'news-desk-description');

  const header = element('header', 'news-desk-header');
  const heading = element('div', 'news-desk-heading');
  heading.append(element('span', 'eyebrow', 'SESSIONPATH / NEWS'));
  const title = element('h2', '', 'Market catalysts');
  title.id = 'news-desk-title';
  const description = element('p', 'news-desk-description', 'One-minute refresh · FinancialJuice via Discord');
  description.id = 'news-desk-description';
  heading.append(title, description);
  const close = element('button', 'news-desk-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close news');
  header.append(heading, close);

  const controls = element('div', 'news-desk-controls');
  const privateBar=element('div','news-private-bar');
  const connectionLabel=element('span','news-private-state');
  const pair=element('button','news-alert-control','Connect this PC');
  pair.type='button';
  privateBar.append(connectionLabel,pair);
  const brief=element('section','news-hour');
  brief.setAttribute('aria-label','Hourly market brief');
  brief.setAttribute('aria-live','polite');
  const impactPanel=element('section','news-impact');
  impactPanel.hidden=true;
  const options=element('details','news-options');
  const optionsSummary=element('summary','','Sources & alerts');
  options.append(optionsSummary);
  const fields = element('div', 'news-desk-fields');
  const sourceLabel = element('label', '', 'Source');
  const sourceSelect = element('select');
  sourceSelect.id = 'news-source';
  for (const [value, label] of [['all', 'All sources'], ...Object.entries(SOURCE_NAMES)]) {
    const option = element('option', '', label);
    option.value = value;
    sourceSelect.append(option);
  }
  sourceSelect.value = filters.source;
  sourceLabel.append(sourceSelect);
  const searchLabel = element('label', '', 'Find a headline');
  const search = element('input');
  search.id = 'news-search';
  search.type = 'search';
  search.placeholder = 'Oil, CPI, tariffs…';
  search.maxLength = 160;
  search.value = filters.search;
  search.autocomplete = 'off';
  searchLabel.append(search);
  fields.append(sourceLabel, searchLabel);
  const alertControls = element('div', 'news-alert-controls');
  const alertsToggle = element('button', 'news-alert-control');
  alertsToggle.type = 'button';
  alertsToggle.id = 'news-alerts-toggle';
  const soundToggle = element('button', 'news-alert-control');
  soundToggle.type = 'button';
  soundToggle.id = 'news-sound-toggle';
  const testAlert = element('button', 'news-alert-control', 'Test alert');
  testAlert.type = 'button';
  const alertHelp = element('p', 'news-alert-help');
  alertHelp.id = 'news-alert-help';
  for (const button of [alertsToggle, soundToggle, testAlert]) button.setAttribute('aria-describedby', alertHelp.id);
  const exportLog = element('button', 'news-alert-control', 'Export alert log');
  exportLog.type = 'button';
  exportLog.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({format:'sessionpath-news-audit-v1', records:audit.filter(entry => entry.analysis?.source_name !== 'abcnews')}, null, 2)], {type:'application/json'}));
    const link = element('a'); link.href = url; link.download = 'SessionPath-news-alert-log.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  alertControls.append(alertsToggle, soundToggle, testAlert, exportLog);
  options.append(alertControls,alertHelp);
  controls.append(privateBar, options, brief, impactPanel, fields);

  const discordToggle=element('button','news-alert-control','Connect Discord');
  discordToggle.type='button';discordToggle.id='news-discord-toggle';
  discordToggle.setAttribute('aria-expanded','false');
  alertControls.append(discordToggle);
  const discordRetry=element('button','news-alert-control','Retry Discord');
  discordRetry.type='button';discordRetry.hidden=true;discordRetry.id='news-discord-retry';
  discordRetry.addEventListener('click',()=>{if(discord)discord.reconnect();else syncDiscord();});
  alertControls.append(discordRetry);
  const discordForm=element('form','news-discord-connect');
  discordForm.hidden=true;discordForm.id='news-discord-connect';
  const discordLabel=element('label','','Private connection key');
  const discordKey=element('input');discordKey.type='password';discordKey.autocomplete='off';
  discordKey.id='news-discord-key';discordKey.placeholder='Key from your local listener';
  discordKey.spellcheck=false;discordLabel.append(discordKey);
  const discordSubmit=element('button','news-alert-control','Connect');discordSubmit.type='submit';
  const discordCancel=element('button','news-alert-control','Cancel');discordCancel.type='button';
  const discordHelp=element('p','','Connects to the listener on this PC. Use its private connection key, not the Discord bot token. Kept for this tab.');
  discordForm.append(discordLabel,discordSubmit,discordCancel,discordHelp);options.append(discordForm);
  discordToggle.setAttribute('aria-controls',discordForm.id);
  discordCancel.addEventListener('click',()=>{discordForm.hidden=true;discordKey.value='';discordToggle.setAttribute('aria-expanded','false');discordToggle.focus();});
  function disconnect(){
    stopLocal?.();stopLocal=null;localConnected=false;privateKey='';
    hour=null;impacts.clear();latestImpact=null;
    try{localStorage.removeItem(pairedKey);sessionStorage.removeItem(pairedKey);}catch{}
    stopDiscord();discordReadKey='';discordState='disconnected';
    try{sessionStorage.removeItem(DISCORD_SESSION_KEY);}catch{}
    if(feed){feed.items=feed.items.filter(item=>item.transport!=='discord');feed.sources=feed.sources.filter(source=>source.transport!=='discord');}
    unreadQueue.discard(item=>item.transport==='discord'||item.rationale);
    alertState.seen=alertState.seen.filter(e=>e.source!=='financialjuice');
    alertState.sources.financialjuice={initialized:false,watermark:null,lastObservedAt:null};
    saveSeen();
    audit=audit.filter(entry=>entry.analysis?.source_name!=='financialjuice');
    try{localStorage.setItem('sessionpath-news-audit-v1',JSON.stringify(audit.filter(e=>e.analysis?.source_name!=='financialjuice')));}catch{}
    lastListSignature=null;renderBrief();updateTicker();renderAlertControls();scheduleRefresh();if(dialog.open)render();
  }
  window.addEventListener('storage',event=>{
    if(event.key===pairedKey && !event.newValue && privateKey)disconnect();
  });
  pair.addEventListener('click',()=>{
    if(privateKey || discordReadKey){disconnect();return;}
    pairing=window.open(localOrigin+'/pair','_blank','popup,width=460,height=400');
    if(!pairing)connectionLabel.textContent='Allow popups to connect this PC.';
  });
  window.addEventListener('message',event=>{
    const data=event.data;
    if(!pairing || event.source!==pairing || event.origin!==localOrigin || data?.type!=='sessionpath-news-pair' ||
       !/^spn_[\w-]{43}$/.test(data.token))return;
    pairing=null;privateKey=data.token;
    try{(data.remember?localStorage:sessionStorage).setItem(pairedKey,privateKey);}catch{}
    scheduleRefresh();renderBrief();renderAlertControls();
  });
  discordToggle.addEventListener('click',()=>{
    if(discordReadKey || privateKey){disconnect();return;}
    discordForm.hidden=!discordForm.hidden;discordToggle.setAttribute('aria-expanded',String(!discordForm.hidden));
    if(!discordForm.hidden)discordKey.focus();
  });
  discordForm.addEventListener('submit',event=>{
    event.preventDefault();const value=discordKey.value.trim();
    if(value.length<32){discordHelp.textContent='Enter the private connection key from your local listener.';discordKey.focus();return;}
    stopDiscord();discordReadKey=value;try{sessionStorage.setItem(DISCORD_SESSION_KEY,value);}catch{}
    discordKey.value='';discordForm.hidden=true;discordToggle.setAttribute('aria-expanded','false');
    scheduleRefresh();renderBrief();renderAlertControls();
  });

  const sourceStatus = element('div', 'news-source-status');
  options.append(sourceStatus);
  sourceStatus.setAttribute('aria-label', 'Source freshness');
  const toolbar = element('div', 'news-desk-toolbar');
  const status = element('p', 'news-desk-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const refresh = element('button', 'quiet news-refresh', 'Refresh');
  refresh.type = 'button';
  const unreadButton = element('button', 'news-unread-open', 'Unread');
  unreadButton.type = 'button';
  unreadButton.hidden = true;
  toolbar.append(status, unreadButton, refresh);
  const notice = element('p', 'news-desk-notice');
  notice.hidden = true;
  const listArea = element('div', 'news-desk-list-area');
  listArea.setAttribute('aria-label', 'All headlines');
  const footer = element('p', 'news-desk-footer', 'GPT-6.2 Sol · High effort · Market impacts are conditional. Check the original reports.');
  dialog.append(header, controls, toolbar, notice, listArea, footer);
  document.body.append(dialog);

  // A manual popover sits above open dialogs without stealing keyboard focus.
  const toast = element('aside', 'news-alert-toast');
  toast.id = 'news-alert-toast';
  toast.hidden = true;
  toast.setAttribute('popover', 'manual');
  const toastMessage = element('div', 'news-alert-message');
  toastMessage.setAttribute('role', 'status');
  toastMessage.setAttribute('aria-live', 'polite');
  toastMessage.setAttribute('aria-atomic', 'true');
  const toastHeading = element('strong', 'news-alert-heading');
  const toastHeadline = element('strong', 'news-alert-headline');
  const toastDetail = element('p', 'news-alert-detail');
  toastMessage.append(toastHeading, toastHeadline, toastDetail);
  const toastActions = element('div', 'news-alert-actions');
  const toastOpen = element('button', '', 'Open news');
  toastOpen.type = 'button';
  const toastDismiss = element('button', '', 'Close');
  toastDismiss.type = 'button';
  toastDismiss.setAttribute('aria-label', 'Close news alert');
  toastActions.append(toastOpen, toastDismiss);
  toast.append(toastMessage, toastActions);
  document.body.append(toast);
  const modalOrder = [...document.querySelectorAll('dialog[open]')];
  const unreadQueue = mountUnreadNews({
    toast, heading: toastHeading, summary: toastHeadline, detail: toastDetail, trigger, unreadButton,
    newsTime, textFor: displayNewsHeadline, sourceNames: SOURCE_NAMES, safeUrl: safeHeadlineUrl,
    onEmpty: () => { reopenUnread = false; hideToast(); }
  });

  function savePreferences() {
    try { localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(preferences)); } catch {}
    renderAlertControls();
  }

  function saveSeen() {
    const saved=serializeNewsAlertState(alertState);
    saved.seen=saved.seen.filter(e=>e.source!=='financialjuice');
    delete saved.sources.financialjuice;
    try { localStorage.setItem(ALERT_STATE_KEY, JSON.stringify(saved)); } catch {}
  }

  function silenceBaseline() {
    alertState = createNewsAlertState(serializeNewsAlertState(alertState));
  }

  function renderAlertControls() {
    alertsToggle.textContent = preferences.alerts ? 'Alerts on' : 'Alerts off';
    alertsToggle.setAttribute('aria-pressed', String(preferences.alerts));
    soundToggle.textContent = preferences.sound ? (whistle.ready ? 'Tweet sound on' : 'Enable tweet sound') : 'Tweet sound muted';
    soundToggle.setAttribute('aria-pressed', String(preferences.sound));
    trigger.classList.toggle('has-news-alerts', preferences.alerts);
    trigger.title = 'All headlines and hourly market briefs' + (preferences.alerts ? ' · alerts on' : '');
    discordToggle.textContent='Use listener key';discordToggle.hidden=!!privateKey || !!discordReadKey;
    const connection=discordConnectionView({state:discordState,hasKey:Boolean(discordReadKey||privateKey),source:feed?.sources?.find(source=>source.id==='financialjuice')});
    discordRetry.hidden=!connection.canRetry || !!privateKey;
    const discordHint=' FinancialJuice: '+connection.help;
    alertHelp.textContent = preferences.alerts
      ? 'Breaking alerts only. Search and source selection never silence alerts. '+discordHint+(whistle.error?' '+whistle.error:'')
      : 'Alerts are paused. The feed and hourly brief still update.';
    pair.textContent=privateKey||discordReadKey?'Disconnect':'Connect this PC';
    const source=feed?.sources.find(s=>s.id==='financialjuice');
    const count=feed?.items.filter(i=>i.source==='financialjuice').length||0;
    connectionLabel.textContent=discordState==='connected'
      ? 'FinancialJuice · '+count+' headlines'+(source?.latestAt?' · '+newsTime(source.latestAt):'')
      : !privateKey&&!discordReadKey?'FinancialJuice disconnected':'FinancialJuice · '+connection.label;
    connectionLabel.dataset.live=String(discordState==='connected');
  }

  function renderBrief(){
    const headline=element('div','news-brief-meta');
    headline.append(element('strong','','Hourly brief'));
    let text=!privateKey&&!discordReadKey?'Connect this PC for private Discord headlines and hourly summaries.'
      : !localConnected?'Waiting for the private news service on this PC.':'Collecting headlines for the next brief.';
    if(hour){
      const fmt=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit'}).format(t);
      const stale=Date.now()-hour.end>3700000 || !localConnected;
      headline.append(element('span','', (stale?'Saved · ':'')+fmt(hour.end-3600000)+'–'+fmt(hour.end)+' ET'));
      text=hour.brief?.summary||({pending:'Writing the last hour’s brief…',empty:'No headlines arrived in this hour.',limited:'This hour has already been processed.'}[hour.status]||'Brief unavailable for this hour. Raw headlines are still available.');
    }
    brief.replaceChildren(headline,element('p','',text));
    if(hour?.count)brief.append(element('small','',hour.count+(hour.total>hour.count?' of '+hour.total:'')+' headlines · '+hour.sources.map(id=>id==='financialjuice'?'FinancialJuice':id==='wallstreetcn'?'WallstreetCN':SOURCE_NAMES[id]).join(' / ')));
    impactPanel.hidden=!latestImpact;
    if(latestImpact){
      const detail=element('details');detail.open=impactPanel.querySelector('details')?.open??false;
      detail.append(element('summary','','Breaking · '+newsTime(new Date(latestImpact.at).toISOString())+' · '+latestImpact.items[0].title),
        element('p','',impactText(latestImpact)));
      impactPanel.replaceChildren(detail);
    }else impactPanel.replaceChildren();
  }

  function receiveBrief(data){
    hour=data.hour||null;impacts.clear();
    const recent=(data.impacts||[]).filter(e=>Date.now()-e.at<86400000);
    latestImpact=recent[0]??null;
    for(const entry of recent)for(const item of entry.items){
      if(impacts.has(item.id))continue;
      impacts.set(item.id,entry);unreadQueue.impact(item.id,impactText(entry));
    }
    lastListSignature=null;renderBrief();if(dialog.open)render();
  }

  async function unlockSound() {
    if (!preferences.sound) return false;
    const ready = await whistle.unlock();
    renderAlertControls();
    return ready;
  }

  function hideToast() {
    if (typeof toast.hidePopover === 'function' && toast.matches(':popover-open')) toast.hidePopover();
    toast.hidden = true;
  }

  function positionToast() {
    if (toast.hidden) return;
    // A visible popover outside a modal is still inert. Keep it inside the
    // active dialog so its links and dismiss button remain usable.
    const focusedModal = document.activeElement?.closest?.('dialog[open]');
    const toastHost = focusedModal || modalOrder.filter(node => node.open).at(-1) || document.body;
    const popovers = typeof toast.showPopover === 'function';
    if (toast.parentElement !== toastHost) {
      if (popovers && toast.matches(':popover-open')) toast.hidePopover();
      toastHost.append(toast);
    }
    if (popovers) {
      try { if (!toast.matches(':popover-open')) toast.showPopover(); } catch {}
    }
  }

  function showUnread() {
    if (!unreadQueue.hasUnread()) return;
    unreadQueue.show();
    toast.hidden = false;
    positionToast();
  }

  function showAlert(items, {test = false} = {}) {
    if (test) {
      unreadQueue.test(whistle.ready && preferences.sound ? 'Playing the classic Twitter notification.' :
        preferences.sound ? 'Popups are ready. Sound is unavailable in this browser.' : 'Tweet sound is muted.');
      toast.hidden = false;
      positionToast();
    } else {
      if (!preferences.alerts || !items.length) return;
      unreadQueue.enqueue(items);
      if (document.hidden) reopenUnread = true;
      else showUnread();
    }
    if (preferences.sound && (test || Date.now() - lastWhistleAt >= 3000) && whistle.play()) {
      lastWhistleAt = Date.now();
    }
  }

  toastDismiss.addEventListener('click', () => { reopenUnread = false; hideToast(); });
  toastOpen.addEventListener('click', () => { reopenUnread = false; hideToast(); openNews(); });
  unreadButton.addEventListener('click', showUnread);
  alertsToggle.addEventListener('click', () => {
    preferences.alerts = !preferences.alerts;
    silenceBaseline();
    savePreferences();
    if (!preferences.alerts) { reopenUnread = false; hideToast(); }
    else unlockSound();
    refreshNews();
  });
  soundToggle.addEventListener('click', () => {
    if(preferences.sound&&!whistle.ready){unlockSound();return;}
    preferences.sound = !preferences.sound;
    savePreferences();
    if (preferences.sound) unlockSound();
  });
  testAlert.addEventListener('click', async () => {
    await unlockSound();
    showAlert([], {test: true});
  });
  // A normal user interaction unlocks browser audio; no microphone is used.
  function gestureSound(event) {
    if (!preferences.alerts || !preferences.sound || whistle.ready) return;
    if (event.type === 'keydown' && !['Enter', ' ', 'Tab'].includes(event.key)) return;
    unlockSound();
  }
  document.addEventListener('pointerdown', gestureSound, {passive: true});
  document.addEventListener('keydown', gestureSound);
  const modalObserver = new MutationObserver(records => {
    for (const record of records) if (record.target.tagName === 'DIALOG') {
      const index = modalOrder.indexOf(record.target);
      if (index !== -1) modalOrder.splice(index, 1);
      if (record.target.open) modalOrder.push(record.target);
    }
    if (!toast.hidden) positionToast();
  });
  modalObserver.observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});
  renderAlertControls();

  function updateTicker() {
    const reports = feed?.sources || [];
    const connected = reports.some(source => source.status === 'ok');
    const checked = NEWS_SOURCES.filter(source => !source.paused)
      .every(source => reports.some(report => report.id === source.id));
    const items = (feed?.items || [])
      .filter(item => safeHeadlineUrl(item.url) && Date.parse(item.publishedAt) >= Date.now()-86400000)
      .sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
    const seen = new Set();
    const headlines = [];
    for (const item of items) {
      const headline = displayNewsHeadline(item);
      const key = item.eventKey || item.title?.toLocaleLowerCase().trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const source = item.source==='wallstreetcn' ? 'WallstreetCN' : item.source==='cnbc' ? 'CNBC' :
        item.source==='abcnews' ? 'ABC News' : item.source==='official' ? item.sources[0]?.name : item.source==='dot' ? 'Dot' : SOURCE_NAMES[item.source];
      headlines.push((source ? source+' · ' : '')+headline);
      if(headlines.length===6)break;
    }
    ticker.update(headlines, connected ? 'connected' : checked ? 'unavailable' : 'checking');
  }

  function scheduleRefresh() {
    const key=privateKey||discordReadKey;
    if(key && !stopLocal)stopLocal=connectLocalNews(key,{
      onBrief:receiveBrief,
      onSource:result=>{
        if(!Object.hasOwn(SOURCE_NAMES,result.source.id))return;
        result.items=result.items.filter(i=>i.source===result.source.id && safeNewsURL(i.url,i.source));
        receiveSource(result);renderAlertControls();
        if(result.source.id==='wallstreetcn')void prepareTraditionalNews(result).then(()=>{lastListSignature=null;updateTicker();if(dialog.open)render();});
      },
      onState:(online,state)=>{
        localConnected=online;
        if(online){poller?.stop();stopDiscord();discordStatus(state);}
        else {poller?.start();if(privateKey)discordStatus('reconnecting');else syncDiscord();}
        renderBrief();
      }
    });
    if(!privateKey && !localConnected && (preferences.alerts||!document.hidden)){poller?.start();syncDiscord();}
  }
  function stopDiscord(){const previous=discord;discord=null;previous?.stop();}
  function discordStatus(state){
    discordState=state;
    const source=feed?.sources?.find(value=>value.id==='financialjuice' && value.transport==='discord');
    if(source){
      source.status=state==='connected'?'ok':'error';source.fetchedAt=new Date().toISOString();
      source.error=state==='connected'?null:discordConnectionView({state,hasKey:Boolean(discordReadKey||privateKey),source}).help;
    }
    updateTicker();renderAlertControls();if(dialog.open)renderSources();
  }
  function syncDiscord(){
    const wanted=!localConnected && !privateKey && discordReadKey && (preferences.alerts || !document.hidden);
    if(!wanted){stopDiscord();return;}
    if(discord)return;
    discordState='connecting';renderAlertControls();
    try{discord=connectDiscordNews({accessKey:discordReadKey,onResult:result=>{discordState=result.source.status==='ok'?'connected':'waiting';receiveSource(result);renderAlertControls();},onStatus:discordStatus});}
    catch{discordStatus('disconnected');}
  }
  function interruptRefresh() { stopLocal?.();stopLocal=null;localConnected=false;poller?.stop();stopDiscord(); loading = false; }
  function renderSources() {
    sourceStatus.replaceChildren();
    for (const [id, name] of Object.entries(SOURCE_NAMES)) {
      const source = feed?.sources?.find(entry => entry.id === id);
      const config = NEWS_SOURCES.find(entry => entry.id === id);
      const push=source?.transport==='discord';
      const paused = config?.paused === true && !push;
      const checkedMs = Date.parse(source?.fetchedAt || '');
      const old = Number.isFinite(checkedMs) && Date.now() - checkedMs > STALE_MS;
      const unavailable = source?.status === 'error';
      const connection=id==='financialjuice'?discordConnectionView({state:discordState,hasKey:Boolean(discordReadKey||privateKey),source}):null;
      const stale = connection?connection.stale:old || unavailable || failed;
      const card = element('div', 'news-source-card' + (stale ? ' is-stale' : ''));
      card.append(element('span', 'news-source-name', name));
      let label;
      if (connection) label=connection.label;
      else if (push && source.status==='ok') label='Connected · Discord';
      else if (push) label=discordState==='connecting'?'Connecting…':'Reconnecting';
      else if (paused) label = discordReadKey?'Connecting…':'Connect Discord';
      else if (id==='dot' && unavailable) label=source.error;
      else if (id==='wallstreetcn' && unavailable) label='Reconnecting…';
      else if (id==='wallstreetcn' && source?.mode==='rss' && !old) label='Connected · Publisher RSS';
      else if (unavailable || failed) label = 'Refresh unavailable';
      else if (!source) label = loading ? 'Checking…' : 'Not checked yet';
      else if (old) label = 'Last checked over 20 min ago';
      else label = source.status === 'ok' ? 'Connected' : 'Not available';
      card.append(element('span', 'news-source-state', label));
      if (connection) card.title=connection.help;
      else if (paused) card.title='FinancialJuice RSS is paused. Use your local Discord listener.';
      else if (unavailable && source.error) card.title=source.error;
      card.append(element('span','news-source-time',connection?connection.detail:push?'Push from your PC':paused?'RSS requests stopped':`Checks every ${(config?.pollMs || 10000)/1000}s`));
      if (source?.latestAt) card.append(element('span', 'news-source-time', 'Latest ' + newsTime(source.latestAt)));
      if (source?.fetchedAt) card.append(element('span','news-source-time','Checked '+new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(source.fetchedAt))+' ET'));
      sourceStatus.append(card);
    }
  }

  function emptyState(titleText, detailText, retry = false) {
    const empty = element('div', 'news-desk-empty');
    empty.append(element('h3', '', titleText), element('p', '', detailText));
    if (retry) {
      const button = element('button', 'quiet', 'Try again');
      button.type = 'button';
      button.disabled = loading;
      button.addEventListener('click', refreshNews);
      empty.append(button);
    }
    listArea.append(empty);
  }

  function render() {
    renderSources();
    refresh.disabled = poller?.snapshot().pending.length === ACTIVE_SOURCE_COUNT;
    refresh.textContent = refresh.disabled ? 'Checking…' : 'Refresh';
    listArea.setAttribute('aria-busy', String(loading));
    const allFailed = feed?.sources?.length > 0 && feed.sources.every(source => source.status === 'error');
    const partialFailure = feed?.sources?.some(source => source.status === 'error' && source.error!=='Waiting for first Dot scan');
    notice.hidden = !failed && !partialFailure;
    notice.textContent = failed || allFailed
      ? 'Headlines could not be refreshed. Any saved headlines below may be out of date.'
      : 'Some sources are unavailable. Headlines from connected sources are still shown.';

    const rawItems = (Array.isArray(feed?.items) ? feed.items : []).filter(item => item.source !== 'abcnews' || Date.parse(item.publishedAt) >= Date.now()-7*86400000);

    const items = filterDisplayNews(rawItems, filters)
      .filter(item => safeHeadlineUrl(item.url))
      .sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
    const updated = feed?.fetchedAt ? ' · Checked ' + newsTime(feed.fetchedAt) : '';
    const availability = failed || allFailed ? 'Refresh unavailable · ' : partialFailure ? 'Some sources unavailable · ' : '';
    status.textContent = loading && !feed ? 'Loading headlines…'
      : `${availability}${items.length} ${items.length === 1 ? 'headline' : 'headlines'}${updated}`;
    const signature = JSON.stringify([items.map(item=>[item.id,item.title,item.analysis?.event_version]),filters,Boolean(feed),failed,allFailed]);
    if (lastListSignature === signature) return;
    lastListSignature = signature;
    const oldScroll = listArea.scrollTop;
    const expanded = new Set([...listArea.querySelectorAll('li[data-story-id]')].filter(row=>row.querySelector('details[open]')).map(row=>row.dataset.storyId));
    listArea.replaceChildren();

    if (!feed && loading) {
      emptyState('Checking the news desk', 'Checking connected sources.');
      return;
    }
    if (!items.length) {
      if (failed || allFailed) emptyState('News is temporarily unavailable', 'Try again in a moment. Your forecast inputs are unchanged.', true);
      else if (filters.search || filters.source !== 'all') {
        emptyState('No matching headlines', 'Try another keyword or source.');
        const clear = element('button', 'quiet news-clear-filters', 'Clear filters');
        clear.type = 'button';
        clear.addEventListener('click', () => {
          Object.assign(filters, {source: 'all', search: ''});
          sourceSelect.value = 'all';
          search.value = '';

          render();
        });
        listArea.firstElementChild.append(clear);
      } else emptyState('No headlines yet', 'Waiting for the next update from connected sources.');
      return;
    }

    const list = element('ol', 'news-headline-list');
    for (const item of items) {
      const row = element('li', 'news-headline'); row.dataset.storyId = item.id;
      const meta = element('div', 'news-headline-meta');
      meta.append(element('span', 'news-headline-source', SOURCE_NAMES[item.source] || 'News source'));
      const time = element('time', 'news-headline-time', newsTime(item.publishedAt));
      if (Number.isFinite(Date.parse(item.publishedAt))) time.dateTime = item.publishedAt;
      meta.append(time);
      const link = element('a', 'news-headline-link', displayNewsHeadline(item) || 'Open headline');
      link.href = safeHeadlineUrl(item.url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.dir = 'auto';
      const arrow = element('span', 'news-headline-arrow', '↗');
      arrow.setAttribute('aria-hidden', 'true');
      link.append(arrow);
      const categories = element('div', 'news-headline-categories');
      for (const category of ['oil', 'geopolitics', 'indices', 'trump', 'macro']) if (item.categories.includes(category)) {
        categories.append(element('span', 'news-category news-category-' + category, ({oil:'Crude oil',geopolitics:'Geopolitics',indices:'US indices',trump:'Trump policy',macro:'Macro'})[category]));
      }
      row.append(meta, link, categories);
      if(breakingTopic(item))meta.prepend(element('strong','news-flash','Breaking'));
      const impact=impacts.get(item.id);
      if(impact && impact.items.some(i=>i.id===item.id && i.title===item.title)){
        const details=element('details','news-event-details');details.open=expanded.has(item.id);
        details.append(element('summary','','Market & FX impact'),element('p','news-impact-text',impactText(impact)));
        row.append(details);
      }
      if (['dot','official'].includes(item.source)) {
        row.append(element('p','news-event-summary',item.analysis.rationale));
        const evidence=element('div','news-headline-categories');
        for (const src of item.sources) {
          const a=element('a','news-category',src.name);
          a.href=src.url; a.target='_blank'; a.rel='noopener noreferrer';
          evidence.append(a);
        }
        row.append(evidence); list.append(row); continue;
      }
      if(item.source==='abcnews')row.append(element('small','','Headlines supplied by ABCNEWS.com. Copyright © ABC, Inc.'));
      list.append(row);
    }
    listArea.append(list); listArea.scrollTop = oldScroll;
  }

  function receiveSource(result) {
    const id = result.source.id;
    const next = {items:result.items,sources:[result.source],fetchedAt:result.source.fetchedAt};
    const receivedIds = new Set(result.items.map(item => item.id));
    const retained = (feed?.items || []).filter(item =>
      item.source !== id || result.source.status !== 'ok' && !receivedIds.has(item.id));
    const receivedAlerts = collectNewsAlerts(alertState, next, {includeContext:true,maxAgeMs:5*60000});
    alertState = receivedAlerts.state; saveSeen();
    const reports = new Map((feed?.sources || []).map(source=>[source.id,source])); reports.set(id,result.source);
    feed = {items:[...receivedAlerts.items,...retained], sources:[...reports.values()], fetchedAt:next.fetchedAt};
    failed=false;
    const matchedAlerts = receivedAlerts.newItems.filter(item=>safeHeadlineUrl(item.url) && breakingTopic(item))
      .map(item=>({...item,impact:impactText(impacts.get(item.id))}));
    const eligible = new Set(matchedAlerts.map(item=>item.id));
    for (const item of receivedAlerts.items) {
      if (item.source === 'abcnews') continue; // Publisher permits current display, not a permanent archive.
      const previous = audit.findLast(entry=>entry.story_id === item.id);
      if (previous?.headline === item.title) continue;
      audit.push({story_id:item.id,headline:item.title,recorded_at_utc:new Date().toISOString(),analysis:item.analysis,popup_eligible:preferences.alerts && eligible.has(item.id),decision:eligible.has(item.id)?'Eligible for popup':'Silent baseline, duplicate, stale, feed-only or filtered'});
    }
    audit=audit.slice(-300);try{localStorage.setItem('sessionpath-news-audit-v1',JSON.stringify(audit.filter(e=>e.analysis?.source_name!=='financialjuice')));}catch{}
    updateTicker();
    if(dialog.open) render(); showAlert(matchedAlerts);
  }
  function refreshNews() {
    if (!preferences.alerts && document.hidden) return;
    if(localConnected){stopLocal?.();stopLocal=null;localConnected=false;}
    else poller?.refresh();
    scheduleRefresh();renderBrief();
  }
  function openNews() {
    unlockSound();
    for (const openDialog of document.querySelectorAll('dialog[open]')) if (openDialog !== dialog) openDialog.close();
    if (!dialog.open) dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    renderBrief();renderAlertControls();render();
    close.focus({preventScroll: true});
    scheduleRefresh();
  }
  trigger.addEventListener('click', openNews);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded', 'false');
    positionToast();
    scheduleRefresh();
  });
  // The backdrop's event target is the dialog itself. Use its rectangle so a
  // click on the drawer's padding does not accidentally close the drawer.
  function isBackdrop(event) {
    if (event.target !== dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  }
  dialog.addEventListener('pointerdown', event => { backdropPointerDown = isBackdrop(event); });
  dialog.addEventListener('click', event => {
    if (backdropPointerDown && isBackdrop(event)) dialog.close();
    backdropPointerDown = false;
  });
  sourceSelect.addEventListener('change', () => {
    filters.source = sourceSelect.value;
    render();
  });
  search.addEventListener('input', () => { filters.search = search.value; render(); });
  refresh.addEventListener('click', refreshNews);
  window.addEventListener('online', refreshNews);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      reopenUnread ||= !toast.hidden && unreadQueue.hasUnread();
      hideToast();
      if (!preferences.alerts) interruptRefresh();
    }
    else {
      if(dialog.open)render();
      if (reopenUnread && preferences.alerts) showUnread();
      reopenUnread = false;
      scheduleRefresh();
    }
  });
  window.addEventListener('pagehide', () => { hideToast(); interruptRefresh(); saveSeen(); });
  window.addEventListener('pageshow', event => {
    if (event.persisted) refreshNews();
  });
  poller = createNewsPoller({sources:NEWS_SOURCES,loadSource:async (source,options) => prepareTraditionalNews(await loadNewsSource(source,options)),onResult:receiveSource,onActivity:pending=>{
    loading=pending.length>0;
    refresh.disabled=pending.length===ACTIVE_SOURCE_COUNT; refresh.textContent=refresh.disabled?'Checking…':'Refresh';
    listArea.setAttribute('aria-busy',String(loading));
  }});
  refreshNews();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupNewsDesk, {once: true});
else setupNewsDesk();
