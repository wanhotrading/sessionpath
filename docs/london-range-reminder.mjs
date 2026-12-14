import {instruments} from './instrument.mjs';

// 2022 through 15 Oct 2026 (CL/NQ) or 20 Oct (ES/GC), NY time.
// One complete 05:00 continuation-study day per market. Include a day iff
// [03:00,05:00) stayed within [19:30,03:00). First strict wick outside the
// actual 03–05 high or low, counted once in its five-minute bar, starting
// with 05:00–05:05. The last entry counts days still intact at 08:30.
const firstBreaks = {
  CL: [38,17,5,11,5,13,9,3,3,4,1,3,5,1,2,1,2,2,1,3,3,1,0,0,1,1,1,2,0,0,0,0,1,0,1,1,0,0,2,0,0,1,2],
  NQ: [51,15,20,10,15,8,7,10,6,5,10,6,9,8,4,5,4,3,3,3,0,1,3,4,3,8,6,3,4,2,2,1,1,2,1,1,3,1,3,0,0,0,10],
  ES: [55,21,16,16,11,9,5,9,6,6,4,8,7,2,4,7,5,4,3,2,0,8,4,3,3,1,7,5,2,2,1,1,1,1,2,2,1,1,1,0,1,0,6],
  GC: [81,34,30,23,23,19,19,11,12,9,11,8,8,7,5,6,8,7,7,11,6,3,2,5,7,5,4,6,5,2,1,3,1,5,3,4,2,1,3,4,6,1,20],
};

export function breakSample(market, minute) {
  const bins = firstBreaks[market];
  if (!bins || !Number.isInteger(minute) || minute < 300 || minute >= 510 || minute % 5) return null;
  const stillInside = bins.slice((minute - 300) / 5).reduce((a, b) => a + b, 0);
  const broken = stillInside - bins.at(-1);
  return {broken, stillInside, rate:(100 * broken / stillInside).toFixed(1) + '%'};
}

const eps = 1e-8;
const same = (a,b) => Math.abs(a-b) < eps;

function liveRange(market, clock, packet, observation) {
  // nextWindowInputs already checks the market, date, contract, checkpoint,
  // observation freshness and feed timestamp. Never extend a stale reading.
  if (!observation || clock.minute < 300 || clock.minute >= 510 ||
      observation.minute !== 5 * Math.floor(clock.minute / 5) ||
      !(packet?.research_through >= observation.minute) ||
      clock.date <= (['CL','NQ'].includes(market) ? '2026-10-15' : '2026-10-20')) return null;
  const early = packet.snapshots.find(s => s.cutoff === '03:00');
  const late = packet.snapshots.find(s => s.cutoff === '05:00');
  if (!early || !late) return null;
  const {london_high:high, london_low:low, reference_price:close} = observation.projected;
  if (![high,low,close,early.reference_price,late.reference_price].every(Number.isFinite) ||
      !(high > low && low > 0) || [early.reference_price,late.reference_price,close].some(p => p > high+eps || p < low-eps)) return null;

  // range_high/low include the decision open. If 03:00 opened at an
  // extreme we need independent evidence that it existed before the open.
  const past = early.bbox_history;
  const upper = past?.past_high ?? early.range_high;
  const lower = past?.past_low ?? early.range_low;
  if ((!past && same(early.reference_price,upper) && !same(early.asia_high,upper)) ||
      (!past && same(early.reference_price,lower) && !same(early.asia_low,lower)) ||
      !same(upper,late.range_high) || !same(lower,late.range_low) ||
      high > upper+eps || low < lower-eps) return null;
  return {high, low, date:clock.date, minute:observation.minute, contract:packet.source_symbol};
}

// A late visitor sees cumulative 03:00–now London extrema. Both must already
// have traded in the 24 bars before 05:00. The existing strict-breach reader
// tests a touch of each known tick level using a half-tick inset on that side.
async function verifyEarlyRange(historyURL, market, {date,high,low}) {
  const half = instruments[market].tickSize / 2;
  async function touched(side) {
    const url = new URL('/api/followup', historyURL);
    url.search = new URLSearchParams({market,date,cutoff:'03:00',
      upper:(high - (side === 'U' ? half : 0)).toFixed(6),
      lower:(low + (side === 'D' ? half : 0)).toFixed(6)});
    const response = await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(6000)});
    const result = response.ok ? await response.json() : null;
    if (result?.market !== market || result.date !== date || result.cutoff !== '03:00') return null;
    if (result.status === 'unbreached' && result.minute === 300) return false;
    if (result.status === 'breach' && result.observation?.side === side &&
        result.minute > 180 && result.minute <= 300 && result.minute % 5 === 0) return true;
    return null;
  }
  const hits = await Promise.all([touched('U'),touched('D')]);
  return hits.includes(false) ? false : hits.every(hit => hit === true) ? true : null;
}

export function mountLondonReminder(panel, market, historyURL) {
  const alert = document.createElement('div');
  alert.className = 'london-range-reminder';
  alert.setAttribute('role','status');
  alert.hidden = true;
  panel.querySelector('h2').after(alert);
  const title = document.createElement('strong');
  const detail = document.createElement('div');
  const opening = document.createElement('div');
  alert.append(title,detail,opening);
  alert.title = 'The 03:00–05:00 range stayed within the 19:30–03:00 range. A wick beyond either 03:00–05:00 edge counts once per day. A touch alone does not count. Historical sample, 2022–October 2026.';
  let revision = 0, session, frozen, broken = false, lookup;
  return async function update(clock, packet, observation) {
    const run = ++revision;
    const current = liveRange(market,clock,packet,observation);
    if (!current) { alert.hidden = true; return; }
    const {date,contract,high,low,minute} = current;
    const key = date + '|' + contract;
    if (key !== session) {
      session = key;
      frozen = lookup = null;
      broken = false;
    }
    if (broken) { alert.hidden = true; return; }
    if (!frozen && minute === 300) frozen = current;
    if (!frozen) {
      alert.hidden = true;
      if (!lookup || lookup.high !== high || lookup.low !== low || Date.now() >= lookup.retry) {
        lookup = {high, low, retry:Date.now()+60000, result:verifyEarlyRange(historyURL,market,current).catch(() => null)};
      }
      const verified = await lookup.result;
      if (run !== revision || verified === null) return;
      if (!verified) { broken = true; return; }
      frozen = current;
    }
    if (!same(high,frozen.high) || !same(low,frozen.low)) {
      broken = true;
      alert.hidden = true;
      return;
    }
    const time = '0' + Math.floor(minute/60) + ':' + String(minute%60).padStart(2,'0');
    const sample = breakSample(market,minute);
    const start = breakSample(market,300);
    const rate = sample.rate + (sample.stillInside < 20 ? ', small sample' : '');
    const label = market + ' · 03:00–05:00 range intact at ' + time + ' NY';
    if (title.textContent !== label) {
      title.textContent = label;
      detail.textContent = 'On days still intact at ' + time + ', ' + sample.broken + '/' +
        sample.stillInside + ' (' + rate + ') broke either side by 08:30 NY.';
      opening.textContent = 'Inside the 19:30–03:00 range at 05:00' +
        (minute > 300 ? ' · Initial break rate ' + start.rate + ' (' + start.broken + '/' + start.stillInside + ')' : '') + ' · 2022–Oct 2026';
    }
    alert.hidden = false;
  };
}
