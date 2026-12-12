import { siteUrl } from "../lib/site";
import pairedRecord from "../public/records/sage-paired-factory-v1.json";
import teachingTrace from "../public/data/sage-public-simulation-v1.json";
import { SiteHeader, SiteFooter } from "./site-chrome";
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
        "Published simulations compare machining plans, synthetic vibration forecasts and fixed-pose arm candidates. Each study links to its evidence for human review.",
      creator: {
        "@id": `${siteUrl}#founder`,
      },
      isPartOf: {
        "@id": `${siteUrl}#website`,
      },
      featureList: [
        "Simulated machining films and synchronized factory cut records",
        "Interactive six-cell simulated factory with peer learning",
        "Online grouping of synthetic sensor windows",
        "Local-only and adaptive peer forecasts of synthetic vibration",
        "Schematic cutter candidates and simulated fixed-pose arm studies",
        "Aggregate NVIDIA simulation campaigns and modeled surface-integrity results",
        "Reviewed public records, capture manifests and file checksums",
      ],
    },
  ],
};

const structuredDataJson = JSON.stringify(structuredData).replace(
  /</g,
  "\\u003c",
);

function errorDifference(condition) {
  const { localRmse, adaptiveRmse } = pairedRecord.conditions.find(row => row.id === condition).scores;
  const percent = (adaptiveRmse / localRmse - 1) * 100;
  const magnitude = Math.abs(percent).toFixed(1);
  return magnitude === "0.0" ? "Equal to displayed precision" : magnitude + "% " + (percent < 0 ? "lower" : "higher");
}

export default function Home() {
  return (
    <div className={styles.exhibit} id="top">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredDataJson }} />
      <SiteHeader />

      <main id="main-content">
        <ReplayStage
          paired={{
            seeds: pairedRecord.seedCount,
            shared: errorDifference("shared"),
            independent: errorDifference("independent"),
            device: pairedRecord.provenance.deviceName,
          }}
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
        />
      </main>
      <SiteFooter />
    </div>
  );
}
