import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { replayFleetOnline } from "../lib/fleet-online.mjs";

const sourcePath = "/data/sage-public-fleet-transfer-v1.json";
const sourceBytes = readFileSync(new URL(`../public${sourcePath}`, import.meta.url));
const source = JSON.parse(sourceBytes);
const output = new URL("../public/data/sage-public-fleet-online-v1.json", import.meta.url);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
assert.equal(source.schema, "sage-public-fleet-transfer/v1");
assert.equal(source.evidenceClass, "SIMULATED");
assert.equal(source.observedSampleCount, 0);
assert.equal(source.physicalAuthority, "non-actuating");

function packetInput({ tick, vibrationSource, held, local, fleet }) {
  return { tick, vibrationSource, held, local, fleet };
}

// Only grading receives synthetic truth. A fixed half-and-half blend controls for mixing alone.
function grade(rows, predictions) {
  const sums = { online: 0, local: 0, fleet: 0, equalBlend: 0 };
  rows.forEach(({ tick, truth, local, fleet }, i) => {
    assert.equal(predictions[i].tick, tick);
    sums.online += (predictions[i].online - truth) ** 2;
    sums.local += (local - truth) ** 2;
    sums.fleet += (fleet - truth) ** 2;
    sums.equalBlend += ((local + fleet) / 2 - truth) ** 2;
  });
  return sums;
}

function rmse(sums, count) {
  return Object.fromEntries(Object.entries(sums).map(([key, sum]) => [key, Math.sqrt(sum / count)]));
}

const pooled = { online: 0, local: 0, fleet: 0, equalBlend: 0 };
let ticks = 0;
let updates = 0;
const profiles = source.profiles.map(({ id, cells }) => ({
  id,
  cells: cells.map((run) => {
    const rows = replayFleetOnline(run.rows.map(packetInput));
    const sums = grade(run.rows, rows);
    for (const field of Object.keys(pooled)) pooled[field] += sums[field];
    ticks += rows.length;
    updates += rows.at(-1).updates;
    return { cell: run.cell, test: run.test, rows, rmse: rmse(sums, rows.length) };
  }),
}));
const runs = profiles.flatMap(({ cells }) => cells);
const lowerThan = (key) => runs.filter(({ rmse }) => rmse.online < rmse[key]).length;
const record = {
  schema: "sage-public-fleet-online/v1",
  evidenceClass: source.evidenceClass,
  observedSampleCount: source.observedSampleCount,
  physicalAuthority: source.physicalAuthority,
  source: { path: sourcePath, sha256: sha256(sourceBytes) },
  algorithmSha256: sha256(readFileSync(new URL("../lib/fleet-online.mjs", import.meta.url))),
  generatorSha256: sha256(readFileSync(new URL(import.meta.url))),
  method: {
    name: "Self-supervised packet adaptation",
    inputs: ["tick", "vibrationSource", "held", "local", "fleet"],
    initialFleetWeight: 0.5,
    update: "Once per new source tick, compare its received vibration to the two predictions saved at that tick. Use all matched packets so far to fit the shared weight by least squares, constrained to [0, 1]. Apply the weight to the current predictions.",
    feedback: "The delivered vibration packet includes synthetic sensor gain, bias and noise. Repeated packets and source ticks without a saved prediction leave the weight unchanged.",
    grading: "Each test replay starts fresh. The two base fits trained on labeled synthetic runs. Only retrospective scoring uses test-run synthetic truth. Transport profiles reuse the same six held-out physical waveforms.",
    background: "https://proceedings.mlr.press/v28/joulani13.html",
  },
  profiles,
  summary: {
    runs: runs.length, ticks, updates,
    lowerThanLocal: lowerThan("local"), lowerThanFleet: lowerThan("fleet"),
    lowerThanBoth: runs.filter(({ rmse }) => rmse.online < Math.min(rmse.local, rmse.fleet)).length,
    lowerThanEqualBlend: lowerThan("equalBlend"),
    pooledRmse: rmse(pooled, ticks),
  },
};
const content = JSON.stringify(record) + "\n";
if (process.argv.includes("--check")) assert.equal(readFileSync(output, "utf8"), content, "Online replay differs from generator");
else writeFileSync(output, content);
console.log("Fleet packet adaptation", JSON.stringify(record.summary));
