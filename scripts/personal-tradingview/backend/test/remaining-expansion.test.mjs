import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verifiedExpansionCheckpoints} from '../remaining-expansion.mjs';
import {createPersonalHandler, sha256} from '../router.mjs';
import {normalizePacket, nyEpoch, PERSONAL_MARKETS} from '../validation.mjs';
import {avrBand, earlierExpansionCounts, expansionObservations, expansionOdds, expansionOutcome,
  validateExpansionStudy} from '../../../../docs/range-expansion/model.mjs';
import {fixture, testCrypto, READ_TOKEN, WRITE_TOKEN} from './fixtures.mjs';

const windows = {'03:00':[180,300], '05:00':[300,510], '08:30':[510,960]};
const window = {cutoff:'05:00', minute:300, endMinute:510};
const stamp = (date, clock) => new Date(nyEpoch(date, clock)).toISOString();
const tickValue = (price, market) => Math.round(price / PERSONAL_MARKETS[market]);
function sample(market = 'CL') {
  const {packet, now} = fixture({market, clock:'10:35'});
  packet.research_bars = Array.from({length:91}, (_, i) => {
    const minute = 180 + i * 5;
    const high = minute === 630 ? 112 : minute >= 495 ? 106 : 103;
    const low = minute === 320 ? 94 : 97;
    return [high, low, 100].map(price => tickValue(price, market));
  }).flat();
  return {packet, now};
}

test('receiver reports 30-minute confirmed ranges, seeded from each frozen window', async () => {
  for (const market of Object.keys(PERSONAL_MARKETS)) {
    const {packet, now} = sample(market);
    const avr = packet.snapshots[0].avr;
    const result = verifiedExpansionCheckpoints(packet, windows);
    assert.deepEqual(result['03:00'], [6,6,6,6].map(width => width / avr));
    assert.equal(result['05:00'][0], 9 / avr);
    assert.equal(result['05:00'].at(-1), 12 / avr);
    assert.deepEqual(result['08:30'], [10,10,10,10].map(width => width / avr));
    const normalized = normalizePacket(packet, {now});
    const env = {
      PUBLIC_AUTOFILL_ENABLED: 'true',
      READ_TOKEN_HASH: await sha256(READ_TOKEN, testCrypto),
      WRITE_TOKEN_HASH: await sha256(WRITE_TOKEN, testCrypto),
      PERSONAL_FEEDS: {getByName: name => {
        assert.equal(name, market);
        return {getLatest: async () => ({packet:normalized, receivedAt:normalized.sent_at, observedMs:Date.parse(normalized.observed_at)})};
      }},
    };
    const handler = createPersonalHandler({now:()=>now, cryptoImpl:testCrypto});
    const response = await handler(new Request('https://bridge.example/api/autofill?market='+market), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    for (const key of ['research_bars','token']) assert.ok(!Object.hasOwn(body.packet,key));
    assert.deepEqual(body.packet.snapshots, normalized.snapshots);
    assert.deepEqual(body.packet.range_expansion, result);
  }
});

test('receiver keeps the preceding verified reading across a gap and caps the published clock', () => {
  const {packet} = sample();
  const gap = ((345 - 180) / 5) * 3;
  packet.research_bars.fill(null, gap, gap + 3);
  assert.equal(verifiedExpansionCheckpoints(packet, windows)['05:00'].length, 1);
  packet.observed_at = stamp(packet.session_date, '09:25');
  assert.equal(verifiedExpansionCheckpoints(packet, windows)['08:30'].length, 1);
  packet.observed_at = stamp(packet.session_date, '05:00');
  assert.equal(verifiedExpansionCheckpoints(packet, windows)['05:00'], undefined);
  delete packet.research_bars;
  assert.equal(verifiedExpansionCheckpoints(packet, windows), null);
});

test('display rejects other dates, symbols, altered anchors, unfinished readings and later replay data', () => {
  const {packet} = sample();
  const snapshot = packet.snapshots[1];
  const initial = (snapshot.range_high - snapshot.range_low) / snapshot.avr;
  const recovered = {...packet, range_expansion: verifiedExpansionCheckpoints(packet, windows)};
  const query = {window, date:packet.session_date, market:'CL', contract:'CL1!', snapshot, packets:[recovered], asOf:360, replay:false};
  const first = expansionObservations(query);
  assert.equal(first.length, 3);
  assert.equal(first[0], initial);
  assert.ok(first.at(-1) > initial);
  for (const bad of [
    {...recovered, market:'ES'}, {...recovered, session_date:'2026-11-02'}, {...recovered, source_symbol:'CLZ2026'},
    {...recovered, observed_at:stamp(packet.session_date, '05:25')},
    {...recovered, snapshots:[{...snapshot, avr:snapshot.avr+1}]},
    {...recovered, range_expansion:{'05:00':[initial-.1, initial]}},
  ]) assert.deepEqual(expansionObservations({...query, packets:[bad]}), [initial]);
  assert.deepEqual(expansionObservations({...query, replay:true}, first), [initial]);
  assert.deepEqual(expansionObservations({...query, packets:[]}, first), first);
});

test('packed data honors earlier dates and the inclusive 25-point threshold', async () => {
  assert.equal(expansionOutcome(0), 0);
  assert.equal(expansionOutcome(.249), 1);
  assert.equal(expansionOutcome(.25), 2);
  assert.equal(avrBand(.75), 3);
  assert.equal(avrBand(1.4), 4);
  for (const market of Object.keys(PERSONAL_MARKETS)) {
    const url = new URL('../../../../docs/range-expansion/'+market+'.json', import.meta.url);
    const study = validateExpansionStudy(JSON.parse(await readFile(url, 'utf8')), market);
    assert.ok(study.rows.length > 1100);
    const past = earlierExpansionCounts(study, '2024-01-01', 510);
    const total = past[0].flat().reduce((sum, count) => sum+count, 0);
    assert.ok(total > 430 && total < 540);
    const base = expansionOdds(past[0], 2, [false,false]);
    const adjusted = expansionOdds(past[0], 2, study.conditioning[2]);
    assert.equal(base[1].probability, adjusted[1].probability);
    assert.ok(adjusted[0].matched > 0 && adjusted[0].matched < adjusted[0].n);
  }
});
