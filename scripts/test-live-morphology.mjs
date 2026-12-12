import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMorphology, observeMorphology, morphologyFeedback, morphologySnapshot, armResponses } from "../lib/live-morphology.mjs";

const study = JSON.parse(readFileSync(new URL("../public/data/sage-public-cell-load-path-12mm-v1.json", import.meta.url)));
const packet = (frame, overrides = {}) => ({
  sourceFrame: frame, arrivalFrame: frame + 2, feed: 1, forceN: [80, 0, 0],
  forecast: 0.22, vibration: 0.31, ...overrides,
});
const near = (a, b, eps = 1e-8) => assert.ok(Math.abs(a - b) <= eps, `${a} versus ${b}`);

// Compare both frozen alternatives on every later force with published scores,
// including the separate direct-solve reference at the 12 mm decision.
for (const target of study.decision.evaluations) {
  const response = armResponses(study.decision.forceN).find(option => option.id === target.designId);
  near(response.displacementUm, target.displacementUm, 1e-6);
}
const receipts = new Map(study.receipts.map(row => [row.cell + ":" + row.sourceFrame, row]));
let checked = 0;
for (const cut of study.postDecision.cuts) {
  for (const reference of cut.packets) {
    const { forceN } = receipts.get(reference.packetId);
    for (const result of armResponses(forceN)) near(result.displacementUm, reference.displacementsUm[result.id], 1e-6);
    checked++;
  }
}
assert.equal(checked, study.postDecision.overall.packetCount);

const state = createMorphology();
assert.deepEqual(morphologySnapshot(state), { samples: 0, feedback: 1 });
const a = createMorphology(), b = createMorphology();
observeMorphology(a, packet(0, { vibration: 0.08 }));
observeMorphology(b, packet(0, { vibration: 0.39 }));
assert.equal(a.last.learning.maskedPrediction, b.last.learning.maskedPrediction);
assert.notEqual(a.last.learning.maskedRmse, b.last.learning.maskedRmse);

for (let frame = 0; frame < 120; frame++) observeMorphology(state, packet(frame));
let view = morphologySnapshot(state);
assert.ok(view.learning.maskedRmse < 0.03);
assert.ok(view.learning.density > 0.99 && view.learning.novelty < 1e-8);
assert.ok(view.learning.reconstructionError < 1e-8);
assert.equal(view.arm.id, "baseline");
const prior = JSON.parse(JSON.stringify(state));
const outlier = packet(120, { forceN: [0, 0, 90], vibration: 0.45 });
observeMorphology(state, outlier);
observeMorphology(prior, outlier);
assert.deepEqual(state, prior);
view = morphologySnapshot(state);
assert.equal(view.arm.id, "alternate");
assert.ok(view.learning.novelty > 1 && view.learning.density < 0.1);
assert.ok(view.learning.reconstructionError > 0.1 && view.learning.groups > 1);
// Snapshot consumers cannot mutate model history.
view.learning.code[0] = 999;
assert.notEqual(state.last.learning.code[0], 999);

const selected = new Set();
for (let frame = 121; frame < 700; frame++) {
  const forceN = frame % 2 ? [5, 9, 0] : [200, 200, 200];
  observeMorphology(state, packet(frame, { forceN }));
  const s = morphologySnapshot(state);
  selected.add(s.cutter.flutes);
  assert.ok(morphologyFeedback(state) >= 0.94 && morphologyFeedback(state) <= 1.06);
  assert.ok(s.learning.groups <= 4 && s.learning.patterns.length === s.learning.groups);
  near(s.learning.patterns.reduce((sum, p) => sum + p.weight, 0), 1);
  for (const axis of state.basis) near(Math.hypot(...axis), 1);
  near(state.basis[0].reduce((sum, value, i) => sum + value * state.basis[1][i], 0), 0);
}
assert.ok(selected.size > 1);
assert.throws(() => observeMorphology(state, packet(0)), /Invalid delivered/);
console.log(`PASS · ${checked} published force cases, masked target isolation, online basis, density, novelty, bounded state, distinct arm/cutter selections, checkpoint replay and feedback range`);
