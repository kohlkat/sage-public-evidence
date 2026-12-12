"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./fleet-transfer.module.css";

const dataUrl = "/data/sage-public-fleet-transfer-v1.json";
const lines = [
  ["truth", "Synthetic truth", "#e0ebe6"],
  ["held", "Last vibration packet", "#749092"],
  ["local", "Cell-only fit", "#e9b07e"],
  ["fleet", "Shared fit", "#8bded0"],
] as const;
type ResultField = (typeof lines)[number][0];
type Row = Record<ResultField, number> & { tick: number; vibrationSource: number; loadSource: number };
type CellRun = { cell: number; rows: Row[]; rmse: Record<Exclude<ResultField, "truth">, number>; trainSamplesPerFit: number };
type Profile = { id: string; label: string; vibrationDelay: number; jitter: number; cells: CellRun[] };
type FleetStudy = { schema: string; profiles: Profile[] };

function Trace({ rows, current, delayBound }: { rows: Row[]; current: number; delayBound: number }) {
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
      const w = Math.round(width * ratio);
      const h = Math.round(height * ratio);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const inset = { left: 40, top: 14, right: width - 14, bottom: height - 21 };
      const lower = Math.min(0.2, ...rows.flatMap((row) => lines.map(([key]) => row[key])));
      const upper = Math.max(1.4, ...rows.flatMap((row) => lines.map(([key]) => row[key])));
      const x = (i: number) => inset.left + (inset.right - inset.left) * i / (rows.length - 1);
      const y = (value: number) => inset.bottom - (inset.bottom - inset.top) * (value - lower) / (upper - lower);
      const halfTick = (x(1) - x(0)) / 2;
      ctx.fillStyle = "#e9b07e16";
      rows.forEach((row, i) => {
        if (row.tick - row.vibrationSource <= delayBound) return;
        const left = Math.max(inset.left, x(i) - halfTick);
        const right = Math.min(inset.right, x(i) + halfTick);
        ctx.fillRect(left, inset.top, right - left, inset.bottom - inset.top);
      });
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
      ctx.textAlign = "right";
      ctx.font = "10px ui-monospace, monospace";
      ctx.fillStyle = "#aabdbd";
      ctx.strokeStyle = "#293c3e";
      for (const value of [lower, lower + (upper - lower) / 2, upper]) {
        ctx.fillText(value.toFixed(2), inset.left - 6, y(value) + 3);
        ctx.beginPath();
        ctx.moveTo(inset.left, y(value));
        ctx.lineTo(inset.right, y(value));
        ctx.stroke();
      }
      ctx.textAlign = "center";
      ctx.fillText(String(rows[0].tick), inset.left, height - 5);
      ctx.fillText(String(rows.at(-1)?.tick ?? ""), inset.right, height - 5);
      for (const [key, , color] of lines) {
        ctx.strokeStyle = color;
        ctx.setLineDash(key === "held" ? [3, 3] : []);
        ctx.lineWidth = key === "fleet" || key === "local" ? 1.65 : 1;
        ctx.beginPath();
        rows.forEach((row, i) => i === 0 ? ctx.moveTo(x(i), y(row[key])) : ctx.lineTo(x(i), y(row[key])));
        ctx.stroke();
      }
      ctx.setLineDash([2, 3]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#aabdbd";
      ctx.beginPath();
      ctx.moveTo(x(current), inset.top);
      ctx.lineTo(x(current), inset.bottom);
      ctx.stroke();
      for (const [key, , color] of lines) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x(current), y(rows[current][key]), 3.2, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    return () => resize.disconnect();
  }, [rows, current, delayBound]);

  return <canvas ref={ref} className={styles.plot} role="img" aria-label={`Synthetic and estimated vibration on a shared scale. Current tick ${rows[current].tick}.`} />;
}

function TransferBench({ study }: { study: FleetStudy }) {
  const [profile, chooseProfile] = useState("burst");
  const [cell, chooseCell] = useState(3);
  const [tick, setTick] = useState(24);
  const [playing, setPlaying] = useState(false);
  const index = study.profiles.find((item) => item.id === profile) ?? study.profiles[0];
  const run = index.cells.find((item) => item.cell === cell) ?? index.cells[0];
  const row = run.rows[tick];
  const delayBound = index.vibrationDelay + index.jitter;
  const comparisons = study.profiles.flatMap((item) => item.cells);
  const improved = comparisons.filter((item) => item.rmse.fleet < item.rmse.local).length;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setTick((i) => (i + 1) % run.rows.length), 140);
    return () => window.clearInterval(timer);
  }, [playing, run.rows.length]);

  return (
    <div className={styles.instrument}>
      <div className={styles.toolbar}>
        <div className={styles.cells} role="group" aria-label="Target workcell">
          {index.cells.map(({ cell: id }) => <button key={id} type="button" aria-pressed={cell === id} onClick={() => chooseCell(id)}>Cell {String(id).padStart(2, "0")}</button>)}
        </div>
        <div className={styles.transport} role="group" aria-label="Packet transport profile">
          {study.profiles.map(({ id, label }) => <button key={id} type="button" aria-pressed={profile === id} onClick={() => chooseProfile(id)}>{label}</button>)}
        </div>
      </div>
      <div className={styles.readout}>
        <span>Vibration proxy · g RMS</span>
        <span data-stale={row.tick - row.vibrationSource > delayBound}>Vibration packet age <b>{row.tick - row.vibrationSource}</b> ticks</span>
        <span>Load packet age <b>{row.tick - row.loadSource}</b> ticks</span>
      </div>
      <Trace rows={run.rows} current={tick} delayBound={delayBound} />
      <div className={styles.plotFooter}>
        <div className={styles.legend}>
          {lines.map(([key, text, color]) => <span key={key}><i aria-hidden="true" style={{ background: color }} />{text}</span>)}
          <span className={styles.staleKey}><i aria-hidden="true" />Beyond transport delay</span>
        </div>
        <div className={styles.scrubber}>
          <button type="button" onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play packet replay"}</button>
          <input type="range" min={0} max={run.rows.length - 1} value={tick} aria-label="Packet replay tick" aria-valuetext={`Tick ${row.tick}, vibration packet age ${row.tick - row.vibrationSource}, load packet age ${row.tick - row.loadSource}`} onChange={(event) => { setTick(event.currentTarget.valueAsNumber); setPlaying(false); }} />
          <output>Tick {row.tick}</output>
        </div>
      </div>
      <div className={styles.scores}>
        <span>Run error · RMSE</span>
        {lines.slice(1).map(([key, text, color]) => <div key={key}><i aria-hidden="true" style={{ background: color }} /><span>{text}</span><strong>{run.rmse[key as Exclude<ResultField, "truth">].toFixed(4)}</strong></div>)}
      </div>
      <p className={styles.summary}>The shared fit had lower error in {improved} of {comparisons.length} comparisons. This run scores {run.rows.length} ticks after calibration.</p>
    </div>
  );
}

export function FleetTransfer() {
  const ref = useRef<HTMLElement>(null);
  const [study, setStudy] = useState<FleetStudy | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      fetch(dataUrl, { signal: controller.signal }).then((response) => {
        if (!response.ok) throw new Error("Fleet transfer record unavailable");
        return response.json() as Promise<FleetStudy>;
      }).then(setStudy).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    }, { rootMargin: "400px 0px" });
    if (ref.current) observer.observe(ref.current);
    return () => { observer.disconnect(); controller.abort(); };
  }, []);

  return (
    <section className={styles.section} ref={ref} id="fleet-transfer" aria-labelledby="fleet-transfer-heading">
      <div className={styles.heading}>
        <p>SIMULATED · SIX-CELL TRANSFER</p>
        <h3 id="fleet-transfer-heading">Transfer across factory cells</h3>
        <p>Compare a fit from prior runs on the target cell with a fit from five other cells. Both see the same delayed packets on the test run.</p>
      </div>
      {study ? <TransferBench study={study} /> : <div className={styles.wait} role="status">{failed ? "The fleet transfer record could not load." : "Loading fleet replay…"}</div>}
      <div className={styles.links}>
        <span>Each fit uses five synthetic runs. Twenty unlabeled ticks calibrate the target cell.</span>
        <a href={dataUrl} download>Download transfer record <span aria-hidden="true">↓</span></a>
        <a href="/data/sage-public-fusion-worldsim-v1.json" download>Fusion campaign record <span aria-hidden="true">↓</span></a>
      </div>
    </section>
  );
}
