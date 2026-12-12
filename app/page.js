import { siteUrl } from "../lib/site";
import { publicFusionSummary, publicSimulationSummary } from "../lib/public-results";
import teachingTrace from "../public/data/sage-public-simulation-v1.json";
import { SageMark } from "./site-chrome";
import { ReplayStage } from "./replay-stage";
import { AdaptationStage } from "./adaptation-stage";
import { PlanComparison } from "./plan-comparison";
import styles from "./exhibit.module.css";

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${siteUrl}#organization`,
      name: "SAGE Suite",
      url: siteUrl,
      logo: `${siteUrl}icon.svg`,
      description:
        "Manufacturing decision intelligence for defensible CNC process planning and simulation-backed comparison.",
      founder: {
        "@id": `${siteUrl}#founder`,
      },
      sameAs: [
        "https://github.com/kohlkat",
        "https://www.linkedin.com/in/david-kohler22",
      ],
    },
    {
      "@type": "Person",
      "@id": `${siteUrl}#founder`,
      name: "David Kohler",
      url: "https://www.linkedin.com/in/david-kohler22",
      sameAs: [
        "https://github.com/kohlkat",
        "https://www.linkedin.com/in/david-kohler22",
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${siteUrl}#website`,
      name: "SAGE Suite",
      url: siteUrl,
      description:
        "The product and research hub for SAGE manufacturing decision intelligence.",
      inLanguage: "en-US",
      publisher: {
        "@id": `${siteUrl}#organization`,
      },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${siteUrl}#software`,
      name: "SAGE Suite",
      url: siteUrl,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Platform-independent",
      description:
        "CNC manufacturing decision intelligence that compares candidate process plans before machine time is committed and returns an evidence-linked packet for qualified human review.",
      creator: {
        "@id": `${siteUrl}#founder`,
      },
      isPartOf: {
        "@id": `${siteUrl}#website`,
      },
      featureList: [
        "Structured manufacturing job and process-plan context",
        "Executable multi-fidelity digital twin ladder",
        "Simulation-backed candidate comparison",
        "Multi-sensor fusion under latency stress",
        "Evidence-linked recommendation packets",
        "Five public-safe independent assurance checks",
        "Explicit simulated and observed evidence labels",
        "Aggregate NVIDIA Isaac Sim campaign evidence",
        "Modeled surface-integrity context",
        "Unsupervised adaptation on raw sensor windows",
        "Latent density, clustering, and next-step prediction",
        "Simulated flute and internal-layout search",
        "Qualified human approval",
      ],
    },
  ],
};

const structuredDataJson = JSON.stringify(structuredData).replace(
  /</g,
  "\\u003c",
);

export default function Home() {
  return (
    <main className={styles.exhibit} id="top">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredDataJson }} />
      <header className={styles.header}>
        <a className={styles.brand} href="/" aria-label="SAGE Suite home">
          <SageMark />
          <span>SAGE<span className={styles.suite}>SUITE</span></span>
        </a>
        <nav aria-label="Main navigation" className={styles.nav}>
          <a href="#factory">Factory</a>
          <a href="/evidence/">Evidence</a>
          <a href="/research/">Research</a>
          <a href="#downloads">Downloads</a>
          <a href="/pilot/">Pilot <span aria-hidden="true">↗</span></a>
        </nav>
      </header>

      <ReplayStage>
        <section className={styles.factory} id="factory" aria-labelledby="factory-heading">
          <div className={styles.sectionHeading}>
            <div>
              <p className={styles.kicker}>PROPOSED · SIMULATED</p>
              <h2 id="factory-heading">From cell to shared model</h2>
            </div>
            <a className={styles.textLink} href="/media/sage-warehouse-fleet-manifest-v1.json" download>Capture record <span aria-hidden="true">↓</span></a>
          </div>
          <div className={styles.factoryFlow} aria-label="Proposed data path">
            <div><strong>Robot and CNC cells</strong><span>Load, vibration and joint state</span></div>
            <span aria-hidden="true">→</span>
            <div><strong>Cell edge NPUs</strong><span>Local feature windows</span></div>
            <span aria-hidden="true">→</span>
            <div><strong>SAGE sensor fusion</strong><span>Cross-cell comparison</span></div>
          </div>
          <PlanComparison
            trace={teachingTrace.observations.map(({ time_s, stage, vibration_proxy_g_rms }) => ({
              time: time_s,
              injectedDisturbance: stage === "disturbance",
              vibration: vibration_proxy_g_rms,
            }))}
            programCount={publicSimulationSummary.programCount}
            medianReduction={publicSimulationSummary.medianReductionPercent}
            lowerReduction={publicSimulationSummary.p10ReductionPercent}
            upperReduction={publicSimulationSummary.p90ReductionPercent}
          />
        </section>
      </ReplayStage>
      <AdaptationStage samples={teachingTrace.observations.map(({ load_proxy_pct, vibration_proxy_g_rms }) => [load_proxy_pct, vibration_proxy_g_rms])} />

      <section className={styles.record} id="downloads" aria-labelledby="records-heading">
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.kicker}>Reviewed records · SIMULATED</p>
            <h2 id="records-heading">Campaign downloads</h2>
          </div>
          <a className={styles.textLink} href="/evidence/">Evidence guide <span aria-hidden="true">↗</span></a>
        </div>
        <dl className={styles.campaigns}>
          <div>
            <dt>Shadow programs</dt>
            <dd>{publicSimulationSummary.programCount.toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>Median modeled score reduction</dt>
            <dd>{publicSimulationSummary.medianReductionPercent.toFixed(1)}%</dd>
          </div>
          <div>
            <dt>Verified result archives</dt>
            <dd>{publicSimulationSummary.archiveCount.toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>Fusion stress episodes</dt>
            <dd>{publicFusionSummary.stressEpisodes.toLocaleString("en-US")}</dd>
          </div>
        </dl>
        <div className={styles.downloads}>
          <a href="/data/sage-public-nvidia-simulation-v1.json" download>NVIDIA campaign <span>JSON ↓</span></a>
          <a href="/data/sage-public-fusion-worldsim-v1.json" download>Fusion campaign <span>JSON ↓</span></a>
          <a href="/data/sage-public-simulation-v1.csv" download>Simulation trace <span>CSV ↓</span></a>
          <a href="/data/SHA256SUMS.txt" download>Checksums <span>TXT ↓</span></a>
        </div>
      </section>

      <footer className={styles.footer}>
        <div>
          <strong>SAGE Suite</strong>
          <p>Physical machine authority is closed today.</p>
        </div>
        <div>
          <a href="/simulation/">Simulation explorer</a>
          <a href="#adaptation">Unsupervised adaptation</a>
          <a href="/privacy/">Privacy &amp; access</a>
        </div>
        <div className={styles.factoryCredits}>
          <a href="https://polyhaven.com/license">Warehouse assets · Poly Haven CC0</a>
          <a href="https://www.mcmaster.com/products/conveyor-bearings/">Component catalog reference · McMaster-Carr</a>
        </div>
      </footer>
    </main>
  );
}
