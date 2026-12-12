"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { armDot, buildLiveArmMesh, drawLiveArmFallback, liveArmView, mountLiveArmRenderer,
  type ArmRenderMesh, type ArmVec, type ArmView, type LiveArmSolution } from "./live-arm-mesh";
import styles from "./live-arm-evolution.module.css";

export type LiveArmPacket = { forceN: number[]; sourceFrame: number; arrivalFrame: number };
export type LiveArmEvolutionProps = {
  cellId: number; forceN?: number[]; sourceFrame?: number; arrivalFrame?: number;
  enabled?: boolean; frozen?: boolean; sessionId?: string | number; history?: LiveArmPacket[];
};
type Result = { snapshot: LiveArmSolution; packet: LiveArmPacket; solveMs: number };
type Status = "starting" | "waiting" | "solving" | "ready" | "error";
const DATUMS = ["shoulder", "elbow", "wrist", "flange"];
const finitePacket = (p: LiveArmPacket) => Number.isSafeInteger(p.sourceFrame) && Number.isSafeInteger(p.arrivalFrame) &&
  p.sourceFrame >= 0 && p.sourceFrame < p.arrivalFrame &&
  Array.isArray(p.forceN) && p.forceN.length === 3 && p.forceN.every(Number.isFinite);
const fingerprint = (solution: LiveArmSolution | null) => {
  if (!solution) return "pending";
  let hash = 2166136261;
  for (const member of solution.members) hash = Math.imul(hash ^ Math.round(member.area_mm2 * 10000), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
};
const fmt = (value: number | undefined, digits = 2) => Number.isFinite(value) ? value!.toFixed(digits) : "—";

function ArmViewport({ solution, packet, section, frozen }: {
  solution: LiveArmSolution | null; packet: LiveArmPacket | null; section: boolean; frozen: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), fallback = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<ArmView | null>(null);
  const [engine, setEngine] = useState("WebGL"), [intermediate, setIntermediate] = useState(false);
  const options = useRef({ section, frozen }); options.current = { section, frozen };
  const control = useRef<{ mesh: (value: ArmRenderMesh | null) => void; paint: () => void } | null>(null);
  const mesh = useMemo(() => solution ? buildLiveArmMesh(solution) : null, [solution]);

  useEffect(() => {
    const element = canvas.current!, software = fallback.current!;
    let renderer = mountLiveArmRenderer(element), current: ArmRenderMesh | null = null;
    let previous: Float32Array | undefined, animation = 0, started = 0, duration = 0, alive = true;
    let fraction = 1, wasFrozen = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    function draw(now = performance.now()) {
      animation = 0; if (!alive) return;
      const { width, height } = element.getBoundingClientRect(); if (!width || !height) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      for (const surface of [element, software]) {
        const w = Math.max(1, Math.round(width * dpr)), h = Math.max(1, Math.round(height * dpr));
        if (surface.width !== w) surface.width = w;
        if (surface.height !== h) surface.height = h;
      }
      const nextView = liveArmView(width, height);
      setView(existing => existing && existing.px === nextView.px && existing.scale[0] === nextView.scale[0] && existing.scale[1] === nextView.scale[1] ? existing : nextView);
      if (!current) return;
      const frozenNow = options.current.frozen;
      if (wasFrozen && !frozenNow) started = now - fraction * duration;
      wasFrozen = frozenNow;
      if (reduced.matches) duration = 0;
      const t = frozenNow ? fraction : duration ? Math.min(1, (now - started) / duration) : 1;
      fraction = t;
      const ease = t * t * (3 - 2 * t);
      if (renderer) renderer.draw(nextView, options.current.section, ease);
      else drawLiveArmFallback(software, current, nextView, options.current.section, width, height);
      element.style.visibility = renderer ? "visible" : "hidden";
      software.style.visibility = renderer ? "hidden" : "visible";
      if (t < 1 && renderer && !frozenNow) animation = requestAnimationFrame(draw);
      else if (t === 1) setIntermediate(false);
    }
    const queue = () => { if (!animation) animation = requestAnimationFrame(draw); };
    function setMesh(value: ArmRenderMesh | null) {
      if (!value) {
        current = null; previous = undefined; duration = 0;
        element.width = element.width; software.width = software.width;
        setIntermediate(false); queue(); return;
      }
      const now = performance.now();
      const ease = fraction * fraction * (3 - 2 * fraction);
      if (current && current.positions.length === value.positions.length) {
        previous = current.positions.map((target, i) => previous ? previous[i] + ease * (target - previous[i]) : target);
      } else previous = undefined;
      current = value;
      duration = previous && renderer && !reduced.matches && !options.current.frozen ? 360 : 0;
      fraction = duration ? 0 : 1;
      started = now; renderer?.update(value, previous); setIntermediate(duration > 0); queue();
    }
    function lost(event: Event) { event.preventDefault(); renderer = null; duration = 0; setEngine("Canvas fallback"); setIntermediate(false); queue(); }
    function restored() { renderer = mountLiveArmRenderer(element); if (current) renderer?.update(current); duration = 0; setEngine(renderer ? "WebGL" : "Canvas fallback"); queue(); }
    control.current = { mesh: setMesh, paint: queue };
    setEngine(renderer ? "WebGL" : "Canvas fallback");
    element.addEventListener("webglcontextlost", lost); element.addEventListener("webglcontextrestored", restored);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(queue) : null;
    observer?.observe(element); window.addEventListener("resize", queue); queue();
    return () => {
      alive = false; control.current = null; cancelAnimationFrame(animation); observer?.disconnect();
      window.removeEventListener("resize", queue); element.removeEventListener("webglcontextlost", lost);
      element.removeEventListener("webglcontextrestored", restored); renderer?.dispose();
    };
  }, []);
  useEffect(() => { control.current?.mesh(mesh); }, [mesh]);
  useEffect(() => { control.current?.paint(); }, [section, frozen]);

  const force = packet?.forceN as ArmVec | undefined;
  const magnitude = force ? Math.hypot(...force) : 0;
  const flange = view && solution?.hardpoints_mm.flange ? view.project(solution.hardpoints_mm.flange) : null;
  const projected = view && force ? [armDot(force, view.right), -armDot(force, view.up)] : null;
  const length = magnitude > 0 ? Math.min(74, 25 + Math.log1p(magnitude) * 5) : 0;
  return <div className={styles.viewport} data-renderer={engine} data-interpolating={intermediate}>
    <canvas ref={canvas} aria-hidden="true" /><canvas ref={fallback} aria-hidden="true" style={{ visibility: "hidden" }} />
    {!solution && <p className={styles.empty}>Preparing the fixed-pose structural model…</p>}
    {view && solution && DATUMS.map(name => {
      const p = solution.hardpoints_mm[name]; if (!p) return null;
      const [x, y] = view.project(p);
      return <span className={styles.datum} key={name} data-datum={name} data-x={x.toFixed(4)} data-y={y.toFixed(4)}
        style={{ left: x, top: y }} aria-hidden="true"><i /><b>{name}</b></span>;
    })}
    {flange && projected && magnitude > 0 && Math.hypot(...projected) > 0.001 && <span className={styles.force}
      style={{ left: flange[0], top: flange[1], width: length, transform: `rotate(${Math.atan2(projected[1], projected[0])}rad)` }} aria-hidden="true" />}
    {view && <span className={styles.scale} aria-hidden="true"><i style={{ width: view.px * 100 }} />100 mm · locked pose</span>}
    <span className={styles.renderNote}>{intermediate ? "Display interpolation · metrics are solved values" : engine === "Canvas fallback" ? "Software surface · same solved members" : section ? "Open section · z ≤ 0 mm" : "Complete solved material network"}</span>
  </div>;
}

export function LiveArmEvolution({ cellId, forceN, sourceFrame, arrivalFrame, enabled = true,
  frozen = false, sessionId, history }: LiveArmEvolutionProps) {
  const [solution, setSolution] = useState<LiveArmSolution | null>(null);
  const [receipt, setReceipt] = useState<LiveArmPacket | null>(null), [solveMs, setSolveMs] = useState<number>();
  const [status, setStatus] = useState<Status>("starting"), [error, setError] = useState("");
  const [section, setSection] = useState(false), [held, setHeld] = useState(false), [retry, setRetry] = useState(0);
  const freeze = frozen || held || !enabled;
  const freezeRef = useRef(freeze); freezeRef.current = freeze;
  const worker = useRef<Worker | null>(null), ready = useRef(false), busy = useRef(false);
  const queue = useRef<LiveArmPacket[]>([]), newest = useRef(-Infinity);
  const serial = useRef(0), epoch = useRef(0), delay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const buffered = useRef<Result | null>(null), lastApplied = useRef(-Infinity);
  const props = useRef({ forceN, sourceFrame, arrivalFrame, history }); props.current = { forceN, sourceFrame, arrivalFrame, history };
  const pumpRef = useRef<() => void>(() => {});
  function commit(result: Result) {
    if (result.packet.arrivalFrame < lastApplied.current) return;
    lastApplied.current = result.packet.arrivalFrame;
    setSolution(result.snapshot); setReceipt(result.packet); setSolveMs(result.solveMs); setStatus("ready");
  }
  function ingest() {
    const p = props.current;
    const current = { forceN: p.forceN, sourceFrame: p.sourceFrame, arrivalFrame: p.arrivalFrame } as LiveArmPacket;
    if (!finitePacket(current)) return;
    const packets = (p.history ?? []).filter(packet => finitePacket(packet) && packet.arrivalFrame < current.arrivalFrame);
    packets.push(current);
    packets.sort((a, b) => a.arrivalFrame - b.arrivalFrame);
    for (const packet of packets.slice(-6)) {
      if (packet.arrivalFrame <= newest.current) continue;
      newest.current = packet.arrivalFrame;
      queue.current.push({ ...packet, forceN: [...packet.forceN] });
    }
    if (queue.current.length > 6) queue.current = queue.current.slice(-6);
    pumpRef.current();
  }

  useEffect(() => {
    const id = ++epoch.current;
    setSolution(null); setReceipt(null); setSolveMs(undefined); setStatus("starting"); setError("");
    ready.current = false; busy.current = false; queue.current = []; newest.current = -Infinity;
    lastApplied.current = -Infinity; buffered.current = null;
    let alive = true;
    try {
      const instance = new Worker(new URL("./live-arm-evolution.worker.ts", import.meta.url), { type: "module" });
      worker.current = instance;
      pumpRef.current = () => {
        if (!alive || !ready.current || busy.current || freezeRef.current || !queue.current.length) return;
        const packet = queue.current.shift()!; busy.current = true; setStatus("solving");
        instance.postMessage({ type: "solve", epoch: id, requestId: ++serial.current, packet });
      };
      instance.onmessage = event => {
        const message = event.data; if (!alive || message.epoch !== id) return;
        if (message.type === "ready") {
          ready.current = true; setSolution(message.snapshot); setStatus("waiting"); pumpRef.current();
        } else if (message.type === "result") {
          const result: Result = message;
          if (freezeRef.current) { buffered.current = result; setStatus("ready"); }
          else commit(result);
          delay.current = setTimeout(() => { delay.current = null; busy.current = false; pumpRef.current(); }, 180);
        } else if (message.type === "error") {
          busy.current = false; ready.current = false; setError(message.message || "Structural solve failed"); setStatus("error");
        }
      };
      instance.onerror = () => { if (alive) { ready.current = false; busy.current = false; setError("The structural worker could not start. Retry to rebuild this cell’s model."); setStatus("error"); } };
      instance.postMessage({ type: "reset", epoch: id }); ingest();
    } catch {
      setError("This browser could not start the structural worker."); setStatus("error");
    }
    return () => {
      alive = false; if (delay.current) clearTimeout(delay.current); delay.current = null;
      worker.current?.terminate(); worker.current = null; pumpRef.current = () => {};
    };
    // A producer restart or cell change must rebuild material state, not reuse
    // another cell's stiffness updates. Incoming packets are handled separately.
  }, [cellId, sessionId, retry]);
  const packetKey = JSON.stringify([sourceFrame, arrivalFrame, forceN, history]);
  useEffect(() => { ingest(); }, [packetKey]);
  useEffect(() => {
    if (!freeze && buffered.current) { commit(buffered.current); buffered.current = null; }
    if (!freeze) pumpRef.current();
  }, [freeze]);

  const metrics = solution?.metrics;
  const phase = freeze ? !enabled ? "Feedback disabled · geometry held" : "Frozen solution" :
    status === "solving" ? "Recalculating material" : status === "ready" ? metrics?.accepted ? "Accepted material update" : "Load evaluated · material held" :
    status === "error" ? "Solver unavailable" : status === "starting" ? "Starting structural worker" : "Initial material · waiting for a delivered force";
  const force = receipt?.forceN;
  const regions = useMemo(() => {
    if (!solution) return [];
    return ["shoulder", "elbow", "wrist"].map(name => {
      const members = solution.members.filter(member => member.region === name);
      const area = members.reduce((sum, member) => sum + member.area_mm2, 0);
      const initial = members.reduce((sum, member) => sum + member.initial_area_mm2, 0);
      return { name, change: initial ? 100 * (area / initial - 1) : 0 };
    });
  }, [solution]);
  return <section className={styles.panel} aria-labelledby="live-arm-evolution-title"
    data-live-arm="true" data-cell={cellId} data-session={sessionId ?? "default"}
    data-source-frame={receipt?.sourceFrame ?? ""} data-arrival-frame={receipt?.arrivalFrame ?? ""}
    data-iteration={solution?.iteration ?? 0} data-accepted={Boolean(metrics?.accepted)}
    data-mesh-fingerprint={fingerprint(solution)} data-section-fingerprint={`${fingerprint(solution)}:${section ? "z0" : "full"}`} data-frozen={freeze}>
    <header className={styles.heading}><div><p className={styles.kicker}>LIVE STRUCTURAL UPDATE · SYNTHETIC</p>
      <h3 id="live-arm-evolution-title">Whole-arm evolution</h3>
      <p>Cell {String(cellId).padStart(2, "0")} cutting forces · fixed pose</p></div>
      <span className={styles.phase} role="status" aria-live="polite">{phase}</span></header>
    <div className={styles.instrument}>
      <div className={styles.toolbar}><div role="group" aria-label="Arm surface view">
        <button type="button" aria-pressed={!section} onClick={() => setSection(false)}>Exterior</button>
        <button type="button" aria-pressed={section} onClick={() => setSection(true)}>Open section</button>
      </div><button type="button" aria-pressed={held} disabled={frozen || !enabled} onClick={() => setHeld(value => !value)}>{held ? "Resume updates" : "Freeze geometry"}</button></div>
      <div role="img" aria-label={`Cell ${cellId} solved whole-arm ${section ? "open midplane section" : "material network"}, locked pose and camera. ${receipt ? `Force [${receipt.forceN.map(v => fmt(v, 1)).join(", ")}] newtons; issued frame ${receipt.sourceFrame}, delivered frame ${receipt.arrivalFrame}; solve iteration ${solution?.iteration}.` : "Waiting for a delivered force."}`}>
        <ArmViewport solution={solution} packet={receipt} section={section} frozen={freeze} />
      </div>
      <div className={styles.legend}><span><i className={styles.jointSwatch} />Joint-region material</span><span><i className={styles.linkSwatch} />Link supports</span>
        <span><i className={styles.forceSwatch} />Force direction · arrow not to scale</span></div>
    </div>
    <div className={styles.receipt}><span>Issued {receipt?.sourceFrame ?? "—"} → delivered {receipt?.arrivalFrame ?? "—"}</span>
      <span>Force [{force ? force.map(value => fmt(value, 1)).join(", ") : "—"}] N</span><span>Iteration {solution?.iteration ?? 0} · {fmt(solveMs, 0)} ms solve</span></div>
    <dl className={styles.metrics}>
      <div><dt>Material budget</dt><dd>{fmt(metrics?.mass_kg)} kg</dd></div>
      <div><dt>Tip deflection</dt><dd>{receipt ? fmt((metrics?.tip_deflection_mm ?? 0) * 1000, 1) : "—"} µm</dd></div>
      <div><dt>Weighted compliance</dt><dd>{receipt ? fmt(metrics?.weighted_compliance_n_mm, 1) : "—"} N·mm</dd></div>
      <div><dt>Relative solve residual</dt><dd>{receipt && metrics ? metrics.max_relative_residual.toExponential(1) : "—"}</dd></div>
    </dl>
    <div className={styles.regions}>{regions.map(region => <span key={region.name}>{region.name}<strong>{region.change >= 0 ? "+" : ""}{fmt(region.change, 1)}%</strong><small>mean member area from initialization</small></span>)}</div>
    {error && <p className={styles.error} role="alert">{error} <button type="button" disabled={freeze} onClick={() => setRetry(value => value + 1)}>Retry solver</button></p>}
    <details className={styles.method}><summary>Structural model and units</summary>
      <p>Sampled force receipts drive a three-dimensional structural lattice. Member cross-sectional areas are recalculated. Their displayed radii are √(area/π). Open section cuts the same mesh at z = 0 mm to reveal the internal supports.</p>
      <p>Joint centers, node positions, flange and camera remain fixed. No displacement is applied to the picture. Joint-region supports are structural material, not a fabricated bearing, shaft or actuator package. The arrow shows force direction; numeric force is authoritative.</p>
      <p>The worker processes up to six pending force samples in arrival order. Source and delivery frames remain visible. Cell or producer-session changes reset the solve. Freeze holds the displayed force, geometry and metrics.</p>
      <p>Short transitions interpolate display geometry only; reported metrics always belong to a completed solve. This reduced lattice study is synthetic, non-actuating, and not a continuum finite-element or manufacturing qualification.</p>
    </details>
  </section>;
}

export default LiveArmEvolution;
