import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedNextWindowObservation} from '../next-window-preview.mjs';
import {createPersonalHandler} from '../router.mjs';
import {nyEpoch, normalizePacket, PERSONAL_MARKETS} from '../validation.mjs';
import {nextWindowInputs, projectedNYSelection} from '../../../../docs/next-window-preview.mjs';
import {nyClock} from '../../../../docs/tradingview-live-core.mjs';
import {fixture, testCrypto} from './fixtures.mjs';

const late = {cutoff:'05:00', minute:300};
const ny = {cutoff:'08:30', minute:510};

function sample(market, clock, cutoffs) {
  const {packet, now} = fixture({market, clock, cutoffs});
  const count = (Date.parse(packet.observed_at) - nyEpoch(packet.session_date, '03:00')) / 300_000;
  const tick = PERSONAL_MARKETS[market];
  packet.research_bars = Array.from({length:count}, (_, index) => [
    index === 5 ? 104 : 102, index === 8 ? 96 : 98, index < 12 ? 100 : 101,
  ].map(price => Math.round(price / tick))).flat();
  packet.last_price = count > 12 ? 101 : 100;
  return {packet:normalizePacket(packet,{now}),now};
}

test('preview uses live verified ranges and projects only the unknown part of the hour', () => {
  for (const market of Object.keys(PERSONAL_MARKETS)) {
    const {packet} = sample(market,'04:30',['03:00']);
    const observation = verifiedNextWindowObservation(packet);
    assert.deepEqual(observation,{
      version:1,cutoff:'03:00',as_of:packet.observed_at,close:101,
      range_high:104,range_low:96,projected_last_hour_rule:1,
    });
    assert.equal(packet.snapshots[0].range_low,98);
    const earlier = sample(market,'03:55',['03:00']);
    assert.equal(verifiedNextWindowObservation(earlier.packet).projected_last_hour_rule,5);
  }
});

test('preview keeps the projected London close separate and requires continuity since the frozen cutoff', () => {
  const {packet,now} = sample('NQ','06:35',['03:00','05:00']);
  const expected = verifiedNextWindowObservation(packet);
  assert.deepEqual(expected,{
    version:1,cutoff:'05:00',as_of:packet.observed_at,close:101,
    range_high:104,range_low:96,london_high:104,london_low:96,
  });
  const record = {contract:packet.source_symbol,date:packet.session_date,snapshot:packet.snapshots.at(-1)};
  const request = {market:'NQ',window:late,next:ny,record,
    packet:{...packet,next_window_observation:expected},clock:nyClock(now),now,nyClock};
  const scenario = nextWindowInputs(request);
  assert.equal(scenario.projected.reference_price,101);
  assert.equal(scenario.projected.avr,record.snapshot.avr);
  assert.deepEqual(projectedNYSelection(scenario.projected,'own','wide').london,['Q3']);
  for (const update of [
    {market:'ES'}, {clock:{...request.clock,minute:510}}, {now:now+480_000},
    {record:{...record,date:'2026-11-02'}}, {packet:{...request.packet,next_window_observation:null}},
  ]) assert.equal(nextWindowInputs({...request,...update}),null);
  packet.research_bars.fill(null,15,18);
  const incompleteLondon = verifiedNextWindowObservation(packet);
  assert.ok(incompleteLondon);
  assert.equal(incompleteLondon.london_high,undefined);
  packet.research_bars.fill(null,90,93);
  assert.equal(verifiedNextWindowObservation(packet),null);
});

test('only fresh live reads include preview inputs and prior forecast fields stay identical', async () => {
  const {packet,now} = sample('CL','04:00',['03:00']);
  const entry = {packet,receivedAt:packet.sent_at,observedMs:Date.parse(packet.observed_at)};
  let current = now;
  const handler = createPersonalHandler({now:()=>current,cryptoImpl:testCrypto});
  const env = {PUBLIC_AUTOFILL_ENABLED:'true',PERSONAL_FEEDS:{getByName:()=>({
    getLatest:async()=>entry,getHistory:async()=>entry,
  })}};
  const read = async path => (await handler(new Request('https://bridge.example'+path),env)).json();
  const live = await read('/api/autofill?market=CL');
  assert.equal(live.status,'ready');
  assert.equal(live.packet.next_window_observation.projected_last_hour_rule,5);
  assert.deepEqual(live.packet.snapshots,packet.snapshots);
  assert.equal(Object.hasOwn(live.packet,'research_bars'),false);
  const saved = await read('/api/history?market=CL&date='+packet.session_date);
  assert.equal(saved.status,'ready');
  assert.equal(Object.hasOwn(saved.packet,'next_window_observation'),false);
  current += 500_000;
  const stale = await read('/api/autofill?market=CL');
  assert.equal(stale.status,'stale');
  assert.equal(Object.hasOwn(stale.packet,'next_window_observation'),false);
  assert.equal(verifiedNextWindowObservation(sample('CL','08:35',['03:00','05:00','08:30']).packet),null);
});
