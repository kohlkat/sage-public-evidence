import exhibit from "../../public/data/sage-public-distributed-learning-v3.json";
import { Entries, RegisterPage, Section, pageMeta, styles } from "../study-register";
const title = "Distributed studies";
const lead = "Forty simulated workers explore randomized stock in parallel. Open the Isaac Sim capture or compare the two earlier WebGL versions.";
export const metadata = pageMeta(title, lead, "/distributed/");
const film = version => "/?film=distributed-" + version + "#simulation";
const raw = version => "/data/sage-public-distributed-learning-" + version + ".json";
export default function DistributedPage() {
  const background = exhibit.exhibit.background;
  return <RegisterPage path="/distributed/" title={title} lead={lead} schema="CollectionPage">
    <Section title="Isaac Sim grid"><a className={styles.coverLink} href={film("v3")} aria-label="Open the 40-cell Isaac Sim film"><img src="/media/sage-distributed-learning-poster-v3.jpg" width="1280" height="720" alt="Forty virtual work cells arranged in the simulated factory." /></a>
      <div className={styles.links}><a href={film("v3")}>Play Isaac Sim film ↗</a><a href={raw("v3")} download>Exhibit JSON ↓</a></div>
      <p className={styles.note}>Panorama by {background.credit}. <a href={background.source}>Image source</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>
    </Section>
    <Section title="Version archive" id="distributed-studies"><Entries items={[
      ["v3","Isaac Sim floor-to-overview capture"],["v2","WebGL machine-shop view"],["v1","WebGL teaching grid"],
    ].map(([version, title]) => ({title:version.toUpperCase() + " / " + title,links:[["Film",film(version)],["Study JSON",raw(version),true],["Capture manifest","/media/sage-distributed-learning-manifest-" + version + ".json",true]]}))}/></Section>
    <Section title="Compare learning"><Entries items={[{title:"Six-cell paired trial",note:"Across 32 paired synthetic seeds, the adaptive forecast had lower pooled error than the local-only forecast under shared drift and higher error under independent drift.",links:[["Run the comparison","/?film=factory#paired-factory-trial"]]},{title:"Published campaign records",note:"The machining and asynchronous-fusion campaigns each have their own sample population and aggregate scores.",links:[["Evidence register","/evidence/#simulation-results"]]}]}/></Section>
  </RegisterPage>;
}
