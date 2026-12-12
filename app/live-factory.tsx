"use client";

import { useEffect, useState } from "react";
import { LiveArmEvolution } from "./live-arm-evolution";
import { LiveMorphology, type LiveMorphologySnapshot } from "./live-morphology";
import styles from "./live-factory.module.css";

const endpoint = "/api/factory/state/";
type Cell = {
  id: number; kind: string; phase: string; forecast: number | null; localForecast: number | null;
  feed: number; plan: number; measurement: number | null; lastArrival: number | null; lastSourceFrame: number | null;
  peerWeight: number; sent: number; received: number; peerUpdates: number; localUpdates: number;
  contributionCount: number; rmse: number | null; localRmse: number | null;
  forceN?: number[] | null; loadN?: number | null;
  lastIssuedForecast?: number | null; lastIssuedLocalForecast?: number | null;
  morphology?: (LiveMorphologySnapshot & { mentorSamples?: number; mentorWeight?: number }) | null;
};
type Edge = { from: number; to: number; weight: number; sourceFrame: number; arrivalFrame: number };
type FleetModel = LiveMorphologySnapshot & { sourceCounts: number[]; lastSourceCell: number | null };
type Snapshot = {
  frame: number; cycle: number; cycleFrame: number; fps: number; seed: number; mode: string; disturbance: string;
  cells: Cell[]; edges: Edge[]; delivered: number; dropped: number; inFlight: number; fleetMorphology?: FleetModel;
};
type ArmLoad = { sourceFrame: number; arrivalFrame: number; forceN: number[] };
type Packet = { schema: string; evidenceClass: string; physicalAuthority: string; sessionStartedAt: string | number; sampledAt: string | number; snapshot: Snapshot; armLoads?: ArmLoad[][] };

function readPacket(packet: Packet) {
  const data = packet?.snapshot;
  if (packet?.schema !== "sage-live-factory/v1" || packet.evidenceClass !== "SIMULATED" || packet.physicalAuthority !== "NONE" ||
      !data || !Number.isInteger(data.frame) || !(data.fps > 0) || !Array.isArray(data.cells) || data.cells.length !== 6 ||
      !Array.isArray(data.edges) || ![data.cycle, data.cycleFrame, data.seed, data.delivered, data.dropped, data.inFlight].every(Number.isInteger)) throw Error("Invalid live factory record");
  const ids = new Set(data.cells.map(cell => cell.id));
  const fleet = data.fleetMorphology;
  if (fleet && (!Number.isSafeInteger(fleet.samples) || !Array.isArray(fleet.sourceCounts) ||
      fleet.sourceCounts.length !== 6 || !fleet.sourceCounts.every(n => Number.isSafeInteger(n) && n >= 0))) throw Error("Invalid shared model");
  if (ids.size !== 6 || !data.cells.every(cell => cell.id >= 1 && cell.id <= 6 && typeof cell.kind === "string" && typeof cell.phase === "string" &&
      [cell.feed, cell.plan, cell.peerWeight, cell.sent, cell.received, cell.localUpdates, cell.peerUpdates, cell.contributionCount].every(Number.isFinite) &&
      [cell.forecast, cell.localForecast, cell.measurement, cell.lastArrival, cell.lastSourceFrame, cell.rmse, cell.localRmse].every(value => value === null || Number.isFinite(value)) &&
      [cell.loadN, cell.lastIssuedForecast, cell.lastIssuedLocalForecast].every(value => value == null || Number.isFinite(value)) &&
      (cell.forceN == null || (Array.isArray(cell.forceN) && cell.forceN.length === 3 && cell.forceN.every(Number.isFinite)))) ||
      !data.edges.every(edge => ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to && Number.isFinite(edge.weight) && edge.weight > 0 &&
      Number.isInteger(edge.arrivalFrame) && Number.isInteger(edge.sourceFrame) && edge.arrivalFrame <= data.frame)) throw Error("Invalid live cell stream");
  const armLoads = packet.armLoads;
  if (armLoads && (!Array.isArray(armLoads) || armLoads.length !== 6 || !armLoads.every(history =>
    Array.isArray(history) && history.length <= 14 && history.every((load, i) =>
      Number.isSafeInteger(load.sourceFrame) && Number.isSafeInteger(load.arrivalFrame) &&
      load.sourceFrame >= 0 && load.sourceFrame < load.arrivalFrame && load.arrivalFrame <= data.frame &&
      (i === 0 || load.arrivalFrame > history[i - 1].arrivalFrame) && Array.isArray(load.forceN) &&
      load.forceN.length === 3 && load.forceN.every(Number.isFinite))))) throw Error("Invalid arm force history");
  const session = typeof packet.sessionStartedAt === "number" ? packet.sessionStartedAt : Date.parse(packet.sessionStartedAt);
  if (!Number.isFinite(session)) throw Error("Invalid factory session");
  return { snapshot: data, session, armLoads };
}

const pad = (id: number) => String(id).padStart(2, "0");
const fixed = (value: number | null, digits = 3) => value === null ? "—" : value.toFixed(digits);
const count = (value: number) => value.toLocaleString("en-US");

function Routes({ data, selected }: { data: Snapshot; selected: number }) {
  const y = (id: number) => 15 + 29 * (id - 1);
  const sources = new Set(data.edges.filter(edge => edge.to === selected).map(edge => edge.from));
  return <figure className={styles.network}>
    <div className={styles.networkLabels}><span>Donor</span><span>Receiving cell</span></div>
    <svg viewBox="0 0 300 176" width="100%" height="176" role="img" aria-label={data.edges.length + " positive peer contributions at frame " + data.frame + ". Highlighted paths enter cell " + pad(selected) + "."}>
      {data.cells.map(cell => <line key={cell.id} x1="34" x2="265" y1={y(cell.id)} y2={y(cell.id)} className={styles.routeGrid}/>)}
      {[...data.edges].sort((a,b) => Number(a.to === selected) - Number(b.to === selected)).map(edge => <path key={edge.from + "/" + edge.to}
        d={`M34 ${y(edge.from)} C131 ${y(edge.from)}, 168 ${y(edge.to)}, 265 ${y(edge.to)}`}
        fill="none" stroke={edge.to === selected ? "var(--focus)" : "#88a99b"}
        strokeOpacity={edge.to === selected ? .98 : .55} strokeWidth={1 + 4 * Math.min(edge.weight, 1)} vectorEffect="non-scaling-stroke" />)}
      {data.cells.map(cell => <g key={cell.id}>
        <circle cx="34" cy={y(cell.id)} r={sources.has(cell.id) ? 4.2 : 2.7} fill={sources.has(cell.id) ? "var(--focus)" : "var(--muted)"}/>
        <circle cx="265" cy={y(cell.id)} r={selected === cell.id ? 4.2 : 2.7} fill={selected === cell.id ? "var(--focus)" : "var(--muted)"}/>
        <text x="2" y={y(cell.id) + 4} className={styles.nodeLabel}>{pad(cell.id)}</text>
        <text x="298" textAnchor="end" y={y(cell.id) + 4} className={styles.nodeLabel} data-active={selected === cell.id}>{pad(cell.id)}</text>
      </g>)}
    </svg>
    <figcaption>{data.edges.length ? "Line width follows the peer’s forecast weight." : "No peer readings carry positive weight at this frame."}</figcaption>
  </figure>;
}

function SharedModel({ model }: { model: FleetModel }) {
  return <section className={styles.shared} aria-label="Shared learning across six cells">
    <div className={styles.tableTitle}><h3>Shared factory model</h3><span>CPU simulation · {count(model.samples)} delivered samples</span></div>
    <dl className={styles.sources}>{model.sourceCounts.map((samples, i) => <div key={i}>
      <dt>Cell {pad(i + 1)}</dt><dd>{count(samples)}</dd>
    </div>)}</dl>
    <p>Contributions by source cell.{model.learning && <> <b>{model.learning.patterns.length}</b> learned patterns · reconstruction error <b>{fixed(model.learning.reconstructionError, 4)}</b> normalized RMS.</>}
      {model.lastSourceCell !== null && <> Last input from cell {pad(model.lastSourceCell)}.</>}</p>
  </section>;
}

function Inspector({ data, selected }: { data: Snapshot; selected: Cell }) {
  const received = selected.lastArrival !== null && selected.lastSourceFrame !== null;
  const incoming = data.edges.filter(edge => edge.to === selected.id);
  return <section className={styles.inspector} aria-label={"Learning in cell " + pad(selected.id)}>
    <div className={styles.inspectorHeading}><h3>Cell {pad(selected.id)} <span>/ {selected.kind}</span></h3><small>{selected.phase} · {data.disturbance} drift</small></div>
    <dl className={styles.detailGrid}>
      <div><dt>Peer weight</dt><dd>{(100 * selected.peerWeight).toFixed(1)}%</dd><small>{incoming.length ? incoming.map(edge => "C" + pad(edge.from) + " " + (100 * edge.weight).toFixed(1) + "%").join(" · ") : "Local estimate only"}</small></div>
      <div><dt>Last packet delay</dt><dd>{received ? selected.lastArrival! - selected.lastSourceFrame! : "—"} <em>frames</em></dd><small>{received ? "Issued F" + selected.lastSourceFrame + " → received F" + selected.lastArrival : "Awaiting first delivery"}</small></div>
      <div><dt>Feed plan</dt><dd>{fixed(selected.feed, 2)} → {fixed(selected.plan, 2)}<em>×</em></dd><small>Current → next frame · relative to nominal</small></div>
      {selected.loadN !== undefined && <div><dt>Last cutting load</dt><dd>{fixed(selected.loadN, 1)} <em>N</em></dd><small>{selected.forceN ? "X / Y / Z · " + selected.forceN.map(n => n.toFixed(1)).join(" / ") + " N" : "Awaiting first delivery"}</small></div>}
    </dl>
    <div className={styles.learning}>
      <p><strong>Forecast error to date</strong><span>Local {fixed(selected.localRmse, 4)} · with peers {fixed(selected.rmse, 4)} g RMS</span></p>
      <p><strong>Admitted updates</strong><span>{count(selected.localUpdates)} local · {count(selected.peerUpdates)} from peers</span></p>
      {selected.morphology?.mentorWeight != null && selected.morphology.mentorSamples != null &&
        <p><strong>Geometry feedback</strong><span>{(100 * selected.morphology.mentorWeight).toFixed(0)}% from the peer-only model · {count(selected.morphology.mentorSamples)} delivered samples</span></p>}
      {selected.lastIssuedForecast != null && <p><strong>Last matched forecast</strong><span>F{selected.lastSourceFrame} · local {fixed(selected.lastIssuedLocalForecast ?? null)} · with peers {fixed(selected.lastIssuedForecast)} · delivered {fixed(selected.measurement)} g RMS</span></p>}
    </div>
  </section>;
}

export function LiveFactory({ armFirst = false }: { armFirst?: boolean }) {
  const [packet, setPacket] = useState<ReturnType<typeof readPacket> | null>(null);
  const [status, setStatus] = useState<"connecting" | "ready" | "error">("connecting");
  const [retry, setRetry] = useState(0);
  const [frozen, setFrozen] = useState(false);
  const [cellId, setCellId] = useState(2);

  useEffect(() => {
    if (frozen) return;
    let disposed = false, timer = 0;
    let pending: AbortController | null = null;
    function stop() {
      window.clearTimeout(timer);
      const old = pending;
      pending = null;
      old?.abort();
    }
    async function poll() {
      if (document.hidden || pending || disposed) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      let next = 2000;
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw Error("Factory unavailable");
        const snapshot = readPacket(await response.json());
        if (!disposed && pending === controller && !document.hidden) {
          setPacket(previous => previous && (previous.session > snapshot.session ||
            (previous.session === snapshot.session && previous.snapshot.frame > snapshot.snapshot.frame)) ? previous : snapshot);
          setStatus("ready");
        }
      } catch {
        next = 4000;
        if (!disposed && pending === controller && !document.hidden) { setPacket(null); setStatus("error"); }
      } finally {
        window.clearTimeout(timeout);
        if (pending === controller) {
          pending = null;
          if (!disposed && !document.hidden) timer = window.setTimeout(poll, next);
        }
      }
    }
    function visibility() { if (document.hidden) stop(); else void poll(); }
    void poll();
    document.addEventListener("visibilitychange", visibility);
    return () => { disposed = true; stop(); document.removeEventListener("visibilitychange", visibility); };
  }, [retry, frozen]);

  const data = packet?.snapshot;
  const selected = data?.cells.find(cell => cell.id === cellId);
  const live = !frozen && status === "ready";
  const armStudy = <div key="arm" id="live-arm" className={styles.armStudy}>
    {data && selected && packet && <>
      {armFirst && <label className={styles.armCell}>
        Force source
        <select value={cellId} onChange={event => setCellId(Number(event.target.value))}>
          {data.cells.map(cell => <option key={cell.id} value={cell.id}>Cell {pad(cell.id)} · {cell.kind}</option>)}
        </select>
      </label>}
      <LiveArmEvolution key={String(packet.session) + "/" + selected.id} cellId={selected.id} forceN={selected.forceN ?? undefined}
        sourceFrame={selected.lastSourceFrame ?? undefined} arrivalFrame={selected.lastArrival ?? undefined}
        history={packet.armLoads?.[selected.id - 1]} sessionId={packet.session} frozen={frozen} />
    </>}
  </div>;
  return <section id="live-factory" className={styles.factory} data-arm-first={armFirst} aria-labelledby="live-factory-title">
    {armFirst && <h2 id="live-factory-title" className={styles.srOnly}>Live factory arm study</h2>}
    {(!armFirst || frozen) && <header className={styles.header}>
      {!armFirst && <div><p className={styles.kicker}>SIMULATED · SHARED SESSION</p><h2 id="live-factory-title">Live factory</h2>
        <p>Six cells forecast vibration and plan feed together. Their delivered cutting forces also drive a fixed-pose arm solve.</p>
        <a className={styles.armShortcut} href="/?film=factory#live-arm">Inspect the evolving arm <span aria-hidden="true">→</span></a></div>}
      <div className={styles.transport}>
        <span role="status" className={styles.status} data-live={live}>{status === "error" ? "Connection lost" : frozen ? "View frozen" : live ? "Live" : "Connecting"}</span>
        {data && status !== "error" && <button type="button" onClick={() => setFrozen(value => !value)}>{frozen ? "Resume live" : "Freeze view"}</button>}
      </div>
    </header>}
    {status === "error" && <div className={styles.message} role="alert"><span>Live factory unavailable.</span><button type="button" onClick={() => { setStatus("connecting"); setRetry(n => n + 1); }}>Retry</button></div>}
    {!data && status !== "error" && <div className={styles.message}>Connecting to the factory state service…</div>}
    <div className={styles.liveStudies}>
      {armFirst && armStudy}
      {data && selected && <div key="signals" className={styles.lineStudy}>
      <div className={styles.clock}><span>Cycle <b>{count(data.cycle)}</b> · frame <b>{count(data.frame)}</b></span><span>{data.fps} fps · seed {data.seed}</span></div>
      <div className={styles.line}>
        <div className={styles.wiring}><h3>Peer routes</h3><Routes data={data} selected={selected.id}/></div>
        <div className={styles.cells}><div className={styles.tableTitle}><h3>Cell forecasts</h3><span>Vibration · g RMS</span></div>
          <table><thead><tr><th scope="col">Cell</th><th scope="col">Local</th><th scope="col">With peers</th><th scope="col">Last reading</th><th scope="col">Next feed ×</th></tr></thead>
            <tbody>{data.cells.map(cell => <tr key={cell.id} data-selected={cell.id === cellId}>
              <th scope="row"><button type="button" onClick={() => setCellId(cell.id)} aria-label={"Inspect cell " + pad(cell.id) + " " + cell.kind + ", " + cell.phase} aria-pressed={cell.id === cellId}>
                <span>{pad(cell.id)} <small>{cell.kind}</small></span><em>{cell.phase}</em></button></th>
              <td>{fixed(cell.localForecast)}</td><td>{fixed(cell.forecast)}</td><td>{fixed(cell.measurement)}</td><td>{fixed(cell.plan, 2)}</td>
            </tr>)}</tbody></table>
        </div>
      </div>
      <div className={styles.bus}><strong>Packet transport</strong><span><b>{count(data.delivered)}</b> delivered</span><span><b>{count(data.inFlight)}</b> in flight</span><span><b>{count(data.dropped)}</b> dropped</span></div>
      {data.fleetMorphology && <SharedModel model={data.fleetMorphology}/>}
      <Inspector data={data} selected={selected}/>
      <LiveMorphology morphology={selected.morphology} cellId={selected.id} />
      </div>}
      {!armFirst && armStudy}
    </div>
    <a className={styles.raw} href={endpoint}>Open current state JSON ↗</a>
  </section>;
}
