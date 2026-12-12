"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { armDot, drawLiveArmFallback, liveArmView, mountLiveArmRenderer,
  type ArmVec, type ArmView } from "./live-arm-mesh";
import { buildLiveArmHousingMeshes, housingBufferHash, type HousingRenderMesh, type LiveHousingSolution } from "./live-arm-housing-mesh";
import styles from "./live-arm-evolution.module.css";

export type LiveArmPacket = { forceN: number[]; sourceFrame: number; arrivalFrame: number };
export type LiveArmEvolutionProps = {
  cellId: number; forceN?: number[]; sourceFrame?: number; arrivalFrame?: number;
  enabled?: boolean; frozen?: boolean; sessionId?: string | number; history?: LiveArmPacket[];
};
type Result = { snapshot: LiveHousingSolution; packet: LiveArmPacket; solveMs: number };
type Status = "starting" | "waiting" | "solving" | "ready" | "error";
const DATUMS = ["shoulder", "elbow", "wrist", "flange"];
const finitePacket = (p: LiveArmPacket) => Number.isSafeInteger(p.sourceFrame) && Number.isSafeInteger(p.arrivalFrame) &&
  p.sourceFrame >= 0 && p.sourceFrame < p.arrivalFrame &&
  Array.isArray(p.forceN) && p.forceN.length === 3 && p.forceN.every(Number.isFinite);
const fmt = (value: number | undefined, digits = 2) => Number.isFinite(value) ? value!.toFixed(digits) : "—";

function ArmViewport({ solution, mesh, packet, section, frozen }: {
  solution: LiveHousingSolution | null; mesh: HousingRenderMesh | null; packet: LiveArmPacket | null; section: boolean; frozen: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), fallback = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<ArmView | null>(null);
  const [engine, setEngine] = useState("WebGL"), [intermediate, setIntermediate] = useState(false);
  const options = useRef({ section, frozen }); options.current = { section, frozen };
  const control = useRef<{ mesh: (value: HousingRenderMesh | null) => void; paint: () => void } | null>(null);

  useEffect(() => {
    const element = canvas.current!, software = fallback.current!;
    let renderer = mountLiveArmRenderer(element), current: HousingRenderMesh | null = null;
    let previous: Float32Array | undefined, animation = 0, started = 0, duration = 0, alive = true;
    let fraction = 1;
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
      if (reduced.matches || frozenNow) duration = 0;
      const t = duration ? Math.min(1, (now - started) / duration) : 1;
      fraction = t;
      const ease = t * t * (3 - 2 * t);
      // Cutaway buffers already contain the exact wall cuts and full internal
      // seats; do not apply the archived lattice shader's global clipping.
      if (renderer) renderer.draw(nextView, false, ease);
      else drawLiveArmFallback(software, current, nextView, false, width, height);
      element.style.visibility = renderer ? "visible" : "hidden";
      software.style.visibility = renderer ? "hidden" : "visible";
      if (t < 1 && renderer && !frozenNow) animation = requestAnimationFrame(draw);
      else if (t === 1) setIntermediate(false);
    }
    const queue = () => { if (!animation) animation = requestAnimationFrame(draw); };
    function setMesh(value: HousingRenderMesh | null) {
      if (!value) {
        current = null; previous = undefined; duration = 0;
        element.width = element.width; software.width = software.width;
        setIntermediate(false); queue(); return;
      }
      const now = performance.now();
      const ease = fraction * fraction * (3 - 2 * fraction);
      if (current && current.view === value.view && current.positions.length === value.positions.length) {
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
    <span className={styles.renderNote}>{intermediate ? "Display interpolation · solved metrics" : engine === "Canvas fallback" ? "Software surface · same solved housing" : section ? "Housing cutaway · seats and webs retained" : "Closed solved housings · fixed interfaces"}</span>
  </div>;
}

export function LiveArmEvolution({ cellId, forceN, sourceFrame, arrivalFrame, enabled = true,
  frozen = false, sessionId, history }: LiveArmEvolutionProps) {
  const [solution, setSolution] = useState<LiveHousingSolution | null>(null);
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
    setHeld(false); setSolution(null); setReceipt(null); setSolveMs(undefined); setStatus("starting"); setError("");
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
  const meshes = useMemo(() => solution ? buildLiveArmHousingMeshes(solution) : null, [solution]);
  const hashes = useMemo(() => {
    if (!meshes) return null;
    const regions = Object.fromEntries(["shoulder", "elbow", "wrist"].map(region => [region, {
      shell: housingBufferHash(meshes.exterior, { region, kinds: ["shell"] }),
      interior: housingBufferHash(meshes.section, { region, kinds: ["cavity", "rib", "seat"] }),
      fixed: housingBufferHash(meshes.exterior, { region, kinds: ["fixed"] }),
    }]));
    return { exterior: housingBufferHash(meshes.exterior), section: housingBufferHash(meshes.section), regions };
  }, [meshes]);
  const regions = useMemo(() => {
    if (!solution) return [];
    return solution.housings.map(housing => ({ name: housing.id,
      envelope: housing.outer_radii_mm.map(radius => radius * 2), span: housing.bearing_span_mm }));
  }, [solution]);
  return <section className={styles.panel} aria-labelledby="live-arm-evolution-title"
    data-live-arm="true" data-cell={cellId} data-session={sessionId ?? "default"}
    data-source-frame={receipt?.sourceFrame ?? ""} data-arrival-frame={receipt?.arrivalFrame ?? ""}
    data-iteration={solution?.iteration ?? 0} data-accepted={Boolean(metrics?.accepted)}
    data-mesh-fingerprint={hashes?.exterior ?? "pending"} data-section-fingerprint={hashes?.section ?? "pending"}
    data-shoulder-shell={hashes?.regions.shoulder.shell} data-shoulder-interior={hashes?.regions.shoulder.interior}
    data-elbow-shell={hashes?.regions.elbow.shell} data-elbow-interior={hashes?.regions.elbow.interior}
    data-wrist-shell={hashes?.regions.wrist.shell} data-wrist-interior={hashes?.regions.wrist.interior} data-frozen={freeze}>
    <header className={styles.heading}><div><p className={styles.kicker}>LIVE STRUCTURAL UPDATE · SYNTHETIC</p>
      <h3 id="live-arm-evolution-title">Whole-arm evolution</h3>
      <p>Cell {String(cellId).padStart(2, "0")} cutting forces · fixed pose</p></div>
      <span className={styles.phase} role="status" aria-live="polite">{phase}</span></header>
    <div className={styles.instrument}>
      <div className={styles.toolbar}><div role="group" aria-label="Arm surface view">
        <button type="button" aria-pressed={!section} onClick={() => setSection(false)}>Exterior</button>
        <button type="button" aria-pressed={section} onClick={() => setSection(true)}>Open section</button>
      </div><button type="button" aria-pressed={held} disabled={frozen || !enabled} onClick={() => setHeld(value => !value)}>{held ? "Resume updates" : "Freeze geometry"}</button></div>
      <div role="img" aria-label={`Cell ${cellId} solved industrial arm ${section ? "housing cutaway with internal webs and bearing seats" : "closed housing exterior"}, locked pose and camera. ${receipt ? `Force [${receipt.forceN.map(v => fmt(v, 1)).join(", ")}] newtons; issued frame ${receipt.sourceFrame}, delivered frame ${receipt.arrivalFrame}; solve iteration ${solution?.iteration}.` : "Waiting for a delivered force."}`}>
        <ArmViewport solution={solution} mesh={meshes ? section ? meshes.section : meshes.exterior : null} packet={receipt} section={section} frozen={freeze} />
      </div>
      <div className={styles.legend}><span><i className={styles.jointSwatch} />Solved cast housings</span><span><i className={styles.linkSwatch} />Fixed shafts and collars</span>
        <span><i className={styles.forceSwatch} />Force direction · arrow not to scale</span></div>
    </div>
    <div className={styles.receipt}><span>Issued {receipt?.sourceFrame ?? "—"} → delivered {receipt?.arrivalFrame ?? "—"}</span>
      <span>Force [{force ? force.map(value => fmt(value, 1)).join(", ") : "—"}] N</span><span>Iteration {solution?.iteration ?? 0} · {fmt(solveMs, 0)} ms solve</span></div>
    <dl className={styles.metrics}>
      <div><dt>Material budget</dt><dd>{fmt(metrics?.mass_kg)} kg</dd></div>
      <div><dt>Tip deflection</dt><dd>{receipt ? fmt((metrics?.tip_deflection_mm ?? 0) * 1000, 1) : "—"} µm</dd></div>
      <div><dt>Compliance</dt><dd>{receipt ? fmt(metrics?.compliance_n_mm, 2) : "—"} N·mm</dd></div>
      <div><dt>Sizing update</dt><dd>{solution?.iteration ?? 0}</dd></div>
    </dl>
    <div className={styles.regions}>{regions.map(region => <span key={region.name} data-housing-region={region.name}
      data-shell-fingerprint={hashes?.regions[region.name].shell} data-interior-fingerprint={hashes?.regions[region.name].interior}
      data-fixed-fingerprint={hashes?.regions[region.name].fixed}>{region.name}<strong>{region.envelope.map(value => fmt(value, 0)).join(" × ")} mm</strong><small>{fmt(region.span, 1)} mm bearing-seat span</small></span>)}</div>
    {error && <p className={styles.error} role="alert">{error} <button type="button" disabled={freeze} onClick={() => setRetry(value => value + 1)}>Retry solver</button></p>}
    <details className={styles.method}><summary>Structural model and units</summary>
      <p>Delivered force receipts drive the continuous housing model. Joint ellipse radii, wall thickness, clocking, radial webs and bearing-seat span come directly from each accepted solve. Fixed tapered hollow links connect the same shoulder, elbow, wrist and flange datums.</p>
      <p>Cutaway removes the front housing half and the near link wall, retaining the same solved seats and webs. Amber faces mark exposed wall cuts. Shaft bores, gray shafts, collars, pedestal and tool flange are fixed interfaces. Removable non-load-bearing dust covers and their fasteners are visualization hardware, excluded from the structural material model.</p>
      <p>The worker processes up to six pending force samples in arrival order. Source and delivery frames remain visible. Cell or producer-session changes reset the solve. Freeze holds the latest completed solve in both views until reset or resume.</p>
      <p>Short transitions interpolate display geometry only; reported metrics belong to a completed solve. This analytic continuous-section study is synthetic and non-actuating; it is not a manufacturing qualification. The arrow shows direction; numeric force is authoritative.</p>
    </details>
  </section>;
}

export default LiveArmEvolution;
