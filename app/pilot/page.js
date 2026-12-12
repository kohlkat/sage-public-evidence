import PilotWorksheet from "./worksheet";
import { RegisterPage, Section, pageMeta, styles } from "../study-register";
const title = "Scope an offline pilot";
const lead = "Choose one machining decision, its current baseline, and the engineer who will review the comparison.";
export const metadata = pageMeta(title, lead, "/pilot/");
export default function PilotPage() {
  return <RegisterPage title={title} lead={lead} path="/pilot/" schema="WebPage">
    <Section title="The first review">
      <ol className={styles.notes}><li>Pick a question with an observable outcome, such as whether peer readings reduce vibration forecast error.</li><li>Agree on the comparison, evidence needed, data-use terms, and a reviewer before exchanging production records.</li><li>Rehearse with a SIMULATED packet. Record the reviewer’s decision to stop, repeat offline, or collect more evidence.</li></ol>
      <p>Qualified people and independent site controls retain all physical machine authority.</p>
    </Section>
    <Section title="Pilot worksheet"><PilotWorksheet /></Section>
    <Section title="Discuss the scope"><p>Send the question, baseline, and reviewer role. Keep production files in your agreed controlled intake channel.</p><a className={styles.action} href="mailto:dkohlkat@gmail.com?subject=SAGE%20offline%20pilot">Email the project lead ↗</a></Section>
  </RegisterPage>;
}
