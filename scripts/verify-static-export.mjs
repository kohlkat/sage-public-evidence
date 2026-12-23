import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readFragmentedMp4DurationSeconds } from "./public-replay-scene.mjs";
import { clusterSamples, warmup } from "../lib/sensor-clusters.mjs";
import { replayDecision } from "../lib/decision-replay.mjs";
import { replayFleetOnline } from "../lib/fleet-online.mjs";
import { verifyCellLoadPath } from "./verify-cell-load-path.mjs";
import { recordCutReceipt } from "./cut-receipt-status.mjs";

const outputDirectory = path.resolve("out");
const configuredOrigin =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
  "https://sage-public-evidence.vercel.app";
const siteOrigin = new URL(configuredOrigin).origin;
const requiredFiles = [
  "index.html",
  "evidence/index.html",
  "research/index.html",
  "simulation/index.html",
  "distributed/index.html",
  "privacy/index.html",
  "pilot/index.html",
  "404.html",
  "icon.svg",
  "llms.txt",
  "manifest.webmanifest",
  "licenses/abb-ros-industrial-apache-2.0.txt",
  "opengraph-image.png",
  "robots.txt",
  "data/sage-public-simulation-v1.csv",
  "data/sage-public-simulation-v1.json",
  "data/sage-public-nvidia-simulation-v1.json",
  "data/sage-public-nvidia-surface-integrity-v1.json",
  "data/sage-public-fusion-worldsim-v1.json",
  "data/sage-public-fleet-transfer-v1.json",
  "data/sage-public-fleet-online-v1.json",
  "data/sage-public-cut-cycle-learning-v1.json",
  "data/sage-public-factory-part-cycle-v2.json",
  "data/sage-public-factory-fusion-v1.json",
  "data/sage-public-cell-cut-sensors-v1.json",
  "data/sage-public-cell-load-path-v1.json",
  "data/sage-public-cell-load-path-12mm-v1.json",
  "data/sage-public-arm-grid-refinement-v1.json",
  "data/sage-public-record-checksums-v1.txt",
  "records/sage-execution-v1.json",
  "records/sage-paired-factory-v1.json",
  "records/sage-live-factory-sample-v1.json",
  "records/sage-live-arm-v1.json",
  "records/sage-live-arm-housing-v1.json",
  "records/sage-live-factory-validation-v1.json",
  "records/sage-results-index-v1.json",
  "data/sage-public-distributed-learning-v1.json",
  "data/sage-public-distributed-learning-v2.json",
  "data/sage-public-distributed-learning-v3.json",
  "data/SHA256SUMS.txt",
  "data/sage-public-arm-geometry-study-v1.json",
  "data/sage-public-arm-cutting-loads-v1.json",
  "data/sage-public-arm-load-transfer-v1.json",
  "data/sage-public-arm-joint-search-v1.json",
  "data/sage-public-whole-arm-topology-v1.json",
  "media/sage-whole-arm-gpu-replay-v1.mp4",
  "media/sage-whole-arm-gpu-poster-v1.jpg",
  "media/sage-whole-arm-gpu-descriptions-v1.vtt",
  "media/sage-whole-arm-gpu-capture-v1.json",
  "media/sage-isaac-capture-manifest-v4.json",
  "media/sage-simulation-replay-captions-v4.vtt",
  "media/sage-simulation-replay-manifest-v4.json",
  "media/sage-simulation-replay-poster-v4.jpg",
  "media/sage-simulation-replay-v4.mp4",
  "media/sage-isaac-capture-manifest-v5.json",
  "media/sage-simulation-replay-captions-v5.vtt",
  "media/sage-simulation-replay-manifest-v5.json",
  "media/sage-simulation-replay-poster-v5.jpg",
  "media/sage-simulation-replay-v5.mp4",
  "media/sage-distributed-learning-v1.mp4",
  "media/sage-distributed-learning-poster-v1.jpg",
  "media/sage-distributed-learning-captions-v1.vtt",
  "media/sage-distributed-learning-manifest-v1.json",
  "media/sage-distributed-learning-v2.mp4",
  "media/sage-distributed-learning-poster-v2.jpg",
  "media/sage-distributed-learning-captions-v2.vtt",
  "media/sage-distributed-learning-manifest-v2.json",
  "media/sage-distributed-learning-v3.mp4",
  "media/sage-distributed-learning-poster-v3.jpg",
  "media/sage-distributed-learning-captions-v3.vtt",
  "media/sage-distributed-learning-manifest-v3.json",
  "media/sage-isaac-distributed-capture-manifest-v3.json",
  "media/sage-warehouse-fleet-v1.mp4",
  "media/sage-warehouse-fleet-poster-v1.jpg",
  "media/sage-warehouse-fleet-captions-v1.vtt",
  "media/sage-warehouse-fleet-manifest-v1.json",
  "media/sage-warehouse-part-cycle-manifest-v2.json",
  "media/sage-warehouse-part-cycle-v2.mp4",
  "media/sage-warehouse-part-cycle-poster-v2.jpg",
  "media/sage-warehouse-part-cycle-captions-v2.vtt",
  "media/sage-warehouse-fusion-v3.mp4",
  "media/sage-warehouse-fusion-manifest-v3.json",
  "media/sage-warehouse-fusion-poster-v3.jpg",
  "media/sage-warehouse-fusion-captions-v3.vtt",
  "media/sage-latenterra-warehouse-full-telemetry-uhd-v1.mp4",
  "media/sage-latenterra-warehouse-overview-uhd-v1.mp4",
  "media/sage-latenterra-warehouse-wrist-cam-uhd-v1.mp4",
  "media/sage-latenterra-warehouse-preview-uhd-v1.png",
  "media/sage-latenterra-warehouse-telemetry-poster-v1.jpg",
  "media/sage-latenterra-warehouse-overview-poster-v1.jpg",
  "media/sage-latenterra-warehouse-wrist-poster-v1.jpg",
  "media/sage-latenterra-warehouse-full-telemetry-captions-v1.vtt",
  "media/sage-latenterra-warehouse-overview-captions-v1.vtt",
  "media/sage-latenterra-warehouse-wrist-captions-v1.vtt",
  "media/sage-latenterra-warehouse-full-telemetry-manifest-v1.json",
  "media/sage-latenterra-warehouse-overview-manifest-v1.json",
  "media/sage-latenterra-warehouse-wrist-manifest-v1.json",
  "data/sage-public-latenterra-warehouse-cutting-v1.json",
  "media/third-party/noirlab-machine-shop-360-4096.jpg",
  "media/third-party/noirlab-machine-shop-credit.md",
  "sitemap.xml",
];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function read(relativePath) {
  return fs.readFileSync(path.join(outputDirectory, relativePath), "utf8");
}

const pilotPage = read("pilot/index.html");
for (const label of ["Download scope worksheet", "Designated reviewer", "SIMULATED", "Data-use approval reference"]) {
  assert(pilotPage.includes(label), `Pilot worksheet is missing ${label}`);
}
assert(pilotPage.includes('action="') === false, "Pilot worksheet must not submit fields to a server");
assert(read("sitemap.xml").includes(`${siteOrigin}/pilot/`), "Pilot worksheet is missing from sitemap");

const sourceTextExtensions = new Set([
  ".css",
  ".csv",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".svg",
  ".txt",
  ".usda",
  ".vtt",
  ".webmanifest",
  ".yaml",
  ".yml",
]);

function readTextTree(rootPath) {
  if (!fs.existsSync(rootPath)) return [];

  return fs.readdirSync(rootPath, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(rootPath, entry.name);
    if (entry.isDirectory()) return readTextTree(entryPath);
    if (
      entry.isFile() &&
      sourceTextExtensions.has(path.extname(entry.name).toLowerCase())
    ) {
      return [fs.readFileSync(entryPath, "utf8")];
    }
    return [];
  });
}

for (const relativePath of requiredFiles) {
  assert(
    fs.existsSync(path.join(outputDirectory, relativePath)),
    `Missing static export asset: ${relativePath}`,
  );
}
assert(
  !fs.existsSync(path.join(outputDirectory, ".well-known/tdmrep.json")),
  "The retired text-and-data-mining reservation remains in the static export.",
);

const home = read("index.html");
const evidence = read("evidence/index.html");
const research = read("research/index.html");
const simulation = read("simulation/index.html");
const distributed = read("distributed/index.html");
const privacy = read("privacy/index.html");
const robots = read("robots.txt");
const sitemap = read("sitemap.xml");
const llms = read("llms.txt");
const gitAttributes = fs
  .readFileSync(path.resolve(".gitattributes"), "utf8")
  .split(/\r?\n/);
assert(
  gitAttributes.includes(
    "/public/data/sage-public-nvidia-surface-integrity-v1.json text eol=lf",
  ),
  "Surface-integrity evidence must have an explicit LF checkout contract.",
);
const vercelConfiguration = JSON.parse(
  fs.readFileSync(path.resolve("vercel.json"), "utf8"),
);
const vercelGlobalHeaders = new Map(
  vercelConfiguration.headers
    ?.find((entry) => entry.source === "/(.*)")
    ?.headers?.map((header) => [header.key, header.value]) ?? [],
);

assert(
  home.includes(`rel="canonical" href="${siteOrigin}/"`),
  "Homepage canonical does not match NEXT_PUBLIC_SITE_URL.",
);
assert(
  evidence.includes(`rel="canonical" href="${siteOrigin}/evidence/"`),
  "Evidence-guide canonical does not match NEXT_PUBLIC_SITE_URL.",
);
assert(
  research.includes(`rel="canonical" href="${siteOrigin}/research/"`),
  "Research canonical does not match NEXT_PUBLIC_SITE_URL.",
);
assert(
  privacy.includes(`rel="canonical" href="${siteOrigin}/privacy/"`),
  "Privacy canonical does not match NEXT_PUBLIC_SITE_URL.",
);
assert(
  simulation.includes(`rel="canonical" href="${siteOrigin}/simulation/"`),
  "Simulation canonical does not match NEXT_PUBLIC_SITE_URL.",
);
assert(
  distributed.includes(`rel="canonical" href="${siteOrigin}/distributed/"`),
  "Distributed canonical does not match NEXT_PUBLIC_SITE_URL.",
);
assert(
  home.includes('http-equiv="Content-Security-Policy"') &&
    home.includes("media-src &#x27;self&#x27;"),
  "Content Security Policy meta tag or same-origin media boundary is missing.",
);
assert(
  vercelGlobalHeaders
    .get("Content-Security-Policy")
    ?.includes("media-src 'self'") &&
    vercelGlobalHeaders
      .get("Content-Security-Policy")
      ?.includes("frame-ancestors 'none'") &&
    vercelGlobalHeaders
      .get("Permissions-Policy")
      ?.includes("autoplay=(self)") &&
    vercelGlobalHeaders.get("Permissions-Policy")?.includes("camera=()") &&
    vercelGlobalHeaders.get("Permissions-Policy")?.includes("microphone=()"),
  "Vercel media, framing, autoplay, camera, or microphone policy is not fail-closed.",
);
assert(
  !vercelGlobalHeaders.has("X-Robots-Tag"),
  "Vercel headers must not restrict crawler archiving or discovery.",
);
assert(
  home.includes("application/ld+json") &&
    home.includes("SoftwareApplication") &&
    home.includes("Organization"),
  "Expected public-safe JSON-LD graph is missing.",
);
assert(
  simulation.includes("application/ld+json") &&
    simulation.includes('"@type":"Dataset"') &&
    simulation.includes("sage-public-simulation-v1.csv"),
  "Expected public simulation Dataset JSON-LD is missing.",
);
const replay = home.match(/<video\b[^>]*>[\s\S]*?<\/video>/)?.[0] ?? "";
// Autoplay begins after hydration checks the visitor’s motion preference.
for (const attribute of ["loop", "muted", "playsinline"]) {
  assert(new RegExp(`\\s${attribute}(?:=|\\s|>)`, "i").test(replay), `Homepage replay is missing ${attribute}.`);
}
assert(!/^<video[^>]*\scontrols(?:=|\s|>)/i.test(replay), "Homepage replay exposes native controls.");
assert(
  replay.includes('src="/media/sage-simulation-replay-v5.mp4"') &&
    replay.includes('src="/media/sage-simulation-replay-captions-v5.vtt"'),
  "Homepage must use the reviewed v5 replay and captions.",
);
// Check destinations and their records. Editorial wording and layout may evolve.
const sitePages = [home, evidence, research, simulation, distributed, privacy, pilotPage];
const published = sitePages.join("\n");
const links = (page) => [...page.matchAll(/<a\b[^>]*?\bhref="([^"]+)"/gi)].map((m) => m[1].replaceAll("&amp;", "&"));
for (const route of new Set(links(published).filter(href => href.startsWith("/")))) {
  const { pathname } = new URL(route, siteOrigin);
  if (pathname === "/api/factory/state/") continue; // Served by the production API.
  const requested = pathname.endsWith("/") ? pathname + "index.html" : pathname;
  assert(fs.existsSync(path.join(outputDirectory, requested)), `Broken site link: ${route}.`);
}
const homeLinks = links(home);
for (const href of ["/evidence/", "/research/", "/pilot/", "/evidence/#downloads", "/simulation/"]) {
  assert(homeLinks.includes(href), `Homepage link missing: ${href}.`);
}
assert(home.includes("SIMULATED") && published.includes("SCHEMATIC") &&
    home.includes("Physical machine authority is closed today."),
  "Missing simulation, schematic or physical authority disclosure.");
for (const station of ["#live-factory", "#cell-signal-field", "#cell-load-study", "#paired-factory-trial", "#adaptation"]) {
  assert(links(published).some((href) => href.endsWith(station)), `Missing direct study link: ${station}.`);
}
assert(homeLinks.some((href) => href.endsWith("#paired-factory-trial")), "Missing entry to factory trial.");
const filmIds = [...home.matchAll(/<a\b[^>]*\bdata-record="([^"]+)"/g)].map(match => match[1]);
assert(filmIds.length === 12 && ["replay-v5", "replay-v4", "warehouse", "warehouse-original", "warehouse-overview",
    "arm", "distributed-v1", "distributed-v2", "distributed-v3",
    "latenterra-telemetry", "latenterra-overview", "latenterra-wrist"].every(id => filmIds.includes(id)),
  "Film library must link all twelve distinct captures.");
assert(home.includes("Latenterra") && home.includes("SIMULATED") &&
    home.includes("/data/sage-public-latenterra-warehouse-cutting-v1.json"),
  "Homepage must keep the Latenterra warehouse films labeled SIMULATED with the telemetry record.");
const warehouse = JSON.parse(read("media/sage-warehouse-fleet-manifest-v1.json"));
assert(warehouse.evidence_class === "SIMULATED" && warehouse.authority === "non-actuating" &&
    warehouse.status === "proposed teaching visualization", "Factory record lacks its simulation boundary.");
for (const [kind, name] of Object.entries({
  video: "sage-warehouse-fleet-v1.mp4",
  poster: "sage-warehouse-fleet-poster-v1.jpg",
  captions: "sage-warehouse-fleet-captions-v1.vtt",
})) {
  const expected = warehouse.files[kind];
  const bytes = fs.readFileSync(path.join(outputDirectory, "media", name));
  assert(
    expected.path === `/media/${name}` && expected.bytes === bytes.length &&
      expected.sha256 === crypto.createHash("sha256").update(bytes).digest("hex"),
    `Warehouse ${kind} differs from its capture record.`,
  );
}
assert(evidence.includes('id="downloads"'), "Evidence register lacks its download destination.");
for (const file of ["sage-public-nvidia-simulation-v1.json", "sage-public-nvidia-surface-integrity-v1.json",
  "sage-public-fusion-worldsim-v1.json", "sage-public-simulation-v1.csv"]) {
  assert(links(published).includes(`/data/${file}`), `Missing published study download: ${file}.`);
}
assert(evidence.includes("2,542") && evidence.includes("46.7") && evidence.includes("659") &&
    evidence.includes("SIMULATED"), "Evidence register lacks the reviewed campaign results.");
assert(links(evidence).includes("/records/sage-paired-factory-v1.json"), "Missing paired trial evidence link.");
assert(links(research).some((href) => href.startsWith("https://")) && research.includes("SIMULATED"),
  "Research lacks a source or evidence classification.");
assert(simulation.includes("sage-public-simulation-v1.json") && simulation.includes("SIMULATED"),
  "Simulation record or its disclosure is missing.");
assert(
  home.includes(`${siteOrigin}/opengraph-image.png`),
  "Open Graph image URL does not match the canonical origin.",
);
assert(
  robots.includes(`Sitemap: ${siteOrigin}/sitemap.xml`),
  "robots.txt sitemap URL does not match the canonical origin.",
);
assert(
  robots.includes("User-Agent: *") &&
    robots.includes("Allow: /") &&
    !robots.includes("Disallow:") &&
    !robots.includes("tdmrep"),
  "robots.txt must allow cooperative search, archive, and AI crawlers site-wide.",
);
for (const page of [home, evidence, research, simulation, distributed, privacy]) {
  assert(
    page.includes("index, follow") &&
      !page.includes("noarchive") &&
      !page.includes("nocache"),
    "A public page still limits crawler archiving or cacheability.",
  );
}
assert(
  privacy.includes('id="automated-access"') &&
    /index/i.test(privacy) && /archiv/i.test(privacy) && /AI systems/i.test(privacy) &&
    !privacy.includes("text-and-data-mining rights") &&
    !privacy.includes("tdmrep"),
  "The visible automated-access policy does not clearly permit discovery.",
);
assert(
  sitemap.includes(`<loc>${siteOrigin}/</loc>`) &&
    sitemap.includes(`<loc>${siteOrigin}/evidence/</loc>`) &&
    sitemap.includes(`<loc>${siteOrigin}/research/</loc>`) &&
    sitemap.includes(`<loc>${siteOrigin}/privacy/</loc>`) &&
    sitemap.includes(`<loc>${siteOrigin}/simulation/</loc>`) &&
    sitemap.includes(`<loc>${siteOrigin}/distributed/</loc>`),
  "sitemap.xml URLs do not match the canonical origin.",
);
assert(
  llms.includes(`Canonical site: ${siteOrigin}/`),
  "llms.txt canonical URL does not match the canonical origin.",
);
assert(
  llms.includes(`${siteOrigin}/robots.txt`) &&
    llms.includes(`${siteOrigin}/privacy/#automated-access`) &&
    llms.includes("welcomes automated discovery, indexing, archiving, retrieval") &&
    llms.includes(`${siteOrigin}/research/`) &&
    llms.includes("SIMULATED") &&
    !llms.includes("not authorized without") &&
    !llms.includes("TDM rights reservation"),
  "llms.txt must provide an open, evidence-bounded AI-readable site index.",
);
assert(
  !home.includes("\uFFFD") &&
    !evidence.includes("\uFFFD") &&
    !privacy.includes("\uFFFD"),
  "Replacement characters were found in exported HTML.",
);

const verificationToken =
  process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();
if (verificationToken) {
  assert(
    home.includes('name="google-site-verification"') &&
      home.includes(verificationToken),
    "Configured Google verification token is missing from the homepage.",
  );
}

function isTrustedGtagLoaderUrl(candidate) {
  try {
    const url = new URL(candidate);
    const loaderId = url.searchParams.get("id");

    return (
      url.origin === "https://www.googletagmanager.com" &&
      url.pathname === "/gtag/js" &&
      url.searchParams.size === 1 &&
      typeof loaderId === "string" &&
      loaderId.length > 0 &&
      url.hash === ""
    );
  } catch {
    return false;
  }
}

function bundleHasTrustedGtagLoader(javascript) {
  const absoluteUrls = javascript.match(/https:\/\/[^\s"'`\\]+/g) ?? [];
  return absoluteUrls.some(isTrustedGtagLoaderUrl);
}

assert(
  isTrustedGtagLoaderUrl(
    "https://www.googletagmanager.com/gtag/js?id=G-TEST1234",
  ),
  "Trusted gtag loader URL validation rejected the intended endpoint.",
);
assert(
  !isTrustedGtagLoaderUrl(
    "https://evil-googletagmanager.com/gtag/js?id=G-TEST1234",
  ),
  "Trusted gtag loader URL validation accepted a host-prefix attack.",
);
assert(
  !isTrustedGtagLoaderUrl(
    "https://www.googletagmanager.com.evil.example/gtag/js?id=G-TEST1234",
  ),
  "Trusted gtag loader URL validation accepted a host-suffix attack.",
);

const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();
if (measurementId) {
  assert(
    /^G-[A-Z0-9]+$/i.test(measurementId),
    "NEXT_PUBLIC_GA_MEASUREMENT_ID has an invalid format.",
  );
  const javascript = fs
    .readdirSync(path.join(outputDirectory, "_next/static/chunks"))
    .filter((fileName) => fileName.endsWith(".js"))
    .map((fileName) =>
      fs.readFileSync(
        path.join(outputDirectory, "_next/static/chunks", fileName),
        "utf8",
      ),
    )
    .join("\n");
  assert(
    javascript.includes(measurementId) &&
      bundleHasTrustedGtagLoader(javascript),
    "Configured GA4 measurement ID is missing from the client bundle.",
  );
}

const socialImage = fs.readFileSync(
  path.join(outputDirectory, "opengraph-image.png"),
);
assert(
  socialImage.subarray(0, 8).equals(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  ),
  "Open Graph asset is not a PNG.",
);
assert(
  socialImage.readUInt32BE(16) === 1200 &&
    socialImage.readUInt32BE(20) === 630,
  "Open Graph image must be 1200x630.",
);

const replayVideo = fs.readFileSync(
  path.join(outputDirectory, "media", "sage-simulation-replay-v5.mp4"),
);
const replayPoster = fs.readFileSync(
  path.join(
    outputDirectory,
    "media",
    "sage-simulation-replay-poster-v5.jpg",
  ),
);
const replayCaptions = read("media/sage-simulation-replay-captions-v5.vtt");
const replayManifestText = read(
  "media/sage-simulation-replay-manifest-v5.json",
);
const captureManifestText = read("media/sage-isaac-capture-manifest-v5.json");
const replayManifest = JSON.parse(replayManifestText);
const captureManifest = JSON.parse(captureManifestText);
const shopPanorama = fs.readFileSync(
  path.join(
    outputDirectory,
    "media",
    "third-party",
    "noirlab-machine-shop-360-4096.jpg",
  ),
);
const replayDurationSeconds = readFragmentedMp4DurationSeconds(replayVideo);
assert(
  replayVideo.length >= 100_000 &&
    replayVideo.length <= 95_000_000 &&
    replayVideo.subarray(4, 8).equals(Buffer.from("ftyp")) &&
    !replayVideo.includes(Buffer.from("soun")) &&
    replayDurationSeconds >= 119.5 &&
    replayDurationSeconds <= 120.5 &&
    replayManifest.files?.video?.sha256 === sha256(replayVideo) &&
    replayManifest.files?.video?.bytes === replayVideo.length,
  "Showcase replay must be a compact, silent, manifest-bound MP4 asset.",
);
assert(
  replayPoster.length >= 8_000 &&
    replayPoster.length <= 1_000_000 &&
    replayPoster.subarray(0, 2).equals(Buffer.from([0xff, 0xd8])) &&
    replayPoster
      .subarray(replayPoster.length - 2)
      .equals(Buffer.from([0xff, 0xd9])) &&
    replayManifest.files?.poster?.sha256 === sha256(replayPoster) &&
    replayManifest.files?.poster?.bytes === replayPoster.length,
  "Simulation replay poster must be a compact, manifest-bound JPEG.",
);
assert(
  replayManifest.schema_version === "sage-public-isaac-replay/v5" &&
    replayManifest.evidence_class === "SIMULATED" &&
    replayManifest.authority === "shadow_only_non_actuating" &&
    replayManifest.duration_seconds === 120 &&
    replayManifest.frame_size?.width === 1280 &&
    replayManifest.frame_size?.height === 720 &&
    replayManifest.runtime?.rendered_frames === 2880 &&
    replayManifest.runtime?.simulated_robot_contact_gate_passed === true &&
    replayManifest.runtime?.cnc_stock_and_cutter_visible === true &&
    replayManifest.campaign_relationship?.public_safe_runtime_capture ===
      true &&
    replayManifest.campaign_relationship?.raw_private_campaign_capture ===
      false &&
    replayManifest.campaign_relationship?.physical_machine_recording ===
      false &&
    replayManifest.source?.independent_physical_gate === "closed" &&
    replayManifest.source?.actuation_authority === false &&
    replayManifest.source?.source_ref === captureManifest.source_ref &&
    replayManifest.embodiments?.some((embodiment) => embodiment.id === "cnc") &&
    replayManifest.embodiments?.some((embodiment) => embodiment.id === "robot"),
  "Simulation replay manifest is missing its evidence, embodiment, or provenance boundary.",
);
assert(
  replayCaptions.includes("SIMULATED") &&
    replayCaptions.includes("CNC") &&
    /robot/i.test(replayCaptions) &&
    replayManifest.files?.captions?.sha256 === sha256(replayCaptions),
  "Simulation replay captions are missing the SIMULATED / dual-path boundary.",
);
assert(
  replayManifest.files?.capture_manifest?.sha256 ===
    sha256(captureManifestText) &&
    replayManifest.files?.capture_manifest?.bytes ===
      Buffer.byteLength(captureManifestText) &&
    captureManifest.schema_version === "sage-public-isaac-capture/v1" &&
    captureManifest.evidence_class === "SIMULATED" &&
    captureManifest.simulated === true &&
    captureManifest.measured === false &&
    captureManifest.showcase === "machining" &&
    captureManifest.total_duration_seconds === 120 &&
    captureManifest.independent_physical_gate === "closed" &&
    captureManifest.actuation_authority === false &&
    captureManifest.physical_machine_recording === false &&
    captureManifest.jobs?.length === 6 &&
    captureManifest.jobs?.every(
      (job) =>
        job.frames === 480 &&
        job.frame_count === 480 &&
        job.duration_seconds === 20 &&
        job.cutting_contact === true &&
        job.cutting_contact_evidence?.evidence_class === "SIMULATED" &&
        job.cutting_contact_evidence?.measured_physical_contact === false,
    ) &&
    captureManifest.jobs.reduce(
      (frameCount, job) => frameCount + job.frame_count,
      0,
    ) === 2880 &&
    captureManifest.jobs
      .filter((job) => job.embodiment === "robot")
      .every(
        (job) =>
          job.cutting_contact_evidence?.tolerance_m === 0.002 &&
          job.cutting_contact_evidence?.max_gap_m <=
            job.cutting_contact_evidence?.tolerance_m,
      ) &&
    captureManifest.shop_panorama?.license === "CC BY 4.0" &&
    captureManifest.shop_panorama?.sha256 === sha256(shopPanorama) &&
    captureManifest.shop_panorama?.metric_scale_source ===
      "authored_USD_geometry_at_one_meter_per_unit",
  "Capture manifest is missing its job, cutting-contact, or authority boundary.",
);

const distributedVideo = fs.readFileSync(
  path.join(outputDirectory, "media", "sage-distributed-learning-v3.mp4"),
);
const distributedPoster = fs.readFileSync(
  path.join(outputDirectory, "media", "sage-distributed-learning-poster-v3.jpg"),
);
const distributedCaptions = read("media/sage-distributed-learning-captions-v3.vtt");
const distributedManifest = JSON.parse(
  read("media/sage-distributed-learning-manifest-v3.json"),
);
const distributedCaptureManifestText = read(
  "media/sage-isaac-distributed-capture-manifest-v3.json",
);
const distributedCaptureManifest = JSON.parse(distributedCaptureManifestText);
const distributedData = JSON.parse(
  read("data/sage-public-distributed-learning-v3.json"),
);
const distributedNvidiaData = JSON.parse(
  read("data/sage-public-nvidia-simulation-v1.json"),
);
const distributedFusionData = JSON.parse(
  read("data/sage-public-fusion-worldsim-v1.json"),
);
const distributedDurationSeconds = readFragmentedMp4DurationSeconds(distributedVideo);
assert(
  distributedVideo.length >= 100_000 &&
    distributedVideo.length <= 8_000_000 &&
    distributedVideo.subarray(4, 8).equals(Buffer.from("ftyp")) &&
    !distributedVideo.includes(Buffer.from("soun")) &&
    distributedDurationSeconds >= 5.5 &&
    distributedDurationSeconds <= 6.5 &&
    distributedManifest.files?.video?.sha256 === sha256(distributedVideo) &&
    distributedManifest.files?.video?.bytes === distributedVideo.length,
  "Distributed v3 must be a compact, silent, manifest-bound MP4 asset.",
);
assert(
  distributedPoster.subarray(0, 2).equals(Buffer.from([0xff, 0xd8])) &&
    distributedPoster
      .subarray(distributedPoster.length - 2)
      .equals(Buffer.from([0xff, 0xd9])) &&
    distributedManifest.files?.poster?.sha256 === sha256(distributedPoster) &&
    distributedManifest.files?.poster?.bytes === distributedPoster.length &&
    distributedCaptions.includes("40") &&
    distributedCaptions.includes("SIMULATED") &&
    distributedCaptions.includes("NVIDIA Isaac Sim") &&
    distributedManifest.files?.captions?.sha256 === sha256(distributedCaptions),
  "Distributed v3 poster, captions, or manifest binding is invalid.",
);
assert(
  distributedManifest.schema_version === "sage-public-distributed-learning/v3" &&
    distributedManifest.evidence_class === "SIMULATED" &&
    distributedManifest.authority === "shadow_only_non_actuating" &&
    distributedManifest.physical_machine_validation === false &&
    distributedManifest.render_kind?.includes("isaac_sim") &&
    distributedManifest.camera_path === "low_rail_dolly_to_close_overview" &&
    distributedManifest.duration_seconds === 6 &&
    distributedManifest.workers_visualized === 40 &&
    distributedManifest.source?.source_ref ===
      distributedCaptureManifest.source_ref &&
    distributedManifest.background?.kind ===
      "equirectangular_machine_shop_panorama" &&
    distributedManifest.background?.license === "CC BY 4.0" &&
    distributedManifest.background?.sha256 === sha256(shopPanorama) &&
    distributedManifest.files?.capture_manifest?.sha256 ===
      sha256(distributedCaptureManifestText) &&
    distributedManifest.files?.capture_manifest?.bytes ===
      Buffer.byteLength(distributedCaptureManifestText),
  "Distributed v3 evidence, camera, or credited shop background is invalid.",
);
assert(
  distributedCaptureManifest.schema_version ===
    "sage-public-isaac-capture/v1" &&
    distributedCaptureManifest.evidence_class === "SIMULATED" &&
    distributedCaptureManifest.simulated === true &&
    distributedCaptureManifest.measured === false &&
    distributedCaptureManifest.showcase === "distributed" &&
    distributedCaptureManifest.total_duration_seconds === 6 &&
    distributedCaptureManifest.independent_physical_gate === "closed" &&
    distributedCaptureManifest.actuation_authority === false &&
    distributedCaptureManifest.physical_machine_recording === false &&
    distributedCaptureManifest.jobs?.length === 1 &&
    distributedCaptureManifest.jobs?.[0]?.frames === 144 &&
    distributedCaptureManifest.jobs?.[0]?.frame_count === 144 &&
    distributedCaptureManifest.jobs?.[0]?.worker_count === 40 &&
    distributedCaptureManifest.jobs?.[0]?.camera_profile ===
      "low_rail_dolly_to_close_overview" &&
    distributedCaptureManifest.jobs?.[0]?.training_distribution_match ===
      false &&
    distributedCaptureManifest.shop_panorama?.license === "CC BY 4.0" &&
    distributedCaptureManifest.shop_panorama?.sha256 === sha256(shopPanorama) &&
    distributedCaptureManifest.shop_panorama?.metric_scale_source ===
      "authored_USD_geometry_at_one_meter_per_unit",
  "Distributed capture manifest is missing its worker, camera, or authority boundary.",
);
assert(
  distributedData.schema === "sage-public-distributed-learning/v3" &&
    distributedData.evidence_class === "SIMULATED" &&
    distributedData.measurement_status === "modeled_not_measured" &&
    distributedData.authority === "shadow_only_non_actuating" &&
    distributedData.observed_count === 0 &&
    distributedData.physical_machine_validation === false &&
    distributedData.exhibit?.visual_workers === 40 &&
    distributedData.campaign_aggregates_referenced
      ?.nvidia_shadow_robot_programs ===
      distributedNvidiaData.campaign?.robot_programs &&
    distributedData.campaign_aggregates_referenced
      ?.nvidia_verified_shard_archives ===
      distributedNvidiaData.campaign?.verified_shard_archives &&
    distributedData.campaign_aggregates_referenced
      ?.fusion_worldsim_worker_runs ===
      distributedFusionData.campaign?.worker_runs &&
    distributedData.campaign_aggregates_referenced?.fusion_stress_episodes ===
      distributedFusionData.campaign?.stress_episodes,
  "Distributed v3 public data is missing its SIMULATED or non-actuating boundary.",
);
assert(
  ["v1","v2","v3"].every(version => links(distributed).some(href => href.includes(`distributed-${version}`))) &&
    distributed.includes("SIMULATED") && published.includes("NOIRLab") && published.includes("CC BY 4.0"),
  "Distributed films, classification, or licensed background credit missing.",
);

function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

const pairedPath = "records/sage-paired-factory-v1.json";
const pairedBytes = fs.readFileSync(path.join(outputDirectory, pairedPath));
assert(sha256(pairedBytes) === "932bb90a8ea93385d257c2a050a21bd5f7779cee5aa2f42ae1a3eadc4df0f219" &&
    pairedBytes.equals(fs.readFileSync(path.join("public", pairedPath))),
  "Paired factory export differs from the reviewed GPU output.");
const pairedRun = JSON.parse(pairedBytes);
assert(pairedRun.provenance.deviceType === "cuda" && pairedRun.evidenceClass === "SIMULATED" &&
    pairedRun.physicalAuthority === "NONE" && pairedRun.observedSampleCount === 0 &&
    pairedRun.provenance.scriptSha256 === sha256(fs.readFileSync("scripts/run-paired-factory.py")),
  "Invalid paired factory provenance or evidence class.");
const sourceDataDirectory = path.resolve("public", "data");
const exportedDataDirectory = path.join(outputDirectory, "data");

// Every published data download must retain the reviewed source bytes, including
// aggregates outside the teaching simulation's immutable checksum manifest.
for (const entry of fs.readdirSync(sourceDataDirectory, { withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const sourceBytes = fs.readFileSync(path.join(sourceDataDirectory, entry.name));
  const exportedPath = path.join(exportedDataDirectory, entry.name);
  assert(
    fs.existsSync(exportedPath) &&
      sourceBytes.equals(fs.readFileSync(exportedPath)),
    `Public data export differs from reviewed source: ${entry.name}.`,
  );
}
const simulationJsonText = fs.readFileSync(
  path.join(sourceDataDirectory, "sage-public-simulation-v1.json"),
  "utf8",
);
const simulationCsvText = fs.readFileSync(
  path.join(sourceDataDirectory, "sage-public-simulation-v1.csv"),
  "utf8",
);
const nvidiaResultsText = fs.readFileSync(
  path.join(sourceDataDirectory, "sage-public-nvidia-simulation-v1.json"),
  "utf8",
);
const surfaceResultsText = fs.readFileSync(
  path.join(
    sourceDataDirectory,
    "sage-public-nvidia-surface-integrity-v1.json",
  ),
  "utf8",
);
const fusionResultsText = fs.readFileSync(
  path.join(sourceDataDirectory, "sage-public-fusion-worldsim-v1.json"),
  "utf8",
);
const simulationDocument = JSON.parse(simulationJsonText);
for (const [file, expected] of Object.entries(pairedRun.provenance.sources)) {
  assert(sha256(read(`data/${file}`)) === expected, `Paired factory source mismatch: ${file}.`);
}

const fleetTransferText = read("data/sage-public-fleet-transfer-v1.json");
const fleetTransfer = JSON.parse(fleetTransferText);
assert(
  fleetTransfer.schema === "sage-public-fleet-transfer/v1" &&
    fleetTransfer.evidenceClass === "SIMULATED" && fleetTransfer.physicalAuthority === "non-actuating" &&
    fleetTransfer.source.observationSha256 === simulationDocument.observation_sha256 &&
    fleetTransfer.generatorSha256 === sha256(fs.readFileSync("scripts/generate-fleet-transfer.mjs")) &&
    fleetTransfer.profiles.length === 3 && fleetTransfer.profiles.every((profile) =>
      profile.cells.length === fleetTransfer.cellCount && profile.cells.every((run, cellIndex) =>
        run.localRuns.length === run.fleetRuns.length &&
        run.trainSamplesPerFit === run.localRuns.length * run.rows.length &&
        run.localRuns.every((id) => id.startsWith(`${run.cell}:`) && id !== run.test) &&
        new Set(run.fleetRuns.map((id) => id.split(":")[0])).size === fleetTransfer.cellCount - 1 &&
        run.fleetRuns.every((id) => !id.startsWith(`${run.cell}:`) && id !== run.test) &&
        run.rows.every(({ tick, truth, vibrationSource, loadSource }, i) =>
          tick >= vibrationSource && tick >= loadSource && truth === fleetTransfer.profiles[0].cells[cellIndex].rows[i].truth) &&
        Object.values(run.rmse).every(Number.isFinite))) && published.includes('fleet-transfer') &&
    published.includes('/data/sage-public-fleet-transfer-v1.json'),
  "The fleet replay must hold out the target, preserve paired truth across transport profiles, and expose its synthetic receipt.",
);
const fleetOnline = JSON.parse(read("data/sage-public-fleet-online-v1.json"));
assert(
  fleetOnline.schema === "sage-public-fleet-online/v1" && fleetOnline.evidenceClass === "SIMULATED" &&
    fleetOnline.observedSampleCount === 0 && fleetOnline.physicalAuthority === "non-actuating" &&
    fleetOnline.source.sha256 === sha256(fleetTransferText) &&
    fleetOnline.algorithmSha256 === sha256(fs.readFileSync("lib/fleet-online.mjs")) &&
    fleetOnline.generatorSha256 === sha256(fs.readFileSync("scripts/generate-fleet-online.mjs")) &&
    fleetOnline.profiles.length === fleetTransfer.profiles.length && published.includes('/data/sage-public-fleet-online-v1.json'),
  "The fleet learning record must bind the public benchmark, algorithm, generator, and evidence scope.",
);
for (const profile of fleetTransfer.profiles) {
  const learned = fleetOnline.profiles.find(({ id }) => id === profile.id);
  assert(learned?.cells.length === profile.cells.length, "All transfer cells need an online comparison");
  for (const run of profile.cells) {
    const published = learned.cells.find(({ test }) => test === run.test);
    const result = replayFleetOnline(run.rows);
    const prefixLength = Math.floor(result.length / 2);
    assert(
      published?.cell === run.cell && JSON.stringify(result) === JSON.stringify(published.rows) &&
        JSON.stringify(result) === JSON.stringify(replayFleetOnline(run.rows.map((row) => ({ ...row, truth: row.truth + 10 })))) &&
        JSON.stringify(result.slice(0, prefixLength)) === JSON.stringify(replayFleetOnline(run.rows.slice(0, prefixLength))) &&
        JSON.stringify(result.slice(0, prefixLength)) === JSON.stringify(replayFleetOnline(run.rows.map((row, i) => i < prefixLength ? row : { ...row, held: row.held + 0.2 })).slice(0, prefixLength)),
      "Online weights must replay exactly and ignore future packets and synthetic truth labels.",
    );
    const pastTicks = new Set();
    const seenSources = new Set();
    let updates = 0;
    for (let i = 0; i < run.rows.length; i++) {
      const row = run.rows[i];
      if (!seenSources.has(row.vibrationSource) && pastTicks.has(row.vibrationSource)) updates++;
      const { tick, online, fleetWeight } = result[i];
      assert(tick === row.tick && result[i].updates === updates && Number.isFinite(online) && fleetWeight >= 0 && fleetWeight <= 1,
        "Online adaptation must consume each matched packet once and keep a finite blend.");
      pastTicks.add(tick);
      seenSources.add(row.vibrationSource);
    }
  }
}
const packetOrder = [8, 10, 9, 11, 10].map((vibrationSource, index) =>
  ({ tick: 9 + index, vibrationSource, held: 0.6, local: 0.55, fleet: 0.65 }));
assert(
  replayFleetOnline(packetOrder).map(({ updates }) => updates).join(",") === "0,0,1,2,2",
  "Online adaptation must reconcile new out-of-order packets and ignore duplicates.",
);
const nvidiaResultsDocument = JSON.parse(nvidiaResultsText);
const surfaceResultsDocument = JSON.parse(surfaceResultsText);
const fusionResultsDocument = JSON.parse(fusionResultsText);
const observations = simulationDocument.observations;
const expectedObservationKeys = [
  "time_s",
  "stage",
  "spindle_command_rpm",
  "feed_command_mm_min",
  "load_proxy_pct",
  "vibration_proxy_g_rms",
  "temperature_proxy_c",
  "surface_roughness_ra_um",
  "evidence_label",
  "advisory_state",
];
const sortedExpectedObservationKeys = [...expectedObservationKeys].sort();

assert(
  simulationDocument.schema_version === "sage-public-simulation/v1",
  "Public simulation schema version is unsupported.",
);
assert(
  Array.isArray(observations) && observations.length === 120,
  "Public simulation must contain exactly 120 observations.",
);
const sensorSamples = observations.map(({ load_proxy_pct, vibration_proxy_g_rms }) => [load_proxy_pct, vibration_proxy_g_rms]);
const decisionStudy = {
  samples: observations.map(({ time_s, feed_command_mm_min, vibration_proxy_g_rms, load_proxy_pct }) => ({ time: time_s, feed: feed_command_mm_min, vibration: vibration_proxy_g_rms, load: load_proxy_pct })),
  traceHash: simulationDocument.observation_sha256,
  threshold: simulationDocument.public_demo_policy.threshold,
};
assert(
  decisionStudy.samples.every((_, index) => {
    const record = replayDecision(decisionStudy, index);
    const [original, moderate, large] = record.candidates;
    return record.length === Math.min(12, observations.length - index) &&
      original.exceedances === observations.slice(index, index + record.length).filter((row) => row.advisory_state === "WITHHELD").length &&
      original.rows.every((row, offset) => row.vibration === decisionStudy.samples[index + offset].vibration && row.load === decisionStudy.samples[index + offset].load &&
        large.rows[offset].vibration <= moderate.rows[offset].vibration && moderate.rows[offset].vibration <= row.vibration);
  }) && replayDecision(decisionStudy, 78).candidates.every(({ demoScreen }) => demoScreen === "WITHHELD") &&
    replayDecision(decisionStudy, 30).candidates.every(({ exceedances }) => exceedances === 0) &&
    published.includes('plan-comparison'),
  "The decision replay must match the original trace gate, preserve paired windows, and expose the offline record.",
);
const clusters = clusterSamples(sensorSamples);
const warmupOnly = Array.from({ length: warmup }, () => [0, 0]);
const shifted = clusterSamples([...warmupOnly, [30, 1], [0, 0], [30, 1], [30, 1]]).frames;
assert(
  clusters.assignments.length === observations.length &&
    JSON.stringify(clusters.frames.slice(0, 70)) === JSON.stringify(clusterSamples(sensorSamples.slice(0, 70)).frames) &&
    shifted[warmup].status === "Candidate pattern" && shifted[warmup + 1].status === "Reference pattern" &&
    shifted[warmup + 2].status === "Candidate pattern" && shifted[warmup + 3].status === "New pattern",
  "Sensor clustering must use each sample once, preserve replay prefixes, and require three arrivals to confirm a pattern.",
);
assert(
  observations.every(
    (observation) =>
      JSON.stringify(Object.keys(observation).sort()) ===
      JSON.stringify(sortedExpectedObservationKeys),
  ),
  "Public simulation observations contain missing or unexpected fields.",
);
assert(
  observations.every(
    (observation, index) =>
      observation.time_s === index &&
      observation.evidence_label === "SIMULATED" &&
      observation.surface_roughness_ra_um === null,
  ),
  "Public simulation time, evidence labels, or null Ra values are invalid.",
);
assert(
  simulationDocument.observed_sample_count === 0 &&
    simulationDocument.summary.observed_sample_count === 0 &&
    simulationDocument.summary.simulated_sample_count === 120 &&
    simulationDocument.summary.surface_roughness_measured_sample_count === 0,
  "Public simulation evidence counts are not fail-closed.",
);
assert(
  observations.every((observation) =>
    [
      observation.time_s,
      observation.spindle_command_rpm,
      observation.feed_command_mm_min,
      observation.load_proxy_pct,
      observation.vibration_proxy_g_rms,
      observation.temperature_proxy_c,
    ].every(Number.isFinite),
  ),
  "Public simulation contains a non-finite numeric value.",
);

const demoPolicy = simulationDocument.public_demo_policy;
const derivedWithheldCount = observations.filter(
  (observation) =>
    observation.vibration_proxy_g_rms > demoPolicy.threshold,
).length;
assert(
  demoPolicy.field === "vibration_proxy_g_rms" &&
    demoPolicy.operator === ">" &&
    demoPolicy.threshold === 0.85 &&
    observations.every(
      (observation) =>
        observation.advisory_state ===
        (observation.vibration_proxy_g_rms > demoPolicy.threshold
          ? "WITHHELD"
          : "ELIGIBLE"),
    ) &&
    simulationDocument.summary.withheld_sample_count === derivedWithheldCount,
  "Public simulation advisory states do not match the disclosed demo rule.",
);

const csvLines = simulationCsvText.trimEnd().split("\n");
const csvHeader = csvLines[0].split(",");
const raIndex = csvHeader.indexOf("surface_roughness_ra_um");
const evidenceIndex = csvHeader.indexOf("evidence_label");
assert(
  csvLines.length === 121 &&
    JSON.stringify(csvHeader) === JSON.stringify(expectedObservationKeys) &&
    raIndex >= 0 &&
    evidenceIndex >= 0,
  "Public simulation CSV shape or fields are invalid.",
);
assert(
  csvLines.slice(1).every((line) => {
    const values = line.split(",");
    return (
      values.length === csvHeader.length &&
      values[raIndex] === "" &&
      values[evidenceIndex] === "SIMULATED"
    );
  }),
  "Public simulation CSV must keep Ra blank and every row SIMULATED.",
);

const approximatelyEqual = (left, right) =>
  Number.isFinite(left) &&
  Number.isFinite(right) &&
  Math.abs(left - right) < 1e-8;

assert(
  nvidiaResultsDocument.schema_version ===
    "sage-public-nvidia-simulation/v1" &&
    nvidiaResultsDocument.evidence_class === "SIMULATED" &&
    nvidiaResultsDocument.authority === "shadow_only_non_actuating" &&
    nvidiaResultsDocument.runtime?.name === "NVIDIA Isaac Sim" &&
    nvidiaResultsDocument.integrity?.postflight_status === "PASS",
  "Public NVIDIA result schema, evidence class, authority, runtime, or integrity status is invalid.",
);

const campaign = nvidiaResultsDocument.campaign;
const outcomes = nvidiaResultsDocument.within_simulator_outcomes;
const reduction = outcomes?.program_objective_reduction_fraction;
assert(
  campaign?.robot_programs === 2542 &&
    campaign?.provenance_records === 2542 &&
    campaign?.unique_program_hashes === 2542 &&
    campaign?.verified_shard_archives === 659 &&
    campaign?.scenario_cells === 9 &&
    outcomes?.programs_with_lower_objective === 2542 &&
    outcomes?.shard_policies_with_lower_objective === 659 &&
    outcomes?.declared_simulated_constraint_violations === 0 &&
    approximatelyEqual(reduction?.median, 0.46691006) &&
    approximatelyEqual(reduction?.mean, 0.46815768) &&
    approximatelyEqual(reduction?.p10, 0.3750838) &&
    approximatelyEqual(reduction?.p90, 0.56336824),
  "Public NVIDIA campaign counts or reviewed outcome distribution are invalid.",
);

const expectedCells = new Map([
  ["circle_pocket|aluminum_6061", 296],
  ["circle_pocket|mild_steel", 288],
  ["circle_pocket|titanium_proxy", 251],
  ["rounded_rectangle_pocket|aluminum_6061", 253],
  ["rounded_rectangle_pocket|mild_steel", 240],
  ["rounded_rectangle_pocket|titanium_proxy", 298],
  ["slot_pocket|aluminum_6061", 277],
  ["slot_pocket|mild_steel", 394],
  ["slot_pocket|titanium_proxy", 245],
]);
const coverageCells = nvidiaResultsDocument.coverage?.cells;
assert(
  Array.isArray(coverageCells) &&
    coverageCells.length === expectedCells.size &&
    coverageCells.reduce((sum, cell) => sum + cell.programs, 0) === 2542 &&
    coverageCells.every(
      (cell) =>
        expectedCells.get(`${cell.shape}|${cell.material}`) === cell.programs,
    ),
  "Public NVIDIA campaign coverage cells do not match the reviewed aggregate.",
);

assert(
  Array.isArray(nvidiaResultsDocument.interpretation) &&
    nvidiaResultsDocument.interpretation.some((boundary) =>
      boundary.includes("not held-out policy generalization"),
    ) &&
    nvidiaResultsDocument.interpretation.some((boundary) =>
      boundary.includes("physical cutting"),
    ) &&
    nvidiaResultsDocument.model_decision?.saved_cnc_surrogate_promoted ===
      false &&
    nvidiaResultsDocument.model_decision?.trust_radius_published === false,
  "Public NVIDIA campaign boundaries or fail-closed model decision are missing.",
);

assert(
  sha256(nvidiaResultsText) ===
    "5a05ce9e948d5994fd461948a2d11adf7f114975b8a546f8ad84eee39be27817" &&
    sha256(nvidiaResultsText.replace(/\r?\n/g, "\r\n")) ===
      "cc230453e155f5e3bc103b30ce82c72ff57d08810801ef8c7c3bbf4003122ff7",
  "Public NVIDIA result document does not match the reviewed exporter artifact.",
);

const publicSurface = surfaceResultsDocument
  .finish_pass_surface_integrity_proxy_um;
assert(
  surfaceResultsDocument.schema_version ===
    "sage-public-nvidia-surface-integrity/v1" &&
    surfaceResultsDocument.evidence_class === "SIMULATED" &&
    surfaceResultsDocument.authority === "shadow_only_non_actuating" &&
    surfaceResultsDocument.measurement_status === "modeled_not_measured" &&
    surfaceResultsDocument.runtime?.name ===
      "NVIDIA Isaac Sim hybrid trajectory" &&
    surfaceResultsDocument.integrity?.postflight_status === "PASS" &&
    surfaceResultsDocument.campaign?.robot_episodes_analyzed === 2542 &&
    surfaceResultsDocument.campaign?.verified_shard_archives === 659 &&
    surfaceResultsDocument.historical_geometry_boundary
      ?.campaign_programs_with_measured_corner_radius === 0 &&
    approximatelyEqual(
      publicSurface?.lower_bound_distribution?.median,
      1.77892137,
    ) &&
    approximatelyEqual(
      publicSurface?.midpoint_distribution?.median,
      2.6418043,
    ) &&
    approximatelyEqual(
      publicSurface?.upper_bound_distribution?.median,
      3.42579012,
    ),
  "Public NVIDIA surface-integrity schema, campaign counts, labels, or reviewed distributions are invalid.",
);
assert(
  Array.isArray(surfaceResultsDocument.interpretation) &&
    surfaceResultsDocument.interpretation.some((boundary) =>
      boundary.includes("not measured Ra"),
    ) &&
    surfaceResultsDocument.interpretation.some((boundary) =>
      boundary.includes("physical cutting evidence"),
    ) &&
    sha256(surfaceResultsText) ===
      "bf3bd81577d1b039c47aac67f72ed6ab17f3adc06a88e1de7e313140bbc1b93f" &&
    sha256(surfaceResultsText.replace(/\r?\n/g, "\r\n")) ===
      "836a0a5888042d10b53b9d3f8c07686028a1707b3d1aa7744ab9c34b73d04b5d",
  "Public NVIDIA surface-integrity boundaries or exporter hash are invalid.",
);

assert(
  fusionResultsDocument.schema === "sage-public-fusion-worldsim/v1" &&
    fusionResultsDocument.evidence_class === "SIMULATED" &&
    fusionResultsDocument.authority === "shadow_only_non_actuating" &&
    fusionResultsDocument.measurement_status === "modeled_not_measured" &&
    fusionResultsDocument.observed_count === 0 &&
    fusionResultsDocument.physical_cutting === false &&
    fusionResultsDocument.physical_machine_validation === false &&
    fusionResultsDocument.campaign?.worker_runs === 53 &&
    fusionResultsDocument.campaign?.stress_episodes === 497834 &&
    fusionResultsDocument.campaign?.sensor_catalog_size === 26 &&
    fusionResultsDocument.latency_stress?.knee_ident_below_0_4_reached ===
      false &&
    approximatelyEqual(fusionResultsDocument.latency_stress?.x2?.ident_mean, 0.602) &&
    approximatelyEqual(fusionResultsDocument.latency_stress?.x4?.ident_mean, 0.548) &&
    Array.isArray(fusionResultsDocument.nonclaims) &&
    fusionResultsDocument.nonclaims.some((item) =>
      item.includes("Not physical machine validation"),
    ) &&
    fusionResultsDocument.digital_twin_capability?.status ===
      "implemented_software" &&
    sha256(fusionResultsText) ===
      "60c4ee7f4fd7d94b7a28fab1ca02962a90d7ad404da61acc2673cf1ad86c9e10",
  "Public fusion world-sim aggregate schema, labels, or reviewed counts are invalid.",
);

const generatorBytes = fs.readFileSync(
  path.resolve("scripts", "generate-public-simulation.mjs"),
);
assert(
  simulationDocument.observation_sha256 ===
    sha256(JSON.stringify(observations)) &&
    simulationDocument.csv_sha256 === sha256(simulationCsvText) &&
    simulationDocument.generator_sha256 === sha256(generatorBytes),
  "Public simulation embedded hashes are stale.",
);

const executionPath = "records/sage-execution-v1.json";
const executionText = read(executionPath);
assert(executionText === fs.readFileSync(path.resolve("public", executionPath), "utf8"), "Execution record differs from the reviewed source");
const execution = JSON.parse(executionText);
// This version binds all cohort memberships, source digests and comparison results to the reviewed release.
assert(sha256(executionText) === "48cf1b07d8e4930685b164a1c681b19a19e2df059a024e9da5c738b9c3fc88a9", "Execution record no longer matches the pinned comparison");
assert(execution.schema === "sage-public-execution/v1" && execution.evidenceClass === "SIMULATED", "Invalid execution record");
const executionAssets = new Set();
for (const group of execution.groups) {
  assert(group.name && group.backend && group.scope && group.releaseFiles.length, "Missing execution evidence");
  for (const output of group.releaseFiles) {
    assert(/^\/(?:data|media)\/[a-zA-Z0-9-]+\.(?:json|csv|mp4|webp|txt)$/.test(output.path), "Invalid execution asset path");
    const bytes = fs.readFileSync(path.join(outputDirectory, output.path.slice(1)));
    assert(sha256(bytes) === output.sha256, `Execution asset digest differs: ${output.path}`);
    if (["byte-exact-rerun", "prior-replay"].includes(group.stage)) {
      assert(output.rerunSha256 === output.sha256, "Rerun digest differs from release");
    }
    executionAssets.add(output.path);
  }
}
for (const file of fs.readdirSync(path.join(outputDirectory, "media"))) {
  if (file.endsWith(".mp4") || /^sage-cell-load-.*\.webp$/.test(file)) {
    assert(executionAssets.has(`/media/${file}`), `Execution record omits ${file}`);
  }
}
assert(read("simulation/index.html").includes('id="compute-record"') && links(evidence).includes('/simulation/#compute-record'), "Execution record missing from navigation");

const recordFiles = fs.readdirSync(sourceDataDirectory).filter(name => /\.(csv|json)$/.test(name)).sort();
const recordHashes = recordFiles.map(name => sha256(fs.readFileSync(path.join(sourceDataDirectory, name))) + "  " + name);
assert(read("data/sage-public-record-checksums-v1.txt") === recordHashes.join("\n") + "\n", "Download manifest must cover every published JSON and CSV record.");

const checksumLines = fs
  .readFileSync(path.join(sourceDataDirectory, "SHA256SUMS.txt"), "utf8")
  .trim()
  .split("\n");
for (const line of checksumLines) {
  const [expectedHash, fileName] = line.split(/\s{2}/);
  assert(
    expectedHash &&
      fileName &&
      sha256(fs.readFileSync(path.join(sourceDataDirectory, fileName))) ===
        expectedHash &&
      sha256(fs.readFileSync(path.join(exportedDataDirectory, fileName))) ===
        expectedHash,
    `Public simulation checksum mismatch: ${fileName || "unknown file"}.`,
  );
}

const armStudyFile = "sage-public-arm-geometry-study-v1.json";
const exportedArmStudy = read("data/" + armStudyFile);
const armStudy = JSON.parse(exportedArmStudy);
assert(
  sha256(exportedArmStudy) === sha256(fs.readFileSync(path.join(sourceDataDirectory, armStudyFile))) &&
    armStudy.schema === "sage-public-arm-geometry-study/v1" &&
    armStudy.evidence_class === "SIMULATED" &&
    armStudy.physical_authority === "non-actuating" &&
    armStudy.candidates[armStudy.best_index]?.fits_mass_cap === true,
  "The exported fixed-pose arm study must match the synthetic SAGE record.",
);

const armCapture = JSON.parse(read("media/sage-whole-arm-gpu-capture-v1.json"));
const gpuArmSolve = JSON.parse(read("data/sage-public-whole-arm-topology-v1.json"));
const cuttingLoadText = read("data/sage-public-arm-cutting-loads-v1.json");
const cuttingLoads = JSON.parse(cuttingLoadText);
const cutCyclePath = "data/sage-public-cut-cycle-learning-v1.json";
const cutCycle = JSON.parse(read(cutCyclePath));
const cycle = cutCycle.representative;
const partRunPath = "data/sage-public-factory-part-cycle-v2.json";
const partRunText = read(partRunPath);
const partRun = JSON.parse(partRunText);
const fusionPath = "data/sage-public-factory-fusion-v1.json";
const fusionText = read(fusionPath);
const fusion = JSON.parse(fusionText);
verifyFactoryFusion(fusion, partRun, sha256(partRunText));
verifyCellLoadPath({ read, readBytes: (name) => fs.readFileSync(path.join(outputDirectory, name)), sha256, fusion, fusionSha256: sha256(fusionText) });

function verifyFactoryFusion(trace, part, partHash) {
  assert(trace.schema === "sage-public-factory-fusion/v1" && trace.evidenceClass === "SIMULATED" &&
    trace.physicalAuthority === "non-actuating" && trace.observedSampleCount === 0 &&
    trace.source.partCycleSha256 === partHash && trace.source.referenceFramesSha256 === part.hashes.framesSha256 &&
    trace.source.capture === "sage-warehouse-part-cycle-v2.mp4" && trace.fps === part.fps &&
    trace.frameCount === part.frameCount && trace.cells.map(({ id }) => id).join() === "1,2,3,4,5,6",
  "The six-cell synthetic trace must match the reviewed ABB film clock and exact reference bytes.");

  const key = (cell, frame) => `${cell}/${frame}`;
  const samples = new Map(trace.samples.map((row) => [key(row.cell, row.frame), row]));
  const reference = trace.source.referenceCell;
  const methods = ["frozen", "local", "fixedPeer", "adaptive"];
  assert(samples.size === trace.samples.length && trace.cells.every((cell) =>
    part.frames.every((row, frame) => {
      const expected = cell.id === reference ? row.sourceTick !== null :
        (frame / trace.fps + cell.offsetSeconds) % trace.source.sideCycleSeconds < trace.source.sideCutSeconds;
      return samples.has(key(cell.id, frame)) === expected;
    })) && trace.samples.every((row) =>
    row.frame >= 0 && row.frame < trace.frameCount && trace.cells.some(({ id }) => id === row.cell) &&
    methods.every((method) => Number.isFinite(row[method])) && row.peerWeight >= 0 && row.peerWeight <= 1 &&
    row.donorCount >= 0 && row.donorCount < trace.cells.length &&
    (row.donorCount !== 0 || row.adaptive === row.local && row.fixedPeer === row.local) &&
    (row.cell !== reference || JSON.stringify(row.forceN) === JSON.stringify(part.frames[row.frame].forceN))),
  "All learning targets must belong to authored cuts. Cell 02's force vectors must stay exact.");

  const referenceEvents = trace.packets.filter(({ cell }) => cell === reference);
  assert(referenceEvents.length === part.packetEvents.length && referenceEvents.every((packet, index) => {
    const recorded = part.packetEvents[index];
    return packet.sourceFrame === recorded.sourceFrame && packet.edgeFrame === recorded.arrivalFrame &&
      packet.value === recorded.value && packet.referenceStatus === recorded.status;
  }), "Cell 02's sensor packet source, timing, value and status must stay exact.");

  function verifyScore(rows, events, outcome) {
    const seen = new Set();
    const accepted = new Set();
    const loss = Object.fromEntries(methods.map((method) => [method, 0]));
    let matched = 0;
    let duplicates = 0;
    let invalid = 0;
    for (const event of events) {
      const id = key(event.cell, event.sourceFrame);
      const row = samples.get(id);
      const status = accepted.has(id) || (event.value === null && seen.has(id)) ? "duplicate" :
        event.value === null ? "invalid" : "matched";
      assert(row && event.sourceFrame < event.edgeFrame && event.status === status &&
        (status === "matched" ? event.fusionFrame > event.edgeFrame && Number.isFinite(event.value) : event.fusionFrame === null),
      "Edge receipts must preserve issue-before-delivery and filter repeated or invalid packets.");
      seen.add(id);
      if (status === "duplicate") duplicates++;
      if (status === "invalid") invalid++;
      if (status === "matched") {
        accepted.add(id);
        matched++;
        for (const method of methods) loss[method] += (row[method] - event.value) ** 2;
      }
    }
    assert(outcome.issued === rows.length && outcome.matched === matched && outcome.invalid === invalid &&
      outcome.duplicates === duplicates && outcome.dropped === rows.length - seen.size &&
      methods.every((method) => Math.abs(outcome.rmse[method] - Math.sqrt(loss[method] / matched)) < 0.000002),
    "Every forecast error must use the same matched edge readings.");
  }

  verifyScore(trace.samples, trace.packets, trace.score);
  for (const { id } of trace.cells) {
    verifyScore(trace.samples.filter(({ cell }) => cell === id), trace.packets.filter(({ cell }) => cell === id), trace.byCell[id]);
  }
  assert(trace.independentDisturbance.issued === trace.score.issued && trace.independentDisturbance.matched === trace.score.matched &&
    methods.every((method) => Number.isFinite(trace.independentDisturbance.rmse[method])),
  "The independent disturbance comparison must have identical target coverage.");
}

const partCapture = JSON.parse(read("media/sage-warehouse-part-cycle-manifest-v2.json"));
assert(
  partRun.schema === "sage-public-factory-part-cycle/v2" && partRun.evidenceClass === "SIMULATED" &&
    partRun.physicalAuthority === "non-actuating" && partRun.observedSampleCount === 0 &&
    partRun.fps === 24 && partRun.frameCount === 576 && partRun.frames.length === partRun.frameCount &&
    partRun.source.traceSha256 === cutCycle.hashes.traceSha256 &&
    partRun.source.sourceLoadsSha256 === cutCycle.hashes.sourceLoadsSha256 &&
    sha256(JSON.stringify(partRun.frames)) === partRun.hashes.framesSha256 &&
    partCapture.schema === "sage-public-warehouse-part-cycle-capture/v2" && partCapture.evidence_class === "SIMULATED" &&
    partCapture.authority === "non-actuating" && partCapture.duration_seconds === partRun.frameCount / partRun.fps &&
    partCapture.source.path === `/${partRunPath}` && partCapture.source.sha256 === sha256(partRunText) &&
    partCapture.source.frames_sha256 === partRun.hashes.framesSha256 &&
    partRun.robot.model === "ABB IRB 7600-150/3.50" && partCapture.robot_geometry.model === partRun.robot.model &&
    partCapture.robot_geometry.cells === 6 && partCapture.robot_geometry.visual_meshes_per_cell === 8 &&
    partCapture.robot_geometry.mesh_revision === "eefdf01c956a6f2129aacb88d598201feff3cf19" &&
    partCapture.robot_geometry.license === "/licenses/abb-ros-industrial-apache-2.0.txt" &&
    sha256(read("licenses/abb-ros-industrial-apache-2.0.txt")) === "074e6e32c86a4c0ef8b3ed25b721ca23aca83df277cd88106ef7177c354615ff" &&
    partCapture.render.renderer === "Cycles OptiX" && partCapture.render.frames === partRun.frameCount &&
    partCapture.render.fps === partRun.fps && partCapture.render.cpu_enabled === false &&
    partCapture.render.verified_continuity_frames >= 10,
  "The RTX warehouse capture must use the released non-actuating part-cycle clock and force source.",
);
for (const [kind, file] of Object.entries({
  video: "sage-warehouse-part-cycle-v2.mp4",
  poster: "sage-warehouse-part-cycle-poster-v2.jpg",
  captions: "sage-warehouse-part-cycle-captions-v2.vtt",
})) {
  const artifact = partCapture.files[kind];
  const bytes = fs.readFileSync(path.join(outputDirectory, "media", file));
  assert(artifact?.path === `/media/${file}` && artifact.bytes === bytes.length && artifact.sha256 === sha256(bytes),
    `Part-cycle ${kind} differs from the GPU capture receipt.`);
}
const fleetCapture = JSON.parse(read("media/sage-warehouse-fusion-manifest-v3.json"));
assert(fleetCapture.schema === "sage-public-warehouse-fusion-capture/v3" &&
  fleetCapture.evidence_class === "SIMULATED" && fleetCapture.authority === "non-actuating" &&
  fleetCapture.fleet.source_path === `/${fusionPath}` && fleetCapture.fleet.trace_sha256 === sha256(fusionText) &&
  fleetCapture.fleet.cell_count === fusion.cells.length && fleetCapture.fleet.edge_admitted === fusion.score.matched &&
  fleetCapture.source.sha256 === sha256(partRunText) && fleetCapture.source.frames_sha256 === partRun.hashes.framesSha256 &&
  fleetCapture.duration_seconds === partRun.frameCount / partRun.fps && fleetCapture.render.renderer === "Cycles OptiX" &&
  fleetCapture.render.frames === partRun.frameCount && fleetCapture.render.fps === partRun.fps &&
  fleetCapture.render.cpu_enabled === false && fleetCapture.render.resolution.join() === "1920,1080" &&
  JSON.stringify(fleetCapture.robot_geometry) === JSON.stringify(partCapture.robot_geometry),
"The new warehouse cut must preserve the ABB stage and use the six-cell replay data on the original clock.");
for (const [kind, file] of Object.entries({
  video: "sage-warehouse-fusion-v3.mp4",
  poster: "sage-warehouse-fusion-poster-v3.jpg",
  captions: "sage-warehouse-fusion-captions-v3.vtt",
})) {
  const artifact = fleetCapture.files[kind];
  const bytes = fs.readFileSync(path.join(outputDirectory, "media", file));
  assert(artifact?.path === `/media/${file}` && artifact.bytes === bytes.length && artifact.sha256 === sha256(bytes),
    `The new warehouse ${kind} differs from the GPU capture receipt.`);
}
const cutDeliveries = [...cycle.rows.flatMap((row) => row.deliveries), ...cycle.tailDeliveries];
assert(partRun.packetEvents.length === cutDeliveries.length && partRun.packetEvents.every((event, index) => {
  const sensor = cutDeliveries[index];
  return event.sourceFrame === sensor.sourceTick && event.arrivalFrame === sensor.arrivalTick &&
    Object.keys(sensor).every((key) => event[key] === sensor[key]);
}), "The filmed packet events must keep the released delivery timing and identity.");
for (const [frame, row] of partRun.frames.entries()) {
  const source = cycle.rows[frame];
  const arrivals = partRun.packetEvents.filter((event) => event.arrivalFrame === frame).length;
  assert(row.frame === frame && row.arrivalCount === arrivals &&
    row.sourceTick === (source?.tick ?? null) && row.operation === (source?.operation ?? null) && row.sample === (source?.sample ?? null) &&
    JSON.stringify(row.forceN) === JSON.stringify(source?.forceN ?? null) &&
    (row.custody !== "gripper" || (row.tool === "gripper" &&
      Math.hypot(row.partM[0] - row.flangeM[0], row.partM[1] - row.flangeM[1], row.partM[2] - row.flangeM[2] + .30) < 1e-6)),
  "Every filmed frame must keep its cut sample and continuous gripper attachment.");
  if (frame && row.custody !== partRun.frames[frame - 1].custody) {
    assert(JSON.stringify(row.partM) === JSON.stringify(partRun.frames[frame - 1].partM),
      "The fixture and belt handoffs must retain the same part position.");
  }
}
const acceptedForInspection = partRun.packetEvents.filter((event) =>
  event.arrivalFrame < partRun.inspection.decisionFrame && event.valid && event.status === "matched");
assert(
  partRun.inspection.admitted === new Set(acceptedForInspection.map(({ sourceTick }) => sourceTick)).size &&
    partRun.inspection.exceedances === acceptedForInspection.filter(({ value }) => value >= partRun.inspection.threshold).length &&
    partRun.frames[partRun.inspection.decisionFrame - 1].inspection === "pending" &&
    partRun.frames[partRun.inspection.decisionFrame].inspection === partRun.inspection.disposition &&
    partRun.frames.at(-1).custody === "conveyor" && partRun.frames.at(-1).inspection === partRun.inspection.disposition,
  "The conveyor must carry the inspection state based on readings admitted before the recorded decision.",
);
const cycleForecasts = ["persistence", "phase", "loadModel", "equalBlend", "adaptive", "feedbackEma"];
const forceSamples = cuttingLoads.operations.flatMap(({ parameters, samples_n }) =>
  samples_n.map((forceN, sample) => ({ operation: parameters.id, sample, forceN })));
assert(
  published.includes('cut-cycle') && published.includes(`/${cutCyclePath}`) &&
    cutCycle.schema === "sage-public-cut-cycle-learning/v1" && cutCycle.evidenceClass === "SIMULATED" &&
    cutCycle.physicalAuthority === "non-actuating" && cutCycle.observedSampleCount === 0 &&
    cutCycle.hashes.sourceLoadsSha256 === sha256(cuttingLoadText) &&
    cutCycle.hashes.traceSha256 === sha256(JSON.stringify(cycle.rows)) &&
    cutCycle.observation.unit === "g RMS" && cutCycle.reviewThreshold.unit === "g RMS" &&
    cutCycle.reviewThreshold.value > 0 && cycle.rows.length === forceSamples.length &&
    cycle.rows[cycle.shiftTick]?.operation === "slot-clearing" &&
    JSON.stringify(cutCycle.caseIds) === JSON.stringify(cuttingLoads.cases.map(({ id }) => id)) &&
    cuttingLoads.cases.every(({ id, operation, sample, force_n }, index) => {
      const external = cutCycle.cases[index];
      return external?.id === id && external.operation === operation && external.sample === sample &&
        JSON.stringify(external.forceN) === JSON.stringify(force_n);
    }),
  "The simulated cut cycle must reference the same reviewed force trace and six source cases as the arm study.",
);
const cycleSeen = new Set();
const cycleAccepted = new Set();
const cycleLosses = Object.fromEntries(cycleForecasts.map((key) => [key, 0]));
const cycleCounts = { matched: 0, duplicate: 0, invalid: 0, noForecast: 0, dropped: 0 };
function verifyCycleDelivery(event, tick) {
  const target = cycle.rows[event.sourceTick];
  assert(target && event.arrivalTick === tick && target.tick <= tick &&
    event.operation === target.operation && event.sample === target.sample,
  "Cycle delivery must retain its source identity and actual arrival tick.");
  const status = recordCutReceipt(cycleSeen, cycleAccepted, event, target.forecasts.phase !== null);
  assert(event.status === status, "Cycle feedback status must follow source identity, quality, and prior forecast availability.");
  cycleCounts[status]++;
  if (status !== "matched") return;
  assert(Number.isFinite(event.value), "Matched cycle feedback must be a finite observation.");
  for (const key of cycleForecasts) cycleLosses[key] += (target.forecasts[key] - event.value) ** 2;
}
for (const [tick, row] of cycle.rows.entries()) {
  const { operation, sample, forceN } = forceSamples[tick];
  const caseIds = cuttingLoads.cases.filter((item) => item.operation === operation && item.sample === sample).map(({ id }) => id);
  assert(row.tick === tick && row.operation === operation && row.sample === sample &&
    JSON.stringify(row.forceN) === JSON.stringify(forceN) && JSON.stringify(row.caseIds) === JSON.stringify(caseIds) &&
    row.matchesBeforeIssue === cycleCounts.matched && row.loadWeight >= 0 && row.loadWeight <= 1 &&
    cycleForecasts.every((key) => row.forecasts[key] === null || Number.isFinite(row.forecasts[key])),
  "The cycle must issue at the exact reviewed arm sample before applying that tick’s sensor deliveries.");
  for (const event of row.deliveries) verifyCycleDelivery(event, tick);
}
for (const event of cycle.tailDeliveries) {
  assert(event.arrivalTick >= cycle.rows.length, "Tail feedback must arrive after the final cut sample.");
  verifyCycleDelivery(event, event.arrivalTick);
}
cycleCounts.dropped = cycle.rows.length - cycleSeen.size;
assert(
  cycle.score.targets === cycle.rows.length && cycle.score.matched === cycleCounts.matched &&
    Object.entries(cycleCounts).every(([key, count]) => cycle.score.feedback[key] === count) &&
    cycleForecasts.every((key) => Math.abs(cycle.score.rmse[key] - Math.sqrt(cycleLosses[key] / cycleCounts.matched)) < 0.000002) &&
    cutCycle.aggregate.targets === cycle.rows.length * cutCycle.holdoutEpisodes &&
    cutCycle.aggregate.matched === cutCycle.byRegime.beforeShift.matched + cutCycle.byRegime.afterShift.matched &&
    cycleForecasts.every((key) => Number.isFinite(cutCycle.aggregate.rmse[key]) && Number.isFinite(cutCycle.byRegime.afterShift.rmse[key])),
  "Cycle forecast scores must use the same matched delivery targets for all methods.",
);
assert(
  armCapture.schema === "sage-public-whole-arm-gpu-capture/v1" &&
    armCapture.evidence_class === "SIMULATED" &&
    armCapture.physical_authority === "non-actuating" &&
    armCapture.render?.fixed_transform_check === "PASS" &&
    armCapture.render.cpu_enabled === false &&
    ["OPTIX", "CUDA"].includes(armCapture.render.backend) &&
    armCapture.render.frames === 480 &&
    gpuArmSolve.solver?.backend === "PyTorch CUDA" &&
    gpuArmSolve.schema === "sage-public-whole-arm-topology/v1" &&
    gpuArmSolve.evidence_class === "SIMULATED" &&
    gpuArmSolve.physical_authority === "non-actuating" &&
    cuttingLoads.evidence_class === "SIMULATED" &&
    cuttingLoads.operations.length === 3 &&
    cuttingLoads.cases.length === 6 &&
    gpuArmSolve.loads_sha256 === sha256(cuttingLoadText) &&
    gpuArmSolve.stages.length === 3 &&
    gpuArmSolve.history.every((step) => step.max_relative_residual <= 1.1e-5) &&
    armCapture.source.sha256 === gpuArmSolve.source_sha256 &&
    armCapture.source.sha256 === sha256(exportedArmStudy),
  "The whole-arm RTX capture, cutting-load trace, and CUDA topology must match the same non-actuating study.",
);
for (const file of Object.values(armCapture.files)) {
  const exported = fs.readFileSync(path.join(outputDirectory, file.path.slice(1)));
  assert(
    exported.length === file.bytes && sha256(exported) === file.sha256,
    "Whole-arm GPU export checksum mismatch: " + file.path,
  );
}
assert(links(research).some(href => href === "/?film=arm#simulation") && filmIds.includes("arm"),
  "Research must open the canonical whole-arm film.");
for (const anchor of ["arm-load-transfer", "arm-joint-search"]) {
  assert(research.includes(`id="${anchor}"`) && links(research).includes(`/data/sage-public-${anchor}-v1.json`) &&
    links(simulation).includes(`/research/#${anchor}`), "Missing arm record or its archive destination: " + anchor);
}

const armTransferText = read("data/sage-public-arm-load-transfer-v1.json");
const armTransfer = JSON.parse(armTransferText);
const solverChecks = armTransfer.solver_validation;
assert(
  armTransfer.schema === "sage-public-arm-load-transfer/v1" &&
    armTransfer.evidence_class === "SIMULATED" &&
    armTransfer.source_sha256.geometry === sha256(exportedArmStudy) &&
    armTransfer.source_sha256.loads === sha256(cuttingLoadText) &&
    armTransfer.source_sha256.topology === sha256(read("data/sage-public-whole-arm-topology-v1.json")) &&
    armTransfer.source_sha256.comparator_script === sha256(fs.readFileSync("scripts/whole-arm-load-transfer.py")) &&
    armTransfer.source_sha256.surface_extractor_script === sha256(fs.readFileSync("scripts/whole-arm-topology-gpu.py")) &&
    JSON.stringify(armTransfer.hardpoints_mm) === JSON.stringify(gpuArmSolve.hardpoints_mm) &&
    solverChecks.passed === true && solverChecks.max_relative_residual < 1e-7 &&
    solverChecks.cuda_receipt_crosscheck.max_relative_error < 1e-6 &&
    armTransfer.operations.length === 3 && armTransfer.operations.every((operation, i) =>
      operation.forces_n.length === 72 && JSON.stringify(operation.forces_n) === JSON.stringify(cuttingLoads.operations[i].samples_n)) &&
    armTransfer.designs.map((design) => design.id).join(",") === "slot-only,all-operations" &&
    armTransfer.designs.every((design) => Math.abs(design.volume_fraction - 0.5) < 1e-7 &&
      design.faces.length > 0 && design.results.length === 3 && design.results.every((result, i) =>
        result.operation === armTransfer.operations[i].id && result.compliance_n_mm.length === 72 &&
        result.flange_displacement_mm.length === 72 && result.compliance_n_mm.every((value) => Number.isFinite(value) && value >= 0))),
  "The load transfer comparison must preserve the fixed pose, complete force histories, equal material and CPU/CUDA consistency.",
);

const jointSearch = JSON.parse(read("data/sage-public-arm-joint-search-v1.json"));
assert(
  jointSearch.schema === "sage-public-arm-joint-search/v1" &&
    jointSearch.evidence_class === "SIMULATED" && jointSearch.physical_authority === "non-actuating" &&
    jointSearch.validation.passed === true &&
    jointSearch.source_sha256.load_transfer === sha256(armTransferText) &&
    jointSearch.source_sha256.geometry === sha256(exportedArmStudy) &&
    jointSearch.source_sha256.cutting_loads === sha256(cuttingLoadText) &&
    jointSearch.source_sha256.generator === sha256(fs.readFileSync("scripts/generate-arm-joint-search.mjs")) &&
    jointSearch.feasible_candidates <= jointSearch.total_candidates &&
    jointSearch.pareto.length > 1 && jointSearch.pareto.length <= jointSearch.feasible_candidates &&
    ["lightest", "balanced", "stiffest"].every((kind) => jointSearch.pareto.some(({ id }) => id === jointSearch.selections[kind])) &&
    jointSearch.pareto.every((layout, i, layouts) =>
      (i === 0 || (layout.mass_kg > layouts[i - 1].mass_kg && layout.peak_mm < layouts[i - 1].peak_mm)) &&
      armTransfer.designs.some((design) => design.id === layout.link_design) &&
      ["shoulder", "elbow", "wrist"].every((joint) => jointSearch.packages[layout.package_ids[joint]]) &&
      armTransfer.operations.every(({ id }) => Number.isFinite(layout.operations[id]?.peak_mm) && layout.operations[id].peak_mm > 0)),
  "The joint layout search must preserve the simulated scope, link solutions and a valid mass/deflection frontier.",
);

const publicText = [
  home,
  evidence,
  research,
  simulation,
  privacy,
  robots,
  sitemap,
  llms,
  simulationJsonText,
  simulationCsvText,
  nvidiaResultsText,
  surfaceResultsText,
  fusionResultsText,
].join("\n");
const sourceText = [
  ...["app", "lib", "public", "scripts", ".github"].flatMap((directory) =>
    readTextTree(path.resolve(directory)),
  ),
  ...["README.md", "package.json", "package-lock.json"]
    .filter((fileName) => fs.existsSync(path.resolve(fileName)))
    .map((fileName) => fs.readFileSync(path.resolve(fileName), "utf8")),
].join("\n");
const scannedText = `${publicText}\n${sourceText}`;
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /"client_secret"\s*:/i,
  /"refresh_token"\s*:/i,
  /AIza[0-9A-Za-z_-]{30,}/,
];

for (const pattern of secretPatterns) {
  assert(!pattern.test(scannedText), `Potential secret matched ${pattern}.`);
}

const privateMarkerPatterns = [
  {
    label: "absolute Windows path",
    pattern: /\b[A-Z]:\\[^\s<>"|?*\r\n]+/i,
  },
  {
    label: "numbered private source module",
    pattern: /\bsrc[\\/][a-z][a-z0-9_-]*\d{3,}\b/i,
  },
  {
    label: "sealed implementation token",
    pattern: /\bsealed[_-][a-z][a-z0-9_-]*\b/i,
  },
  {
    label: "internal runner or governor identifier",
    pattern: /\b(?:[A-Z][a-z0-9]+){2,}(?:Runner|Governor)\b/,
  },
  {
    label: "numbered internal codename",
    pattern: /\b[A-Z]{4,}-\d{3}\b/,
  },
  {
    label: "private Python module path",
    pattern: /\b(?:control|contract|sim)[\\/][a-z][a-z0-9_-]*\.py\b/i,
  },
  {
    label: "confidential engineering record language",
    pattern: /\bconfidential engineering working record\b/i,
  },
  {
    label: "numbered legal claim reference",
    pattern: /\bclaims?\s+\d+(?:\s*[,–-]\s*\d+)*\b/i,
  },
];

for (const { label, pattern } of privateMarkerPatterns) {
  assert(
    !pattern.test(scannedText),
    `Potential proprietary or private marker found: ${label}.`,
  );
}

const publicClaimScanText = scannedText.replace(
  /\b(?:not|no)\b[^.!?]{0,180}\bmeasured (?:cycle time|quality|force|shop-floor performance)\b/gi,
  "NEGATED_MEASUREMENT_BOUNDARY",
);
const prohibitedPublicClaims = [
  /\bfield[- ]proven\b/i,
  /\bmachine[- ]validated\b/i,
  /\bmeasured (?:cycle time|quality|force|shop-floor performance)\b/i,
  /\b(?:actual|live|executed)\s+(?:Isaac Sim|Omniverse)\b/i,
];
for (const pattern of prohibitedPublicClaims) {
  assert(
    !pattern.test(publicClaimScanText),
    `Potential simulation overclaim found: ${pattern}.`,
  );
}

const validationText = read("records/sage-live-factory-validation-v1.json");
assert(sha256(validationText) === "33ead18651e6d86a94b906e918959ddde4b2fd4a905a774d1ee15a6f8e1ea9d2",
  "Unified factory validation differs from its RTX receipt.");
const validation = JSON.parse(validationText);
for (const [file, digest] of Object.entries(validation.sources)) {
  assert(sha256(fs.readFileSync(file)) === digest, "CUDA audit source mismatch: " + file);
}
assert(links(simulation).includes("/records/sage-live-factory-validation-v1.json") &&
  links(simulation).includes("/records/sage-live-factory-sample-v1.json") && links(simulation).includes("/records/sage-results-index-v1.json"),
  "Results page is missing a current record.");
const resultsIndex = JSON.parse(read("records/sage-results-index-v1.json"));
const liveArmPath = "records/sage-live-arm-v1.json";
const liveArmText = read(liveArmPath);
const liveArm = JSON.parse(liveArmText);
assert(sha256(liveArmText) === "76b34b68c9cdfddde5ab2efb97a6f42de5baa7fee228647aa1a3d9c3bd2909a2" &&
  liveArmText === fs.readFileSync(path.join("public", liveArmPath), "utf8") &&
  liveArm.schema === "sage-live-arm/v1" && liveArm.evidenceClass === "SIMULATED" &&
  liveArm.observedSampleCount === 0 && liveArm.physicalAuthority === "NONE" &&
  liveArm.execution.audit === "PyTorch cuda" &&
  liveArm.checks.passed === true && liveArm.checks.fixedDatumCoordinatesUnchanged === true &&
  liveArm.loadSwap.ownDirectionWins === true,
  "The live arm needs its reviewed load-swap and fixed-datum CUDA record.");
for (const [file, digest] of Object.entries(liveArm.sources)) {
  assert(sha256(fs.readFileSync(file)) === digest, "Live arm CUDA source mismatch: " + file);
}
const liveHistories = liveArm.trials.filter(trial => trial.kind === "asDelivered");
assert(liveHistories.length === 6 && liveHistories.every((trial, index) =>
  trial.steps.length > 1 && trial.steps.every(step =>
    step.cell === index + 1 && step.sourceFrame < step.arrivalFrame && step.arrivalFrame <= step.frame &&
    step.forceN.length === 3 && step.forceN.every(Number.isFinite) &&
    step.weightedComplianceAfterNm <= step.weightedComplianceBeforeNm * (1 + 1e-8))),
  "Live arm history must retain each cell's delivered loads and same-load compliance checks.");
assert(links(home).includes("/?film=factory#live-arm") && links(simulation).includes("/" + liveArmPath),
  "Missing live arm study or portable result link.");
const housingPath = "records/sage-live-arm-housing-v1.json";
const housingText = read(housingPath);
const housing = JSON.parse(housingText);
assert(sha256(housingText) === "4e7cfaac19f04592d0ce54fb924e4ddca68e8fd89c4a05052de07615639111cc", "Housing CUDA receipt changed.");
assert(housingText === fs.readFileSync(path.join("public", housingPath), "utf8") &&
  housing.schema === "sage-live-arm-housing/v1" && housing.evidenceClass === "SIMULATED" &&
  housing.observedSampleCount === 0 && housing.physicalAuthority === "NONE" &&
  housing.execution.audit === "PyTorch cuda" && housing.checks.passed === true &&
  housing.checks.fixedDatumCoordinatesUnchanged === true,
  "The live arm housing report needs its original CUDA result and synthetic scope.");
for (const [file, expected] of Object.entries(housing.sources)) {
  assert(sha256(fs.readFileSync(file)) === expected, "Arm housing CUDA source mismatch: " + file);
}
for (const joint of ["shoulder", "elbow", "wrist"]) {
  const movement = housing.renderedHousing.byJoint[joint];
  assert(["exterior", "interior"].every(view =>
    movement[view].movedOverOneMicron > 0 && movement[view].maxMovementMm > 0.001),
  "The matched force rotation must move both visible housing and interior geometry at the " + joint + ".");
  assert(movement.exterior.maxSupportDistanceChangeMm > 0.001 && movement.cavity.maxSupportDistanceChangeMm > 0.001,
    "The matched rotation must measurably alter both physical elliptical contours at the " + joint + ".");
}
for (const datum of ["shoulder", "elbow", "wrist", "flange"]) {
  assert(JSON.stringify(housing.model.hardpointsMm[datum]) === JSON.stringify(liveArm.model.hardpointsMm[datum]),
    "The housing study must preserve the earlier locked datum at " + datum + ".");
}
const housingSwap = housing.loadSwap.gpuComplianceNmm;
assert(housingSwap[0][0] < housingSwap[1][0] && housingSwap[1][1] < housingSwap[0][1],
  "Both housing designs must score lower compliance under the load direction that sized them.");
const housingHistories = housing.trials.filter(trial => trial.kind === "asDelivered");
assert(housingHistories.length === 6 && housingHistories.every((trial, i) =>
  trial.steps.length > 1 && trial.steps.every(step => step.cell === i + 1 &&
    step.sourceFrame < step.arrivalFrame && step.arrivalFrame <= step.frame &&
    step.weightedComplianceAfterNm <= step.weightedComplianceBeforeNm * (1 + 1e-8))),
  "The housing rerun must preserve the six delivered histories and same-load sizing scores.");
assert(links(simulation).includes("/" + housingPath) && links(evidence).includes("/" + housingPath),
  "Missing public housing record links.");
const liveSample = JSON.parse(read("records/sage-live-factory-sample-v1.json"));
assert(liveSample.evidenceClass === "SIMULATED" && liveSample.physicalAuthority === "NONE" &&
  liveSample.snapshot.cells.length === 6 && liveSample.snapshot.cells.every(cell => cell.peerUpdates && cell.contributionCount) &&
  liveSample.snapshot.fleetMorphology.samples === liveSample.snapshot.delivered,
  "Published live sample must show all six cells participating in the same learned state.");
const engineRevision = sha256(Object.keys(liveSample.sourceSha256).sort().map(key => liveSample.sourceSha256[key]).join(""));
assert(fs.readFileSync("pages/api/factory/state.js", "utf8").includes(`export const runtimeRevision = "${engineRevision}"`),
  "Factory relay revision differs from the sampled engine.");
for (const [file, hash] of Object.entries(liveSample.sourceSha256)) {
  assert(sha256(fs.readFileSync(file)) === hash, "Unexpected live runtime revision: " + file);
}
for (const file of resultsIndex.assets) {
  const bytes = fs.readFileSync(path.join(outputDirectory, file.url.slice(1)));
  assert(bytes.length === file.bytes && sha256(bytes) === file.sha256, "Results index integrity failure: " + file.url);
}

console.log(`Static SEO and security verification passed for ${siteOrigin}.`);
