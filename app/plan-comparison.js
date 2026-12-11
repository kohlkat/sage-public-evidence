"use client";

import { useState } from "react";
import styles from "./plan-comparison.module.css";

const views = [
  { id: "trace", label: "Read the cut" },
  { id: "compare", label: "Compare plans" },
  { id: "review", label: "Review decision" },
];

function TeachingTrace({ trace }) {
  const disturbance = trace.filter((sample) => sample.injectedDisturbance);
  const [selectedIndex, setSelectedIndex] = useState(trace.indexOf(disturbance[0]));
  const selected = trace[selectedIndex];
  const startTime = trace[0].time;
  const duration = trace.at(-1).time - startTime;
  const xPosition = (time) => 100 * (time - startTime) / duration;
  const yPosition = (value) => 24 - 22 * value / 1.2;
  const points = trace.map(({ time, vibration }) => `${xPosition(time)},${yPosition(vibration)}`).join(" ");
  const disturbanceStart = xPosition(disturbance[0].time);

  return (
    <div className={styles.trace}>
      <p className={styles.label}>SIMULATED · Teaching trace</p>
      <div className={styles.traceReadout}>
        <span>Vibration proxy</span>
        <strong>{selected.vibration.toFixed(3)} g RMS</strong>
      </div>
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 6H100 M0 12H100 M0 18H100" className={styles.gridLines} />
        <rect x={disturbanceStart} width={xPosition(disturbance.at(-1).time) - disturbanceStart} height="24" className={styles.disturbance} />
        <polyline points={points} className={styles.signal} />
        <line x1={xPosition(selected.time)} x2={xPosition(selected.time)} y1="0" y2="24" className={styles.marker} />
      </svg>
      <label className={styles.scrubber}>
        <span>Trace time</span>
        <input
          type="range" min="0" max={trace.length - 1} value={selectedIndex}
          aria-valuetext={`${selected.time} seconds, ${selected.vibration.toFixed(3)} g RMS${selected.injectedDisturbance ? ", injected disturbance" : ""}`}
          onChange={(event) => setSelectedIndex(event.currentTarget.valueAsNumber)}
        />
        <span>{selected.time} s</span>
      </label>
      <p className={styles.rangeKey}>The shaded interval shows an injected disturbance in the synthetic signal.</p>
      <a href="/simulation/">Open the teaching trace <span aria-hidden="true">↗</span></a>
    </div>
  );
}

function ObjectiveChart({ medianReduction, lowerReduction, upperReduction }) {
  const medianScore = 100 - medianReduction;

  return (
    <figure className={styles.chart}>
      <figcaption>Normalized simulation objective · lower is better</figcaption>
      <div className={styles.chartRow}>
        <span>Original plans</span>
        <strong>100</strong>
        <div className={styles.track} aria-hidden="true">
          <span className={styles.baseline} />
        </div>
      </div>
      <div className={styles.chartRow}>
        <span>Shadow alternatives · median</span>
        <strong>{medianScore.toFixed(2)}</strong>
        <div
          className={styles.track}
          aria-hidden="true"
          style={{
            "--median": `${medianScore}%`,
            "--low": `${100 - upperReduction}%`,
            "--high": `${100 - lowerReduction}%`,
          }}
        >
          <span className={styles.candidate} />
          <span className={styles.range} />
        </div>
      </div>
      <p className={styles.rangeKey}>
        Middle 80% of alternatives scored {lowerReduction.toFixed(2)}% to {upperReduction.toFixed(2)}% below their own baseline.
      </p>
    </figure>
  );
}

export function PlanComparison({ trace, programCount, medianReduction, lowerReduction, upperReduction }) {
  const [view, setView] = useState("trace");

  return (
    <section className={styles.comparison} id="plan-comparison" aria-labelledby="plan-heading">
      <div className={styles.intro}>
        <h3 id="plan-heading">From cut to decision</h3>
        <p>Inspect a change in the signal, compare plans in simulation, and decide what needs a trial.</p>
        <div className={styles.switcher} role="group" aria-label="Machining decision views">
          {views.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={view === id} aria-controls="decision-view" onClick={() => setView(id)}>{label}</button>
          ))}
        </div>
      </div>
      <div className={styles.panel} id="decision-view">
        {view === "trace" && <TeachingTrace trace={trace} />}
        {view === "review" && (
          <div className={styles.review}>
            <p className={styles.label}>Offline review</p>
            <h4>Would it hold on the next machine?</h4>
            <p>A process engineer reviews the alternatives, assumptions, and missing measurements before deciding whether to scope a controlled trial.</p>
            <a href="/pilot/">Scope an offline pilot <span aria-hidden="true">↗</span></a>
          </div>
        )}
        {view === "compare" && (
          <>
            <p className={styles.label}>SIMULATED · Separate NVIDIA Isaac Sim campaign</p>
            <ObjectiveChart medianReduction={medianReduction} lowerReduction={lowerReduction} upperReduction={upperReduction} />
            <a href="/evidence/#simulation-results">Inspect {programCount.toLocaleString("en-US")} reviewed comparisons <span aria-hidden="true">↗</span></a>
          </>
        )}
      </div>
    </section>
  );
}
