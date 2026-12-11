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

- Product overview: ${siteOrigin}/
- Unsupervised adaptation: ${siteOrigin}/#adaptation
- Morphological search contract: ${siteOrigin}/#morphology
- Offline pilot scope worksheet: ${siteOrigin}/pilot/
- Simulation evidence: ${siteOrigin}/simulation/
- Evidence guide: ${siteOrigin}/evidence/
- Research program: ${siteOrigin}/research/
- Distributed studies: ${siteOrigin}/distributed/
- Sitemap: ${siteOrigin}/sitemap.xml

## Direction and boundary

- The learning path is unsupervised: reconstruct raw sensor windows, estimate latent density, cluster online, and predict the next latent step. No synthetic labels are the training target.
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
