export const EXPANSION_STEP = 30;
export const EXPANSION_WINDOWS = Object.freeze({180: 300, 300: 510, 510: 960});
export const EXPANSION_STAGES = ['03:00–05:00', '05:00–08:30', '08:30–10:30', '10:30–16:00'];
export const EXPANSION_MINUTES = Object.keys(EXPANSION_WINDOWS).map(Number).flatMap(start =>
  expansionMinutes(start).slice(0, -1));
export const EXPANSION_PRIOR = 50;
export const EXPANSION_MIN_DATES = 30;
const RANGE_EPSILON = 1e-8;

export function expansionMinutes(start) {
  const end = EXPANSION_WINDOWS[start];
  return end ? Array.from({length: 1 + (end - start) / EXPANSION_STEP},
    (_, i) => start + EXPANSION_STEP * i) : [];
}

export function expansionStage(start, minute) {
  if (start === 180) return 0;
  if (start === 300) return 1;
  return minute < 630 ? 2 : 3;
}

export function avrBand(printed) {
  return Math.max(0, Math.min(4, Math.floor((printed + RANGE_EPSILON) / .25)));
}

export function expansionOutcome(added) {
  return added <= RANGE_EPSILON ? 0 : added >= .25 - RANGE_EPSILON ? 2 : 1;
}

export function emptyExpansionCounts() {
  return Array.from({length: 5}, () => [0, 0, 0]);
}

export function expansionOdds(counts, band, conditioned) {
  const overall = counts.reduce((total, group) => total.map((count, i) => count + group[i]), [0, 0, 0]);
  const n = overall.reduce((sum, count) => sum + count, 0);
  if (n < EXPANSION_MIN_DATES) return [null, null];
  const match = counts[band];
  const matched = match.reduce((sum, count) => sum + count, 0);
  return [0, 2].map((outcome, i) => {
    const broad = (overall[outcome] + .5) / (n + 1);
    const useBand = conditioned[i] && matched > 0;
    return {
      probability: useBand ? (match[outcome] + EXPANSION_PRIOR * broad) / (matched + EXPANSION_PRIOR) : broad,
      matched: useBand ? matched : null,
      n,
    };
  });
}

export function validateExpansionStudy(study, market) {
  if (study?.version !== 1 || study.market !== market ||
      !Array.isArray(study.conditioning) || study.conditioning.length !== EXPANSION_STAGES.length ||
      !study.conditioning.every(p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'boolean')) ||
      !Array.isArray(study.rows) || !study.rows.length || study.rows.length > 5000) throw Error('Invalid expansion study');
  for (let i = 0; i < study.rows.length; i++) {
    const row = study.rows[i];
    if (!Array.isArray(row) || row.length !== 2 || !/^\d{4}-\d{2}-\d{2}$/.test(row[0]) ||
        (i > 0 && row[0] <= study.rows[i - 1][0]) || typeof row[1] !== 'string' ||
        row[1].length !== EXPANSION_MINUTES.length || /[^0-9a-e-]/.test(row[1])) throw Error('Invalid expansion study row');
  }
  return study;
}

export function earlierExpansionCounts(study, date, start) {
  const minutes = expansionMinutes(start).slice(0, -1);
  const offsets = minutes.map(minute => EXPANSION_MINUTES.indexOf(minute));
  const result = minutes.map(() => emptyExpansionCounts());
  for (const [day, values] of study.rows) {
    if (day >= date) break;
    for (let i = 0; i < offsets.length; i++) {
      const code = Number.parseInt(values[offsets[i]], 16);
      if (Number.isInteger(code)) result[i][Math.floor(code / 3)][code % 3]++;
    }
  }
  return result;
}

export function expansionObservations({window, date, market, contract, snapshot, packets, asOf, replay}, previous=[]) {
  const printed = (snapshot.range_high - snapshot.range_low) / snapshot.avr;
  if (!Number.isFinite(printed) || printed < 0 || !(snapshot.avr > 0)) return [];
  const expected = Math.floor((Math.min(window.endMinute, asOf) - window.minute) / EXPANSION_STEP);
  let readings = previous.length > 0 ? previous : [printed];
  if (replay) return [printed];
  const opening = Date.parse(snapshot.as_of);
  for (const packet of packets) {
    if (packet?.market !== market || packet.session_date !== date || packet.source_symbol !== contract) continue;
    const received = packet.range_expansion?.[window.cutoff];
    const frozen = packet.snapshots?.find(s => s.cutoff === window.cutoff);
    if (!Array.isArray(received) || !frozen ||
        !['as_of', 'range_high', 'range_low', 'avr'].every(key => frozen[key] === snapshot[key])) continue;
    const observed = Math.floor((Date.parse(packet.observed_at) - opening) / (60_000 * EXPANSION_STEP));
    const length = Math.min(expected, observed, received.length);
    if (!(length >= readings.length)) continue;
    const candidate = [printed, ...received.slice(0, length)];
    if (candidate.every((value, i) => Number.isFinite(value) && value >= 0 &&
        (i === 0 || value >= candidate[i - 1] - RANGE_EPSILON))) readings = candidate;
  }
  return readings.slice(0, Math.max(1, expected + 1));
}
