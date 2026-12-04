import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedBBoxReturnPath} from '../bbox-return-path.mjs';
import {createPersonalHandler} from '../router.mjs';
import {normalizePacket, nyEpoch, PERSONAL_MARKETS} from '../validation.mjs';
import {fixture, testCrypto} from './fixtures.mjs';

function sample(closes, {market = 'CL', clock = '03:25', cutoffs = ['03:00']} = {}) {
  const {packet, now} = fixture({market, clock, cutoffs});
  const tick = PERSONAL_MARKETS[market];
  const count = (Date.parse(packet.observed_at) - nyEpoch(packet.session_date, '03:00')) / 300_000;
  packet.last_price = closes.at(-1);
  packet.research_bars = Array.from({length:count}, (_, i) => {
    const close = i < count - closes.length ? 100 : closes[i - count + closes.length];
    if (close === null) return [null, null, null];
    // Include wicks on both sides. The return classification uses closes only.
    return [108, 93, close].map(price => Math.round(price / tick));
  }).flat();
  return {packet:normalizePacket(packet, {now}), now};
}

test('first break and same-edge return and rebreak use confirmed closes in all markets', () => {
  for (const market of Object.keys(PERSONAL_MARKETS)) {
    for (const [side, outside, boundary] of [[1,106,105],[-1,94,95]]) {
      const {packet} = sample([outside, outside], {market});
      const evidence = {as_of:packet.observed_at, prior_low:95, prior_high:105, side};
      assert.deepEqual(verifiedBBoxReturnPath(packet), {...evidence, state:'still_outside', since:'19:30'});
      assert.deepEqual(verifiedBBoxReturnPath(sample([outside, boundary, outside], {market}).packet),
        {...evidence, state:'outside_again'});
      assert.equal(verifiedBBoxReturnPath(sample([outside, 100], {market}).packet), null);
    }
  }
});

test('jumping between edges does not establish a close inside or a same-edge rebreak', () => {
  for (const closes of [[106,94,106],[94,100,106]]) {
    assert.equal(verifiedBBoxReturnPath(sample(closes).packet).state, 'still_outside');
  }
  assert.equal(verifiedBBoxReturnPath(sample([106,94,100,106]).packet).state, 'outside_again');
});

test('earlier verified outside closes can prove a repeat and unverified early history is scoped', () => {
  const {packet} = sample([106,106]);
  const opening = packet.snapshots[0];
  opening.range_high = 107;
  assert.equal(verifiedBBoxReturnPath(packet).since,'03:00');
  opening.bbox_history = {earlier_close:0};
  assert.equal(verifiedBBoxReturnPath(packet).since,'19:30');
  opening.bbox_history = {earlier_close:1};
  assert.equal(verifiedBBoxReturnPath(packet).state,'outside_again');

  const gold = sample([94],{market:'GC'}).packet;
  Object.assign(gold.snapshots[0],{asia_close:94, asia_low:94, range_low:94});
  assert.equal(verifiedBBoxReturnPath(gold).state,'outside_again');
});

test('missing or inconsistent closes cannot be mistaken for a first break', () => {
  assert.equal(verifiedBBoxReturnPath(sample([106,null,106]).packet),null);
  assert.equal(verifiedBBoxReturnPath(sample([106,null,100,106]).packet).state,'outside_again');
  const {packet} = sample([106]);
  packet.last_price = 107;
  assert.equal(verifiedBBoxReturnPath(packet),null);
  assert.equal(verifiedBBoxReturnPath(sample([106],{clock:'16:00'}).packet),null);
});

test('the label uses the same BBOX as the card at the London and NY handoffs', () => {
  for (const [clock, cutoffs, last, high] of [
    ['05:00',['03:00'], '05:00', 105],
    ['05:05',['03:00','05:00'], '05:00', 104],
    ['08:30',['03:00','05:00'], '05:00', 104],
    ['08:35',['03:00','05:00','08:30'], '08:30', 103],
  ]) {
    const {packet} = sample([106], {clock,cutoffs});
    if (clock === '05:00') packet.snapshots.push({cutoff:'05:00',prior_low:95,prior_high:104});
    packet.snapshots.find(s=>s.cutoff===last).prior_high = last === '05:00' ? 104 : 103;
    assert.equal(verifiedBBoxReturnPath(packet).prior_high,high,clock);
  }
});

test('only fresh live responses include the label and raw research bars stay private', async () => {
  const {packet, now} = sample([106,100,106]);
  const entry = {packet, receivedAt:packet.sent_at, observedMs:Date.parse(packet.observed_at)};
  let current = now;
  const handler = createPersonalHandler({now:()=>current,cryptoImpl:testCrypto});
  const env = {PUBLIC_AUTOFILL_ENABLED:'true',PERSONAL_FEEDS:{getByName:()=>({
    getLatest:async()=>entry, getHistory:async()=>entry,
  })}};
  const read = async path => (await handler(new Request('https://bridge.example'+path),env)).json();
  const live = await read('/api/autofill?market=CL');
  assert.deepEqual(live.packet.bbox_return_path,verifiedBBoxReturnPath(packet));
  assert.deepEqual(live.packet.snapshots,packet.snapshots);
  assert.equal(Object.hasOwn(live.packet,'research_bars'),false);
  const historical = await read('/api/history?market=CL&date='+packet.session_date);
  assert.equal(Object.hasOwn(historical.packet,'bbox_return_path'),false);
  current += 500_000;
  const stale = await read('/api/autofill?market=CL');
  assert.equal(stale.status,'stale');
  assert.equal(Object.hasOwn(stale.packet,'bbox_return_path'),false);
});
