"use client";

import { useState } from "react";
import simulation from "../../public/data/sage-public-simulation-v1.json";
import styles from "./simulation.module.css";

const series = [
  ["Vibration", "vibration_proxy_g_rms", "g RMS", 0, 1.2, 3],
  ["Load", "load_proxy_pct", "%", 0, 80, 2],
  ["Temperature", "temperature_proxy_c", "°C", 20, 42, 2],
  ["Spindle", "spindle_command_rpm", "rpm", 0, 8500, 0],
  ["Feed", "feed_command_mm_min", "mm/min", 0, 700, 0],
];
const rows = simulation.observations;
const last = rows.length - 1;
const pageSize = 12;
const stage = id => id.replaceAll("_", " ");
const stateStarts = rows.filter((r, i) => i === 0 || rows[i - 1].advisory_state !== r.advisory_state);
const pct = n => n * 100 + "%";

export default function SimulationExplorer() {
  const [channel, setChannel] = useState(0);
  const [index, setIndex] = useState(82);
  const [page, setPage] = useState(Math.floor(82 / pageSize));
  const [name, key, unit, min, max, digits] = series[channel];
  const selected = rows[index];
  const x = t => t / rows[last].time_s;
  const y = value => (max - value) / (max - min);
  const path = rows.map((row,i) => (i ? "L" : "M") + (1000 * x(row.time_s)).toFixed(2) + " " + (200 * y(row[key])).toFixed(2)).join(" ");
  const ticks = [0, .25, .5, .75, 1];
  function seek(i) { setIndex(i); setPage(Math.floor(i / pageSize)); }

  return <div className={styles.explorer}>
    <header><div><p className={styles.kicker}>SIMULATED · 1 Hz</p><h2>Teaching trace</h2></div><output aria-live="off">{selected.time_s} s / {rows[last].time_s} s</output></header>
    <div className={styles.channels} role="group" aria-label="Chart signal">{series.map(([label], i) =>
      <button key={label} type="button" aria-pressed={channel === i} onClick={() => setChannel(i)}>{label}</button>)}</div>
    <div className={styles.reading}><strong>{selected[key].toFixed(digits)} <small>{unit}</small></strong><span>{name} {channel < 3 ? "proxy" : "command"} · {stage(selected.stage)}</span></div>
    <div className={styles.graph}>
      <div className={styles.yTicks} aria-hidden="true">{ticks.map(t => <span key={t} style={{top:pct(t)}}>{Number((max - t * (max - min)).toFixed(2))}</span>)}</div>
      <div className={styles.plot}>
        <svg width="100%" height="100%" role="img" aria-label={name + " across 120 simulated one-second samples. Use the time slider to inspect values."}
          onClick={event => {const rect = event.currentTarget.getBoundingClientRect(); seek(Math.max(0, Math.min(last, Math.round((event.clientX - rect.left) / rect.width * last))));}}>
          {ticks.map(t => <line key={t} y1={pct(t)} y2={pct(t)} x1="0" x2="100%" className={styles.grid} />)}
          {channel === 0 && <line x1="0" x2="100%" y1={pct(y(simulation.public_demo_policy.threshold))} y2={pct(y(simulation.public_demo_policy.threshold))} className={styles.threshold} />}
          <svg width="100%" height="100%" viewBox="0 0 1000 200" preserveAspectRatio="none"><path d={path} className={styles.signal} vectorEffect="non-scaling-stroke" /></svg>
          <line y1="0" y2="100%" x1={pct(x(selected.time_s))} x2={pct(x(selected.time_s))} className={styles.cursor} />
          <circle cx={pct(x(selected.time_s))} cy={pct(y(selected[key]))} r="4" fill="var(--lit)" />
        </svg>
        <div className={styles.xTicks} aria-hidden="true"><span>0 s</span><span>{rows[last].time_s} s</span></div>
      </div>
    </div>
    <label className={styles.scrub}>Sample time <input type="range" aria-label="Sample time in seconds" min={0} max={last} value={index} onChange={e => seek(Number(e.target.value))} /><b>{selected.time_s} s</b></label>
    <div className={styles.stages} role="group" aria-label="Jump to stage">{simulation.stages.map(s => <button type="button" key={s.id} aria-pressed={s.id === selected.stage} onClick={() => seek(s.start_s)}>{stage(s.id)} <span>{s.start_s} s</span></button>)}</div>
    <p className={styles.note}>Advisory state <b>{selected.advisory_state}</b> · illustrative threshold {simulation.public_demo_policy.threshold} g RMS · surface roughness Ra unmeasured.</p>
    <details className={styles.fold}><summary>Inspect all samples</summary>
      <div className={styles.stages} role="group" aria-label="Jump to advisory state change">{stateStarts.map(row => <button type="button" key={row.time_s} onClick={() => seek(row.time_s)}>{row.advisory_state} · {row.time_s} s</button>)}</div>
      <div className={styles.tableWrap} role="region" aria-label="Scrollable sample table" tabIndex={0}><table><thead><tr><th>Time, s</th><th>Stage</th>{series.map(([label,key,unit]) => <th key={key}>{label}, {unit}</th>)}<th>Ra, µm</th><th>Advisory</th></tr></thead>
      <tbody>{rows.slice(page * pageSize, (page + 1) * pageSize).map(row => <tr key={row.time_s}><th scope="row"><button type="button" aria-label={"Select sample at " + row.time_s + " seconds"} aria-pressed={row.time_s === selected.time_s} onClick={() => seek(row.time_s)}>{row.time_s}</button></th><td>{stage(row.stage)}</td>{series.map(([,key,,, ,digits]) => <td key={key}>{row[key].toFixed(digits)}</td>)}<td>—</td><td>{row.advisory_state}</td></tr>)}</tbody></table></div>
      <div className={styles.pager}><button type="button" disabled={page === 0} onClick={() => setPage(p => p-1)}>Previous</button><span>Page {page+1} / {Math.ceil(rows.length/pageSize)}</span><button type="button" disabled={(page+1)*pageSize >= rows.length} onClick={() => setPage(p => p+1)}>Next</button></div>
    </details>
  </div>;
}
