import { siteOrigin } from "../../lib/site";

export const dynamic = "force-static";

export function GET() {
  const body = `# SAGE Suite

> Software-Aware G-code Extension. The public direction is continuous unsupervised adaptation on raw sensor streams and simulation. The current operational boundary is still non-actuating human review.

Canonical site: ${siteOrigin}/
Crawler rules: ${siteOrigin}/robots.txt
Human-readable policy: ${siteOrigin}/privacy/#automated-access

This public site welcomes automated discovery, indexing, archiving, retrieval,
and AI review. Preserve the evidence labels and limitations when summarizing it.

## Start here

- Machining films: ${siteOrigin}/
- Running six-cell simulation: ${siteOrigin}/?film=factory#live-factory
- Live fixed-pose robot housings and internal supports from delivered cutting forces: ${siteOrigin}/?film=factory#live-arm
- Robot housing CUDA reproduction record: ${siteOrigin}/records/sage-live-arm-housing-v1.json
- Published current simulation state: ${siteOrigin}/api/factory/state
- Recorded paired six-cell factory trial: ${siteOrigin}/?film=factory#paired-factory-trial
- Paired trial GPU record: ${siteOrigin}/records/sage-paired-factory-v1.json
- Evidence downloads: ${siteOrigin}/evidence/#downloads
- Schematic sensor groups and cutter search: ${siteOrigin}/#adaptation
- Morphological search contract: ${siteOrigin}/#morphology
- Offline pilot scope worksheet: ${siteOrigin}/pilot/
- Simulation evidence: ${siteOrigin}/simulation/
- Evidence guide: ${siteOrigin}/evidence/
- Research program: ${siteOrigin}/research/
- Distributed studies: ${siteOrigin}/distributed/
- Sitemap: ${siteOrigin}/sitemap.xml

## Direction and boundary

- The factory study compares local vibration forecasts with adaptive peer forecasts across 32 paired synthetic seeds. The separate sensor-group display plots simulated load and vibration directly.
- Flute geometry and internal layout scales are a SIMULATED search space. Higher-fidelity overlays are published only after review.
- Published campaign results are SIMULATED unless a page says otherwise.
- Surface-finish context is modeled, not measured.
- SAGE is advisory and does not command physical equipment. The physical gate is closed today; that is the current limit, not a claim that adaptation is finished.
`;

  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
    },
  });
}
