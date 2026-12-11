// node scripts/build-extension-evidence.mjs PATH_TO_RESEARCH_OUTPUTS
// Store first passages and outside closes as ratios of the frozen box width.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const source = process.argv[2];
if (!source) throw Error('Supply the research outputs directory containing breach-timing-close.');
const read = file => readFile(join(source, file.replace(/^outputs\//, '')));
const audit = JSON.parse(await read('breach-timing-close/Research audit.json'));
async function audited(file) {
  const bytes = await read(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), audit.inputs.find(row => row.path === file)?.sha256, file);
  return JSON.parse(bytes);
}
const destination = new URL('../docs/extension-evidence/', import.meta.url);
await mkdir(destination, {recursive:true});
const nyMethods = ['nyOwnWide', 'nyOwnExact', 'nyPriorWide', 'nyPriorExact'];
const micro = price => Math.round(price * 1e6);
function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}
function encode(date, bars, low, high) {
  const width = high - low, up = [], down = [], closes = [];
  assert.ok(Number.isSafeInteger(width) && width > 0);
  let highest = width - 1, lowest = width - 1;
  let divisor = width;
  function append(series, i, distance) {
    series.push(i, distance);
    divisor = gcd(divisor, Math.abs(distance));
  }
  for (const [i, bar] of bars.entries()) {
    const [, h, l, c] = bar.map(micro);
    const hi = h - low, lo = high - l;
    if (hi > highest) { append(up, i, hi); highest = hi; }
    if (lo > lowest) { append(down, i, lo); lowest = lo; }
    if (c >= high || c <= low) append(closes, i, c >= high ? c - low : c - high);
  }
  for (const series of [up, down, closes]) {
    for (let i = 1; i < series.length; i += 2) series[i] /= divisor;
  }
  return [date, width / divisor, up, down, closes];
}

for (const folder of ['first-breach-study', 'es-first-breach-study', 'gc-first-breach-study']) {
  const base = 'outputs/' + folder + '/';
  const [raw, windows, origin] = await Promise.all(['normalized-sources.json','windows.json','source-audit.json'].map(file => audited(base + file)));
  for (const [market, sourceDays] of Object.entries(raw)) {
    const forecasts = await audited(origin.sources[market].forecastPath);
    const fit = new Map(forecasts.map(item => [item.date + '/' + item.variant, item]));
    const days = new Map(sourceDays.map(day => [day.date, day]));
    const studies = new Map();
    for (const w of windows.filter(row => row.market === market)) {
      const day = days.get(w.date);
      const bars = day.bars.slice((w.start + 270) / 5, (w.end + 270) / 5);
      assert.ok(day.contract === w.contract && bars.length === (w.end - w.start) / 5);
      assert.ok(bars.every(b => b?.length === 4 && b.every(Number.isFinite) && b[1] >= Math.max(b[0],b[3]) && b[2] <= Math.min(b[0],b[3])));
      for (const method of w.start === 510 ? nyMethods : [w.variant]) {
        const f = fit.get(w.date + '/' + method);
        if (!f?.cases && method !== w.variant) continue;
        assert.ok(f?.cases > 0 && f.contract === w.contract && f.mode === 'earlier-only' && f.cohortDates.length === f.cases && f.cohortDates.every(d => d < w.date));
        // Use the published six-decimal edges (the same rounding as the dashboard study).
        const upper = micro(bars[0][0] + Number(f.meanUp.toFixed(6))), lower = micro(bars[0][0] - Number(f.meanDown.toFixed(6)));
        if (method === w.variant) assert.ok(upper === micro(w.upper) && lower === micro(w.lower));
        if (!studies.has(method)) studies.set(method, {schema:1, market, method, start:w.start, end:w.end, rows:[]});
        if (upper > lower) studies.get(method).rows.push(encode(w.date, bars, lower, upper));
      }
    }
    for (const [method, study] of studies) {
      study.rows.sort((a,b) => a[0].localeCompare(b[0]));
      assert.ok(study.rows.every(([date],i,rows) => !i || rows[i-1][0] < date));
      await writeFile(new URL(market + '-' + method + '.json', destination), JSON.stringify(study) + '\n');
      console.log(market, method, study.rows.length, study.rows[0][0], study.rows.at(-1)[0]);
    }
  }
}
