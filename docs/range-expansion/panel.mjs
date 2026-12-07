import {avrBand, earlierExpansionCounts, EXPANSION_STEP, expansionMinutes, expansionObservations,
  expansionOdds, expansionStage, validateExpansionStudy} from './model.mjs?v=remaining-avr-1';

const files = new Map();
export function loadExpansionStudy(market) {
  if (!files.has(market)) files.set(market, fetch(new URL(market + '.json?v=1', import.meta.url), {
    credentials: 'omit', signal: AbortSignal.timeout(10000),
  }).then(response => {
    if (!response.ok) throw Error('Expansion history unavailable');
    return response.json();
  }).then(study => validateExpansionStudy(study, market)).catch(error => {
    files.delete(market);
    throw error;
  }));
  return files.get(market);
}

const make = (tag, cls, text = '') => {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
};
function shape(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}
const clock = minute => [Math.floor(minute / 60), minute % 60].map(n => String(n).padStart(2, '0')).join(':');
const percent = value => Number.isFinite(value) ? (100 * value).toFixed(1) + '%' : '—';
const format = value => value.toLocaleString('en-US');
const x = (index, length) => 600 * index / (length - 1);
const y = probability => 125 - 120 * probability;

export function mountRemainingExpansion(market, window) {
  const start = window.minute;
  const end = window.endMinute;
  const minutes = expansionMinutes(start);
  const root = make('section', 'remaining-expansion');
  root.hidden = true;
  root.setAttribute('aria-label', 'Remaining expansion');
  const header = make('div', 'remaining-expansion-header');
  const reset = make('button', 'quiet', 'Latest checkpoint');
  reset.type = 'button';
  reset.hidden = true;
  header.append(make('h4', '', 'Remaining expansion'), reset);
  const status = make('p', 'compact-note remaining-expansion-status');
  const metrics = make('div', 'remaining-expansion-metrics');
  const chart = make('div', 'remaining-expansion-chart');
  const yAxis = make('div', 'remaining-expansion-y');
  yAxis.setAttribute('aria-hidden', 'true');
  for (const value of ['100%', '50%', '0%']) yAxis.append(make('span', '', value));
  const svg = shape('svg', {viewBox: '0 0 600 130', preserveAspectRatio: 'none', role: 'slider', tabindex: 0,
    'aria-label': 'Remaining expansion by 30-minute checkpoint', 'aria-orientation': 'horizontal',
    'aria-valuemin': start, 'aria-valuemax': end});
  for (const p of [1, .5, 0]) svg.append(shape('line', {class: 'remaining-expansion-grid', x1: 0, x2: 600, y1: y(p), y2: y(p)}));
  const paths = shape('g', {});
  const cursor = shape('g', {});
  const guide = shape('line', {class: 'remaining-expansion-guide', y1: 5, y2: 125});
  cursor.append(guide);
  svg.append(paths, cursor);
  const series = [['hold', 'No further expansion'], ['add', 'Add ≥25 pp of AVR']].map(([id, label]) => {
    const tile = make('div', 'remaining-expansion-value');
    tile.dataset.outcome = id;
    const title = make('span', '', label);
    const value = make('strong', '', '—');
    const count = make('small', '');
    tile.append(title, value, count);
    metrics.append(tile);
    const solid = shape('path', {class: 'remaining-expansion-line', 'data-outcome': id});
    const projected = shape('path', {class: 'remaining-expansion-line remaining-expansion-reference', 'data-outcome': id});
    const dot = shape('circle', {class: 'remaining-expansion-dot', 'data-outcome': id, r: 4});
    paths.append(solid, projected);
    cursor.append(dot);
    return {label, value, count, solid, projected, dot};
  });
  chart.append(yAxis, svg);
  const timeAxis = make('div', 'remaining-expansion-times');
  timeAxis.setAttribute('aria-hidden', 'true');
  for (const index of [0, Math.floor(minutes.length / 2), minutes.length - 1]) {
    const label = make('span', '', clock(minutes[index]));
    label.style.left = 100 * index / (minutes.length - 1) + '%';
    timeAxis.append(label);
  }
  const detail = make('p', 'compact-note remaining-expansion-detail');
  root.append(header, status, metrics, chart, timeAxis, detail);
  let context, scope = '', study, loading, retryAt = 0, counts, fittedDate, readings = [];
  let points = [], signature = '', selected = null, observed = 0, pointerId = null;

  function showAvailability(message) {
    delete root.dataset.ready;
    status.textContent = message;
    for (const dependent of [metrics, chart, timeAxis, detail, reset]) dependent.hidden = true;
  }

  function select(index) {
    const point = points[index];
    if (!point) return;
    const time = clock(minutes[index]) + ' NY';
    const mode = index > observed ? 'Historical reference' :
      context.replay ? 'Replay snapshot' : index === 0 ? 'Window open' : 'Verified checkpoint';
    status.textContent = mode + ' · ' + time + ' · ' + percent(readings[Math.min(index, observed)]) + ' AVR printed' +
      (index > observed ? ' at latest checkpoint' : '');
    const currentX = x(index, minutes.length);
    guide.setAttribute('x1', currentX);
    guide.setAttribute('x2', currentX);
    series.forEach((line, i) => {
      const estimate = point[i];
      line.value.textContent = percent(estimate?.probability);
      line.count.textContent = minutes[index] === end ? 'Window end' : !estimate ? 'Fewer than 30 earlier dates' :
        estimate.matched === null ? format(estimate.n) + ' earlier dates' :
        format(estimate.matched) + ' matched · ' + format(estimate.n) + ' earlier dates';
      line.dot.style.display = estimate ? '' : 'none';
      if (estimate) {
        line.dot.setAttribute('cx', currentX);
        line.dot.setAttribute('cy', y(estimate.probability));
      }
    });
    reset.hidden = selected === null;
    svg.setAttribute('aria-valuenow', String(minutes[index]));
    svg.setAttribute('aria-valuetext', time + ' · ' + series.map(({label}, i) => label + ' ' + percent(point[i]?.probability)).join(' · '));
  }

  function draw() {
    if (!context || !study) return;
    if (fittedDate !== context.date) {
      counts = earlierExpansionCounts(study, context.date, start);
      fittedDate = context.date;
      signature = '';
    }
    observed = readings.length - 1;
    const bands = readings.map(avrBand);
    const current = bands.join('/');
    if (signature !== current) {
      points = counts.map((count, index) => expansionOdds(count, bands[Math.min(index, observed)],
        study.conditioning[expansionStage(start, minutes[index])]));
      points.push([{probability: 1}, {probability: 0}]);
      signature = current;
      function pathFor(seriesIndex, first, last) {
        let path = '', previous = false;
        for (let i = first; i <= last; i++) {
          const p = points[i][seriesIndex]?.probability;
          if (!Number.isFinite(p)) { previous = false; continue; }
          path += (previous ? 'L' : 'M') + x(i, minutes.length).toFixed(2) + ' ' + y(p).toFixed(2);
          previous = true;
        }
        return path;
      }
      series.forEach((line, i) => {
        line.solid.setAttribute('d', pathFor(i, 0, observed));
        line.projected.setAttribute('d', pathFor(i, observed, points.length - 1));
      });
    }
    if (points.slice(0, -1).every(point => !point[0])) {
      showAvailability('Fewer than 30 earlier dates for this window.');
      return;
    }
    root.dataset.ready = 'true';
    for (const dependent of [metrics, chart, timeAxis, detail]) dependent.hidden = false;
    const expected = start + EXPANSION_STEP * Math.max(0, Math.floor((Math.min(context.asOf, end) - start) / EXPANSION_STEP));
    const late = !context.replay && expected > minutes[observed];
    const deadline = 'By ' + clock(end) + ' NY.';
    detail.textContent = late ? deadline + ' Awaiting the verified ' + clock(expected) + ' checkpoint.' :
      observed === minutes.length - 1 ? 'Window ended at ' + clock(end) + ' NY.' :
      deadline + ' Dashed lines show historical estimates at later checkpoints.';
    select(selected ?? observed);
  }

  function update(next) {
    if (!next) {
      root.hidden = true;
      context = null;
      scope = '';
      delete root.dataset.ready;
      return;
    }
    const {date, contract, snapshot, replay} = next;
    const identity = [date, contract, snapshot.as_of, snapshot.range_low, snapshot.range_high, snapshot.avr, replay].join('|');
    if (identity !== scope) {
      scope = identity;
      readings = [];
      selected = null;
      signature = '';
      points = [];
    }
    context = next;
    readings = expansionObservations({...next, market, window}, readings);
    root.hidden = !readings.length;
    if (!readings.length) {
      delete root.dataset.ready;
      return;
    }
    if (study) {
      draw();
    } else if (!loading && Date.now() >= retryAt) {
      showAvailability('Loading earlier expansion history…');
      loading = loadExpansionStudy(market).then(value => {
        study = value;
        if (context && readings.length) draw();
      }).catch(() => {
        retryAt = Date.now() + 30_000;
        showAvailability('Remaining expansion history is temporarily unavailable.');
      }).finally(() => { loading = null; });
    }
  }

  function explore(index) {
    selected = Math.max(0, Math.min(minutes.length - 1, index));
    select(selected);
  }
  function pointer(event) {
    const rect = svg.getBoundingClientRect();
    if (rect.width) explore(Math.round((event.clientX - rect.left) / rect.width * (minutes.length - 1)));
  }
  svg.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !points.length) return;
    pointerId = event.pointerId;
    svg.setPointerCapture(pointerId);
    svg.focus({preventScroll: true});
    pointer(event);
  });
  svg.addEventListener('pointermove', event => { if (event.pointerId === pointerId) pointer(event); });
  svg.addEventListener('pointerup', event => { if (event.pointerId === pointerId) pointer(event); });
  svg.addEventListener('lostpointercapture', () => { pointerId = null; });
  svg.addEventListener('keydown', event => {
    if (!points.length) return;
    const active = selected ?? observed;
    const next = {ArrowLeft: active - 1, ArrowDown: active - 1, ArrowRight: active + 1,
      ArrowUp: active + 1, Home: 0, End: minutes.length - 1}[event.key];
    if (next !== undefined) {
      event.preventDefault();
      explore(next);
    }
  });
  reset.addEventListener('click', () => { selected = null; svg.focus(); select(observed); });
  return {root, update};
}
