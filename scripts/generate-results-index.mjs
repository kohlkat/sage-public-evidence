import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const root = path.resolve("public");
const indexPath = "records/sage-results-index-v1.json";
const json = file => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const assets = [];
function indexFiles(directory) {
  for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
    const file = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) indexFiles(file);
    else if (entry.isFile() && file !== indexPath) {
      const bytes = fs.readFileSync(path.join(root, file));
      assets.push({ url: "/" + file, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    }
  }
}
for (const directory of ["data", "media", "records"]) indexFiles(directory);
assets.sort((a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0);
const pairs = json("records/sage-paired-factory-v1.json");
const grids = json("data/sage-public-arm-grid-refinement-v1.json");
const joints = json("data/sage-public-arm-joint-search-v1.json");
const sensor = json("data/sage-public-cell-cut-sensors-v1.json");
const machining = json("data/sage-public-nvidia-simulation-v1.json");
const audit = json("records/sage-live-factory-validation-v1.json");
const armEvolution = json("records/sage-live-arm-v1.json");
const armHousing = json("records/sage-live-arm-housing-v1.json");
const sample = json("records/sage-live-factory-sample-v1.json");
const fleet = sample.snapshot.fleetMorphology;
const fusion = json("data/sage-public-fusion-worldsim-v1.json");
const cutter = json("data/sage-public-morphology-intake-v1.json");
const runs = [
  {id:"live-factory", title:"Running six-cell factory", kind:"running synthetic simulation", study:"/?film=factory#live-factory",
    currentState:"/api/factory/state/", recordedSample:"/records/sage-live-factory-sample-v1.json",
    validation:"/records/sage-live-factory-validation-v1.json"},
  {id:"live-arm-housing", title:"Live whole-arm housing evolution", kind:"synthetic fixed-pose shell and interior sizing",
    study:"/?film=factory#live-arm", record:"/records/sage-live-arm-housing-v1.json", execution:armHousing.execution,
    model:armHousing.model, checks:armHousing.checks, loadSwap:armHousing.loadSwap, geometry:armHousing.renderedHousing},
  {id:"live-arm", title:"Earlier axial-member sizing experiment", kind:"archived synthetic fixed-pose lattice",
    study:"/simulation/#lattice-study", record:"/records/sage-live-arm-v1.json", execution:armEvolution.execution,
    model:armEvolution.model, checks:armEvolution.checks, loadSwap:armEvolution.loadSwap},
  {id:"unified-validation", title:"Unified plant and learning validation", kind:"matched synthetic controls on a Vast host",
    study:"/simulation/#unified-validation", record:"/records/sage-live-factory-validation-v1.json", plant:audit.execution.plant,
    audit:audit.execution.audit, provider:"Vast.ai", changeThresholdAbsolute:1e-7, auditImplementation:"scripts/check-live-factory-cuda.py", device:audit.execution.device, trials:audit.trialCount, seeds:audit.seedCount,
    forecasts:audit.sixCellForecasts, donorWeights:audit.donorWeightsCompared, cohorts:audit.cohorts},
  {id:"online-morphology", title:"Online sensor groups and morphology selection", kind:"saved synthetic observation",
    study:"/?film=factory#live-factory", record:"/records/sage-live-factory-sample-v1.json", sampledAt:sample.sampledAt,
    frame:sample.snapshot.frame, admittedReadings:fleet.samples, sourceCounts:fleet.sourceCounts, patterns:fleet.learning.patterns.length,
    armAlternatives:fleet.arm.cases.map(row=>row.id), cutterFlutes:fleet.cutter.costs.map(row=>row.flutes),
    basis:"Online representation and masked vibration prediction. Fixed-pose arm response matrices and a schematic cutter cost guide subsequent simulated steps.",
    historicalCutterIntake:{record:"/data/sage-public-morphology-intake-v1.json",statusAsRecorded:cutter.status}},
  {id:"paired-factory", title:"Paired vibration forecasts", kind:"recorded GPU experiment",
    study:"/?film=factory#paired-factory-trial", record:"/records/sage-paired-factory-v1.json", unit:pairs.unit,
    device:pairs.provenance.deviceName, seeds:pairs.seedCount, conditions:pairs.conditions.map(condition => ({
      id:condition.id, ...condition.scores, seedsFavoringAdaptive:condition.perSeed.filter(row=>row.adaptiveRmse < row.localRmse).length
    })), pairedEffect:pairs.pairedEffect},
  {id:"fixed-pose-arm", title:"Fixed-pose arm under cutting force", kind:"recorded structural solves",
    study:"/?film=factory&frame=223&packet=4%3A216#cell-load-study", record:"/data/sage-public-arm-grid-refinement-v1.json",
    packet:grids.heldOutPacket.packetId, frame:grids.heldOutPacket.fusionFrame, forceN:grids.heldOutPacket.forceN,
    grids:grids.rows.map(row=>({stepMm:row.gridStepMm, displacementUm:Object.fromEntries(row.candidates.map(c=>[c.designId,c.displacementUm])),
      candidate:row.selectedDesignId, laterWins:row.laterLoads.selectedWins, laterLoads:row.laterLoads.packetCount}))},
  {id:"joint-layouts", title:"Shoulder, elbow and wrist packages", kind:"simulation design search",
    study:"/research/#arm-joint-search", record:"/data/sage-public-arm-joint-search-v1.json", candidates:joints.total_candidates,
    feasible:joints.feasible_candidates, pareto:joints.pareto.length},
  {id:"cell-sensors", title:"Six-cell packet benchmark", kind:"recorded synthetic benchmark", study:"/?film=factory&frame=223#cell-signal-field",
    record:"/data/sage-public-cell-cut-sensors-v1.json", benchmark:sensor.benchmark.score, unit:sensor.benchmark.unit},
  {id:"fusion-campaign", title:"Asynchronous sensor fusion", kind:"historical simulated campaign", study:"/simulation/#campaign-results",
    record:"/data/sage-public-fusion-worldsim-v1.json",episodes:fusion.campaign.stress_episodes,workerRuns:fusion.campaign.worker_runs},
  {id:"machining-campaign", title:"Machining campaign", kind:"historical simulated campaign", study:"/evidence/#simulation-results",
    record:"/data/sage-public-nvidia-simulation-v1.json", programs:machining.campaign.robot_programs, archives:machining.campaign.verified_shard_archives}
];
const result = {schema:"sage-results-index/v1", publishedOn:"2026-12-12", evidenceClass:"SIMULATED", physicalAuthority:"NONE",
  scope:"Synthetic studies and their published records. The running state changes. Hashes identify the fixed downloadable files.",
  runs, assets};
const output = JSON.stringify(result, null, 2) + "\n";
const target = path.join(root, indexPath);
if (process.argv.includes("--check")) {
  if (fs.readFileSync(target, "utf8") !== output) throw new Error("Results index does not match released data, media and records");
} else fs.writeFileSync(target, output);
console.log("Results index covers", assets.length, "fixed files and one live endpoint");
