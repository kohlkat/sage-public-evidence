"use client";

import { useMemo, useRef, useState } from "react";
import { clusterSamples } from "../lib/sensor-clusters.mjs";
import { replayDecision } from "../lib/decision-replay.mjs";
import { AdaptationStage } from "./adaptation-stage";
import styles from "./plan-comparison.module.css";

type Sample = { time: number; feed: number; vibration: number; load: number };
type Study = { samples: Sample[]; threshold: number; traceHash: string };
type ReplayRow = { time: number; vibration: number };
const feedLabels = ["Original feed", "20% lower feed", "35% lower feed"];

function ComparisonTrace({ baseline, alternative, threshold }: { baseline: ReplayRow[]; alternative: ReplayRow[]; threshold: number }) {
  const values = [...baseline, ...alternative].map(({ vibration }) => vibration);
  const bottom = Math.min(...values, threshold) - 0.025;
  const top = Math.max(...values, threshold) + 0.025;
  const x = (i: number) => 3 + 94 * i / Math.max(1, baseline.length - 1);
  const y = (vibration: number) => 30 * (top - vibration) / (top - bottom);
  const points = (rows: ReplayRow[]) => rows.map(({ vibration }, i) => `${x(i)},${y(vibration)}`).join(" ");

  return (
    <figure className={styles.trace} aria-label={`Vibration proxy over ${baseline.length} samples on a common scale. Demo threshold ${threshold.toFixed(3)} g RMS.`}>
      <figcaption className={styles.traceKey}>
        <span>Original</span><span>Selected</span><span>{threshold.toFixed(3)} g RMS demo line</span>
      </figcaption>
      <div className={styles.plot} aria-hidden="true">
        <div className={styles.axis}><span>{top.toFixed(2)}</span><span>{bottom.toFixed(2)}</span></div>
        <svg viewBox="0 0 100 30" preserveAspectRatio="none">
          <path d="M0 7.5H100 M0 15H100 M0 22.5H100" className={styles.grid} />
          <line x1="0" x2="100" y1={y(threshold)} y2={y(threshold)} className={styles.threshold} />
          {baseline.length > 1 ? <>
            <polyline points={points(baseline)} className={styles.original} />
            <polyline points={points(alternative)} className={styles.selected} />
          </> : <>
            <line x1="3" x2="97" y1={y(baseline[0].vibration)} y2={y(baseline[0].vibration)} className={styles.original} />
            <line x1="3" x2="97" y1={y(alternative[0].vibration)} y2={y(alternative[0].vibration)} className={styles.selected} />
          </>}
        </svg>
      </div>
    </figure>
  );
}

export function PlanComparison({ study }: { study: Study }) {
  const maxSample = study.samples.reduce((peak, sample, index) => sample.vibration > study.samples[peak].vibration ? index : peak, 0);
  const [sample, setSample] = useState(Math.max(0, maxSample - 4));
  const [selected, setSelected] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLElement>(null);
  const model = useMemo(() => clusterSamples(study.samples.map(({ load, vibration }) => [load, vibration])), [study.samples]);
  const record = replayDecision(study, sample);
  const candidate = record.candidates[selected];
  const pattern = model.frames[sample].status;

  function inspect(index: number) {
    setSample(index);
    heading.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "start" });
  }

  function download() {
    const body = JSON.stringify({ ...record, startingPattern: pattern, selectedFeedScale: candidate.feedScale }, null, 2);
    const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `sage-decision-replay-${record.start}s.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <AdaptationStage sensorModel={model} onInspect={inspect} />
      <section ref={panel} className={styles.comparison} id="plan-comparison" aria-labelledby="plan-heading">
        <header className={styles.heading}>
          <p className={styles.label}>SIMULATED · FEED SENSITIVITY</p>
          <h2 ref={heading} tabIndex={-1} id="plan-heading">From signal to decision</h2>
          <p>Compare three feed choices while the spindle trajectory and authored disturbance stay fixed.</p>
        </header>
        <div className={styles.panel}>
          <div className={styles.window}>
            <label className={styles.scrubber}>
              <span>Window start</span>
              <input type="range" min="0" max={study.samples.length - 1} value={sample} aria-valuetext={`${record.start} seconds, ${pattern}`} onChange={(event) => setSample(event.currentTarget.valueAsNumber)} />
              <output>{record.start} s</output>
            </label>
            <div className={styles.context}><span>{pattern}</span><span>{record.length === 1 ? `Sample at ${record.start} s` : `${record.start}–${record.end} s · ${record.length} samples`}</span></div>
          </div>
          <ComparisonTrace baseline={record.candidates[0].rows} alternative={candidate.rows} threshold={record.threshold} />
          <div className={styles.choices} role="group" aria-label="Feed comparison">
            {record.candidates.map((alternative, i) => (
              <button type="button" key={alternative.feedScale} aria-pressed={i === selected} onClick={() => setSelected(i)}>
                <span>{feedLabels[i]}</span>
                <strong>{alternative.peakVibration.toFixed(3)} g RMS peak</strong>
                <span>{alternative.exceedances}/{record.length} above demo line</span>
              </button>
            ))}
          </div>
          <div className={styles.outcome} aria-live="polite">
            <strong data-withheld={candidate.exceedances > 0}>{candidate.demoScreen}</strong>
            <span>Peak load proxy {candidate.peakLoad.toFixed(1)}%</span>
          </div>
        </div>
        <div className={styles.actions}>
          <p>The demo line screens this synthetic replay for offline review.</p>
          <button type="button" onClick={download}>Download decision record <span aria-hidden="true">↓</span></button>
          <a href="/evidence/#simulation-results">Isaac Sim campaign <span aria-hidden="true">↗</span></a>
        </div>
      </section>
    </>
  );
}
