import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createLiveFactory, restoreLiveFactory } from "../lib/live-factory.mjs";
import handler, {runtimeRevision} from "../pages/api/factory/state.js";

// An actual publisher and independent readers use the handler's in-process
// development store. Deployed stores return the same serialized checkpoint.
delete process.env.VERCEL;
const secret = randomBytes(32).toString("hex");
process.env.SAGE_LIVE_RELAY_KEY = secret;
async function call(method, body, token) {
  const response = { code: 200, body: null, headers: {}, setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; }, end() { return this; },
    json(value) { this.body = value; return this; } };
  await handler({ method, headers: token ? { authorization: "Bearer " + token } : {}, body }, response);
  return response;
}
function freshCheckpoint() {
  const young = createLiveFactory(); young.step(10); return young.serialize();
}
const start = Date.UTC(2026, 0, 1);
const realNow = Date.now;
let now = start;
try {
  Date.now = () => now;
  const engine = createLiveFactory(); engine.step(300);
  const packet = {schema: "sage-public-factory-checkpoint/v1", runtimeRevision, sessionStartedAt: start - 60_000,
    at: start, engine: engine.serialize()};
  assert.equal((await call("GET")).code, 503);
  assert.equal((await call("POST", packet, "wrong")).code, 401);
  assert.equal((await call("POST", {...packet, engine: "{}"}, secret)).code, 400);
  assert.equal((await call("POST", {...packet, runtimeRevision: "old"}, secret)).code, 400);
  assert.equal((await call("POST", packet, secret)).code, 204);
  now += 5_000;
  const expected = restoreLiveFactory(packet.engine).step(120);
  const first = await call("GET");
  assert.deepEqual(first.body.snapshot, expected);
  assert.equal(first.body.armLoads.length, 6);
  for (const cell of expected.cells) {
    const history = first.body.armLoads[cell.id - 1];
    assert.ok(history.length > 1 && history.length <= 14);
    for (const [i, load] of history.entries()) {
      assert.ok(load.sourceFrame < load.arrivalFrame && load.arrivalFrame <= expected.frame);
      if (i) assert.ok(load.arrivalFrame > history[i - 1].arrivalFrame);
    }
    assert.deepEqual(history.at(-1), {
      sourceFrame: cell.lastSourceFrame, arrivalFrame: cell.lastArrival, forceN: cell.forceN,
    });
  }
  assert.equal(first.body.physicalAuthority, "NONE");
  assert.equal(first.body.checkpointAt, new Date(start).toISOString());
  assert.equal("engine" in first.body, false);
  assert.deepEqual((await call("GET")).body, first.body);
  assert.equal((await call("PUT")).code, 405);
  assert.equal((await call("POST", {...packet, at: start - 30_000, engine: freshCheckpoint()}, secret)).code, 409);
  now = start + 179_500;
  assert.equal((await call("GET")).headers["Vercel-CDN-Cache-Control"], undefined);
  now += 181_000;
  assert.equal((await call("GET")).code, 503);
  assert.equal((await call("POST", packet, secret)).code, 400);
  engine.step();
  const future = { ...packet, at: now + 1000, engine: engine.serialize() };
  assert.equal((await call("POST", future, secret)).code, 204);
  assert.equal((await call("GET")).code, 503);
  now += 1000;
  assert.equal((await call("GET")).code, 200);
  console.log("Relay accepts only current authorized checkpoints, reproduces the producer across readers, and expires stale state.");
} finally { Date.now = realNow; delete process.env.SAGE_LIVE_RELAY_KEY; }
