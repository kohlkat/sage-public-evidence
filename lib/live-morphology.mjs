import { candidates as cutters } from "../app/adaptation-drawing.js";

// Public 12 mm fixed-pose receptance matrices, in µm/N. Test against the full
// record so the live service can run without importing its 5.9 MB mesh archive.
const armMatrices = {
  baseline: [
    [0.011065691035002358, 0.018378025350111887, -0.015299923012964537],
    [0.018378024519865015, 0.17392737847976766, -0.05465972708347224],
    [-0.015299919115884623, -0.054659728457418406, 0.13531249549634145],
  ],
  alternate: [
    [0.012558035511192304, 0.02539920140735502, -0.00879780811040525],
    [0.02539920051296816, 0.19159168957873313, -0.036489154745741256],
    [-0.00879780671607002, -0.03648915287934399, 0.10678899937436359],
  ],
};

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const unit = a => {
  const length = Math.hypot(...a);
  return a.map(value => value / Math.max(length, 1e-12));
};
const clamp = (x, low, high) => Math.max(low, Math.min(x, high));
const bandwidth = 0.38;

export function createMorphology() {
  return {
    samples: 0, mean: [0, 0, 0, 0], basis: [[0.5, 0.5, 0.5, 0.5], [0.5, -0.5, 0.5, -0.5]],
    correction: [0, 0, 0, 0, 0], maskedError2: 0, groups: [], nextGroup: 1,
    feedback: 1, last: null,
  };
}

// Score the old basis before learning the delivered sample. The two
// orthonormal axes approximate the four-input vector in normalized units.
function encode(state, point) {
  const centered = point.map((value, i) => value - state.mean[i]);
  const code = state.basis.map(axis => dot(centered, axis));
  const residual = centered.map((value, i) => value - code[0] * state.basis[0][i] - code[1] * state.basis[1][i]);
  const rate = 0.025 / (1 + dot(centered, centered));
  const first = unit(state.basis[0].map((w, i) => w + rate * code[0] * (centered[i] - code[0] * w)));
  const second = state.basis[1].map((w, i) => w + rate * code[1] * residual[i]);
  const overlap = dot(second, first);
  state.basis = [first, unit(second.map((w, i) => w - overlap * first[i]))];
  const meanRate = Math.max(0.018, 1 / (state.samples + 1));
  state.mean = state.mean.map((value, i) => value + meanRate * centered[i]);
  return { code, reconstructionError: Math.hypot(...residual) / 2 };
}

// Cluster in fixed input coordinates so an evolving PCA basis cannot rotate
// older centers away from new points. At most four centroids survive.
function classify(state, point) {
  let nearest = null, distance = Infinity, mass = 0, support = 0;
  for (const group of state.groups) {
    group.mass *= 0.992;
    const squared = group.center.reduce((sum, value, i) => sum + (value - point[i]) ** 2, 0);
    const delta = Math.sqrt(squared);
    if (delta < distance) { nearest = group; distance = delta; }
    mass += group.mass;
    support += group.mass * Math.exp(-squared / (2 * bandwidth ** 2));
  }
  const density = mass ? support / mass : null;
  const novelty = nearest ? distance : null;
  if (!nearest || distance > bandwidth * 1.8) {
    if (state.groups.length === 4) {
      const weakest = state.groups.reduce((a, b) => a.mass < b.mass ? a : b);
      if (weakest.mass < 0.15 * mass) state.groups.splice(state.groups.indexOf(weakest), 1);
    }
    if (state.groups.length < 4) {
      nearest = { id: state.nextGroup++, center: [...point], mass: 0 };
      state.groups.push(nearest);
    }
  }
  nearest.mass++;
  const rate = 1 / nearest.mass;
  nearest.center = nearest.center.map((value, i) => value + rate * (point[i] - value));
  return { group: nearest.id, groups: state.groups.length, density, novelty };
}

// The issued peer forecast and force/feed terms are available without the
// vibration target. Reveal vibration only after scoring this frozen estimate.
function maskedReading(state, packet) {
  const input = [1, ...packet.forceN.map(x => x / 80), packet.feed - 1];
  const prediction = packet.forecast + dot(state.correction, input);
  const error = packet.vibration - prediction;
  const rate = 0.12 / (0.01 + dot(input, input));
  state.correction = state.correction.map((weight, i) => weight + rate * error * input[i]);
  state.maskedError2 += error ** 2;
  return { maskedPrediction: prediction, maskedRmse: Math.sqrt(state.maskedError2 / (state.samples + 1)) };
}

export function armResponses(forceN) {
  return Object.entries(armMatrices).map(([id, matrix]) => ({
    id, displacementUm: Math.hypot(...matrix.map(row => dot(row, forceN))),
  }));
}

// These dimensionless costs belong only to the teaching plant. More flutes
// increase chip-space cost under load. Fewer flutes increase the support term.
function selectDesign(packet, learning) {
  const cases = armResponses(packet.forceN);
  const arm = cases.reduce((a, b) => a.displacementUm <= b.displacementUm ? a : b);
  const demand = Math.hypot(...packet.forceN) / 80;
  const support = 0.12 + 0.33 * clamp(Math.abs(learning.maskedPrediction) / 0.35, 0, 2)
    + 0.18 * clamp(learning.reconstructionError, 0, 1);
  const costs = cutters.map(candidate => {
    const fraction = candidate.flutes / 5;
    const chipCost = demand * fraction ** 2;
    const supportCost = support / (fraction * candidate.stiffness);
    return { flutes: candidate.flutes, cost: chipCost + supportCost, chipCost, supportCost };
  });
  const cutter = costs.reduce((a, b) => a.cost <= b.cost ? a : b);
  const meanMotion = (cases[0].displacementUm + cases[1].displacementUm) / 2;
  const relativeMotion = arm.displacementUm / Math.max(meanMotion, 1e-9) - 1;
  const meanCost = costs.reduce((sum, option) => sum + option.cost, 0) / costs.length;
  const relativeCost = cutter.cost / meanCost - 1;
  const feedback = clamp(1 + (meanMotion ? 0.1 * relativeMotion : 0) + 0.12 * relativeCost, 0.94, 1.06);
  return { arm: { id: arm.id, cases }, cutter: { ...cutter, costs }, feedback };
}

export function observeMorphology(state, packet) {
  if (!Array.isArray(packet.forceN) || packet.forceN.length !== 3 ||
      ![...packet.forceN, packet.vibration, packet.forecast, packet.feed].every(Number.isFinite) ||
      !Number.isSafeInteger(packet.sourceFrame) || !Number.isSafeInteger(packet.arrivalFrame) ||
      packet.sourceFrame < 0 || packet.arrivalFrame < packet.sourceFrame ||
      (state.last && packet.arrivalFrame < state.last.arrivalFrame)) throw Error("Invalid delivered morphology packet");
  const point = [...packet.forceN.map(x => x / 80), packet.vibration / 0.35];
  const priorMean = state.mean, priorBasis = state.basis;
  const learning = { ...maskedReading(state, packet), ...encode(state, point), ...classify(state, point) };
  const groupMass = state.groups.reduce((sum, group) => sum + group.mass, 0);
  learning.patterns = state.groups.map(group => {
    const centered = group.center.map((value, i) => value - priorMean[i]);
    return { id: group.id, weight: group.mass / groupMass, code: priorBasis.map(axis => dot(centered, axis)) };
  });
  const design = selectDesign(packet, learning);
  state.samples++;
  state.feedback = design.feedback;
  state.last = {
    sourceFrame: packet.sourceFrame, arrivalFrame: packet.arrivalFrame, forceN: [...packet.forceN],
    vibration: packet.vibration, learning, arm: design.arm, cutter: design.cutter,
  };
}

export function morphologyFeedback(state) {
  return state.feedback;
}

export function morphologySnapshot(state) {
  return { samples: state.samples, feedback: state.feedback, ...structuredClone(state.last ?? {}) };
}
