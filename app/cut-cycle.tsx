"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { ArmDesignMesh } from "./arm-load-transfer";
import { FactoryReplayContext } from "./factory-replay";
import styles from "./cut-cycle.module.css";

const traceUrl = "/data/sage-public-cut-cycle-learning-v1.json";
const armUrl = "/data/sage-public-arm-load-transfer-v1.json";
const operations = [["edge-entry", "Edge entry"], ["slot-clearing", "Slot clearing"], ["wall-finishing", "Wall finishing"]] as const;
const scores = [["adaptive", "Packet blend"], ["loadModel", "Frozen load fit"], ["phase", "Frozen phase fit"], ["feedbackEma", "Online bias fit"], ["equalBlend", "Equal blend"], ["persistence", "Last reading"]] as const;
const designs = [["slot-only", "Slot design"], ["all-operations", "Three-cut design"]] as const;
const designModes = [["follow", "Follow cut"], ...designs] as const;
const mint = "#94e6ce";
const white = "#e7e7da";
const amber = "#e6bc80";
const meshColor = [0.54, 0.80, 0.83];

type Vector = [number, number, number];
type Operation = (typeof operations)[number][0];
type Forecast = (typeof scores)[number][0];
type Delivery = { sourceTick: number; arrivalTick: number; value: number | null; valid: boolean; status: string };
type Row = {
  tick: number;
  operation: Operation;
  sample: number;
  forceN: Vector;
  caseIds: string[];
  forecasts: Record<Forecast, number | null>;
  loadWeight: number;
  matchesBeforeIssue: number;
  deliveries: Delivery[];
};
type Grade = { targets: number; matched: number; rmse: Record<Forecast, number | null> };
type CycleRecord = {
  representative: { rows: Row[]; shiftTick: number; score: Grade };
  reviewThreshold: { value: number; unit: string };
  aggregate: Grade;
  byRegime: { afterShift: Grade };
};
type ArmRecord = {
  hardpoints_mm: Record<string, Vector>;
  designs: {
    id: string;
    results: { operation: Operation; flange_displacement_mm: Vector[]; compliance_n_mm: number[] }[];
  }[];
};

function Signal({ rows, cursor, threshold, shiftTick }: { rows: Row[]; cursor: number; threshold: number; shiftTick: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    function draw() {
      if (!canvas || !ctx) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const left = 40, right = width - 12, top = 14, bottom = height - 23;
      const issued = rows.slice(0, cursor + 1);
      const received = new Map<number, number>();
      for (const row of issued) {
        for (const packet of row.deliveries) {
          if (packet.valid && packet.value !== null && packet.status !== "duplicate") received.set(packet.sourceTick, packet.value);
        }
      }
      const upper = Math.max(threshold * 1.65, ...received.values(), ...issued.map((row) => row.forecasts.adaptive ?? 0));
      const x = (tick: number) => left + tick * (right - left) / (rows.length - 1);
      const y = (value: number) => bottom - value * (bottom - top) / upper;
      ctx.font = "10px ui-monospace, monospace";
      ctx.textAlign = "right";
      ctx.strokeStyle = "#314044";
      ctx.fillStyle = "#a8b7b7";
      ctx.lineWidth = 1;
      for (const value of [0, upper / 2, upper]) {
        ctx.fillText(value.toFixed(2), left - 7, y(value) + 3);
        ctx.beginPath(); ctx.moveTo(left, y(value)); ctx.lineTo(right, y(value)); ctx.stroke();
      }
      for (const row of rows) {
        if (row.sample !== 0 || row.tick === 0) continue;
        ctx.beginPath(); ctx.moveTo(x(row.tick), top); ctx.lineTo(x(row.tick), bottom); ctx.stroke();
      }
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = amber;
      ctx.beginPath(); ctx.moveTo(left, y(threshold)); ctx.lineTo(right, y(threshold)); ctx.stroke();
      if (cursor >= shiftTick) {
        ctx.strokeStyle = "#6d7d7c";
        ctx.beginPath(); ctx.moveTo(x(shiftTick), top); ctx.lineTo(x(shiftTick), bottom); ctx.stroke();
        ctx.fillStyle = "#a8b7b7";
        ctx.textAlign = "left";
        ctx.fillText("SHIFT", x(shiftTick) + 4, top + 10);
      }
      ctx.setLineDash([]);

      ctx.strokeStyle = mint;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      let started = false;
      for (const row of issued) {
        const value = row.forecasts.adaptive;
        if (value === null) continue;
        if (started) ctx.lineTo(x(row.tick), y(value));
        else ctx.moveTo(x(row.tick), y(value));
        started = true;
      }
      ctx.stroke();
      ctx.fillStyle = white;
      for (const [tick, value] of received) {
        ctx.beginPath(); ctx.arc(x(tick), y(value), 1.6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#a8b7b7";
      ctx.beginPath(); ctx.moveTo(x(cursor), top); ctx.lineTo(x(cursor), bottom); ctx.stroke();
      ctx.fillStyle = "#a8b7b7";
      ctx.textAlign = "left";
      ctx.fillText("START", left, height - 5);
      ctx.textAlign = "right";
      ctx.fillText("END", right, height - 5);
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [cursor, rows, shiftTick, threshold]);

  return <canvas ref={ref} className={styles.signal} role="img" aria-label="Issued vibration forecasts and readings, revealed when delivered and plotted at their source tick." />;
}

function Bench({ record, arm }: { record: CycleRecord; arm: ArmRecord | null }) {
  const { rows, shiftTick } = record.representative;
  const { value: threshold, unit } = record.reviewThreshold;
  const [manualCursor, setCursor] = useState(() => Math.min(rows.length - 1, shiftTick + 12));
  const [playing, setPlaying] = useState(false);
  const [followFilm, setFollowFilm] = useState(true);
  const [designMode, setDesignMode] = useState<(typeof designModes)[number][0]>("follow");
  const filmFrame = useContext(FactoryReplayContext)?.frame ?? null;
  const following = followFilm && filmFrame !== null;
  const cursor = following ? Math.min(filmFrame, rows.length - 1) : manualCursor;
  const row = rows[cursor];
  const armOptions = arm?.designs.map((candidate) => {
    const result = candidate.results.find(({ operation }) => operation === row.operation);
    const work = result?.compliance_n_mm.reduce((sum, value) => sum + value, 0) ?? Infinity;
    return { candidate, result, work };
  });
  const selected = designMode === "follow" ? armOptions?.sort((a, b) => a.work - b.work)[0] :
    armOptions?.find(({ candidate }) => candidate.id === designMode);
  const design = selected?.candidate;
  const displacement = selected?.result?.flange_displacement_mm[row.sample];
  const verdict = (value: number | null) => value === null ? "Waiting" : value >= threshold ? "Review" : "Below trigger";
  const formatForecast = (value: number | null) => value === null ? "waiting" : `${value.toFixed(2)} · ${verdict(value).toLowerCase()}`;
  const flagsDiffer = verdict(row.forecasts.adaptive) !== verdict(row.forecasts.loadModel);
  const lastDelivery = row.deliveries.findLast(({ status }) => status === "matched") ?? row.deliveries.at(-1);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setCursor((tick) => (tick + 1) % rows.length), 105);
    return () => window.clearInterval(timer);
  }, [playing, rows.length]);

  function jump(index: number) {
    setPlaying(false);
    setFollowFilm(false);
    setCursor(index);
  }

  return (
    <div className={styles.bench} data-cut={row.operation} data-sample={row.sample} data-mesh={design?.id}>
      <div className={styles.operations} role="group" aria-label="Machining operations">
        {operations.map(([id, name]) => <button type="button" key={id} aria-pressed={id === row.operation} onClick={() => jump(rows.findIndex((entry) => entry.caseIds.includes(`${id}-peak-resultant`)))}>{name}</button>)}
      </div>
      <div className={styles.scrub}>
        <button type="button" onClick={() => { setFollowFilm(false); setCursor(cursor); setPlaying(!playing); }}>{playing ? "Pause cycle" : "Play cycle"}</button>
        <input id="cut-cycle-tick" aria-label="Cut cycle tick" aria-valuetext={`${operations.find(([id]) => id === row.operation)?.[1]}, spindle sample ${row.sample + 1}, tick ${row.tick}`} type="range" min={0} max={rows.length - 1} value={cursor} onChange={(event) => jump(Number(event.target.value))} />
        <output htmlFor="cut-cycle-tick">{String(row.tick).padStart(3, "0")} / {rows.length - 1}</output>
      </div>
      <div className={styles.stage}>
        <div className={styles.sensor}>
          <div className={styles.stageLabel}>
            <h3>{following && filmFrame >= rows.length ? "Last cutting sample" : "Spindle vibration"}</h3>
            {filmFrame !== null && <button type="button" aria-pressed={following} onClick={() => { setPlaying(false); setCursor(cursor); setFollowFilm(!followFilm); }}>Follow film</button>}
            <span>{unit}</span>
          </div>
          <Signal rows={rows} cursor={cursor} threshold={threshold} shiftTick={shiftTick} />
          <div className={styles.legend}>
            <span className={styles.forecast}>Packet blend</span><span className={styles.received}>Arrived reading</span><span className={styles.limit}>Review trigger {threshold.toFixed(2)}</span>
          </div>
          <dl className={styles.packet}>
            <div><dt>Proposed edge NPU · packet</dt><dd>{lastDelivery ? `Source ${lastDelivery.sourceTick} → arrival ${lastDelivery.arrivalTick}` : "No delivery on this tick"}</dd></div>
            <div><dt>Shared model · at issue</dt><dd>{Math.round(row.loadWeight * 100)}% load fit · {row.matchesBeforeIssue} matches</dd></div>
          </dl>
          <div className={styles.review} data-difference={flagsDiffer || undefined}>
            <div><span>Simulated inspection</span><button type="button" onClick={() => jump(shiftTick)}>Jump to shift</button></div>
            <strong>Frozen {formatForecast(row.forecasts.loadModel)}<span aria-hidden="true"> / </span>Blend {formatForecast(row.forecasts.adaptive)}</strong>
          </div>
        </div>
        <div className={styles.arm}>
          <div className={styles.stageLabel}><h3>Load on the fixed-pose arm</h3><span>{Math.hypot(...row.forceN).toFixed(0)} N</span></div>
          {arm && design && displacement ? <ArmDesignMesh design={design} color={meshColor} hardpoints={arm.hardpoints_mm} force={row.forceN} camera="oblique" sampleDisplacement={Math.hypot(...displacement)} material={mint} /> : <div className={styles.meshPlaceholder}>Density mesh unavailable</div>}
          <div className={styles.armActions}>
            <div role="group" aria-label="Fixed-pose designs">
              {designModes.map(([id, name]) => <button key={id} type="button" aria-pressed={id === designMode} onClick={() => setDesignMode(id)}>{name}</button>)}
            </div>
            <div className={styles.armLinks}>
              <a href={`/research/?cut=${row.operation}&sample=${row.sample}#arm-load-transfer`}>Compare meshes ↗</a>
              <a href={`/research/?cut=${row.operation}&sample=${row.sample}#arm-joint-search`}>Joint internals ↗</a>
            </div>
          </div>
          {designMode === "follow" && <p className={styles.armBasis}>Replay selects the lower-compliance recorded mesh for each cut.</p>}
        </div>
      </div>
      <details className={styles.scores}>
        <summary>Held-out forecasts <span>{record.aggregate.matched}/{record.aggregate.targets} matched</span></summary>
        <table>
          <caption>RMSE · {unit}</caption>
          <thead><tr><th scope="col">Forecast</th><th scope="col">All cuts</th><th scope="col">After shift</th></tr></thead>
          <tbody>{scores.map(([key, label]) => <tr key={key}><th scope="row">{label}</th><td>{record.aggregate.rmse[key]?.toFixed(4) ?? "—"}</td><td>{record.byRegime.afterShift.rmse[key]?.toFixed(4) ?? "—"}</td></tr>)}</tbody>
        </table>
        <p>Same matched targets for each forecast. Each tick issues its forecast before processing deliveries.</p>
      </details>
    </div>
  );
}

export function CutCycle() {
  const replay = useContext(FactoryReplayContext);
  const ref = useRef<HTMLElement>(null);
  const [record, setRecord] = useState<CycleRecord | null>(null);
  const [arm, setArm] = useState<ArmRecord | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function loadFile(url: string) {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`${response.status} loading cycle evidence`);
      return response.json();
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      loadFile(traceUrl).then(setRecord).catch(() => { if (!controller.signal.aborted) setFailed(true); });
      loadFile(armUrl).then(setArm).catch(() => {});
    }, { rootMargin: "360px 0px" });
    if (ref.current) observer.observe(ref.current);
    return () => { observer.disconnect(); controller.abort(); };
  }, []);

  return (
    <section className={styles.cycle} ref={ref} id="cut-cycle" aria-labelledby="cut-cycle-heading">
      <header className={styles.heading}>
        <div><p>SIMULATED</p><h2 id="cut-cycle-heading">One machining cycle</h2></div>
        <div className={styles.headingActions}>
          {replay && <button type="button" onClick={replay.open}>Watch part cycle ↗</button>}
          <a href={traceUrl} download>Cut data ↓</a>
        </div>
      </header>
      {record ? <Bench record={record} arm={arm} /> : <div className={styles.meshPlaceholder} role="status">{failed ? "Cycle evidence could not load." : "Loading cut cycle…"}</div>}
    </section>
  );
}
