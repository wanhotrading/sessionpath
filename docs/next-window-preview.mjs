import {clockLabel} from './window-engine.mjs';
import {nyPositionSelection} from './ny-position-helper.mjs';

const freshnessMs = 480_000;
const cutoffFields = [
  'reference_price', 'open_1930', 'range_high', 'range_low', 'avr',
  'prior_high', 'prior_low', 'asia_high', 'asia_low', 'asia_close',
];

export function nextWindowInputs({market, window, next, record, packet, clock, now, nyClock}) {
  if (!record || packet?.market !== market || packet.source_symbol !== record.contract ||
      packet.session_date !== clock.date || record.date !== clock.date ||
      clock.minute < window.minute || clock.minute >= next.minute) return null;

  const source = packet.next_window_observation;
  const stamp = Date.parse(packet.observed_at);
  if (source?.version !== 1 || source.cutoff !== window.cutoff || source.as_of !== packet.observed_at ||
      !Number.isFinite(stamp) || stamp % 300_000 || stamp > now || now - stamp > freshnessMs) return null;
  const asOf = nyClock(stamp);
  if (asOf.date !== clock.date || asOf.minute < window.minute || asOf.minute >= next.minute) return null;

  const anchor = record.snapshot;
  const checkpoint = packet.snapshots?.find(item => item.cutoff === window.cutoff);
  if (!checkpoint || checkpoint.as_of !== anchor.as_of || cutoffFields.some(key => checkpoint[key] !== anchor[key])) return null;
  const {close, range_high: high, range_low: low, projected_last_hour_rule: rule} = source;
  if (![close, high, low].every(Number.isFinite) || close !== packet.last_price ||
      low <= 0 || close < low - 1e-8 || close > high + 1e-8 ||
      high < anchor.range_high - 1e-8 || low > anchor.range_low + 1e-8) return null;
  if (next.minute === 300 && (!Number.isInteger(rule) || rule < 1 || rule > 5)) return null;

  return {
    date:clock.date, minute:asOf.minute, stamp,
    projected:{
      reference_price:close, range_high:high, range_low:low,
      avr:anchor.avr, open_1930:anchor.open_1930, prior_high:anchor.prior_high, prior_low:anchor.prior_low,
      last_hour_rule:rule, asia_high:anchor.asia_high, asia_low:anchor.asia_low, asia_close:anchor.asia_close,
      london_high:source.london_high, london_low:source.london_low,
    },
  };
}

const price = value => value.toLocaleString('en-US', {maximumFractionDigits:2});

export function projectedNYSelection(projected, basis, mode) {
  const {reference_price:close, asia_close:asiaClose, prior_low:priorLow, prior_high:priorHigh} = projected;
  const [asiaLow, asiaHigh, londonLow, londonHigh] = basis === 'own'
    ? [projected.asia_low, projected.asia_high, projected.london_low, projected.london_high]
    : [priorLow, priorHigh, priorLow, priorHigh];
  if (![asiaClose, close, asiaHigh, asiaLow, londonHigh, londonLow].every(Number.isFinite) ||
      asiaHigh <= asiaLow || londonHigh <= londonLow) return null;
  return nyPositionSelection({
    basis, mode,
    asia:(asiaClose - asiaLow) / (asiaHigh - asiaLow),
    london:(close - londonLow) / (londonHigh - londonLow),
  });
}

export function mountNextWindowPreview(panel, before, next, {readScenario, estimateBox, renderContext, clearContext}) {
  const control = document.createElement('div');
  control.className = 'next-window-control';
  control.hidden = true;
  const button = document.createElement('button');
  button.className = 'quiet next-window-button';
  button.type = 'button';
  button.disabled = true;
  button.textContent = 'Hold to peek ' + next.cutoff + '–' + next.end;
  button.setAttribute('aria-pressed', 'false');
  const status = document.createElement('span');
  status.className = 'next-window-status';
  status.id = panel.id + '-peek-status';
  button.setAttribute('aria-describedby', status.id);
  control.append(button, status);

  const view = document.createElement('section');
  view.className = 'next-window-preview';
  view.id = panel.id + '-peek';
  view.hidden = true;
  view.innerHTML = '<h3></h3><p class="next-window-assumption" role="status"></p>' +
    '<dl class="next-window-levels">' +
    '<div><dt>Projected open</dt><dd data-reading="open"></dd></div>' +
    '<div><dt>Upper box level</dt><dd data-reading="upper"></dd></div>' +
    '<div><dt>Lower box level</dt><dd data-reading="lower"></dd></div></dl>' +
    '<p class="next-window-sample"></p><aside class="forecast-context"></aside>';
  view.querySelector('h3').textContent = next.cutoff + '–' + next.end + ' preview';
  button.setAttribute('aria-controls', view.id);
  before.before(control, view);

  const assumption = view.querySelector('.next-window-assumption');
  const sample = view.querySelector('.next-window-sample');
  const context = view.querySelector('.forecast-context');
  const fields = Object.fromEntries([...view.querySelectorAll('[data-reading]')].map(el => [el.dataset.reading, el]));
  let canPeek = false;
  let held = null;

  function stop() {
    if (held === null) return;
    const previous = held;
    held = null;
    if (typeof previous === 'number' && button.hasPointerCapture(previous)) button.releasePointerCapture(previous);
    delete panel.dataset.peeking;
    view.hidden = true;
    button.setAttribute('aria-pressed', 'false');
    clearContext(context, '');
  }

  function begin(input) {
    if (!canPeek || held !== null) return false;
    const scenario = readScenario();
    if (!scenario) {
      update(true, false);
      return false;
    }
    const {query, projected, minute} = scenario;
    held = input;
    panel.dataset.peeking = 'true';
    view.hidden = false;
    button.setAttribute('aria-pressed', 'true');
    assumption.textContent = 'Based on the ' + clockLabel(minute) + ' NY close. Assumes price and the running range hold through ' + next.cutoff + ' NY.';
    fields.open.textContent = price(query.price);

    let box;
    try { box = estimateBox(query, projected); } catch { box = null; }
    const hasBox = box?.n > 0 && [box.upPoints, box.downPoints, box.coverage].every(Number.isFinite);
    fields.upper.textContent = hasBox ? price(query.price + box.upPoints) : '—';
    fields.lower.textContent = hasBox ? price(query.price - box.downPoints) : '—';
    sample.textContent = hasBox ? 'Stayed within the box ' + (100 * box.coverage).toFixed(1) +
      '% · ' + box.n.toLocaleString() + ' matched days' : 'No box estimate available for these inputs.';
    void renderContext(context, query, {reveal: () => {}});
    return true;
  }

  function update(visible, available) {
    control.hidden = !visible;
    canPeek = visible && available;
    button.disabled = !canPeek;
    const message = visible && !canPeek ? 'Waiting for a verified five-minute range.' : '';
    if (status.textContent !== message) status.textContent = message;
    if (!canPeek) stop();
  }

  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || !begin(event.pointerId)) return;
    try { button.setPointerCapture(event.pointerId); } catch { /* document still handles release */ }
  });
  const release = event => { if (event.pointerId === held) stop(); };
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('keydown', event => {
    if (event.key === 'Escape') stop();
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) begin(event.key);
  });
  button.addEventListener('keyup', event => {
    if (event.key === ' ' || event.key === 'Enter') event.preventDefault();
    if (event.key === held) stop();
  });
  button.addEventListener('blur', () => { if (typeof held === 'string') stop(); });
  window.addEventListener('blur', stop);
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

  return {update};
}
