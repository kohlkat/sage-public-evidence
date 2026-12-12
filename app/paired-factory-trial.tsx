"use client";

import { useEffect, useMemo, useState } from "react";
import styles from "./paired-factory-trial.module.css";

const recordUrl = "/records/sage-paired-factory-v1.json";
const conditionNames = { shared: "Shared", independent: "Independent" } as const;
type ConditionId = keyof typeof conditionNames;
type Score = { matched: number; localRmse: number; adaptiveRmse: number };
type Row = { frame: number; arrival: number | null; observed: number | null; local: number; adaptive: number; peerWeight: number; donorCount: number; donorIds?: number[] };
type Cell = { id: number; kind: string };
type Stream = { id: number; rows: Row[] };
type Condition = { id: ConditionId; scores: Score; perSeed: (Score & { seed: number })[]; cells: Stream[] };
type Trial = { schema: string; evidenceClass: string; fps: number; frameCount: number; exampleSeed: number; seedCount: number; cells: Cell[]; conditions: Condition[] };

const cellNumber = (id: number) => String(id).padStart(2, "0");
const percent = (fraction: number) => `${fraction * 100}%`;
const scoreValid = (score: Score) => score && Number.isInteger(score.matched) && score.matched >= 0 &&
  [score.localRmse, score.adaptiveRmse].every(value => Number.isFinite(value) && value >= 0);

function readTrial(trial: Trial) {
  if (trial?.schema !== "sage-paired-factory/v1" || trial.evidenceClass !== "SIMULATED" ||
      trial.fps !== 24 || trial.frameCount !== 576 || !Number.isInteger(trial.exampleSeed) ||
      !Number.isInteger(trial.seedCount) || trial.seedCount < 1 || trial.cells?.length !== 6 ||
      new Set(trial.cells.map(cell => cell.id)).size !== 6 ||
      !trial.cells.every(cell => Number.isInteger(cell.id) && typeof cell.kind === "string") ||
      trial.conditions?.length !== 2) throw Error("Invalid paired trial");
  for (const id of ["shared", "independent"]) {
    const condition = trial.conditions.find(item => item.id === id);
    if (!condition || !scoreValid(condition.scores) || condition.perSeed.length !== trial.seedCount ||
        !condition.perSeed.every(score => scoreValid(score) && Number.isInteger(score.seed))) throw Error("Invalid paired scores");
    for (const cell of trial.cells) {
      const stream = condition.cells.find(item => item.id === cell.id);
      if (!stream || !Array.isArray(stream.rows)) throw Error("Missing cell stream");
      stream.rows.sort((a, b) => a.frame - b.frame);
      if (!stream.rows.every((r, index) => Number.isInteger(r.frame) && r.frame >= 0 && r.frame < trial.frameCount &&
          (index === 0 || r.frame !== stream.rows[index - 1].frame) &&
          [r.local, r.adaptive, r.peerWeight].every(Number.isFinite) && Number.isInteger(r.donorCount) &&
          (r.arrival === null || (Number.isInteger(r.arrival) && r.arrival >= r.frame)) &&
          (r.observed === null || Number.isFinite(r.observed)))) throw Error("Invalid cell stream");
    }
  }
  return trial;
}

function cutWindows(rows: Row[]) {
  const cuts: { start: number; end: number }[] = [];
  for (const { frame } of rows) {
    const previous = cuts[cuts.length - 1];
    if (previous && frame === previous.end + 1) previous.end = frame;
    else cuts.push({ start: frame, end: frame });
  }
  return cuts;
}

// Prefer the longest paired cut with peer data in both conditions, independent of prediction error.
function opening(trial: Trial) {
  let bestRank = -1, longest = 0;
  let result = { cell: trial.cells[0].id, frame: 0 };
  for (const { id } of trial.cells) {
    const [a, b] = trial.conditions.map(condition => condition.cells.find(cell => cell.id === id)!.rows);
    const paired = new Map(b.map(row => [row.frame, row]));
    for (const rank of [0, 1]) {
      const eligible = a.filter(row => paired.has(row.frame) &&
        (!rank || (row.donorCount > 0 && paired.get(row.frame)!.donorCount > 0)));
      for (const cut of cutWindows(eligible)) {
        const length = cut.end - cut.start + 1;
        if (rank > bestRank || (rank === bestRank && length > longest)) {
          bestRank = rank;
          longest = length;
          result = { cell: id, frame: Math.floor((cut.start + cut.end) / 2) };
        }
      }
    }
  }
  return result;
}

// Both disturbance settings share one scale for the selected cell.
function vibrationAxis(trial: Trial, cell: number) {
  let min = Infinity, max = -Infinity;
  for (const condition of trial.conditions) {
    for (const row of condition.cells.find(stream => stream.id === cell)!.rows) {
      const values = [row.local, row.adaptive];
      if (row.observed !== null && row.arrival !== null && row.arrival < trial.frameCount) values.push(row.observed);
      min = Math.min(min, ...values);
      max = Math.max(max, ...values);
    }
  }
  if (!Number.isFinite(min)) return [0, 0.05, 0.1];
  const span = Math.max(max - min, 0.01);
  const base = 10 ** Math.floor(Math.log10(span / 4));
  const step = ([1, 2, 2.5, 5, 10].find(size => size * base >= span / 4) ?? 10) * base;
  const lower = Math.floor(min / step) * step;
  const count = Math.max(1, Math.ceil((max - lower) / step));
  return Array.from({ length: count + 1 }, (_, i) => lower + i * step);
}

function trace(rows: Row[], channel: "local" | "adaptive", x: (frame: number) => number, y: (g: number) => number) {
  return rows.map((row, i) => {
    const joined = i > 0 && rows[i - 1].frame + 1 === row.frame;
    const isolated = !joined && rows[i + 1]?.frame !== row.frame + 1;
    return `${joined ? "L" : "M"}${(x(row.frame) * 1000).toFixed(2)} ${(y(row[channel]) * 200).toFixed(2)}${isolated ? "l0 0" : ""}`;
  }).join(" ");
}

function Scope({ rows, frame, fps, axis, name }: { rows: Row[]; frame: number; fps: number; axis: number[]; name: string }) {
  const span = fps * 4;
  const start = Math.max(0, frame - span);
  const x = (issue: number) => (issue - start) / span;
  const y = (value: number) => 1 - (value - axis[0]) / (axis[axis.length - 1] - axis[0]);
  const windowRows = rows.filter(r => r.frame >= start && r.frame <= frame);
  const receipts = windowRows.filter(r => r.arrival !== null && r.arrival <= frame && r.observed !== null);
  return <div className={styles.scope}>
    <div className={styles.scale} aria-hidden="true">{axis.map(tick =>
      <span key={tick} style={{ top: percent(y(tick)) }}>{Number(tick.toFixed(4))}</span>)}</div>
    <div className={styles.plot}>
      <svg width="100%" height="100%" role="img" aria-label={`${name}, four-second vibration history through frame ${frame}. ${receipts.length} readings delivered in this view.`}>
        {axis.map(tick => <line key={tick} x1="0" x2="100%" y1={percent(y(tick))} y2={percent(y(tick))} className={styles.gridLine} />)}
        {[0, 1, 2, 3, 4].map(i => <line key={i} y1="0" y2="100%" x1={percent(i / 4)} x2={percent(i / 4)} className={styles.gridLine} />)}
        <svg width="100%" height="100%" viewBox="0 0 1000 200" preserveAspectRatio="none">
          <path d={trace(windowRows, "adaptive", x, y)} className={styles.adaptiveTrace} vectorEffect="non-scaling-stroke" />
          <path d={trace(windowRows, "local", x, y)} className={styles.localTrace} vectorEffect="non-scaling-stroke" />
        </svg>
        {receipts.map(row => <circle key={row.frame} cx={percent(x(row.frame))} cy={percent(y(row.observed!))} r="2.2" className={styles.readingDot} />)}
        <line x1={percent(x(frame))} x2={percent(x(frame))} y1="0" y2="100%" className={styles.cursor} />
      </svg>
      {windowRows.length === 0 && <span className={styles.empty}>No forecasts in this window</span>}
      <div className={styles.xTicks} aria-hidden="true">{[0, 1, 2, 3, 4].map(i => <span key={i} style={{ left: percent(i / 4) }}>{start + i * fps}</span>)}</div>
    </div>
  </div>;
}

function Scoreboard({ trial, condition }: { trial: Trial; condition: Condition }) {
  return <div className={styles.scoreboard}>
    <header className={styles.scoreHeading}><h3>Prediction error</h3><span>All {trial.seedCount} seeds · RMSE in g RMS · lower is better</span></header>
    <table className={styles.scores}>
      <thead><tr><th scope="col">Disturbance</th><th scope="col">Local only</th><th scope="col">Adaptive</th><th scope="col">Matched</th></tr></thead>
      <tbody>{trial.conditions.map(({ id, scores }) => <tr key={id} data-selected={id === condition.id}>
        <th scope="row">{conditionNames[id]}</th><td>{scores.localRmse.toFixed(5)}</td><td>{scores.adaptiveRmse.toFixed(5)}</td><td>{scores.matched.toLocaleString("en-US")}</td>
      </tr>)}</tbody>
    </table>
    <p className={styles.seedWins}>Adaptive lowers error in {trial.conditions.map(item =>
      `${item.perSeed.filter(score => score.adaptiveRmse < score.localRmse).length}/${trial.seedCount} ${item.id} seeds`).join(" and ")}.</p>
    <details className={styles.details}>
      <summary>{conditionNames[condition.id]} disturbance · individual seed scores</summary>
      <table className={styles.scores}>
        <thead><tr><th scope="col">Seed</th><th scope="col">Local only</th><th scope="col">Adaptive</th><th scope="col">Matched</th></tr></thead>
        <tbody>{condition.perSeed.map(score => <tr key={score.seed}><th scope="row">{score.seed}</th><td>{score.localRmse.toFixed(5)}</td><td>{score.adaptiveRmse.toFixed(5)}</td><td>{score.matched.toLocaleString("en-US")}</td></tr>)}</tbody>
      </table>
    </details>
  </div>;
}

function relativeError(score: Score) {
  const change = score.adaptiveRmse - score.localRmse;
  if (!change) return "the same RMSE";
  const direction = change > 0 ? "higher" : "lower";
  if (!score.localRmse) return `${Math.abs(change).toFixed(5)} g RMS ${direction} error`;
  const magnitude = Math.abs(change / score.localRmse) * 100;
  return `${magnitude < 0.1 ? "under 0.1" : magnitude.toFixed(1)}% ${direction} RMSE`;
}

function Run({ trial }: { trial: Trial }) {
  const first = useMemo(() => opening(trial), [trial]);
  const [cellId, setCellId] = useState(first.cell);
  const [frame, setFrame] = useState(first.frame);
  const [playing, setPlaying] = useState(() => !document.hidden && !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [conditionId, setConditionId] = useState<ConditionId>("shared");
  const lastFrame = trial.frameCount - 1;
  const condition = trial.conditions.find(item => item.id === conditionId)!;
  const rows = condition.cells.find(item => item.id === cellId)!.rows;
  const cell = trial.cells.find(item => item.id === cellId)!;
  const axis = useMemo(() => vibrationAxis(trial, cellId), [trial, cellId]);
  const lines = useMemo(() => trial.cells.map(cell => ({
    ...cell, cuts: cutWindows(condition.cells.find(item => item.id === cell.id)!.rows),
  })), [trial, condition]);
  const current = rows.find(row => row.frame === frame);
  const recent = rows.reduce<Row | null>((latest, row) => {
    if (row.arrival === null || row.arrival > frame || row.observed === null) return latest;
    return !latest || row.arrival >= latest.arrival! ? row : latest;
  }, null);

  // Pause on backgrounding or a new motion preference. Resume only on request.
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const pauseReduced = () => { if (motion.matches) setPlaying(false); };
    motion.addEventListener("change", pauseReduced);
    return () => motion.removeEventListener("change", pauseReduced);
  }, []);
  useEffect(() => {
    if (!playing) return;
    let job = 0, previous = performance.now(), remainder = 0;
    function paint(time: number) {
      remainder += (time - previous) * trial.fps / 1000;
      previous = time;
      const advanced = Math.floor(remainder);
      if (advanced) {
        remainder -= advanced;
        setFrame(old => (old + advanced) % trial.frameCount);
      }
      job = requestAnimationFrame(paint);
    }
    const pauseHidden = () => { if (document.hidden) setPlaying(false); };
    job = requestAnimationFrame(paint);
    document.addEventListener("visibilitychange", pauseHidden);
    return () => { cancelAnimationFrame(job); document.removeEventListener("visibilitychange", pauseHidden); };
  }, [playing, trial.frameCount, trial.fps]);

  function seek(next: number) { setPlaying(false); setFrame(next); }
  const frameLabel = `Frame ${frame} of ${lastFrame}, ${(frame / trial.fps).toFixed(2)} seconds`;
  return <>
    <div className={styles.runHeading}>
      <div className={styles.switcher} role="group" aria-label="Disturbance condition">
        <span>Disturbance</span>
        {(Object.keys(conditionNames) as ConditionId[]).map(id => <button type="button" key={id} aria-pressed={id === conditionId}
          onClick={() => { setPlaying(false); setConditionId(id); }}>{conditionNames[id]}</button>)}
      </div>
      <span className={styles.seed}>Example seed <b>{trial.exampleSeed}</b></span>
    </div>
    <div className={styles.station}>
      <div className={styles.monitor}>
        <div className={styles.scopeHeading}><h3>Cell {cellNumber(cellId)} <span>/ {cell.kind}</span></h3><span>Vibration · g RMS</span></div>
        <dl className={styles.readouts}>
          <div><dt><i className={styles.localKey} />Local only</dt><dd>{current?.local.toFixed(3) ?? "—"}</dd><small>Issue F{frame}</small></div>
          <div><dt><i className={styles.adaptiveKey} />Adaptive</dt><dd>{current?.adaptive.toFixed(3) ?? "—"}</dd><small>Issue F{frame}</small></div>
          <div><dt><i className={styles.dotKey} />Last reading</dt><dd>{recent?.observed?.toFixed(3) ?? "—"}</dd>
            <small>{recent ? `F${recent.frame} → F${recent.arrival}` : "Awaiting receipt"}</small></div>
        </dl>
        <Scope rows={rows} frame={frame} fps={trial.fps} axis={axis} name={`Cell ${cellNumber(cellId)}, ${conditionId} disturbance`} />
        <div className={styles.plotCaption}><span>Readings appear at their issue frame after delivery.</span><b>Issue frame</b></div>
        <div className={styles.transport}>
          <button type="button" className={styles.play} aria-label={playing ? "Pause paired trial" : "Play paired trial"} onClick={() => {
            if (frame === lastFrame) setFrame(0);
            setPlaying(!playing);
          }}><span aria-hidden="true">{playing ? "Ⅱ" : "▶"}</span>{playing ? "Pause" : frame === lastFrame ? "Replay" : "Play"}</button>
          <label className={styles.scrub}><span className={styles.srOnly}>Paired trial frame</span>
            <input type="range" min={0} max={lastFrame} step={1} value={frame} aria-valuetext={frameLabel} onChange={event => seek(Number(event.target.value))} /></label>
          <output className={styles.clock} aria-live="off"><b>F{String(frame).padStart(3, "0")}</b> / {lastFrame} <span>· {(frame / trial.fps).toFixed(2)} s</span></output>
        </div>
      </div>
      <aside className={styles.line}>
        <div className={styles.lineHeading}><h3>Cell line</h3><span>Cut windows</span></div>
        <div className={styles.cellList} role="group" aria-label="Select a factory cell">{lines.map(item => {
          const cutting = item.cuts.some(cut => cut.start <= frame && frame <= cut.end);
          return <button type="button" key={item.id} aria-pressed={item.id === cellId} data-cutting={cutting}
            aria-label={`Cell ${cellNumber(item.id)} ${item.kind}, ${cutting ? "cutting" : "off cut"}`} onClick={() => setCellId(item.id)}>
            <b>{cellNumber(item.id)}</b><span>{item.kind}</span>
            <span className={styles.cutTrack} aria-hidden="true">{item.cuts.map(cut =>
              <i key={cut.start} style={{ left: percent(cut.start / trial.frameCount), width: percent((cut.end - cut.start + 1) / trial.frameCount) }} />)}
              <em style={{ left: percent(frame / lastFrame) }} /></span>
            <small>{cutting ? "Cutting" : "Off cut"}</small>
          </button>;
        })}</div>
        <div className={styles.peer}><span>Peer weight <b>{current ? `${(100 * current.peerWeight).toFixed(1)}%` : "—"}</b></span>
          <span>{current?.donorIds?.length ? <>From cell{current.donorIds.length === 1 ? "" : "s"} <b>{current.donorIds.map(cellNumber).join(", ")}</b></> : <>Donors <b>{current?.donorCount ?? "—"}</b></>}</span></div>
      </aside>
    </div>
    <Scoreboard trial={trial} condition={condition} />
  </>;
}

export function PairedFactoryTrial() {
  const [trial, setTrial] = useState<Trial | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(recordUrl, { signal: controller.signal }).then(response => {
      if (!response.ok) throw Error("Trial unavailable");
      return response.json();
    }).then(data => {
      if (!controller.signal.aborted) setTrial(readTrial(data));
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  return <section className={styles.trial} id="paired-factory-trial" aria-labelledby="paired-trial-title">
    <header className={styles.header}>
      <div className={styles.kicker}><i aria-hidden="true" /> SIMULATED</div>
      <h2 id="paired-trial-title">Paired factory trial</h2>
      <p>{trial ? `Adding peer readings yields ${relativeError(trial.conditions.find(item => item.id === "shared")!.scores)} with shared drift and ${relativeError(trial.conditions.find(item => item.id === "independent")!.scores)} with independent drift across ${trial.seedCount} seeds.` :
        "Vibration forecasts from local and peer readings across six cells."}</p>
    </header>
    {trial ? <Run trial={trial} /> : <div className={styles.status} role="status">
      {failed ? <>Trial record unavailable. <button type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Retry</button></> : "Loading paired trial…"}
    </div>}
    <footer className={styles.footer}><a href={recordUrl} download>Download trial JSON <span aria-hidden="true">↓</span></a></footer>
  </section>;
}
