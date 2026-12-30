import {rankFollowup} from './followup-percentiles.mjs';
import {mountContinuation} from './continuation/panel.mjs';
import {mountDistance} from './box-close/outlook.mjs';
import {mountBoxClose} from './box-close/card.mjs?v=box-chart-1';
import {completedEndpointClose, firstCompletedBreach} from './followup-observations.mjs?v=3';

const endpointMetrics = [['hh', 'New running high'], ['ll', 'New running low'], ['both', 'Both new extremes'], ['neither', 'Neither new extreme']];
const breachMetrics = [['return20', 'Close back inside within 20 minutes'], ['reach120', 'Later reach 1.20×'], ['reach130', 'Later reach 1.30×']];
const windows = {180: '03-05', 300: '05-0830', 510: '0830-1600'};
const endpointTitle = {ABOVE_U: 'Previous box closed above U', BELOW_D: 'Previous box closed below D', INSIDE: 'Previous box closed inside'};
const pc = value => Number.isFinite(value) ? (100 * value).toFixed(1) + '%' : '—';
const clock = minute => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function reading(title) {
  const root = element('section', 'followup-reading');
  const heading = element('h3', '', title);
  const detail = element('div');
  root.append(heading, detail);
  return {root, detail, key: ''};
}

function show(group, label, meta = '', metrics = [], outcomes = {}, reached = {}, ranks = {}) {
  const key = JSON.stringify([label, meta, metrics, outcomes, reached, ranks]);
  if (key === group.key) return;
  group.key = key;
  group.detail.replaceChildren(element('p', metrics.length ? 'research-state' : 'followup-status', label));
  if (!metrics.length) return;
  if (meta) group.detail.append(element('p', 'compact-note', meta));
  const grid = element('div', 'research-metrics');
  for (const [id, name] of metrics) {
    const metric = outcomes[id];
    const stat = element('article', 'research-stat');
    stat.append(element('span', '', name));
    if (metric?.available) {
      const value = element('strong', '', pc(metric.probability));
      const rank = ranks[id];
      stat.append(value);
      if (rank) {
        value.dataset.rank = rank.band;
        const percentile = Math.round(rank.percentile * 10) / 10;
        const historical = element('small', 'research-percentile', 'Percentile ' + percentile);
        historical.title = 'Compared with ' + rank.comparisons + ' earlier forecasts for this market, window and result.';
        stat.append(historical);
      }
      const interval = metric.rawInterval?.map(pc).join('–');
      const sample = metric.n > 0 ? `${metric.successes}/${metric.n} observed · 95% raw interval ${interval}` : `${metric.prior.n} broader cases`;
      stat.append(element('small', '', sample));
    } else {
      stat.dataset.status = 'unavailable';
      stat.append(element('strong', '', reached[id] ? 'Already reached' : '—'));
      if (!reached[id]) stat.append(element('small', '', metric?.reason ?? 'No earlier cases'));
    }
    grid.append(stat);
  }
  group.detail.append(grid);
}

const breachStatus = {
  waiting: 'Waiting for the first completed five-minute candle.',
  unavailable: 'Waiting for verified five-minute candle highs and lows.',
  gap: 'Candle history is incomplete. The first breach cannot be verified.',
};

export function mountSessionFollowup(host, {market, loadResearch, historyURL, onSignal}) {
  const live = mountContinuation(market,readFirstBreach);
  const memory=element('section','followup-reading sp-session-memory');
  memory.setAttribute('aria-label','Session memory');
  memory.hidden=true;
  let memoryModule;
  // The optional archive cannot block the primary forecasts or the breach reader.
  function refreshMemory(context,close,run) {
    if(!context.record)memory.hidden=true;
    memoryModule??=import('./session-memory/panel.mjs?v=1').then(m=>m.mountMemory(memory,market,readFirstBreach));
    void memoryModule.then(update=>{if(run===revision)return update(context,close);}).catch(()=>{
      if(run!==revision)return;
      memoryModule=null;
      memory.hidden=!context.record;
      memory.replaceChildren(element('p','compact-note','Session memory unavailable.'));
    });
  }
  const endpoint = reading('At box open · original continuation odds');
  const breach = reading('After the first breach');
  const closing = reading('Inside or outside');
  const touchAlert=element('p','box-ud75-alert');
  touchAlert.hidden=true;
  touchAlert.setAttribute('role','status');
  const distance=element('div','sp-distance'),legacy=element('details','sp-legacy-close'),history=element('div');
  legacy.append(element('summary','','Historical scenarios · 2022–Oct 2026'), touchAlert, history);
  closing.detail.append(distance,legacy);
  const updateDistance=mountDistance(distance,market);
  const boxClose = mountBoxClose(history, market, undefined, touchAlert);
  host.append(element('h2', '', 'Continuation & first breach'), live.root, memory, endpoint.root, breach.root, closing.root);
  let research, revision = 0;
  const readings = new Map();

  function readFirstBreach(date, window, bounds, through) {
    const url = new URL('/api/followup', historyURL);
    const {cutoff, minute, endMinute} = window;
    for (const [name, value] of Object.entries({market, date, cutoff, upper:bounds.upper.toFixed(6), lower:bounds.lower.toFixed(6)})) {
      url.searchParams.set(name, value);
    }
    const key = url.href;
    const cached = readings.get(key);
    if (cached?.terminal || (cached?.through === through && !(cached.retryAt<=Date.now()))) return cached.promise;
    if (readings.size >= 12) readings.delete(readings.keys().next().value);
    const item = {through, terminal:false};
    item.promise = fetch(url, {credentials:'omit', cache:'no-store', signal:AbortSignal.timeout(6000)})
      .then(response => response.ok ? response.json() : null).then(value => {
        if (!value || value.date !== date || value.market !== market || value.cutoff !== cutoff) return {status:'unavailable'};
        const at = value.minute;
        if (['breach','ambiguous','unbreached'].includes(value.status) && (!Number.isInteger(at) || at <= minute || at > endMinute || at % 5)) return {status:'unavailable'};
        if (value.status === 'breach') {
          const x = value.observation;
          if (!['D','U'].includes(x?.side) || !['WICK_ONLY','CLOSE_OUTSIDE'].includes(x.signalType) ||
            !['reach120','reach130'].every(key => typeof x.alreadyReached?.[key] === 'boolean')) return {status:'unavailable'};
        }
        item.terminal = ['breach','ambiguous'].includes(value.status) || value.status === 'unbreached' && at === endMinute;
        return value;
      }).catch(() => ({status:'unavailable'})).then(value=>{
        if (!item.terminal && (value.status!=='unbreached' || value.minute<Math.min(through,endMinute))) item.retryAt=Date.now()+30000;
        return value;
      });
    readings.set(key,item);
    return item.promise;
  }

  return async function render(context) {
    const {date, window, record, bounds, priorBounds, through, remoteThrough, barAt, exactClose, replay} = context;
    const run = ++revision;
    boxClose.begin(context);
    void updateDistance(context,null,true);
    endpoint.root.hidden=window?.minute===180;
    if (!record) {
      refreshMemory(context,null,run);
      void live.update(context);
      show(endpoint, 'Waiting for a verified checkpoint.');
      show(breach, 'Waiting for the SessionPath box.');
      return;
    }
    const {minute, endMinute} = window;
    const id = windows[minute];
    const close = completedEndpointClose(record, minute, barAt, exactClose);
    void live.update(context,close);
    refreshMemory(context,close,run);
    const signal = !bounds ? null : !barAt && Number.isInteger(remoteThrough) && remoteThrough > minute ?
      await readFirstBreach(date, window, bounds, remoteThrough) : firstCompletedBreach({start: minute, end: endMinute, through,
        bounds:{...bounds,open:record.snapshot.reference_price},barAt});
    if (run !== revision) return;
    onSignal?.(context,signal);
    void updateDistance(context,signal);
    void boxClose.update(context, signal);
    const canReadEndpoint = minute > 180 && Number.isFinite(close) && priorBounds;
    const canReadBreach = signal?.status === 'breach';
    if (!canReadEndpoint) show(endpoint, minute === 180 ? 'Starts at the 05:00 checkpoint.' :
      !priorBounds ? 'Waiting for the previous SessionPath box.' : 'Waiting for the verified endpoint close.');
    if (!canReadBreach) {
      const text = signal?.status === 'ambiguous' ? `Both edges broke in the ${clock(signal.minute)} NY candle. The first side is unknown.` :
        signal?.status === 'unbreached' ? `No strict breach through ${clock(signal.minute)} NY.` : breachStatus[signal?.status];
      show(breach, text ?? 'Waiting for the SessionPath box.');
    }
    if (!canReadEndpoint && !canReadBreach) return;

    research ??= loadResearch().catch(error => { research = null; throw error; });
    try {
      const [data, {selectEndpointProbability, selectFirstBreachProbability, FIXED_PRIOR_WEIGHT}, {classifyEndpoint, observeFirstBreach}] = await research;
      if (run !== revision) return;
      if (canReadEndpoint) {
        const state = classifyEndpoint(close, priorBounds.upper, priorBounds.lower);
        const result = selectEndpointProbability(data, {market, window: id, state, asOf: date});
        const training = result.sample.trainingThrough;
        show(endpoint, endpointTitle[state], `${date} · ${clock(minute)}–${clock(endMinute)} NY${training ? ' · Training through ' + training : ''}`, endpointMetrics, result.outcomes, {}, rankFollowup(data, result, FIXED_PRIOR_WEIGHT));
      }
      if (canReadBreach) {
        const observation = signal.observation || observeFirstBreach({window: id, minute: signal.minute, ...bounds, ...signal.bar});
        const result = selectFirstBreachProbability(data, {market, window: id, asOf: date, completionMinute: signal.minute, ...observation});
        const side = observation.side === 'U' ? 'Upper breach' : 'Lower breach';
        const type = observation.signalType === 'WICK_ONLY' ? 'wick outside, closed inside' : 'closed outside';
        show(breach, `${side} · ${type}`, `${date} · ${clock(signal.minute)} NY${replay ? ' · recorded after the checkpoint' : ''}`,
          breachMetrics, result.outcomes, observation.alreadyReached, rankFollowup(data, result, FIXED_PRIOR_WEIGHT));
      }
    } catch {
      if (run !== revision) return;
      if (canReadEndpoint) show(endpoint, 'Continuation probabilities are unavailable.');
      if (canReadBreach) show(breach, 'First-breach probabilities are unavailable.');
    }
  };
}
