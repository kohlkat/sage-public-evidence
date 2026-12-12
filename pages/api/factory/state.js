import { createHash, timingSafeEqual } from "node:crypto";
import { getCache } from "@vercel/functions";
import { restoreLiveFactory } from "../../../lib/live-factory.mjs";

export const config = { api: { bodyParser: { sizeLimit: "384kb" } } };

const cacheKey = "public-factory-checkpoint-v1";
const regionCache = () => getCache({ namespace: "sage-public-evidence-live-v1" });
const maxAgeMs = 180_000;
const digest = value => createHash("sha256").update(value).digest();
let latest = null;
let refreshedAt = 0;

function admitted(request) {
  const key = process.env.SAGE_LIVE_RELAY_KEY;
  return Boolean(key && timingSafeEqual(digest(request.headers.authorization ?? ""), digest("Bearer " + key)));
}

function normalize(body, now) {
  if (body?.schema !== "sage-public-factory-checkpoint/v1" ||
      !Number.isSafeInteger(body.sessionStartedAt) || !Number.isSafeInteger(body.at) ||
      body.sessionStartedAt <= 0 || body.sessionStartedAt > body.at || body.at > now + 3000 ||
      now - body.at > maxAgeMs || typeof body.engine !== "string" || body.engine.length > 360_000) {
    throw new Error("Invalid checkpoint");
  }
  const snapshot = restoreLiveFactory(body.engine).snapshot();
  if (snapshot.evidenceClass !== "SIMULATED" || snapshot.mode !== "peer" || snapshot.fps !== 24 ||
      snapshot.cells.length !== 6 || snapshot.frame < 0) throw new Error("Invalid simulation state");
  return { sessionStartedAt: body.sessionStartedAt, at: body.at, engine: body.engine };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "POST") {
    if (!admitted(req)) return res.status(401).end();
    let next;
    try { next = normalize(req.body, Date.now()); }
    catch { return res.status(400).json({ error: "Invalid simulation checkpoint" }); }
    try {
      if (process.env.VERCEL) await regionCache().set(cacheKey, next, { ttl: 600, name: "Six-cell synthetic factory" });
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
    if (process.env.VERCEL && (!latest || now - refreshedAt >= 30_000)) {
      const stored = await regionCache().get(cacheKey);
      if (stored && (!latest || stored.at >= latest.at)) latest = stored;
      refreshedAt = now;
    }
    if (!latest || now - latest.at > maxAgeMs) {
      res.setHeader("Retry-After", "5");
      return res.status(503).json({ error: "Waiting for the running factory" });
    }
    // Every visitor advances the same deterministic trajectory from its actual
    // producer checkpoint. Requests neither train nor mutate the shared state.
    const model = restoreLiveFactory(latest.engine);
    const delta = Math.max(0, Math.floor((now - latest.at) * 24 / 1000));
    const snapshot = model.step(delta);
    res.setHeader("Vercel-CDN-Cache-Control", "public, s-maxage=4");
    if (req.method === "HEAD") return res.status(200).end();
    return res.status(200).json({
      schema: "sage-live-factory/v1", evidenceClass: "SIMULATED", physicalAuthority: "NONE",
      sessionStartedAt: new Date(latest.sessionStartedAt).toISOString(),
      checkpointAt: new Date(latest.at).toISOString(), sampledAt: new Date(latest.at + delta * 1000 / 24).toISOString(),
      snapshot,
    });
  } catch { return res.status(503).json({ error: "Factory state temporarily unavailable" }); }
}
