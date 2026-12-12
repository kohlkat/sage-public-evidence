import { createHash, timingSafeEqual } from "node:crypto";
import { getCache } from "@vercel/functions";
import { restoreLiveFactory } from "../../../lib/live-factory.mjs";

export const config = { api: { bodyParser: { sizeLimit: "384kb" } } };

export const runtimeRevision = "e8b3d47290f101df51fe5560ab2c2bb4b177539622e40d7c402fa9f745529460";
// One producer publishes no more than once per 15 seconds, including retries.
// Independent time slots keep a delayed write from replacing a newer receipt.
const slotMs = 10_000;
const slotKey = at => "checkpoint:" + Math.floor(at / slotMs);
const localSlots = new Map();
const store = () => process.env.VERCEL
  ? getCache({ namespace: "sage-public-evidence-" + runtimeRevision })
  : { get: key => localSlots.get(key), set: (key, value) => localSlots.set(key, value) };
const maxAgeMs = 180_000;
const digest = value => createHash("sha256").update(value).digest();
let latest = null;
let refreshedAt = 0;

function admitted(request) {
  const key = process.env.SAGE_LIVE_RELAY_KEY;
  return Boolean(key && timingSafeEqual(digest(request.headers.authorization ?? ""), digest("Bearer " + key)));
}

function normalize(body, now) {
  if (body?.schema !== "sage-public-factory-checkpoint/v1" || body.runtimeRevision !== runtimeRevision ||
      !Number.isSafeInteger(body.sessionStartedAt) || !Number.isSafeInteger(body.at) ||
      body.sessionStartedAt <= 0 || body.sessionStartedAt > body.at || body.at > now + 3000 ||
      now - body.at > maxAgeMs || typeof body.engine !== "string" || body.engine.length > 360_000) {
    throw new Error("Invalid checkpoint");
  }
  const snapshot = restoreLiveFactory(body.engine).snapshot();
  if (snapshot.evidenceClass !== "SIMULATED" || snapshot.mode !== "peer" || snapshot.fps !== 24 ||
      snapshot.cells.length !== 6 || snapshot.frame < 0) throw new Error("Invalid simulation state");
  return { sessionStartedAt: body.sessionStartedAt, at: body.at, frame: snapshot.frame, engine: body.engine };
}

// Sample only admitted force packets. A fixed sampling phase keeps history
// comparable across readers and bounds the payload independently of uptime.
function sampleArmLoads(model, initialFrame, targetFrame, fps) {
  const armLoads = Array.from({ length: 6 }, () => []);
  let frame = initialFrame;
  let snapshot;
  function sample(tick) {
    snapshot = model.step(tick - frame);
    frame = tick;
    for (const cell of snapshot.cells) {
      if (!cell.forceN || cell.lastSourceFrame === null || cell.lastArrival === null) continue;
      const readings = armLoads[cell.id - 1];
      if (cell.lastArrival <= (readings.at(-1)?.arrivalFrame ?? -1)) continue;
      readings.push({ sourceFrame: cell.lastSourceFrame, arrivalFrame: cell.lastArrival, forceN: cell.forceN });
    }
  }
  const start = Math.max(initialFrame, targetFrame - 12 * fps);
  for (let next = Math.ceil(start / fps) * fps; next < targetFrame; next += fps) sample(next);
  sample(targetFrame);
  return { snapshot, armLoads };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST") {
    if (!admitted(req)) return res.status(401).end();
    let next;
    try { next = normalize(req.body, Date.now()); }
    catch { return res.status(400).json({ error: "Invalid simulation checkpoint" }); }
    try {
      const cache = store();
      const key = slotKey(next.at);
      const existing = await cache.get(key);
      if (existing && (existing.at !== next.at || existing.engine !== next.engine)) return res.status(409).end();
      if (latest && (next.sessionStartedAt < latest.sessionStartedAt ||
          (next.sessionStartedAt === latest.sessionStartedAt && next.frame < latest.frame))) return res.status(409).end();
      if (!existing) await cache.set(key, next, { ttl: 240, name: "Synthetic factory checkpoint" });
      if (!process.env.VERCEL) {
        for (const [slot, value] of localSlots) if (next.at - value.at > maxAgeMs) localSlots.delete(slot);
      }
      latest = next;
      refreshedAt = Date.now();
      return res.status(204).end();
    } catch { return res.status(503).json({ error: "Checkpoint store unavailable" }); }
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD, POST");
    return res.status(405).end();
  }
  const now = Date.now();
  try {
    if (!latest || (now - latest.at >= 90_000 && now - refreshedAt >= 10_000)) {
      const cache = store();
      for (let at = now + 3000; at >= now - maxAgeMs - slotMs; at -= slotMs) {
        if (latest && Math.floor(at / slotMs) <= Math.floor(latest.at / slotMs)) break;
        const stored = await cache.get(slotKey(at));
        if (stored && (!latest || stored.sessionStartedAt > latest.sessionStartedAt ||
            (stored.sessionStartedAt === latest.sessionStartedAt && stored.frame >= latest.frame))) {
          latest = stored;
          break;
        }
      }
      refreshedAt = now;
    }
    if (!latest || now < latest.at || now - latest.at > maxAgeMs) {
      res.setHeader("Retry-After", "5");
      return res.status(503).json({ error: "Waiting for the running factory" });
    }
    // Every visitor advances the same deterministic trajectory from its actual
    // producer checkpoint. Requests neither train nor mutate the shared state.
    const model = restoreLiveFactory(latest.engine);
    const delta = Math.max(0, Math.floor((now - latest.at) * 24 / 1000));
    const { snapshot, armLoads } = sampleArmLoads(model, latest.frame, latest.frame + delta, 24);
    const ttl = Math.min(4, Math.floor((maxAgeMs - (now - latest.at)) / 1000));
    if (ttl > 0) res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=" + ttl);
    if (req.method === "HEAD") return res.status(200).end();
    return res.status(200).json({
      schema: "sage-live-factory/v1", evidenceClass: "SIMULATED", physicalAuthority: "NONE",
      sessionStartedAt: new Date(latest.sessionStartedAt).toISOString(),
      runtimeRevision, checkpointAt: new Date(latest.at).toISOString(), sampledAt: new Date(latest.at + delta * 1000 / 24).toISOString(),
      snapshot, armLoads,
    });
  } catch { return res.status(503).json({ error: "Factory state temporarily unavailable" }); }
}
