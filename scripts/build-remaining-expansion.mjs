import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {EXPANSION_MINUTES, EXPANSION_PRIOR, EXPANSION_STAGES, EXPANSION_WINDOWS,
  avrBand, emptyExpansionCounts, expansionMinutes, expansionOdds, expansionOutcome,
  expansionStage, validateExpansionStudy} from '../docs/range-expansion/model.mjs';

const archiveRoot = process.argv[2];
if (!archiveRoot) throw Error('Pass the directory that contains the audited outputs folder.');
const sourceFolders = ['first-breach-study', 'es-first-breach-study', 'gc-first-breach-study'];
const markets = ['CL', 'NQ', 'ES', 'GC'];
const developmentStart = '2024-01-01';
const holdoutStart = '2026-01-01';
const blockLength = 10;
const replicates = 2000;
const decisions = Object.keys(EXPANSION_WINDOWS).map(Number);
const candleIndex = minute => (minute + 270) / 5;
const destination = new URL('../docs/range-expansion/', import.meta.url);
const sources = [];
const days = {};
const stageForColumn = decisions.flatMap(start => expansionMinutes(start).slice(0, -1)
  .map(minute => expansionStage(start, minute)));
assert.equal(stageForColumn.length, EXPANSION_MINUTES.length);

for (const name of sourceFolders) {
  const folder = resolve(archiveRoot, 'outputs', name);
  const bytes = await readFile(resolve(folder, 'normalized-sources.json'));
  const archive = JSON.parse(bytes);
  const audit = JSON.parse(await readFile(resolve(folder, 'source-audit.json'), 'utf8'));
  sources.push({archive: name, sha256: createHash('sha256').update(bytes).digest('hex')});
  for (const [market, marketDays] of Object.entries(archive)) {
    assert.equal(marketDays.length, audit.sources[market].normalizedDates);
    assert.ok(!days[market], 'Duplicate archive for ' + market);
    days[market] = marketDays;
  }
}

function encodeDay({avr, bars}) {
  let high = -Infinity;
  let low = Infinity;
  const observed = [];
  if (Number.isFinite(avr) && avr > 0) for (const bar of bars) {
    if (!Array.isArray(bar) || bar.length !== 4 || !bar.every(Number.isFinite)) break;
    const [open, upper, lower, close] = bar;
    if (upper < Math.max(open, close) || lower > Math.min(open, close)) break;
    high = Math.max(high, upper);
    low = Math.min(low, lower);
    observed.push([high, low]);
  }
  return decisions.map(start => {
    const end = EXPANSION_WINDOWS[start];
    const marks = expansionMinutes(start).slice(0, -1);
    const finish = observed[candleIndex(end) - 1];
    if (!finish) return '-'.repeat(marks.length);
    const finalWidth = finish[0] - finish[1];
    return marks.map(minute => {
      let [upper, lower] = observed[candleIndex(minute) - 1];
      // The frozen decision price is available at the window open. Later marks
      // are completed candle closes. The next window's open is never in the label.
      if (minute === start) {
        const open = bars[candleIndex(start)][0];
        upper = Math.max(upper, open);
        lower = Math.min(lower, open);
      }
      const width = upper - lower;
      assert.ok(finalWidth >= width - 1e-8);
      return (3 * avrBand(width / avr) + expansionOutcome((finalWidth - width) / avr)).toString(16);
    }).join('');
  }).join('');
}

function sums() {
  return {n: 0, clock: [0, 0], printed: [0, 0]};
}

function addLoss(sum, clock, printed, y) {
  sum.n++;
  for (let i = 0; i < 2; i++) {
    sum.clock[i] += (clock[i].probability - y[i]) ** 2;
    sum.printed[i] += (printed[i].probability - y[i]) ** 2;
  }
}

function collect() {
  return EXPANSION_STAGES.map(() => ({all: sums(), dates: new Map()}));
}

function scoreGroup(group, date, clock, printed, y) {
  if (!group) return;
  if (!group.dates.has(date)) group.dates.set(date, sums());
  addLoss(group.all, clock, printed, y);
  addLoss(group.dates.get(date), clock, printed, y);
}

function interval(group) {
  const observations = [...group.dates.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) =>
    [value.n, ...value.clock.map((loss, i) => loss - value.printed[i])]);
  if (observations.length < 2 * blockLength) return [null, null];
  const draws = [[], []];
  let seed = 469823;
  for (let draw = 0; draw < replicates; draw++) {
    let observationsDrawn = 0, count = 0;
    const gains = [0, 0];
    while (observationsDrawn < observations.length) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const from = seed % observations.length;
      const length = Math.min(blockLength, observations.length - observationsDrawn);
      for (let i = 0; i < length; i++) {
        const [n, zero, add] = observations[(from + i) % observations.length];
        count += n;
        gains[0] += zero;
        gains[1] += add;
      }
      observationsDrawn += length;
    }
    for (let i = 0; i < 2; i++) draws[i].push(gains[i] / count);
  }
  return draws.map(values => {
    values.sort((a, b) => a - b);
    return [values[Math.floor(.025 * (values.length - 1))], values[Math.floor(.975 * (values.length - 1))]];
  });
}

const rounded = value => Number(value.toFixed(6));
function describe(group, withInterval) {
  const {n, clock, printed} = group.all;
  const bands = withInterval ? interval(group) : [null, null];
  assert.ok(n > 0);
  return {n, dates: group.dates.size, outcomes: clock.map((loss, i) => ({
    timeOnly: rounded(loss / n),
    timeAndPrinted: rounded(printed[i] / n),
    gain: rounded((loss - printed[i]) / n),
    ...(bands[i] ? {gain95: bands[i].map(rounded)} : {}),
  }))};
}

const development = collect(), holdout = collect();
const reports = {}, encoded = {};
for (const market of markets) {
  const rows = days[market].map(day => [day.date, encodeDay(day)]).filter(([, code]) => /[^-]/.test(code));
  rows.sort(([a], [b]) => a.localeCompare(b));
  const prior = EXPANSION_MINUTES.map(() => emptyExpansionCounts());
  const marketHoldout = collect();
  for (const [date, code] of rows) for (const [i, digit] of [...code].entries()) {
    if (digit === '-') continue;
    const number = Number.parseInt(digit, 16);
    const band = Math.floor(number / 3);
    const outcome = number % 3;
    const actual = [Number(outcome === 0), Number(outcome === 2)];
    if (date >= developmentStart) {
      const clock = expansionOdds(prior[i], band, [false, false]);
      if (clock[0]) {
        const printed = expansionOdds(prior[i], band, [true, true]);
        const stage = stageForColumn[i];
        scoreGroup((date < holdoutStart ? development : holdout)[stage], date, clock, printed, actual);
        if (date >= holdoutStart) scoreGroup(marketHoldout[stage], date, clock, printed, actual);
      }
    }
    prior[i][band][outcome]++;
  }
  const complete = decisions.map(start => rows.filter(([, code]) => code[EXPANSION_MINUTES.indexOf(start)] !== '-').length);
  reports[market] = {first: rows[0][0], last: rows.at(-1)[0], completeWindows: complete,
    holdout: marketHoldout.map(group => describe(group, false))};
  encoded[market] = rows;
}

const stages = EXPANSION_STAGES.map((label, i) => {
  const trainingCheck = describe(development[i], true);
  return {label, development: trainingCheck, holdout: describe(holdout[i], true),
    // The test period has no role in picking a filter. The same rule is used
    // for every market, with each probability trained on that market alone.
    usePrinted: trainingCheck.outcomes.map(outcome => (outcome.gain95?.[0] ?? 0) > 0)};
});
const conditioning = stages.map(stage => stage.usePrinted);
for (const market of markets) {
  const study = validateExpansionStudy({version: 1, market, conditioning, rows: encoded[market]}, market);
  await writeFile(new URL(market + '.json', destination), JSON.stringify(study) + '\n');
}

const report = {
  version: 1, observedFrom: '19:30 preceding evening NY', outcomes: ['No further expansion', 'Add at least 25 pp of AVR'],
  checkpointsNY: EXPANSION_MINUTES, rangeBuckets: ['0–<25%', '25–<50%', '50–<75%', '75–<100%', '100%+'],
  test: {developmentStart, holdoutStart, blockLength, replicates, priorEquivalentDates: EXPANSION_PRIOR},
  sources, stages, markets: reports,
};
await writeFile(new URL('validation.json', destination), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(stages));
