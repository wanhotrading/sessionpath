import {nyEpoch, PERSONAL_MARKETS} from './validation.mjs';

const bboxCandleMs = 300_000;
const bboxCandleSide = (close, low, high) => close > high ? 1 : close < low ? -1 : 0;

export function verifiedBBoxReturnPath(packet) {
  const tick = PERSONAL_MARKETS[packet.market];
  const observed = Date.parse(packet.observed_at);
  if (!(tick > 0) || !Number.isFinite(observed)) return null;
  const count = (observed - nyEpoch(packet.session_date, '03:00')) / bboxCandleMs;
  if (!Number.isInteger(count) || count <= 0 || count >= 156) return null;

  // The 05:00 close is still part of the first BBOX check window.
  const cutoff = count >= 66 ? '08:30' : count <= 24 ? '03:00' : '05:00';
  const snapshot = packet.snapshots.find(item => item.cutoff === cutoff) ??
    (cutoff === '08:30' ? packet.snapshots.at(-1) : null);
  if (!snapshot) return null;
  const {prior_low, prior_high} = snapshot;
  const low = Math.round(prior_low / tick);
  const high = Math.round(prior_high / tick);
  const close = Math.round(packet.last_price / tick);
  const bars = packet.research_bars;
  if (!(high > low && low > 0) || bars?.[3 * count - 1] !== close) return null;
  const side = bboxCandleSide(close, low, high);
  if (!side) return null;

  const opening = packet.snapshots.find(item => item.cutoff === '03:00' &&
    item.prior_high === prior_high && item.prior_low === prior_low);
  let earlierOutside = null;
  if (opening) {
    const mask = opening.bbox_history?.earlier_close;
    if (Number.isInteger(mask)) {
      earlierOutside = !!(mask & (side > 0 ? 1 : 2));
    } else if (opening.asia_complete && bboxCandleSide(Math.round(opening.asia_close / tick), low, high) === side) {
      earlierOutside = true;
    } else if (side > 0 ? opening.range_high <= prior_high : opening.range_low >= prior_low) {
      earlierOutside = false;
    }
  }
  const evidence = {as_of:packet.observed_at, prior_low, prior_high, side};
  let outsideSeen = earlierOutside === true;
  let complete = true;
  for (let index = 2; index < 3 * count - 1; index += 3) {
    const earlier = bars[index];
    if (!Number.isSafeInteger(earlier)) {
      complete = false;
      continue;
    }
    const position = bboxCandleSide(earlier, low, high);
    if (position === 0 && outsideSeen) return {...evidence, state:'outside_again'};
    if (position === side) outsideSeen = true;
  }
  // A missing close can hide a return. A proven repeat is still valid across
  // a gap because each of its required closes was actually observed.
  return complete ? {...evidence, state:'still_outside', since:earlierOutside === false ? '19:30' : '03:00'} : null;
}
