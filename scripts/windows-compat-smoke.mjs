/**
 * Small Windows/portability smoke check. Uses existing repo contracts only:
 * LF checkout bytes, portable npm scripts, and path joins.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
  /\b[A-Z_][A-Z0-9_]*=/.test(pkg.scripts.verify),
  false,
  "npm run verify must not use POSIX VAR=value command prefixes.",
);
assert.match(
  pkg.scripts.verify,
  /npm run build:archive/,
  "npm run verify must call the portable archive build.",
);
assert.equal(pkg.scripts["build:archive"], "node scripts/build-archive.mjs");

const gitAttributes = fs.readFileSync(path.join(root, ".gitattributes"), "utf8");
assert.match(
  gitAttributes,
  /^\* text=auto eol=lf$/m,
  "Windows checkouts must keep reviewed text bytes on LF.",
);

const hashedSources = [
  "lib/live-factory.mjs",
  "lib/live-morphology.mjs",
  "lib/fleet-online.mjs",
  "app/adaptation-drawing.js",
  "app/live-arm-mesh.ts",
  "app/live-arm-housing-mesh.ts",
  "lib/live-arm-solver.mjs",
  "lib/live-arm-housing.mjs",
  "pages/api/factory/state.js",
  "scripts/run-paired-factory.py",
  "scripts/generate-fleet-transfer.mjs",
  "scripts/generate-fleet-online.mjs",
  "scripts/generate-arm-joint-search.mjs",
  "scripts/whole-arm-load-transfer.py",
  "scripts/whole-arm-topology-gpu.py",
  "scripts/check-live-factory-cuda.py",
  "scripts/run-live-factory-validation.mjs",
  "scripts/run-live-arm-validation.mjs",
  "scripts/verify-live-arm-cuda.py",
  "scripts/run-live-housing-validation.mjs",
  "scripts/verify-live-housing-cuda.py",
  "public/data/sage-public-simulation-v1.csv",
  "public/data/SHA256SUMS.txt",
];

for (const relativePath of hashedSources) {
  const bytes = fs.readFileSync(path.join(root, relativePath));
  assert.equal(
    bytes.includes(0x0d),
    false,
    `${relativePath} contains CR bytes; published SHA-256 receipts require LF.`,
  );
}

const joined = path.join(root, "public", "data", "SHA256SUMS.txt");
assert.equal(fs.existsSync(joined), true);
assert.equal(
  fs.existsSync(path.join(root, "out", "evidence", "index.html")) ||
    !fs.existsSync(path.join(root, "out")),
  true,
);

console.log(
  `Windows compatibility smoke passed on ${process.platform} (${process.arch}).`,
);
