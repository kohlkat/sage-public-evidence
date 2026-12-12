import catalog from "../../public/records/sage-results-index-v1.json";
import sample from "../../public/records/sage-live-factory-sample-v1.json";
import validation from "../../public/records/sage-live-factory-validation-v1.json";
import armEvolution from "../../public/records/sage-live-arm-v1.json";
import armHousing from "../../public/records/sage-live-arm-housing-v1.json";
import execution from "../../public/records/sage-execution-v1.json";
import teaching from "../../public/data/sage-public-simulation-v1.json";
import sensor from "../../public/data/sage-public-cell-cut-sensors-v1.json";
import { publicSimulationSummary as machining, publicFusionSummary as fusion } from "../../lib/public-results";
import { siteUrl } from "../../lib/site";
import { RegisterPage, Section, fmt, pageMeta } from "../study-register";
import SimulationExplorer from "./simulation-explorer";
import view from "./results.module.css";

const title = "Simulation results";
const lead = "Results from six learning cells, paired forecast experiments, and fixed-pose arm solves. Each comparison links to its inputs, scores, and sample population.";
export const metadata = pageMeta(title, lead, "/simulation/");
const runs = Object.fromEntries(catalog.runs.map(run => [run.id, run]));
const live = runs["live-factory"];
const pairs = runs["paired-factory"];
const arm = runs["fixed-pose-arm"];
const joints = runs["joint-layouts"];
const sensors = runs["cell-sensors"];
const indexUrl = "/records/sage-results-index-v1.json";

function Links({ items }) {
  return <div className={view.actions}>{items.map(([label, href, file]) =>
    <a key={href} href={href} download={file || undefined}>{label} <span aria-hidden="true">{file ? "↓" : "↗"}</span></a>
  )}</div>;
}
function Facts({ items }) {
  return <dl className={view.facts}>{items.map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  )}</dl>;
}
function Table({ caption, headings, rows }) {
  return <table className={view.table}><caption>{caption}</caption>
    <thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
    <tbody>{rows.map(([label, ...values]) => <tr key={label}><th scope="row">{label}</th>
      {values.map((value, i) => <td key={i}>{value}</td>)}</tr>)}</tbody>
  </table>;
}
function JumpLinks() {
  return <nav className={view.jump} aria-label="Simulation results sections">{[
    ["Factory", "running-factory"], ["Validation", "unified-validation"], ["Forecasts", "paired-results"],
    ["Arm evolution", "live-arm-results"], ["Mechanics archive", "fixed-pose-results"], ["Campaigns", "campaign-results"], ["Compute", "compute-record"], ["Teaching trace", "browser-replay"],
  ].map(([label, id]) => <a href={"#" + id} key={id}>{label}</a>)}</nav>;
}

function FactoryResult() {
  const state = sample.snapshot;
  const fleet = state.fleetMorphology;
  return <Section id="running-factory" title="Running six-cell factory">
    <p className={view.stamp}>SIMULATED · fixed sample from {sample.sampledAt.slice(0, 10)} at {sample.sampledAt.slice(11, 19)} UTC</p>
    <Facts items={[["Snapshot frame", fmt(state.frame)], ["Delivered readings", fmt(fleet.samples)], ["Learned patterns", fleet.learning.patterns.length]]}/>
    <p>All six cells forecast vibration and share arriving readings. The shared model learns sensor patterns. Each cell’s delivered flange forces are also available to the live structural optimizer.</p>
    <details className={view.detail}><summary>Inspect all six contributions at this frame</summary>
      <Table caption="Delivered inputs and reduced-order selections in the archived sample" headings={["Cell", "Inputs", "Arm proxy", "Flutes"]}
        rows={state.cells.map(cell => [String(cell.id).padStart(2,"0") + " " + cell.kind, fmt(fleet.sourceCounts[cell.id - 1]), cell.morphology.arm.id, cell.morphology.cutter.flutes])}/>
    </details>
    <Links items={[["Open live factory",live.study],["Current state JSON",live.currentState],["Fixed sample JSON",live.recordedSample,true]]}/>
  </Section>;
}

function ValidationResult() {
  const report = validation;
  const { execution: host, pairedChanges: change } = report;
  const controlName = { integrated:"Integrated", localOnly:"Local only", morphologyOff:"Geometry off" };
  const precision = n => n.toFixed(5);
  const integratedEffect = drift => {
    const row = report.cohorts.find(c => c.control === "integrated" && c.disturbance === drift);
    const pct = 100 * (row.adaptiveRmse / row.localRmse - 1);
    return Math.abs(pct).toFixed(2) + "% " + (pct < 0 ? "lower" : "higher");
  };
  return <Section id="unified-validation" title="Unified run validation">
    <p className={view.stamp}>{runs["unified-validation"].provider} · {host.plant} plant · {host.audit.replace("cuda","CUDA")} audit · {host.device}</p>
    <Facts items={[["Paired seeds",report.seedCount],["Closed-loop trajectories",fmt(report.trialCount)],["Cell forecasts checked",fmt(report.sixCellForecasts)]]}/>
    <p>Within the integrated runs, peer-assisted forecast RMSE was <strong>{integratedEffect("shared")} with shared drift</strong> and <strong>{integratedEffect("independent")} with independent drift</strong> against the same cell’s local estimate.</p>
    <p>The plant ran {fmt(report.framesPerTrial)} frames per trial. Across matched seeds, disabling peer learning changed {fmt(change.localOnly.forecast.rowsChanged)} issued forecasts. Disabling geometry feedback changed the latest delivered load on {fmt(change.morphologyOff.load.rowsChanged)} cell-frames. Both comparisons count absolute differences above {runs["unified-validation"].changeThresholdAbsolute.toExponential(0)}.</p>
    <details className={view.detail}><summary>Six scored cohorts and audit scope</summary>
      <Table caption="Vibration RMSE in g RMS · packets delivered by the final tick" headings={["Drift / control","Matched","Local","Issued"]}
        rows={report.cohorts.map(row => [row.disturbance + " / " + controlName[row.control],fmt(row.matched),precision(row.localRmse),precision(row.adaptiveRmse)])}/>
      <p>The GPU audit reconstructed physics, transport, forecasts, and receipt-matched errors and compared {fmt(report.donorWeightsCompared)} donor-weight entries. Maximum absolute signed-force deviation was {report.maximumAbsoluteDeviation.deliveredSignedForceN.toExponential(2)} N. The audit checked arm and cutter choices against CPU learner diagnostics. The online representation and mentor models ran on the CPU.</p>
    </details>
    <Links items={[["Validation JSON",live.validation,true],["Open the live system",live.study]]}/>
  </Section>;
}

function ForecastResult() {
  return <Section id="paired-results" title="When peers help">
    <p className={view.stamp}>Paired vibration trial · {pairs.seeds} seeds · {pairs.device}</p>
    <div className={view.effects}>{pairs.conditions.map(row => {
      const change = 100 * (row.adaptiveRmse / row.localRmse - 1);
      return <div key={row.id}><span>{row.id === "shared" ? "Shared drift" : "Independent drift"}</span>
        <strong>{Math.abs(change).toFixed(1)}% {change < 0 ? "lower" : "higher"}</strong><small>forecast RMSE with peer readings</small></div>;
    })}</div>
    <Table caption="RMSE in g RMS · same matched readings for both models within each condition" headings={["Drift","Local","Adaptive","Seeds improved"]}
      rows={pairs.conditions.map(c => [c.id === "shared" ? "Shared" : "Independent",c.localRmse.toFixed(5),c.adaptiveRmse.toFixed(5),c.seedsFavoringAdaptive + "/" + pairs.seeds])}/>
    <p className={view.note}>{fmt(pairs.conditions[0].matched)} matched readings per condition. A seed counts as improved when its adaptive RMSE is lower than its own local baseline.</p>
    <Links items={[["Replay both conditions",pairs.study],["Paired RTX JSON",pairs.record,true]]}/>
  </Section>;
}

function ArmHousingResult() {
  const result = armHousing;
  const delivered = result.trials.filter(t => t.kind === 'asDelivered').length;
  const geometry = result.renderedHousing;
  const matrix = result.loadSwap.gpuComplianceNmm;
  return <Section id="live-arm-results" title="Live robot arm housings">
    <p className={view.stamp}>SIMULATED · locked pose · Vast · {result.execution.audit} · {result.execution.device}</p>
    <Facts items={[
      ["Load histories", fmt(result.trials.length)],
      ["Force samples", fmt(result.protocol.issuedLoads)],
      ["Accepted sizing updates", fmt(result.protocol.acceptedSizingIterations)],
    ]}/>
    <p>Sampled cutting forces change the contour of the shoulder, elbow, and wrist housings and the material supporting the bearings. The live cutaway reveals the inside of the same generated shell. Joint axes, mounting centers, and tool flange stay fixed.</p>
    <p>The rerun covered {delivered} delivered-force histories and {result.trials.length - delivered} controls. In the equal-magnitude direction test, {fmt(geometry.exterior.movedOverOneMicron)} exterior-view vertices and {fmt(geometry.section.movedOverOneMicron)} cutaway-view vertices moved by more than 1 µm.</p>
    <details className={view.detail}><summary>Compare the direction tests</summary>
      <Table caption="Modeled compliance in N·mm · lower is stiffer"
        headings={["Design", "Load A", "Load B"]}
        rows={matrix.map((row, i) => ["Sized for load " + (i === 0 ? "A" : "B"), ...row.map(value => value.toFixed(5))])}/>
      <Table caption="Maximum changes under the matched force rotation · mm"
        headings={["Housing", "Exterior contour", "Internal vertices"]}
        rows={["shoulder", "elbow", "wrist"].map(name => {
          const change = geometry.byJoint[name];
          return [name[0].toUpperCase() + name.slice(1), change.exterior.maxSupportDistanceChangeMm.toFixed(2), change.interior.maxMovementMm.toFixed(2)];
        })}/>
    </details>
    <Links items={[["Open live arm", "/?film=factory#live-arm"], ["Housing CUDA run JSON", "/records/sage-live-arm-housing-v1.json", true]]}/>
  </Section>;
}

function ArmEvolutionResult() {
  const result = armEvolution;
  const changed = result.checks.directionRibGroups;
  const swap = result.loadSwap.gpuComplianceNmm;
  return <Section id="lattice-study" title="Earlier lattice experiment">
    <p className={view.stamp}>SIMULATED · archived axial-member model · Vast CUDA · {result.execution.device}</p>
    <Facts items={[
      ["Structural nodes", fmt(result.model.nodes)],
      ["Sized members", fmt(result.model.members)],
      ["Members changed in direction check", fmt(result.checks.directionChangedMemberRadiiOverOneMicron)],
    ]}/>
    <p>The optimizer redistributes a fixed volume between exterior members and internal braces. The shoulder mount is clamped. Shoulder, elbow, wrist, and flange datums stay at the same nominal pose as member thickness changes.</p>
    <p>Rotating the test load at equal magnitude changed {fmt(changed.outerFaceRibs.changedRadiiOverOneMicron)} outer-face radii and {fmt(changed.centerPlaneRibs.changedRadiiOverOneMicron)} center-plane radii by more than 1 µm. Each design was stiffer under the direction that shaped it.</p>
    <details className={view.detail}><summary>Compare both loads on both designs</summary>
      <Table caption="Compliance in N·mm · equal material volume · lower is stiffer"
        headings={["Design", "Load A", "Load B"]}
        rows={swap.map((row, i) => ["Sized for load " + (i === 0 ? "A" : "B"), ...row.map(value => value.toFixed(5))])}/>
      <p>The browser CPU solver and independent CUDA implementation used the same synthetic load sequence. Their maximum cross-section difference was {result.checks.maxAreaDifferenceCpuGpuMm2.toExponential(2)} mm².</p>
    </details>
    <Links items={[["Lattice CUDA run JSON", "/records/sage-live-arm-v1.json", true]]}/>
  </Section>;
}

function MechanicsResult() {
  const fine = arm.grids.find(row => row.stepMm === 12);
  return <>
    <Section id="fixed-pose-results" title="Fixed-pose arm under load">
      <p className={view.stamp}>Cell 04 · source packet {arm.packet} · received at frame {arm.frame}</p>
      <p>At 12 mm grid spacing, the alternate arm reduced modeled flange displacement from <strong>{fine.displacementUm.baseline.toFixed(2)} to {fine.displacementUm.alternate.toFixed(2)} µm</strong>. Both arms saw the same pose and force vector [{arm.forceN.map(n => n.toFixed(2)).join(", ")}] N.</p>
      <Table caption="Displacement at the decision load and alternate-arm wins on later loads" headings={["Grid","Baseline, µm","Alternate, µm","Later wins"]}
        rows={arm.grids.map(g => [g.stepMm + " mm",g.displacementUm.baseline.toFixed(2),g.displacementUm.alternate.toFixed(2),g.laterWins + "/" + g.laterLoads])}/>
      <Links items={[["Inspect packet and arm",arm.study],["Three-grid JSON",arm.record,true]]}/>
    </Section>
    <Section id="arm-joint-search" title="Joint package search">
      <Facts items={[["Layouts screened",fmt(joints.candidates)],["Passed load and fit checks",fmt(joints.feasible)],["Pareto layouts",fmt(joints.pareto)]]}/>
      <p>Shoulder, elbow, and wrist packages trade mass against modeled deflection at one fixed pose. On the Pareto frontier, improving one objective costs performance on the other.</p>
      <Links items={[["Inspect joint layouts",joints.study],["Joint search JSON",joints.record,true]]}/>
    </Section>
  </>;
}

function SensorResult() {
  const score = sensors.benchmark;
  const models = { local:"Local", edgeAdaptive:"Edge adaptive", adaptive:"Adaptive", frozen:"Frozen" };
  return <Section id="cell-sensor-results" title="Recorded sensor benchmark">
    <p>Across <strong>{fmt(score.matched)} matched readings</strong> from {sensor.benchmark.heldOutSeeds.length} held-out seeds, the local forecast had the lowest aggregate vibration error. The signal-field replay displays seed {sensor.benchmark.representativeSeed}.</p>
    <Table caption="Receipt-matched vibration RMSE in g RMS · lower is better" headings={["Forecast","RMSE"]}
      rows={Object.entries(models).map(([key,label]) => [label,score.rmse[key].toFixed(5)])}/>
    <Links items={[["Inspect cutting signals",sensors.study],["Sensor benchmark JSON",sensors.record,true]]}/>
  </Section>;
}

function CampaignResult() {
  return <Section id="campaign-results" title="Historical campaigns">
    <div className={view.campaign}><h3>Machining programs</h3>
      <p>{fmt(machining.programCount)} shadow programs across {machining.scenarioCellCount} shape/material combinations and {fmt(machining.archiveCount)} verified archives. Median synthetic objective fell {machining.medianReductionPercent.toFixed(1)}% against each program’s baseline. The surrogate was withheld from promotion.</p>
      <Links items={[["Machining JSON",runs["machining-campaign"].record,true],["Modeled surface retrospective","/data/sage-public-nvidia-surface-integrity-v1.json",true]]}/>
    </div>
    <div className={view.campaign} id="fusion-twin"><h3>Asynchronous sensor fusion</h3>
      <p>{fmt(fusion.stressEpisodes)} stress episodes across {fmt(fusion.workerRuns)} worker runs and a {fusion.sensorCatalogSize}-sensor catalog. Mean identifiability was {fusion.x2IdentMean.toFixed(3)} at 2× latency and {fusion.x4IdentMean.toFixed(3)} at 4× latency.</p>
      <Links items={[["Fusion JSON","/data/sage-public-fusion-worldsim-v1.json",true],["Campaign evidence","/evidence/#simulation-results"]]}/>
    </div>
  </Section>;
}

export default function SimulationPage() {
  const distributions = [indexUrl,live.recordedSample,live.validation,pairs.record,"/data/sage-public-simulation-v1.csv"].map(url => ({
    "@type":"DataDownload",encodingFormat:url.endsWith(".csv") ? "text/csv" : "application/json",contentUrl:new URL(url,siteUrl).href,
  }));
  return <RegisterPage title={title} lead={lead} path="/simulation/" schema="Dataset" extra={{distribution:distributions}}>
    <JumpLinks/><FactoryResult/><ArmHousingResult/><ValidationResult/><ForecastResult/><MechanicsResult/><ArmEvolutionResult/><SensorResult/><CampaignResult/>
    <Section id="compute-record" headingId="compute-title" title="Compute and downloads">
      <p>The results index lists fixed artifacts with byte sizes and SHA-256 hashes. The current-state endpoint advances with the running simulation.</p>
      <Links items={[["Results index JSON",indexUrl,true],["Execution register JSON","/records/sage-execution-v1.json",true],["All downloads","/evidence/#downloads"]]}/>
      <details className={view.detail}><summary>Earlier execution environments and studies</summary><ul className={view.records}>
        {execution.groups.map(g => <li key={g.name}><a href={g.name === "Arm load transfer" ? "/research/#arm-load-transfer" : g.open}>{g.name} ↗</a><span>{g.backend}</span></li>)}
      </ul></details>
      <div className={view.legacy}><a id="arm-load-transfer" href="/research/#arm-load-transfer">Arm load transfer ↗</a><a id="arm-morphology" href="/research/#arm-morphology">Arm candidates ↗</a><a id="morphology" href="/#morphology">Cutter study ↗</a></div>
    </Section>
    <section id="browser-replay" className={view.archive} aria-label="Historical teaching trace"><SimulationExplorer />
      <p id="disclaimer-title">{fmt(teaching.summary.sample_count)} one-second synthetic samples. The illustrative {teaching.public_demo_policy.threshold} g RMS rule withheld {teaching.summary.withheld_sample_count}. Surface roughness Ra is unmeasured.</p>
      <Links items={[["Teaching CSV","/data/sage-public-simulation-v1.csv",true],["Teaching JSON","/data/sage-public-simulation-v1.json",true],["Trace checksums","/data/SHA256SUMS.txt",true]]}/>
    </section>
  </RegisterPage>;
}
