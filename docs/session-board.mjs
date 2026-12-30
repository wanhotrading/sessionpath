import { mountForecastArchive, forecastArchiveState, watchForecastArchive, recentVolatility } from './forecast-archive.mjs';
import { mountDashboardTiming } from './bbox-timing/dashboard-window.mjs';
import { mountQuickComparison } from './quick-comparison.mjs?v=avr-comparison-20261204';
import { mountFeedWatermark } from './board-feed-watermark.mjs?v=news-ticker-20261118';
import { cancelForecastTextMotion, revealForecastText } from './forecast-text-motion.mjs?v=market-row-20261118';
import { createSavedCheckpointReader } from './saved-forecast-checkpoints.mjs?v=candle-lookback-20261127';
import { archivedResearchBar, contractSymbol } from './followup-observations.mjs?v=2';
import { mountSessionFollowup } from './session-followup.mjs?v=session-memory-1';
import { mountRemainingExpansion } from './range-expansion/panel.mjs?v=box-chart-1';
import { mountPriceChart } from './box-close/price-chart.mjs?v=distance-1';
import { mountNextWindowPreview, nextWindowInputs } from './next-window-preview.mjs';
import { mountLondonReminder } from './london-range-reminder.mjs';

const windows = [
  { cutoff: '03:00', end: '05:00', minute: 180, endMinute: 300 },
  { cutoff: '05:00', end: '08:30', minute: 300, endMinute: 510 },
  { cutoff: '08:30', end: '16:00', minute: 510, endMinute: 960 },
];

const $ = id => document.getElementById(id);
const marketEmblems = {
  CL: './assets/emblems/cl-acrylic-v1.webp',
  NQ: './assets/emblems/nq-acrylic-v1.webp',
  ES: './assets/emblems/es-acrylic-staging.svg',
};

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

export function snapshotFields(snapshot, window, date, preferences, plan) {
  const up = (snapshot.range_high - snapshot.open_1930) / snapshot.avr;
  const down = (snapshot.open_1930 - snapshot.range_low) / snapshot.avr;
  const range = snapshot.range_high - snapshot.range_low;
  return {
    ...preferences, date, beforeDate: date, startMinute: -270, minute: window.minute,
    raw: window.minute, endMinute: window.endMinute, price: snapshot.reference_price, avr: snapshot.avr,
    printed: range / snapshot.avr, up, down, open1930: snapshot.open_1930,
    rangePosition: range > 0 ? (snapshot.reference_price - snapshot.range_low) / range : null,
    q: (snapshot.reference_price - snapshot.prior_low) / (snapshot.prior_high - snapshot.prior_low),
    rangeHigh: snapshot.range_high, rangeLow: snapshot.range_low,
    location: plan.location, behavior: snapshot.last_hour_behavior || plan.behavior,
  };
}

function newCard(window) {
  // The original context reveal uses this scope to keep each shine local.
  const panel = node('article', 'session-board-window forecast-context-grid');
  panel.id = 'window-' + window.cutoff.replace(':', '');
  const heading = node('h2', '', window.cutoff + '–' + window.end);
  const windowHeading = node('div', 'session-board-window-heading');
  const windowTitle = node('div', 'session-board-window-title');
  const period = node('div', 'session-board-window-period');
  period.append(heading);
  windowTitle.append(period);
  const sourceRow = node('div', 'session-board-source-row');
  const status = node('p', 'session-board-source', 'Awaiting checkpoint');
  status.setAttribute('role', 'status');
  const regime = node('small', 'session-board-volatility');
  regime.title = 'Ten completed NY ranges, normalized by checkpoint price and ranked against this market’s earlier history';
  sourceRow.append(status);
  const archiveRow = node('div', 'session-board-archive-row');
  archiveRow.append(regime);
  const checks = node('dl', 'session-board-check');
  const price = node('dd', '', '—');
  const avr = node('dd', '', '—');
  for (const [label, value] of [['Decision open', price], ['AVR · points', avr]]) {
    const group = node('div');
    group.append(node('dt', '', label), value);
    checks.append(group);
  }
  windowHeading.append(windowTitle, checks);
  const context = node('aside', 'forecast-context');
  const containment = node('dl', 'session-board-containment');
  const containmentLabel = node('dt', '', 'Stayed within the SessionPath box');
  const containmentValue = node('dd', '', '—');
  const containmentSample = node('small', '');
  containmentValue.setAttribute('aria-live', 'polite');
  containment.append(containmentLabel, containmentValue, containmentSample);
  const exportRow = node('div', 'session-board-export');
  const copy = node('button', 'quiet', 'Copy forecast code');
  copy.type = 'button';
  copy.disabled = true;
  const info = node('span', 'session-board-copy-status');
  info.setAttribute('role', 'status');
  const count = node('span', 'session-board-match-count');
  const fallback = node('textarea');
  fallback.hidden = true;
  fallback.readOnly = true;
  fallback.setAttribute('aria-label', heading.textContent + ' TradingView code');
  exportRow.append(copy, count, info, fallback);
  panel.append(windowHeading, sourceRow, archiveRow, containment, context, exportRow);
  panel.hidden = true;
  return { window, panel, windowTitle, period, sourceRow, archiveRow, status, regime, price, avr, context, copy, count, info, fallback, containment, containmentValue, containmentSample, code: '', key: '' };
}

function showContainment(card, result) {
  const hasCases = result?.n > 0 && Number.isFinite(result.coverage);
  const value = hasCases ? (100 * result.coverage).toFixed(1) + '%' : '—';
  if (card.containmentValue.dataset.value !== value) {
    card.containmentValue.dataset.value = value;
    card.containmentValue.textContent = value;
  }
  card.containmentSample.textContent = hasCases ? result.inside + '/' + result.n + ' historical windows' : '';
}

export function mountSessionBoard({ market, nyClock, mainInputPlan, archive, historyURL, parseSaved, preferences, estimate, estimatePreview, applyArchivedNY, renderContext, clearContext, activeWindowChanged, replayMinute, followup, comparison, bboxPanel, readBBoxScenario }) {
  const board = node('section', 'session-board');
  board.id = 'session-board';
  board.setAttribute('aria-label', 'Forecast workspace');
  const actions = node('div', 'session-board-actions');
  const backToday = node('button', 'quiet', 'Back to today');
  backToday.id = 'session-board-back-today';
  backToday.type = 'button';
  backToday.hidden = true;
  backToday.addEventListener('click', () => {
    const replay = $('replay-toggle');
    if (!replay.checked) return;
    replay.checked = false;
    replay.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const sample = $('sample-size');
  const label = sample.closest('label');
  label.firstChild.remove();
  label.classList.add('session-board-sample');
  sample.setAttribute('aria-label', 'Overnight sample');
  actions.append(backToday);
  const archivePicker = mountForecastArchive(market);
  const archiveLabel = node('label', 'session-board-sample');
  archiveLabel.append(archivePicker);
  const cohortNote = node('small', 'session-board-archive-note', 'Archive applies to the box and its code. Supporting studies retain their published samples.');
  cohortNote.hidden = true;

  const grid = node('div', 'session-board-grid');
  const cards = windows.map(newCard);
  for (const [index, card] of cards.entries()) {
    card.expansion = mountRemainingExpansion(market, card.window);
    const next = windows[index + 1];
    if (!next) continue;
    card.preview = mountNextWindowPreview(card.panel, card.containment, next, {
      estimateBox: estimatePreview, renderContext, clearContext,
      readScenario() {
        if (card.panel.hidden || $('replay-toggle').checked) return null;
        const input = previewInputs(card.window, next, card.record);
        if (!input) return null;
        const {projected, date, minute} = input;
        const settings = preferences(next.minute, date, minute);
        const query = snapshotFields(projected, next, date, settings, mainInputPlan(projected));
        return {query, projected, minute};
      },
    });
  }
  const left = node('div', 'session-board-left');
  left.append(...cards.map(card => card.panel));
  if (bboxPanel) left.append(bboxPanel);
  const priceChart = mountPriceChart(market,readBBoxScenario,scheduleUpdate);
  const paths = $('sessions-section');
  const right = node('div', 'session-board-right');
  const followupPanel = node('section', 'research-followup');
  followupPanel.id = 'research-followup';
  right.append(paths, followupPanel);
  const quickComparison = mountQuickComparison(paths, { market, ...comparison });
  paths.addEventListener('sessionpath:comparison-filters', event => quickComparison.setSelection(event.detail));
  if (['CL','NQ','ES'].includes(market)) {
    const timing = node('section');
    followupPanel.before(timing);
    mountDashboardTiming(timing, {market, replay:()=>$('replay-toggle').checked, getLatest:()=>livePacket});
  }
  grid.append(left, right);
  board.append(grid, priceChart.root);
  $('workspace').prepend(board);
  const renderFollowup = mountSessionFollowup(followupPanel, {market, loadResearch: followup.loadResearch, historyURL,onSignal:priceChart.observe});
  const updateLondonReminder = mountLondonReminder(followupPanel, market, historyURL);

  const topbar = document.querySelector('.topbar');
  const brand = topbar.querySelector('.brand');
  brand.href = '#session-board';

  const marketSelect = $('instrument-select');
  const marketPicker = marketSelect.closest('label');
  marketPicker.firstChild.remove();
  marketPicker.classList.add('session-board-market');
  // The picker switches pages and must stay out of the saved analysis inputs.
  marketSelect.removeAttribute('id');
  let emblem = node('span', 'session-board-market-emblem', 'Au');
  if (marketEmblems[market]) {
    emblem = node('img', 'session-board-market-emblem');
    emblem.src = new URL(marketEmblems[market], import.meta.url).href;
    emblem.alt = '';
  }
  emblem.setAttribute('aria-hidden', 'true');
  marketPicker.prepend(emblem);

  const toolsButton = $('workspace-tools-toggle');
  toolsButton.textContent = 'Tools';
  paths.querySelector('.section-heading .button-row').append(toolsButton);
  const toolSettings = node('div', 'session-board-tools-settings');
  const playbook = topbar.querySelector('.top-actions a');
  const help = $('method-btn');
  help.textContent = 'Help';
  const showToolsAfterHelp = () => {
    const helpDialog = $('method-dialog');
    helpDialog.addEventListener('close', () => $('workspace-tools-dialog').showModal(), { once: true });
    $('workspace-tools-dialog').close();
  };
  help.addEventListener('click', showToolsAfterHelp, { capture: true });
  toolSettings.append($('motion-toggle'), help);
  if (playbook) toolSettings.append(playbook);
  $('workspace-tools-dialog').append(toolSettings);
  topbar.replaceChildren(brand);
  mountFeedWatermark(topbar);
  document.body.classList.add('session-board-active');
  $('indicator-section').hidden = true;

  let verifiedDate = '';
  let verifiedContract = '';
  const verifiedSnapshots = new Map();
  let queued = false;
  let archiveDate = '';
  let archiveRecords = [];
  let livePacket;
  let lastHeartbeat;
  let exactCloses = new Map();
  const studyCloses = new Map();
  let replayFeed;
  let replayPrior;
  let requestedReplay = null;
  let appliedNY = '';
  let nyModel;
  let active;
  let saved = null;
  let lookup = null;
  let lastLookup = {key:'', at:0};
  function previewInputs(window, next, record, clock = nyClock(), now = Date.now()) {
    return nextWindowInputs({market, window, next, record, packet:livePacket, clock, now, nyClock});
  }
  const findSaved = createSavedCheckpointReader({endpoint:historyURL, market, parse:parseSaved, windows, lookback:followup.loadPrior});
  function readSaved(clock, expected) {
    const key = clock.date + ':' + expected;
    if (lookup || (lastLookup.key === key && Date.now() - lastLookup.at < 60_000) || document.hidden) return;
    lastLookup = {key, at:Date.now()};
    lookup = findSaved(clock).then(result => {
      if (result) saved = result;
    }).finally(() => {
      lookup = null;
      scheduleUpdate();
    });
  }
  const nyCard = cards.at(-1);
  function sameNYInputs(snapshot,date) {
    return $('ny-date')?.value === date && $('ny-end')?.value === '960' &&
      [['ny-price', snapshot.reference_price], ['ny-avr', snapshot.avr], ['ny-range-high', snapshot.range_high], ['ny-range-low', snapshot.range_low]]
        .every(([id, value]) => $(id)?.value !== '' && Math.abs(Number($(id)?.value) - value) < 1e-7);
  }
  const estimates = new Map();
  function overnightEstimate(record, index, date) {
    const { snapshot } = record;
    const window = windows[index];
    const settings = preferences(window.minute, date);
    const key = JSON.stringify([date, record.contract, snapshot, settings, forecastArchiveState()]);
    if (!estimates.has(key)) {
      const q = snapshotFields(snapshot, window, date, settings, mainInputPlan(snapshot));
      if (estimates.size >= 12) estimates.delete(estimates.keys().next().value);
      estimates.set(key, estimate(q));
    }
    return estimates.get(key);
  }
  function updateFollowup(record, records, index, date, clock, replay) {
    const window = windows[index];
    const card = cards[index];
    if (!record) {
      void updateLondonReminder();
      priceChart.update(null);
      card.expansion.update(null);
      void renderFollowup({record});
      return;
    }
    if (replay && record.contract.endsWith('1!') && replayFeed?.date !== date) {
      const pending = {date};
      replayFeed = pending;
      void findSaved.forDate(date).then(result => {
        Object.assign(pending, result);
        if (replayFeed === pending) scheduleUpdate();
      });
    }
    const historicalFeed = replay ? (replayFeed?.date === date ? replayFeed : null) : (saved?.date === date ? saved : null);
    const knownFeed = historicalFeed?.packet?.source_symbol === record.contract ? historicalFeed.packet : null;
    const packet = !replay && livePacket?.session_date === date && livePacket?.source_symbol === record.contract ? livePacket : knownFeed;
    const matchContract = item => contractSymbol(item?.contract) === contractSymbol(record.contract);
    const priorKey = date + ':' + window.cutoff + ':' + record.contract;
    const prior = [records[index - 1], historicalFeed?.records?.[index - 1], replayPrior?.key === priorKey ? replayPrior.record : null].find(matchContract);
    if (replay && index > 0 && !prior && !record.contract.endsWith('1!') && replayPrior?.key !== priorKey) {
      const pending = {key:priorKey};
      replayPrior = pending;
      void followup.loadPrior({...windows[index - 1], market, date}).then(result => {
        pending.record = result;
        if (replayPrior === pending) scheduleUpdate();
      }).catch(() => {});
    }
    const barAt = record.contract.endsWith('1!') ? null : archivedResearchBar(followup.state.days, followup.state.timeline, {date, contract:record.contract});
    const confirmed = Date.parse(record.snapshot.as_of);
    const exactClose = packet?.endpoint_closes?.[window.cutoff] ?? record.snapshot.endpoint_close ?? (!replay ? exactCloses.get(confirmed) : undefined) ??
      (Date.parse(packet?.observed_at) === confirmed ? packet.last_price : null);
    const through = barAt ? (date === clock.date ? clock.minute : window.endMinute) : packet ? nyClock(Date.parse(packet.observed_at)).minute :
      date === clock.date ? clock.minute : window.endMinute;
    let bounds = null, priorBounds = null;
    try {
      if (prior) priorBounds = overnightEstimate(prior, index - 1, date)?.bounds;
      bounds = index < 2 ? overnightEstimate(record, index, date)?.bounds :
        cards[index].code ? followup.bounds(cards[index].code) : null;
    } catch { /* No valid box geometry for this checkpoint. */ }
    const asOfMinute = date===clock.date ? clock.minute : date<clock.date ? window.endMinute : window.minute;
    if (!card.panel.hidden) card.expansion.update({
      date, contract: record.contract, snapshot: record.snapshot, packets: [packet, knownFeed], asOf: asOfMinute, replay
    });
    function clockClose(t) {
      if (t>asOfMinute) return null;
      const fromArchive=barAt?.(t)?.close;
      if (Number.isFinite(fromArchive)) return fromArchive;
      const fromPacket=packet?.endpoint_closes?.[String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')];
      if (Number.isFinite(fromPacket)) return fromPacket;
      const observed=packet?.observed_at ? nyClock(Date.parse(packet.observed_at)) : null;
      if (!packet?.checkpoint_timing && observed?.date===date && observed.minute===t && Number.isFinite(packet?.last_price)) return packet.last_price;
      return studyCloses.get([date,record.contract,t].join('|'));
    }
    const observedRange=!replay && windows[index+1] ? previewInputs(window,windows[index+1],record,clock) : null;
    void updateLondonReminder(clock, packet, window.minute === 300 ? observedRange : null);
    const context={date, window, record, previousRecord:prior, bounds, priorBounds, through, remoteThrough:packet?.research_through, barAt, exactClose, replay, asOfMinute, clockClose,
      rangeObservation:observedRange?{time:observedRange.minute,high:observedRange.projected.range_high,low:observedRange.projected.range_low}:null,
      packets:[packet,knownFeed],year:$('year').value};
    priceChart.update(context);
    context.privateBars=priceChart.verifiedBars(context);
    void renderFollowup(context);
  }
  function refreshNYCode() {
    if (nyCard.panel.hidden || !nyCard.key || !nyCard.record) return;
    const snapshot = nyCard.record.snapshot;
    const verifiedInputs = sameNYInputs(snapshot,nyCard.record.date);
    const archive = forecastArchiveState();
    nyCard.code = archive.status === 'ready' && verifiedInputs && !$('ny-copy')?.disabled ? $('ny-code')?.value || '' : '';
    nyCard.copy.disabled = !nyCard.code;
    const cohortDisplay = $('ny-results')?.querySelector('.ny-cohort strong');
    const older = nyModel?.box?.dates?.filter(day => day < '2022-01-01').length || 0;
    nyCard.count.textContent = nyCard.code && cohortDisplay ? cohortDisplay.textContent + (archive.start === '2016' ? ' · ' + older + ' before 2022' : '') : '';
    if (archive.status !== 'ready') nyCard.info.textContent = archive.status === 'error' ? '2016–2026 archive unavailable' : 'Loading 2016–2026 archive…';
    const q = nyModel?.query;
    const matchesSnapshot = verifiedInputs && cohortDisplay && q?.date === nyCard.record.date && q.minute === 510 && q.endMinute === 960 &&
      [['price', snapshot.reference_price], ['avr', snapshot.avr], ['rangeHigh', snapshot.range_high], ['rangeLow', snapshot.range_low]]
        .every(([key, value]) => Math.abs(q[key] - value) < 1e-7);
    showContainment(nyCard, matchesSnapshot && q.date === $('trading-date').value ? nyModel.box : null);
  }

  function update() {
    queued = false;
    const replay = $('replay-toggle').checked;
    const clock = nyClock();
    const date = replay ? $('trading-date').value : clock.date;
    const ready = document.documentElement.dataset.startup === 'ready';
    backToday.hidden = !replay;
    if (ready && replay && archiveDate !== date) {
      archiveDate = date;
      archiveRecords = windows.map(window => archive({ ...window, market, date }));
    }
    const records = replay ? windows.map((window,index) =>
      requestedReplay?.date === date && requestedReplay.snapshot.cutoff === window.cutoff ? requestedReplay :
        archiveDate === date ? archiveRecords[index] : null) : windows.map(window => {
      const eligible = verifiedDate === date && window.minute <= clock.minute;
      const snapshot = eligible ? verifiedSnapshots.get(window.cutoff) : null;
      return snapshot ? { snapshot, contract: verifiedContract, date } : null;
    });
    const requested = replay ? windows.findIndex(window => window.minute === replayMinute(date)) : -1;
    const expected = Math.max(0, windows.findLastIndex(window => clock.date === date && clock.minute >= window.minute));
    const latest = replay ? (requested >= 0 && records[requested] ? requested : records.findLastIndex(Boolean)) : expected;
    let choice = records[latest] ? {index:latest,date:records[latest].date || date,record:records[latest]} : null;
    if (!replay && !choice && clock.minute >= windows[expected].minute) {
      if (saved?.date === date && saved.index === expected) choice = saved;
      else if (ready) readSaved(clock, expected);
    }
    const selected = choice?.index ?? expected;
    const forecastDate = choice?.date ?? date;
    const activeKey = forecastDate + ':' + selected + ':' + Boolean(choice);
    if (activeKey !== active || cards[selected].panel.hidden) {
      active = activeKey;
      board.dataset.cutoff = windows[selected].cutoff;
      cards[selected].windowTitle.prepend(marketPicker);
      cards[selected].period.append(label);
      cards[selected].archiveRow.prepend(archiveLabel);
      cards[selected].archiveRow.append(cohortNote);
      cards[selected].sourceRow.append(actions);
      cards.forEach((card, index) => {
        card.panel.hidden = index !== selected;
        if (card.panel.hidden) {
          card.preview?.update(false, false);
          cancelForecastTextMotion(card.panel);
        }
      });
      activeWindowChanged(choice ? windows[selected].minute : null, forecastDate);
    }
    {
      const index = selected;
      const card = cards[index];
      const { window } = card;
      const record = choice?.record;
      if (card.preview) {
        const visible = !replay && ready && Boolean(record);
        card.preview.update(visible, visible && Boolean(previewInputs(window, windows[index + 1], record, clock)));
      }
      const settings = preferences(window.minute, forecastDate);
      const archive = forecastArchiveState();
      cohortNote.hidden = archive.start === '2022';
      card.regime.textContent = record ? recentVolatility(record.snapshot, forecastDate) : '';
      const pending = !replay && clock.date === date && clock.minute < window.minute;
      const freshBar = !replay && !record && lastHeartbeat?.date === date && Date.now() - lastHeartbeat.at <= 480_000;
      const key = JSON.stringify([forecastDate, replay, record, settings, archive, ready, pending, freshBar, Boolean(lookup)]);
      const needsNYInputs = index === 2 && record && !sameNYInputs(record.snapshot,forecastDate);
      if (card.key === key && !needsNYInputs) {
        refreshNYCode();
        updateFollowup(record, records, index, forecastDate, clock, replay);
        return;
      }
      cancelForecastTextMotion(card.panel);
      card.key = key;
      card.record = record ? {...record, date:forecastDate} : null;
      card.code = '';
      card.copy.disabled = true;
      card.fallback.hidden = true;
      card.info.textContent = '';
      card.count.textContent = '';
      card.price.textContent = '—';
      card.avr.textContent = '—';
      showContainment(card, null);
      if (!record) {
        card.status.textContent = !ready ? 'Loading research…' : replay ? 'Checkpoint unavailable in archive' :
          pending ? 'Opens at ' + window.cutoff + ' NY · ' + date :
          (freshBar ? 'TradingView connected · ' : '') + (lookup ? 'Checking saved ' : 'No saved ') + window.cutoff + ' NY snapshot' + (lookup ? '…' : ' · ' + date);
        clearContext(card.context, !ready ? 'Loading historical observations…' : 'Compression & expansion will appear with this checkpoint.');
        updateFollowup(record, records, index, forecastDate, clock, replay);
        return;
      }
      const s = record.snapshot;
      card.price.textContent = String(s.reference_price);
      card.avr.textContent = Number(s.avr.toFixed(4)).toString();
      card.status.textContent = (replay ? 'Archive' : record.source?.method === 'confirmed-candle-lookback-v1' ? 'TradingView candle history' : record.saved ? 'Saved TradingView' : 'TradingView') + ' · ' + record.contract +
        ' · ' + window.cutoff + ' NY' + (record.saved ? ' · ' + forecastDate : '');
      const q = snapshotFields(s, window, forecastDate, settings, mainInputPlan(s));
      void renderContext(card.context, q, {
        reveal: () => revealForecastText(card.panel),
        addComparison: quickComparison.addAvrButton,
      }).then(() => {
        if (card.key === key) card.context.querySelector('.context-metrics')?.after(card.expansion.root);
      });
      if (archive.status !== 'ready') card.info.textContent = archive.status === 'error' ? '2016–2026 archive unavailable' : 'Loading 2016–2026 archive…';
      if (index < 2 && archive.status === 'ready') {
        try {
          const result = overnightEstimate(record, index, forecastDate);
          card.code = result.code;
          const older = result.dates?.filter(day => day < '2022-01-01').length || 0;
          if (result.count) card.count.textContent = result.count.toLocaleString() + ' matched cases' + (archive.start === '2016' ? ' · ' + older + ' before 2022' : '');
          showContainment(card, result);
        } catch { card.info.textContent = 'Forecast code unavailable'; }
        card.copy.disabled = !card.code;
      } else if (index === 2 && (needsNYInputs || !record.forwarded && (replay || record.saved))) {
        const nyKey = JSON.stringify([forecastDate, replay, Boolean(record.saved), s]);
        if (nyKey !== appliedNY || !sameNYInputs(s,forecastDate)) {
          appliedNY = nyKey;
          applyArchivedNY(s, forecastDate, {verified:!replay || record.forwarded, saved:Boolean(record.saved)});
        }
      }
    }
    refreshNYCode();
    updateFollowup(choice?.record, records, selected, forecastDate, clock, replay);
  }

  function scheduleUpdate() {
    if (queued) return;
    queued = true;
    queueMicrotask(update);
  }

  document.addEventListener('sessionpath:feed-heartbeat', event => {
    if (event.detail.market !== market) return;
    lastHeartbeat = event.detail;
    scheduleUpdate();
  });
  document.addEventListener('sessionpath:verified-checkpoints', event => {
    if (event.detail.market !== market) return;
    if (verifiedDate && event.detail.session_date < verifiedDate) return;
    livePacket = event.detail;
    const stamp = Date.parse(livePacket.observed_at);
    const observed=nyClock(stamp);
    if (!livePacket.checkpoint_timing && observed.date===livePacket.session_date && observed.minute>180 && observed.minute<=960 && observed.minute%5===0 && Number.isFinite(livePacket.last_price)) {
      studyCloses.set([observed.date,livePacket.source_symbol,observed.minute].join('|'),livePacket.last_price);
      if (studyCloses.size>320) studyCloses.delete(studyCloses.keys().next().value);
    }
    if (livePacket.snapshots.some(s => Date.parse(s.as_of) === stamp) && Number.isFinite(livePacket.last_price)) {
      exactCloses.set(stamp, livePacket.last_price);
      if (exactCloses.size > 6) exactCloses.delete(exactCloses.keys().next().value);
    }
    if (verifiedDate !== event.detail.session_date) {
      verifiedDate = event.detail.session_date;
      verifiedSnapshots.clear();
    }
    verifiedContract = event.detail.source_symbol;
    for (const snapshot of event.detail.snapshots) verifiedSnapshots.set(snapshot.cutoff, snapshot);
    scheduleUpdate();
  });
  document.addEventListener('sessionpath:verified-replay-checkpoint', event => {
    const {date,contract,snapshot} = event.detail || {};
    if (event.detail?.market !== market || !$('replay-toggle').checked || $('trading-date').value !== date ||
        !windows.some(window => window.cutoff === snapshot?.cutoff)) return;
    requestedReplay = {date,contract,snapshot,forwarded:true};
    scheduleUpdate();
  });
  document.addEventListener('sessionpath:forecast-export', event => {
    if (event.detail?.model?.query?.minute !== 510) return;
    nyModel = event.detail.model;
    refreshNYCode();
    scheduleUpdate();
  });
  document.addEventListener('change',event=>{if(!priceChart.root.contains(event.target))scheduleUpdate();},true);
  watchForecastArchive(scheduleUpdate);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleUpdate(); });
  new MutationObserver(scheduleUpdate).observe(document.documentElement, { attributes: true, attributeFilter: ['data-startup'] });
  new MutationObserver(refreshNYCode).observe($('ny-reference'), { subtree: true, childList: true });
  document.addEventListener('sessionpath:recover-checkpoints', event => {
    if (event.detail?.market !== market || document.hidden || $('replay-toggle').checked || lookup) return;
    const clock=nyClock(), index=windows.findLastIndex(w=>w.minute<=clock.minute);
    if(index<0 || (saved?.date===clock.date && saved.index===index)) return;
    lastLookup = {key:'',at:0};
    findSaved.retry(clock.date,index);
    readSaved(clock,index);
  });
  const clockTimer = setInterval(scheduleUpdate, 30_000);
  window.addEventListener('pagehide', event => { if (!event.persisted) clearInterval(clockTimer); });
  for (const card of cards) {
    card.copy.addEventListener('click', async () => {
      if (!card.code) return;
      try {
        await navigator.clipboard.writeText(card.code);
        card.info.textContent = 'Copied';
      } catch {
        card.fallback.hidden = false;
        card.fallback.value = card.code;
        card.fallback.select();
        card.info.textContent = 'Code selected';
      }
    });
  }
  scheduleUpdate();
}
