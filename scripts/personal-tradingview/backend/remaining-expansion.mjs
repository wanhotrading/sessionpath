import {nyEpoch, PERSONAL_MARKETS} from './validation.mjs';

export function verifiedExpansionCheckpoints(packet, windows) {
  const bars = packet.research_bars;
  const tick = PERSONAL_MARKETS[packet.market];
  if (!Array.isArray(bars) || !tick) return null;
  const anchor = nyEpoch(packet.session_date, '03:00');
  const lastConfirmed = 180 + Math.floor((Date.parse(packet.observed_at) - anchor) / 300000) * 5;
  const range = {};
  for (const snapshot of packet.snapshots) {
    const window = windows[snapshot.cutoff];
    if (!window || !(snapshot.avr > 0)) continue;
    const [start, end] = window;
    const readings = [];
    let high = Math.round(snapshot.range_high / tick);
    let low = Math.round(snapshot.range_low / tick);
    for (let minute = start; minute < end && minute < lastConfirmed; minute += 5) {
      const index = ((minute - 180) / 5) * 3;
      const upper = bars[index];
      const lower = bars[index + 1];
      if (!Number.isSafeInteger(upper) || !Number.isSafeInteger(lower)) break;
      high = Math.max(high, upper);
      low = Math.min(low, lower);
      const at = minute + 5;
      if ((at - start) % 30 === 0) readings.push((high - low) * tick / snapshot.avr);
    }
    if (readings.length) range[snapshot.cutoff] = readings;
  }
  return Object.keys(range).length ? range : null;
}
