/**
 * Continuous six-cell teaching plant. One integer frame is a simultaneous
 * forecast boundary. Synthetic feed rates have no physical control authority.
 * Snapshots expose delivered observations. Checkpoints also hold pending packets.
 */
import {
  createMorphology, morphologyFeedback, morphologySnapshot, observeMorphology,
} from './live-morphology.mjs';

const FPS = 24;
const CYCLE = 576;
const COUNT = 6;
const MAX_DELAY = 12;
const WINDOW = 28;
const DECAY = 0.966;
const VERSION = 'sage-live-factory/v1';
const OFFSETS = [178, 0, 96, 360, 432, 259];
const PHASES = ['entry', 'engaged', 'finish', 'return'];
const cells = () => Array.from({ length: COUNT }, (_, index) => index);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const copy = (value) => JSON.parse(JSON.stringify(value));

// Address each draw by seed, tick, cell and lane. Feedback never advances a
// random stream, so a matched-seed ablation sees the same exogenous shocks.
function uniform(seed, frame, cell, lane) {
  let x = (seed ^ Math.imul(frame + 1, 0x9e3779b1) ^
    Math.imul(Math.floor(frame / 0x100000000), 0x165667b1) ^
    Math.imul(cell + 1, 0x85ebca6b) ^ Math.imul(lane + 1, 0xc2b2ae35)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 0x100000000;
}

function workload(frame, index) {
  const position = ((frame + OFFSETS[index]) % CYCLE) / CYCLE;
  const phase = Math.floor(position * 4);
  // Smooth scheduled load through four phases, including a lower-load return.
  const load = 0.42 + 0.24 * Math.sin(2 * Math.PI * position)
    + 0.10 * Math.sin(4 * Math.PI * position - 0.7);
  return { phase: PHASES[phase], load };
}

function blankCell(index) {
  return {
    id: index + 1, kind: index % 2 ? 'Robot' : 'CNC',
    feed: 1, plan: 1, phase: workload(0, index).phase,
    nominalLoad: 0, drift: 0, vibration: 0,
    morphologyState: createMorphology(), mentorState: createMorphology(),
    appliedGain: 1, pendingGain: 1, mentorGain: 1, mentorWeight: 0,
    forceN: null, loadN: null, lastIssuedForecast: null, lastIssuedLocalForecast: null,
    sent: 0, received: 0, localUpdates: 0, peerUpdates: 0, contributionCount: 0,
    measurement: null, lastArrival: null, lastSourceFrame: null,
    sumError2: 0, sumLocalError2: 0, forecast: null, localForecast: null, issuedNominal: null,
    cross: Array(COUNT).fill(0), power: Array(COUNT).fill(0), used: Array(COUNT).fill(-1),
    donors: [], peerWeight: 0,
  };
}

function receive(state, frame) {
  // Each packet carries the forecast and candidates frozen at source time.
  const bucket = state.queue[frame % state.queue.length];
  bucket.sort((a, b) => a.source - b.source || a.index - b.index);
  for (const p of bucket) {
    if (p.arrival !== frame) throw new Error('Invalid packet wheel position');
    const c = state.cells[p.index];
    c.received++;
    state.delivered++;
    c.measurement = p.value;
    c.lastIssuedForecast = p.forecast;
    c.lastIssuedLocalForecast = p.local;
    c.forceN = p.forceN;
    c.loadN = p.loadN;
    if (state.morphologyEnabled) {
      const reading = {
        cellId: c.id, sourceFrame: p.source, arrivalFrame: frame, phase: p.phase,
        forceN: p.forceN, loadN: p.loadN, vibration: p.value, forecast: p.forecast, feed: p.feed,
      };
      observeMorphology(c.morphologyState, reading);
      observeMorphology(state.fleetState, reading);
      state.fleetSourceCounts[p.index]++;
      state.fleetLastSource = c.id;
      if (state.mode === 'peer') {
        for (const recipient of state.cells) {
          if (recipient.id !== c.id) observeMorphology(recipient.mentorState, reading);
        }
      }
    }
    c.lastArrival = frame;
    c.lastSourceFrame = p.source;
    const localError = p.value - p.local;
    c.sumError2 += (p.value - p.forecast) ** 2;
    c.sumLocalError2 += localError ** 2;
    for (const [donor, delta] of p.candidates) {
      c.cross[donor] = 0.965 * c.cross[donor] + delta * localError;
      c.power[donor] = 0.965 * c.power[donor] + delta * delta;
    }
    // Central model retains a per-source residual and source age so recipients
    // can form an actual leave-one-cell-out consensus. Out-of-order readings
    // still score their own prediction, but cannot replace a newer source state.
    const old = state.center[p.index];
    if (old === null || p.source > old.source) {
      const prior = old === null ? 0 : old.offset * DECAY ** (p.source - old.source);
      state.center[p.index] = {
        source: p.source, arrival: frame, offset: 0.66 * (p.value - p.nominal) + 0.34 * prior,
      };
      c.localUpdates++;
    }
  }
  bucket.length = 0;
}

function predict(state, frame, index, nominal) {
  const c = state.cells[index];
  const own = state.center[index];
  const offset = own ? own.offset * DECAY ** (frame - own.source) : 0;
  const local = nominal + offset;
  const donors = [];
  const candidates = [];
  let mass = 0;
  if (state.mode === 'peer') {
    for (let j = 0; j < COUNT; j++) {
      const peer = state.center[j];
      if (j === index || !peer || frame - peer.source >= WINDOW) continue;
      const age = frame - peer.source;
      const freshness = 0.91 ** age;
      mass += freshness;
      const delta = peer.offset * DECAY ** age - offset;
      candidates.push([j, delta]);
      // The zero-trust cold start is learned solely from the recipient's own
      // returned target, regressed against each delivered donor's frozen delta.
      const trust = clamp(c.cross[j] / (0.0008 + c.power[j]), 0, 1);
      if (trust > 0) {
        donors.push({ id: j + 1, weight: 0.90 * freshness * trust,
          sourceFrame: peer.source, arrivalFrame: peer.arrival, delta });
      }
    }
  }
  let forecast = local;
  let peerWeight = 0;
  for (const donor of donors) {
    donor.weight /= Math.max(1, mass);
    forecast += donor.weight * donor.delta;
    peerWeight += donor.weight;
    delete donor.delta;
    const j = donor.id - 1;
    if (donor.sourceFrame > c.used[j]) {
      c.used[j] = donor.sourceFrame;
      c.peerUpdates++;
      state.cells[j].contributionCount++;
    }
  }
  c.donors = donors;
  c.peerWeight = peerWeight;
  c.issuedNominal = nominal;
  c.localForecast = local;
  c.forecast = forecast;
  return { forecast, local, candidates };
}

function tick(state) {
  const frame = state.frame + 1;
  if (!Number.isSafeInteger(frame)) throw new RangeError('Simulation frame is out of range');
  receive(state, frame);
  // Nothing queued below can arrive during this loop. Every issuer observes
  // exactly the same post-delivery center, independent of cell iteration order.
  for (let index = 0; index < COUNT; index++) {
    const c = state.cells[index];
    const job = workload(frame, index);
    c.feed = c.plan;
    c.appliedGain = c.pendingGain;
    c.phase = job.phase;
    const pole = c.kind === 'Robot' ? 0.84 : 0.72;
    c.nominalLoad = pole * c.nominalLoad + (1 - pole) * job.load * c.feed ** 2;
    const nominal = 0.20 + (c.kind === 'Robot' ? 0.19 : 0.15) * c.nominalLoad * c.appliedGain;
    const issue = predict(state, frame, index, nominal);
    // A forecast can affect only the next synthetic feed command and later
    // measurements. Local and peer trials follow the same control equation.
    const target = clamp(1 - 2.1 * (issue.forecast - 0.27), 0.65, 1.25);
    c.plan = 0.65 * c.feed + 0.35 * target;
    const driftSource = state.disturbance === 'shared' ? 0 : index;
    const noise = (source, lane) => (2 * uniform(state.seed, frame, source, lane) - 1) * Math.sqrt(3);
    c.drift = DECAY * c.drift + 0.011 * noise(driftSource, 0);
    c.vibration = 0.73 * c.vibration + 0.005 * noise(index, 1);
    const value = nominal + c.appliedGain * (c.drift + c.vibration) + 0.007 * noise(index, 2);
    // Synthetic contact channel with signed per-axis loads and a resultant in N.
    // A normalized compliance multiplier changes the next mechanical response.
    const forceScale = (c.kind === 'Robot' ? 360 : 300) * c.nominalLoad *
      (1 + 0.55 * (c.appliedGain - 1));
    const angle = (frame % CYCLE) * 2 * Math.PI / CYCLE + index;
    const forceN = [
      forceScale * (0.82 + 0.1 * Math.cos(angle)) + 110 * c.drift + 3 * noise(index, 5),
      forceScale * (0.19 + 0.22 * Math.sin(angle)) + 4 * noise(index, 6),
      -forceScale * (0.24 + 0.20 * Math.cos(2 * angle)) + 90 * c.vibration + 3 * noise(index, 7),
    ];
    const loadN = Math.hypot(...forceN);
    // Learn a common sensor representation/design response from the five other
    // cells. This mentor has never received its recipient's own targets.
    c.mentorWeight = c.mentorState.samples ? 0.20 : 0;
    c.mentorGain = morphologyFeedback(c.mentorState);
    const localDesign = morphologyFeedback(c.morphologyState);
    c.pendingGain = (1 - c.mentorWeight) * localDesign + c.mentorWeight * c.mentorGain;
    c.sent++;
    if (uniform(state.seed, frame, index, 4) < 0.085) {
      state.dropped++;
      continue;
    }
    const arrival = frame + 1 + Math.floor(MAX_DELAY * uniform(state.seed, frame, index, 3));
    state.queue[arrival % state.queue.length].push({
      index, source: frame, arrival, value, nominal, forceN, loadN, feed: c.feed, phase: c.phase, ...issue,
    });
  }
  state.frame = frame;
}

function snapshot(state) {
  const frame = state.frame;
  const views = state.cells.map((c) => ({
    id: c.id, kind: c.kind, phase: c.phase, feed: c.feed, plan: c.plan,
    forecast: c.forecast, localForecast: c.localForecast, issuedNominal: c.issuedNominal,
    measurement: c.measurement, vibration: c.measurement,
    forceN: c.forceN ? [...c.forceN] : null, loadN: c.loadN,
    lastIssuedForecast: c.lastIssuedForecast, lastIssuedLocalForecast: c.lastIssuedLocalForecast,
    morphology: { ...morphologySnapshot(c.morphologyState), enabled: state.morphologyEnabled,
      appliedGain: c.appliedGain, mentorGain: c.mentorGain, mentorWeight: c.mentorWeight,
      mentorSamples: c.mentorState.samples },
    lastArrival: c.lastArrival, lastSourceFrame: c.lastSourceFrame,
    peerWeight: c.peerWeight, donorIds: c.donors.map((d) => d.id),
    donors: c.donors.map((d) => ({ ...d })), sent: c.sent, received: c.received,
    localUpdates: c.localUpdates, peerUpdates: c.peerUpdates, contributionCount: c.contributionCount,
    rmse: c.received ? Math.sqrt(c.sumError2 / c.received) : null,
    localRmse: c.received ? Math.sqrt(c.sumLocalError2 / c.received) : null,
  }));
  return {
    schema: VERSION, evidenceClass: 'SIMULATED', observedSampleCount: 0, physicalAuthority: 'NONE',
    unit: 'g RMS', frame, cycle: frame < 0 ? 0 : 1 + Math.floor(frame / CYCLE),
    cycleFrame: frame < 0 ? -1 : frame % CYCLE, framesPerCycle: CYCLE, fps: FPS,
    seed: state.seed, mode: state.mode, disturbance: state.disturbance,
    morphologyEnabled: state.morphologyEnabled, maxDelayFrames: MAX_DELAY,
    fleetMorphology: { ...morphologySnapshot(state.fleetState), enabled: state.morphologyEnabled,
      sourceCounts: [...state.fleetSourceCounts], lastSourceCell: state.fleetLastSource },
    cells: views, delivered: state.delivered, dropped: state.dropped,
    inFlight: state.queue.reduce((total, bucket) => total + bucket.length, 0),
    edges: views.flatMap((c) => c.donors.map((d) => ({
      from: d.id, to: c.id, weight: d.weight, sourceFrame: d.sourceFrame, arrivalFrame: d.arrivalFrame,
    }))),
  };
}

function engine(state) {
  return {
    snapshot: () => snapshot(state),
    step(count = 1) {
      if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(state.frame + count)) {
        throw new RangeError('Tick count must be a nonnegative safe integer within the simulation clock');
      }
      for (let n = 0; n < count; n++) tick(state);
      return snapshot(state);
    },
    serialize: () => JSON.stringify(state),
  };
}

function validateOptions(seed, mode, disturbance) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('Seed must be an unsigned 32-bit integer');
  }
  if (!['peer', 'local'].includes(mode)) throw new RangeError('Unknown model mode');
  if (!['shared', 'independent'].includes(disturbance)) throw new RangeError('Unknown disturbance mode');
}

export function createLiveFactory({ seed = 41001, mode = 'peer', disturbance = 'shared', morphology = true } = {}) {
  if (typeof morphology !== 'boolean') throw new TypeError('Morphology flag must be boolean');
  validateOptions(seed, mode, disturbance);
  return engine({
    schema: VERSION, seed, mode, disturbance, morphologyEnabled: morphology, frame: -1,
    cells: cells().map(blankCell), center: Array(COUNT).fill(null),
    fleetState: createMorphology(), fleetSourceCounts: Array(COUNT).fill(0), fleetLastSource: null,
    queue: Array.from({ length: MAX_DELAY + 1 }, () => []), delivered: 0, dropped: 0,
  });
}

/** Restore a trusted checkpoint produced by serialize(). Never expose it as a client observation. */
export function restoreLiveFactory(serialized) {
  const state = typeof serialized === 'string' ? JSON.parse(serialized) : copy(serialized);
  if (state?.schema !== VERSION || !Number.isSafeInteger(state.frame) || state.frame < -1 ||
      state.cells?.length !== COUNT || state.center?.length !== COUNT || state.queue?.length !== MAX_DELAY + 1) {
    throw new TypeError('Invalid six-cell checkpoint');
  }
  validateOptions(state.seed, state.mode, state.disturbance);
  return engine(state);
}
