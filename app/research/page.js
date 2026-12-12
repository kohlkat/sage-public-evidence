import { boschHoldouts, evidenceTotals } from "../../lib/public-evidence";
import { ArmSearchStudy } from "../arm-search-study";
import { Entries, RegisterPage, Section, fmt, pageMeta, styles } from "../study-register";
import research from "./research.module.css";

const title = "Research notes";
const lead = "How to test transfer between machines, separate model error from measurement error, and compare an arm under a fixed load.";
export const metadata = pageMeta(title, lead, "/research/");
export default function ResearchPage() {
  return <RegisterPage path="/research/" title={title} lead={lead} schema="ResearchProject">
    <Section id="program" title="Methods and open questions">
      <Entries items={[
        {title:"When does a peer help?",note:"Pair the random seeds and delivery histories. Vary whether cells share their disturbance, then score both models on the same arrivals. An open question is how to detect independent drift before sharing hurts a particular cell.",links:[["Paired trial","/?film=factory#paired-factory-trial"]]},
        {title:"Which changes carry load?",id:"relative-pose-study",note:"Hold pose, applied force, and display scale fixed while comparing candidate material layouts. Changing pose is a separate experiment. Physical stiffness and finish require measurements under the same loads.",links:[["Fixed-pose comparison","/?film=factory&frame=223#cell-load-study"],["Load-transfer study","#arm-load-transfer"]]},
        {title:"How much of the cutting process is measured?",note:"In the teaching trace, spindle and feed are commands, while force-related load, vibration, and temperature are synthetic proxies. Roughness Ra stays unmeasured until an independent surface measurement exists.",links:[["Inspect the trace","/simulation/#browser-replay"]]},
      ]}/>
    </Section>
    <Section id="cross-machine" title="Cross-machine vibration">
      <p>The Bosch evaluation held out one machine at a time. These ratios compare its vibration features with the envelope of the other two machines across {fmt(evidenceTotals.boschRecordings)} recordings. A ratio below one lies within the reference envelope. The evaluation did not score anomaly detection.</p>
      <table className={styles.table}><thead><tr><th>Held out</th><th>Reference</th><th>Recordings</th><th>Ratio</th></tr></thead><tbody>{boschHoldouts.map(row => <tr key={row.machine}><th scope="row">{row.machine}</th><td>{row.referenceMachines}</td><td>{row.recordings}</td><td>{row.ratio.toFixed(3)}</td></tr>)}</tbody></table>
      <div className={styles.links}><a href="https://github.com/boschresearch/CNC_Machining">Bosch dataset and license ↗</a><a href="/evidence/#dataset-ledger">Dataset ledger ↗</a></div>
    </Section>
    <Section title="Sources and prior methods"><Entries items={[
      {title:"Tool orientation in robotic milling",note:"Batista da Silva and colleagues, International Journal of Automation Technology, 2019. Examines how tool orientation affects robotic milling stiffness.",links:[["Read paper","https://www.jstage.jst.go.jp/article/ijat/13/5/13_574/_article/-char/en"]]},
      {title:"Workpiece pose with flexible joints",note:"Applied Sciences, 2019. Models how workpiece pose changes quasi-static milling performance in a flexible-joint robot.",links:[["Read paper","https://www.mdpi.com/2076-3417/9/6/1044"]]},
      {title:"Digital twins for advanced manufacturing",note:"NIST’s research program addresses the validation and interoperability of manufacturing digital twins.",links:[["NIST project","https://www.nist.gov/programs-projects/digital-twins-advanced-manufacturing"]]},
    ]}/></Section>
    <Section title="Cutter geometry" id="morphology"><Entries items={[{title:"Flute and feed study",note:"Compare candidate cutter geometry and feed settings against the simulated teaching trace.",links:[["Open cutter study","/#morphology"],["Morphology JSON","/data/sage-public-morphology-intake-v1.json",true]]}]}/></Section>
    <div className={research.archive}><ArmSearchStudy /></div>
  </RegisterPage>;
}
