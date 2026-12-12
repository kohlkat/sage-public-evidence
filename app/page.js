import { siteUrl } from "../lib/site";
import { publicFusionSummary, publicSimulationSummary } from "../lib/public-results";
import teachingTrace from "../public/data/sage-public-simulation-v1.json";
import { SageMark } from "./site-chrome";
import { ReplayStage } from "./replay-stage";
import { PlanComparison } from "./plan-comparison";
import { FleetTransfer } from "./fleet-transfer";
import { CutCycle } from "./cut-cycle";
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
        "Simulated packet-only online blending across cells",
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
          <a href="/evidence/">Evidence</a>
          <a href="/research/">Research</a>
          <a href="#downloads">Downloads</a>
          <a href="/pilot/">Pilot <span aria-hidden="true">↗</span></a>
        </nav>
      </header>

      <ReplayStage
        benchmarks={
          <section className={styles.factory} id="factory" aria-label="Factory · PROPOSED · SIMULATED">
            <CutCycle />
            <details className={styles.fleetDetails}>
              <summary>Six-cell fleet transfer benchmark</summary>
              <FleetTransfer />
            </details>
          </section>
        }
        adaptation={
          <PlanComparison study={{
            samples: teachingTrace.observations.map(({ time_s, feed_command_mm_min, vibration_proxy_g_rms, load_proxy_pct }) => ({ time: time_s, feed: feed_command_mm_min, vibration: vibration_proxy_g_rms, load: load_proxy_pct })),
            traceHash: teachingTrace.observation_sha256,
            threshold: teachingTrace.public_demo_policy.threshold,
          }} />
        }
        downloads={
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
              <a href="/data/sage-public-cell-load-path-12mm-v1.json" download>Fixed-pose arm · 12 mm <span>JSON ↓</span></a>
              <a href="/data/sage-public-cell-load-path-v1.json" download>Fixed-pose arm · 16 mm <span>JSON ↓</span></a>
              <a href="/data/sage-public-arm-grid-refinement-v1.json" download>Three-grid comparison <span>JSON ↓</span></a>
              <a href="/data/sage-public-cell-cut-sensors-v1.json" download>Six-cell sensor recording <span>JSON ↓</span></a>
              <a href="/data/sage-public-simulation-v1.csv" download>Simulation trace <span>CSV ↓</span></a>
              <a href="/data/sage-public-record-checksums-v1.txt" download>Data checksums <span>TXT ↓</span></a>
              <a href="/simulation/#compute-record">Where each study ran <span>Open ↗</span></a>
            </div>
          </section>
        }
      />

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
          <a href="https://github.com/ros-industrial/abb/tree/eefdf01c956a6f2129aacb88d598201feff3cf19/abb_irb7600_support">ABB IRB 7600 meshes · ROS-Industrial</a>
          <a href="/licenses/abb-ros-industrial-apache-2.0.txt" rel="license">Apache-2.0 license</a>
          <a href="https://www.mcmaster.com/products/conveyor-bearings/">Component catalog reference · McMaster-Carr</a>
        </div>
      </footer>
    </main>
  );
}
