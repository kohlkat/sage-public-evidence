import paired from "../../public/records/sage-paired-factory-v1.json";
import { publicFusionSummary as fusion, publicSimulationSummary as machining } from "../../lib/public-results";
import { datasetEvidence, evidenceTerms } from "../../lib/public-evidence";
import { publicKernels } from "../../lib/public-kernels";
import { Entries, RegisterPage, Section, fmt, pageMeta, styles } from "../study-register";

const title = "Evidence register";
const lead = "Inspect each study, its measurements, and the record behind its result.";
export const metadata = pageMeta(title, lead, "/evidence/");
const trial = "/?film=factory#paired-factory-trial";
const rawTrial = "/records/sage-paired-factory-v1.json";
const record = slug => "/data/sage-public-" + slug + ".json";
const raw = (label, href) => [label, href, true];
const groups = [
  ["Factory and arm", [
    ["Six-cell signals", "cell-cut-sensors-v1"], ["Part and force timeline", "factory-part-cycle-v2"],
    ["Fixed-pose arm · 12 mm", "cell-load-path-12mm-v1"], ["Fixed-pose arm · 16 mm", "cell-load-path-v1"], ["Grid refinement", "arm-grid-refinement-v1"],
    ["Joint hardware search", "arm-joint-search-v1"], ["Cutting loads", "arm-cutting-loads-v1"], ["Arm geometry", "arm-geometry-study-v1"],
    ["Load transfer", "arm-load-transfer-v1"], ["Whole-arm topology", "whole-arm-topology-v1"], ["Cutter morphology", "morphology-intake-v1"],
  ]],
  ["Learning and teaching archives", [
    ["Original edge-to-fleet replay", "factory-fusion-v1"], ["Online fleet update", "fleet-online-v1"], ["Fleet transfer", "fleet-transfer-v1"], ["Cut-cycle learning", "cut-cycle-learning-v1"],
    ["Distributed grid · v1", "distributed-learning-v1"], ["Distributed grid · v2", "distributed-learning-v2"], ["Distributed grid · v3", "distributed-learning-v3"],
    ["Teaching trace", "simulation-v1"],
  ]],
];
export default function EvidencePage() {
  const scores = paired.conditions;
  return <RegisterPage title={title} lead={lead} path="/evidence/" action={<a className={styles.action} href="#downloads">Browse downloads ↓</a>}>
    <Section id="quick-tour" title="Paired factory trial">
      <dl className={styles.facts}><div><dt>Paired synthetic seeds</dt><dd>{paired.seedCount}</dd></div><div><dt>Matched readings per condition</dt><dd>{fmt(scores[0].scores.matched)}</dd></div></dl>
      <p>Both models forecast vibration in six simulated cells and are scored on the same delivered readings. The adaptive model can also use readings received from other cells. Seeds, packet delays and drops are paired across conditions.</p>
      <table className={styles.table}><thead><tr><th>Drift</th><th>Local RMSE</th><th>Adaptive RMSE</th></tr></thead><tbody>{scores.map(c => <tr key={c.id}><th scope="row">{c.id === "shared" ? "Shared" : "Independent"}</th><td>{c.scores.localRmse.toFixed(5)}</td><td>{c.scores.adaptiveRmse.toFixed(5)}</td></tr>)}</tbody></table>
      <p className={styles.note}>g RMS · lower is better · {paired.provenance.deviceName} · SIMULATED</p>
      <p>Across the {paired.seedCount} seeds, the adaptive model beat the local forecast in {scores.find(c => c.id === "shared").perSeed.filter(r => r.adaptiveRmse < r.localRmse).length} runs under shared drift and {scores.find(c => c.id === "independent").perSeed.filter(r => r.adaptiveRmse < r.localRmse).length} under independent drift.</p>
      <div className={styles.links}><a href={trial}>Explore paired forecasts ↗</a><a href={rawTrial} download>Trial JSON ↓</a></div>
    </Section>
    <Section id="simulation-results" headingId="evidence-results-heading" title="Campaign results">
      <Entries items={[
        {title:"NVIDIA shadow programs",note:fmt(machining.programCount) + " programs covered " + machining.scenarioCellCount + " shape/material combinations. Median modeled objective fell " + machining.medianReductionPercent.toFixed(1) + "% against each program’s baseline. " + fmt(machining.archiveCount) + " result archives passed integrity checks. The surrogate was withheld from promotion.",links:[raw("Campaign JSON",record("nvidia-simulation-v1"))]},
        {title:"Asynchronous sensor fusion",note:fmt(fusion.stressEpisodes) + " synthetic episodes across " + fusion.workerRuns + " worker runs. Doubling then quadrupling transport latency reduced mean identifiability from " + fusion.x2IdentMean.toFixed(3) + " to " + fusion.x4IdentMean.toFixed(3) + ".",links:[raw("Fusion JSON",record("fusion-worldsim-v1"))]},
        {title:"Surface integrity",note:"The retrospective applies a corner-radius sensitivity interval to the same machining trajectories. Surface roughness Ra and historical corner radius were unmeasured.",links:[raw("Surface JSON",record("nvidia-surface-integrity-v1"))]},
      ]} />
    </Section>
    <Section id="downloads" title="Downloads">
      <Entries items={[
        {title:"Running six-cell factory",note:"Inspect the shared simulation, its saved six-cell state, and the validation run for the learning and morphology feedback loop.",links:[["Simulation results","/simulation/"],["Live line","/?film=factory#live-factory"],raw("Saved state","/records/sage-live-factory-sample-v1.json"),raw("Validation JSON","/records/sage-live-factory-validation-v1.json")]},
        {title:"Whole-arm housing evolution",note:"Live fixed-pose shell and internal-support sizing, with the model rerun on Vast.",links:[["Live arm","/?film=factory#live-arm"],raw("Housing CUDA JSON","/records/sage-live-arm-housing-v1.json"),raw("Earlier lattice study","/records/sage-live-arm-v1.json")]},
        {title:"Complete results index",note:"Study outcomes, download paths, sizes and SHA-256 digests for the published data, capture records and films.",links:[raw("Results index","/records/sage-results-index-v1.json")]},
        {title:"Paired factory experiment",note:"Two disturbance conditions, per-seed scores, six cell streams, and RTX execution provenance.",links:[raw("Paired RTX JSON",rawTrial)]},
        {title:"Machining and sensor campaigns",links:[raw("Machining",record("nvidia-simulation-v1")),raw("Fusion",record("fusion-worldsim-v1")),raw("Surface",record("nvidia-surface-integrity-v1"))]},
        {title:"Teaching trace",id:"guided-replay",note:"120 one-second synthetic samples with modeled vibration, load, and temperature.",links:[["Inspect samples","/simulation/#browser-replay"],raw("CSV","/data/sage-public-simulation-v1.csv"),raw("JSON",record("simulation-v1"))]},
        {title:"Execution and file integrity",links:[["Compute register","/simulation/#compute-record"],raw("Execution JSON","/records/sage-execution-v1.json"),raw("Record checksums","/data/sage-public-record-checksums-v1.txt"),raw("Trace checksums","/data/SHA256SUMS.txt")]},
      ]} />
      {groups.map(([name, items]) => <details className={styles.fold} key={name}><summary>{name} · {items.length} records</summary><Entries items={items.map(([title, slug]) => ({title, links:[raw("JSON",record(slug))]}))} /></details>)}
    </Section>
    <Section title="Dataset ledger" id="dataset-ledger" headingId="classes-heading">
      <Entries items={datasetEvidence.map(item => ({ title:item.shortName, note:item.status + ". " + item.rights, id:item.id === "bosch" ? "bosch-heading" : item.id, links:[[item.sourceLabel,item.sourceUrl]] }))} />
    </Section>
    <Section title="Method definitions" id="glossary"><details className={styles.fold}><summary>Evidence terminology</summary><Entries items={evidenceTerms.map(t => ({id:"term-" + t.id,title:t.term,note:t.definition,links:[]}))}/></details>
      <details id="kernels" className={styles.fold}><summary>Five assurance kernels</summary><Entries items={publicKernels.map(k => ({title:k.shortName,note:k.question,links:[]}))}/></details>
    </Section>
  </RegisterPage>;
}
