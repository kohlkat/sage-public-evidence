import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLiveFactory, restoreLiveFactory } from '../lib/live-factory.mjs';

const seed = 41001;
const close = (a, b, tolerance = 1e-12) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const changed = (a, b) => Math.abs(a - b) > 1e-7;

test('every frame issues six forecasts and admits only delivered, other-cell evidence', () => {
  const world = createLiveFactory({ seed });
  const seen = new Set();
  let maxEdges = 0;
  const errors = Array.from({ length: 6 }, () => ({ online: 0, local: 0, count: 0 }));
  const frames = 600;
  for (let t = 0; t < frames; t++) {
    const checkpoint = JSON.parse(world.serialize());
    const arriving = checkpoint.queue[t % checkpoint.queue.length];
    for (const p of arriving) {
      const e = errors[p.index];
      e.online += (p.value - p.forecast) ** 2;
      e.local += (p.value - p.local) ** 2;
      e.count++;
    }
    const s = world.step();
    assert.equal(s.frame, t);
    assert.equal(s.cells.reduce((n, c) => n + c.sent, 0), 6 * (t + 1));
    assert.equal(s.delivered + s.dropped + s.inFlight, 6 * (t + 1));
    const contributions = s.cells.reduce((n, c) => n + c.contributionCount, 0);
    assert.equal(s.cells.reduce((n, c) => n + c.peerUpdates, 0), contributions);
    maxEdges = Math.max(maxEdges, s.edges.length);
    assert.equal(s.fleetMorphology.samples, s.delivered);
    assert.deepEqual(s.fleetMorphology.sourceCounts, s.cells.map(c => c.received));
    for (const c of s.cells) {
      assert.equal(c.morphology.mentorSamples, s.delivered - c.received);
      assert.equal(c.morphology.samples, c.received);
      const e = errors[c.id-1];
      assert.equal(c.received, e.count);
      if (e.count) {
        close(c.rmse, Math.sqrt(e.online / e.count));
        close(c.localRmse, Math.sqrt(e.local / e.count));
        assert.ok(c.lastSourceFrame < c.lastArrival && c.lastArrival <= t);
        assert.equal(c.vibration, c.measurement);
        close(c.loadN, Math.hypot(...c.forceN));
      } else {
        assert.equal(c.rmse, null);
        assert.equal(c.measurement, null);
        assert.equal(c.forceN, null);
      }
      assert.ok(Number.isFinite(c.forecast));
      assert.ok(c.peerWeight >= 0 && c.peerWeight <= 0.9 + 1e-12);
      close(c.peerWeight, c.donors.reduce((n, d) => n + d.weight, 0));
      if (t === 0) assert.equal(c.peerWeight, 0);
    }
    for (const edge of s.edges) {
      assert.notEqual(edge.from, edge.to);
      assert.ok(edge.weight > 0 && edge.sourceFrame < edge.arrivalFrame && edge.arrivalFrame <= t);
      seen.add(`${edge.from}-${edge.to}`);
    }
  }
  assert.equal(seen.size, 30);
  assert.equal(maxEdges, 30);
  assert.ok(world.snapshot().dropped > 0);
});

test('changing hidden packets cannot change already issued forecasts or plans', () => {
  const world = createLiveFactory({ seed });
  world.step(89);
  const state = JSON.parse(world.serialize());
  const packets = state.queue.flat();
  const cutoff = Math.max(...packets.map((d) => d.arrival));
  for (const p of packets) if (p.arrival === cutoff) p.value += 0.34;
  const alternative = restoreLiveFactory(state);
  assert.deepEqual(alternative.snapshot(), world.snapshot());
  const before = cutoff - state.frame - 1;
  assert.deepEqual(alternative.step(before), world.step(before));
  assert.notDeepEqual(alternative.step(), world.step());
});

test('matched trials show actual peer feedback in all six plans and later observations', () => {
  const peer = createLiveFactory({ seed });
  const local = createLiveFactory({ seed, mode: 'local' });
  const all = Array.from({ length: 6 }, () => ({ forecast: 0, plan: 0, feed: 0, reading: 0 }));
  for (let tick = 0; tick < 1500; tick++) {
    const a = peer.step(), b = local.step();
    assert.equal(a.delivered, b.delivered);
    assert.equal(a.dropped, b.dropped);
    assert.equal(b.edges.length, 0);
    for (let i = 0; i < 6; i++) {
      const x = a.cells[i], y = b.cells[i];
      assert.equal(x.lastArrival, y.lastArrival);
      if (changed(x.forecast,y.forecast)) all[i].forecast++;
      if (changed(x.plan,y.plan)) all[i].plan++;
      if (changed(x.feed,y.feed)) all[i].feed++;
      if (x.measurement !== null && changed(x.measurement,y.measurement)) all[i].reading++;
      if (!tick) assert.equal(x.plan,y.plan);
    }
  }
  for (const c of all) assert.ok(Object.values(c).every((n) => n > 500));
  assert.ok(local.snapshot().cells.every((c) => c.peerUpdates === 0 && c.contributionCount === 0));
  assert.ok(peer.snapshot().cells.every((c) => c.peerUpdates > 0 && c.contributionCount > 0));
});

test('morphology driven by delayed loads changes subsequent forces, readings and forecasts in all six cells', () => {
  const enabled = createLiveFactory({ seed });
  const disabled = createLiveFactory({ seed, morphology: false });
  const diffs = Array.from({ length: 6 }, () => ({ gain: 0, force: 0, reading: 0, forecast: 0 }));
  for (let t = 0; t < 1800; t++) {
    const a = enabled.step(), b = disabled.step();
    assert.equal(a.delivered, b.delivered);
    for (let i = 0; i < 6; i++) {
      const x = a.cells[i], y = b.cells[i];
      assert.equal(y.morphology.appliedGain, 1);
      assert.ok(x.morphology.appliedGain >= 0.94 && x.morphology.appliedGain <= 1.06);
      if (!a.delivered) assert.equal(x.morphology.appliedGain, 1);
      if (changed(x.morphology.appliedGain, 1)) diffs[i].gain++;
      if (changed(x.forecast, y.forecast)) diffs[i].forecast++;
      if (x.loadN !== null && changed(x.loadN, y.loadN)) diffs[i].force++;
      if (x.vibration !== null && changed(x.vibration, y.vibration)) diffs[i].reading++;
    }
  }
  for (const cell of diffs) assert.ok(Object.values(cell).every((n) => n > 100));
});

test('snapshots are immutable copies, batch steps and restored checkpoints reproduce all state', () => {
  for (const disturbance of ['independent','shared']) {
    const first = createLiveFactory({ seed, disturbance });
    const second = createLiveFactory({ seed, disturbance });
    const old = first.step(288);
    for (let j = 0; j < 288; j++) second.step();
    assert.equal(first.serialize(), second.serialize());
    const resumed = restoreLiveFactory(first.serialize());
    for (const n of [1, 33, 244, 577, 1050]) {
      assert.deepEqual(resumed.step(n), first.step(n));
      assert.equal(resumed.serialize(), first.serialize());
    }
    assert.equal(old.frame,287);
    old.cells[0].plan = -100;
    assert.ok(first.snapshot().cells[0].plan > 0);
  }
  assert.notDeepEqual(createLiveFactory({seed:1}).step(50), createLiveFactory({seed:2}).step(50));
});

test('long-run state stays bounded across cycles', () => {
  const w = createLiveFactory({ seed: 19, disturbance: 'independent' });
  const sizes = [];
  for (const n of [1000, 5000, 10000, 30000]) {
    const s = w.step(n);
    const checkpoint = JSON.parse(w.serialize());
    assert.ok(s.inFlight <= 6 * s.maxDelayFrames);
    assert.equal(checkpoint.queue.length, s.maxDelayFrames + 1);
    assert.equal(checkpoint.center.length, 6);
    assert.ok(s.cells.every((c) => Number.isFinite(c.rmse) && c.feed >= 0.65 && c.feed <= 1.25));
    sizes.push(w.serialize().length);
  }
  assert.ok(Math.max(...sizes) < 150_000);
  assert.equal(w.snapshot().cycle, 1 + Math.floor(45999/576));
});
