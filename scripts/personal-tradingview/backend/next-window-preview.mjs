import {nyEpoch, PERSONAL_MARKETS} from './validation.mjs';
import {lastHourRule} from './recovery.mjs';

const candleMs = 300_000;
const earlyLondonBars = 24;
const londonBars = 66;

export function verifiedNextWindowObservation(packet) {
  const tick = PERSONAL_MARKETS[packet.market];
  const observed = Date.parse(packet.observed_at);
  const count = (observed - nyEpoch(packet.session_date, '03:00')) / candleMs;
  if (!tick || !Number.isInteger(count) || count < 0 || count >= londonBars) return null;

  const lateLondon = count >= earlyLondonBars;
  const cutoff = lateLondon ? '05:00' : '03:00';
  const snapshot = packet.snapshots.find(item => item.cutoff === cutoff);
  if (!snapshot || !Number.isFinite(packet.last_price)) return null;

  const from = lateLondon ? earlyLondonBars : 0;
  const bars = packet.research_bars || [];
  const closeTicks = Math.round(packet.last_price / tick);
  if (count > from && bars[3 * count - 1] !== closeTicks) return null;

  let high = Math.round(snapshot.range_high / tick);
  let low = Math.round(snapshot.range_low / tick);
  let londonHigh = -Infinity;
  let londonLow = Infinity;
  let completeLondon = true;
  for (let index = 0; index < count; index++) {
    const upper = bars[index * 3];
    const lower = bars[index * 3 + 1];
    if (!Number.isSafeInteger(upper) || !Number.isSafeInteger(lower)) {
      if (index >= from) return null;
      completeLondon = false;
      continue;
    }
    high = Math.max(high, upper);
    low = Math.min(low, lower);
    londonHigh = Math.max(londonHigh, upper);
    londonLow = Math.min(londonLow, lower);
  }
  if (closeTicks < low || closeTicks > high) return null;

  const result = {
    version:1, cutoff, as_of:packet.observed_at, close:packet.last_price,
    range_high:high * tick, range_low:low * tick,
  };
  if (lateLondon) {
    if (completeLondon) {
      result.london_high = londonHigh * tick;
      result.london_low = londonLow * tick;
    }
  } else {
    // At 05:00 its prior hour starts with the 04:00 close. Fill the unobserved
    // part of that hour with the latest close in the unchanged-price scenario.
    const hour = Array.from({length:13}, (_, index) => {
      const step = 12 + index;
      return step <= count ? bars[3 * step - 1] * tick : packet.last_price;
    });
    result.projected_last_hour_rule = lastHourRule(hour, snapshot.avr);
  }
  return result;
}
