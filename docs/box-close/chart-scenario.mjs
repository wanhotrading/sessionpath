import {firstKind, priceSide} from './model.mjs';

// All times are completion times in New York. The archive stores one close side per five minutes.
export function chartScenario({signal, bounds, start, minute, assumed, firstAt}) {
  if (assumed !== 'auto') return {kind:assumed, at:firstAt};
  if (signal?.status === 'ambiguous' && signal.minute <= minute) return {ambiguous:true};
  if (signal?.status === 'breach' && signal.minute <= minute) {
    const kind = firstKind(signal, bounds);
    if (kind) return {kind, at:signal.minute};
  }
  let untouched = start;
  if (signal?.status === 'unbreached') untouched = Math.min(minute, signal.minute);
  if (['breach','ambiguous'].includes(signal?.status) && minute < signal.minute) untouched = minute;
  return {untouched};
}

function matchesRoute(row, start, index, route, side) {
  if (route === 'any') return true;
  const firstIndex = (row[2] - start) / 5 - 1;
  if (firstIndex < 0 || firstIndex > index) return false;
  const firstSide = row[3][0];
  const path = row[6].slice(firstIndex, index + 1);
  const outside = path.indexOf(firstSide);
  if (outside < 0) return false;
  if (route === 'held') return side === firstSide && ![...path].some(s => s !== firstSide);
  const returned = path.indexOf('I', outside + 1);
  if (returned < 0) return false;
  if (route === 'returned') return side === 'I' && [...path.slice(returned)].every(s => s === 'I');
  return route === 'again' && side === firstSide && path.slice(returned + 1).includes(firstSide);
}

export function closingCases(rows, {start, minute, side, scenario, route='any'}) {
  const counts = {U:0, I:0, D:0, n:0};
  if (scenario.ambiguous || minute < start || (minute - start) % 5 ||
      (scenario.kind && (scenario.at > minute || scenario.at <= start))) return counts;
  const index = (minute - start) / 5 - 1;
  const bucket = t => Math.floor((t-1)/30);
  for (const row of rows) {
    const first = row[2];
    if (scenario.known && row[6]?.[(scenario.known.time-start)/5-1] !== scenario.known.side) continue;
    if (scenario.kind) {
      if (!first || first > minute || row[3] !== scenario.kind || bucket(first) !== bucket(scenario.at)) continue;
    } else if (first && first <= scenario.untouched) continue;
    if ((index < 0 ? 'I' : row[6]?.[index]) !== side) continue;
    if (route !== 'any' && (!first || first > minute || !['UC','DC','UW','DW'].includes(row[3]))) continue;
    if (!matchesRoute(row, start, index, route, side)) continue;
    counts[row[1]]++;
    counts.n++;
  }
  return counts;
}

export function bboxScenario({date, minute, price, bounds, snapshot}) {
  if (minute < 185 || minute >= 960 || ![snapshot.prior_low,snapshot.prior_high].every(Number.isFinite) ||
      snapshot.prior_high <= snapshot.prior_low || !(snapshot.avr > 0)) return null;
  const side = price > snapshot.prior_high ? 1 : price < snapshot.prior_low ? -1 : 0;
  if (!side) return {inside:true};
  const position = priceSide(price,bounds);
  return {date, now:minute, observation:minute, anchor:Math.floor(minute/30)*30, end:minute >= 510 ? 960 : 510,
    side, group:position === 'I' ? 3 : (position === 'U') === (side === 1) ? 1 : 2,
    distance:Math.abs(price - (side > 0 ? snapshot.prior_high : snapshot.prior_low))/snapshot.avr};
}

// Preserve genuine gaps. A decision open and the first candle close are distinct events.
export function chartPoints(context) {
  const {window, clockClose, record, asOfMinute} = context;
  const points = [[window.minute,record.snapshot.reference_price]];
  for (let t=window.minute+5; t<=Math.min(asOfMinute,window.endMinute); t+=5) {
    const price = clockClose(t);
    if (Number.isFinite(price)) points.push([t,price]);
  }
  return points;
}
