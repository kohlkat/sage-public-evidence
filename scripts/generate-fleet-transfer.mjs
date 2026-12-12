import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const sourcePath = new URL("../public/data/sage-public-simulation-v1.json", import.meta.url);
const outputPath = new URL("../public/data/sage-public-fleet-transfer-v1.json", import.meta.url);
const teaching = JSON.parse(readFileSync(sourcePath, "utf8"));
assert.equal(teaching.evidence_label, "SIMULATED");
assert.equal(teaching.observed_sample_count, 0);
const cellCount = 6;
const ticks = 88;
const calibrationTicks = 20;
const cellIds = Array.from({ length: cellCount }, (_, i) => i + 1);
const fitRuns = [1, 2, 3, 4, 5];
const heldOutRun = 90;
const profiles = [
  { id: "nominal", label: "Nominal", vibrationDelay: 1, loadDelay: 0, jitter: 1, dropRate: 0.01, blackout: 0 },
  { id: "delayed", label: "Delayed", vibrationDelay: 4, loadDelay: 1, jitter: 2, dropRate: 0.06, blackout: 0 },
  { id: "burst", label: "Loss burst", vibrationDelay: 4, loadDelay: 1, jitter: 2, dropRate: 0.16, blackout: 8 },
];
const pulse = teaching.observations.slice(70, 95).map(({ vibration_proxy_g_rms: value }) => Math.max(0, value - 0.42));
const round = (value, digits = 4) => Number(value.toFixed(digits));

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function episode(cell, run, profile) {
  const world = random(cell * 104729 + run * 31013);
  const transport = random(cell * 82417 + run * 53923);
  const onset = 33 + Math.floor(world() * 16);
  const scale = 0.74 + world() * 0.46;
  const phase = world() * Math.PI * 2;
  const vibrationGain = 0.88 + cell * 0.035;
  const loadGain = 40 + cell * 4.6;
  const vibrationBias = (cell - 3.5) * 0.012;
  const loadBias = (cell - 3.5) * 2.7;
  const buckets = Array.from({ length: ticks }, () => []);
  const truth = [];

  function send(channel, source, value) {
    const dropped = transport() < profile.dropRate;
    const jitter = Math.floor(transport() * (profile.jitter + 1));
    const delay = channel === "vibration" ? profile.vibrationDelay : profile.loadDelay;
    const arrival = source + delay + jitter;
    const inBurst = channel === "vibration" && source >= onset + 4 && source < onset + 4 + profile.blackout;
    if ((dropped || inBurst) && source >= 4) return;
    if (arrival < ticks) buckets[arrival].push({ channel, source, arrival, value });
  }

  for (let t = 0; t < ticks; t++) {
    const disturbance = (pulse[t - onset] ?? 0) * scale;
    const clean = 0.35 + cell * 0.009 + 0.022 * Math.sin(t * 0.19 + phase) + disturbance;
    truth.push(clean);
    send("vibration", t, clean * vibrationGain + vibrationBias + (world() - 0.5) * 0.032);
    send("load", t, 44 + loadBias + loadGain * (clean - 0.35) + 1.3 * Math.sin(t * 0.26 + phase) + (world() - 0.5) * 2.8);
  }

  const latest = {};
  const reference = { vibration: [], load: [] };
  let meanVibration;
  let meanLoad;
  const rows = [];
  for (let tick = 0; tick < ticks; tick++) {
    for (const packet of buckets[tick]) {
      assert(packet.source <= packet.arrival && packet.arrival === tick);
      if ((latest[packet.channel]?.source ?? -1) < packet.source) latest[packet.channel] = packet;
    }
    if (!latest.vibration || !latest.load) continue;
    const { vibration, load } = latest;
    if (tick < calibrationTicks) {
      reference.vibration.push(vibration.value);
      reference.load.push(load.value);
      continue;
    }
    if (meanVibration === undefined) {
      assert(reference.vibration.length && reference.load.length, "Calibration needs packets from both channels");
      meanVibration = reference.vibration.reduce((sum, value) => sum + value, 0) / reference.vibration.length;
      meanLoad = reference.load.reduce((sum, value) => sum + value, 0) / reference.load.length;
    }
    rows.push({
      tick, truth: truth[tick], vibration, load, center: meanVibration,
      features: [1, vibration.value - meanVibration, (load.value - meanLoad) / 55, (tick - vibration.source) / 10, (tick - load.source) / 10],
    });
  }
  assert.equal(rows.length, ticks - calibrationTicks);
  return { id: `${cell}:${run}`, rows };
}

function fit(episodes) {
  const rows = episodes.flatMap((run) => run.rows);
  const size = rows[0].features.length;
  // ponytail: a small ridge system is enough for five features. Revisit the solver if the benchmark expands.
  const matrix = Array.from({ length: size }, (_, i) => Array.from({ length: size + 1 }, (_, j) => i === j && i !== 0 ? 0.05 : 0));
  for (const row of rows) {
    row.features.forEach((value, i) => {
      row.features.forEach((other, j) => { matrix[i][j] += value * other; });
      matrix[i][size] += value * (row.truth - row.center);
    });
  }
  for (let i = 0; i < size; i++) {
    const pivot = matrix[i][i];
    assert(pivot > 0, "Ridge fit needs a positive pivot");
    for (let j = i; j <= size; j++) matrix[i][j] /= pivot;
    for (let row = 0; row < size; row++) {
      if (row === i) continue;
      const factor = matrix[row][i];
      for (let j = i; j <= size; j++) matrix[row][j] -= factor * matrix[i][j];
    }
  }
  return matrix.map((row) => row[size]);
}

const estimate = (weights, row) => Math.max(0, row.features.reduce((sum, value, index) => sum + value * weights[index], row.center));
const rmse = (rows, field) => round(Math.sqrt(rows.reduce((sum, row) => sum + (row[field] - row.truth) ** 2, 0) / rows.length));

function compare(cell, profile) {
  const localTraining = fitRuns.map((run) => episode(cell, run, profile));
  const fleetTraining = cellIds.filter((other) => other !== cell).map((other, index) => episode(other, fitRuns[index], profile));
  const heldOut = episode(cell, heldOutRun, profile);
  assert.equal(localTraining.length, fleetTraining.length);
  assert([...localTraining, ...fleetTraining].every(({ id }) => id !== heldOut.id));
  assert(fleetTraining.every(({ id }) => id.split(":")[0] !== `${cell}`));
  const localFit = fit(localTraining);
  const fleetFit = fit(fleetTraining);
  const rows = heldOut.rows.map((row) => ({
    tick: row.tick,
    truth: round(row.truth),
    held: round(row.vibration.value),
    local: round(estimate(localFit, row)),
    fleet: round(estimate(fleetFit, row)),
    vibrationSource: row.vibration.source,
    loadSource: row.load.source,
  }));
  assert(rows.every((row) => row.vibrationSource <= row.tick && row.loadSource <= row.tick));
  return {
    cell, test: heldOut.id, localRuns: localTraining.map(({ id }) => id), fleetRuns: fleetTraining.map(({ id }) => id),
    trainSamplesPerFit: localTraining.reduce((sum, run) => sum + run.rows.length, 0),
    fits: { local: localFit.map((value) => round(value, 8)), fleet: fleetFit.map((value) => round(value, 8)) },
    rmse: { held: rmse(rows, "held"), local: rmse(rows, "local"), fleet: rmse(rows, "fleet") },
    rows,
  };
}

const record = {
  schema: "sage-public-fleet-transfer/v1",
  evidenceClass: "SIMULATED",
  physicalAuthority: "non-actuating",
  observedSampleCount: 0,
  source: { path: "/data/sage-public-simulation-v1.json", observationSha256: teaching.observation_sha256 },
  generatorSha256: createHash("sha256").update(readFileSync(new URL(import.meta.url))).digest("hex"),
  cellCount,
  assumptions: [
    "Six synthetic cells vary load and vibration gains, drift, disturbance timing and amplitude. The pulse shape comes from the public teaching trace.",
    "Transport profiles hold the physical waveform fixed. Source delay, jitter and drops govern which packets are available at each estimate.",
    "Each estimator fits five simulated runs and scores a separate run. Local training uses prior runs from the target cell. Shared training holds that cell out entirely.",
    "The first 20 ticks supply unlabeled target calibration. Synthetic truth labels train and score the estimator. Target truth is only used after estimates for scoring.",
    "Tick delays and errors describe this teaching bench. The large-world simulation campaign has its own evidence record.",
  ],
  calibrationTicks,
  profiles: profiles.map((profile) => ({ ...profile, cells: cellIds.map((cell) => compare(cell, profile)) })),
};
const content = `${JSON.stringify(record)}\n`;
if (process.argv.includes("--check")) assert.equal(readFileSync(outputPath, "utf8"), content, "Fleet transfer record differs from its generator");
else writeFileSync(outputPath, content);
console.log(`Fleet transfer: ${profiles.length} profiles, ${cellCount} held-out cells, ${ticks - calibrationTicks} scored ticks per run`);
