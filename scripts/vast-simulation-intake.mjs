/**
 * Public intake check for later higher-fidelity morphology runs.
 *
 * This script does not call Vast.ai and does not print credentials.
 * Paid GPU work stays in a private operator environment. Reviewed,
 * public-safe results are then dropped into this repository.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const intakePath = path.resolve(
  "public/data/sage-public-morphology-intake-v1.json",
);
const intake = JSON.parse(fs.readFileSync(intakePath, "utf8"));
const key = process.env.VAST_AI_API_KEY?.trim() ?? "";

assert.equal(intake.schema, "sage-public-morphology-intake/v1");
assert.equal(intake.evidence_class, "SIMULATED");
assert.equal(intake.physical_authority, "closed");
assert.ok(Array.isArray(intake.parameters) && intake.parameters.length >= 5);
assert.ok(Array.isArray(intake.published_runs));
assert.ok(Array.isArray(intake.protected_media));

const raw = fs.readFileSync(intakePath, "utf8");
assert.doesNotMatch(raw, /VAST_AI_API_KEY\s*[:=]\s*\S+/);
assert.doesNotMatch(raw, /-----BEGIN /);

for (const parameter of intake.parameters) {
  assert.equal(typeof parameter.id, "string");
  assert.equal(typeof parameter.label, "string");
  assert.equal(typeof parameter.low, "number");
  assert.equal(typeof parameter.high, "number");
  assert.ok(parameter.low < parameter.high);
}

for (const run of intake.published_runs) {
  assert.equal(run.evidence_class, "SIMULATED");
  assert.equal(run.physical_authority, "closed");
  assert.match(run.media, /^\/media\/[a-z0-9._-]+\.mp4$/);
  const fileName = path.basename(run.media);
  assert.ok(!intake.protected_media.includes(fileName), `${fileName} is a reviewed capture, not a new morphology drop`);
  assert.ok(fs.existsSync(path.resolve("public", run.media.slice(1))));
  if (run.data) {
    assert.match(run.data, /^\/data\/[a-z0-9._-]+\.json$/);
    assert.ok(fs.existsSync(path.resolve("public", run.data.slice(1))));
  }
}

if (key) {
  console.log(
    "VAST_AI_API_KEY is set in this environment. This repository will not launch instances or print the key. Run the paid job privately, then add a new versioned SIMULATED media file and a published_runs entry.",
  );
} else {
  console.log(
    "VAST_AI_API_KEY is not set. That is expected for the public site and for CI. See README.md.",
  );
}

console.log(
  `Morphology intake ok: ${intake.published_runs.length} published run(s), status ${intake.status}.`,
);
