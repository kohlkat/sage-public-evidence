"use client";

import { useEffect, useRef, useState } from "react";
import { armCandidates, armSearch, bestArmIndex } from "./arm-search-model";
import { drawArmSearch } from "./arm-search-drawing";
import styles from "./morphology-study.module.css";
import armStyles from "./arm-search-study.module.css";

function ArmViewport({ model, cutaway, showMesh }) {
  const ref = useRef(null);
  const shown = useRef(model);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    function paint() {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawArmSearch(ctx, width, height, shown.current, cutaway, showMesh);
    }

    const from = shown.current;
    const motion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    if (from !== model && motion) {
      const start = performance.now();
      function tick(now) {
        const t = Math.min(1, (now - start) / 430);
        const ease = t * t * (3 - 2 * t);
        shown.current = t === 1 ? model : {
          depth: from.depth + (model.depth - from.depth) * ease,
          wall: from.wall + (model.wall - from.wall) * ease,
          bulkheads: t < 0.5 ? from.bulkheads : model.bulkheads,
        };
        paint();
        if (t < 1) frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    } else {
      shown.current = model;
    }
    paint();
    const resize = new ResizeObserver(paint);
    resize.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [model, cutaway, showMesh]);

  return (
    <canvas
      ref={ref}
      className={armStyles.canvas}
      role="img"
      aria-label={cutaway
        ? "Fixed-pose robot arm cutaway with two elbow supports, forearm bulkheads and a hollow wrist spindle on two bearings."
        : "Exterior of the same fixed-pose industrial robot arm."}
    />
  );
}

export function ArmSearchStudy() {
  const [index, setIndex] = useState(0);
  const [cutaway, setCutaway] = useState(true);
  const [showMesh, setShowMesh] = useState(true);
  const [status, setStatus] = useState("manual");
  const model = armCandidates[index];
  const running = status === "running";

  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => {
      if (index === armCandidates.length - 1) {
        setIndex(bestArmIndex);
        setStatus("complete");
      } else {
        setIndex(index + 1);
      }
    }, 1450);
    return () => clearTimeout(timer);
  }, [index, running]);

  function toggleSearch() {
    if (running) {
      setStatus("manual");
    } else {
      setIndex(0);
      setShowMesh(true);
      setStatus("running");
    }
  }

  function select(candidateIndex) {
    setStatus("manual");
    setIndex(candidateIndex);
  }

  const baselineDrop = 100 * (1 - model.stress / armCandidates[0].stress);
  const result = status === "complete"
    ? "Lowest nominal stress within the mass cap"
    : model.fits ? "Within the mass cap" : "Over the mass cap";

  return (
    <section className={styles.section} id="arm-morphology" aria-labelledby="arm-morphology-heading">
      <div className={styles.inner}>
        <header className={styles.heading}>
          <h2 id="arm-morphology-heading">Robot arm geometry study</h2>
          <p>Search for lower bending stress within a shell mass limit. The pose, joint centers and tool load stay fixed.</p>
        </header>

        <div className={styles.study}>
          <figure className={styles.viewport}>
            <figcaption>SIMULATED · SCHEMATIC</figcaption>
            <div className={armStyles.viewSwitch} role="group" aria-label="Arm view">
              <button type="button" aria-pressed={cutaway} onClick={() => setCutaway(true)}>Cutaway</button>
              <button type="button" aria-pressed={!cutaway} onClick={() => setCutaway(false)}>Exterior</button>
              <button type="button" aria-pressed={showMesh} onClick={() => setShowMesh(!showMesh)}>Mesh edges</button>
            </div>
            <ArmViewport model={model} cutaway={cutaway} showMesh={showMesh} />
            {(cutaway || showMesh) && (
              <div className={armStyles.legend}>
                {cutaway && (
                  <ol aria-label="Cutaway parts">
                    <li>Elbow bearing seats</li>
                    <li>Forearm bulkheads</li>
                    <li>Wrist bearing pair</li>
                  </ol>
                )}
                {showMesh && <span className={armStyles.meshKey}><i aria-hidden="true" />Baseline shell</span>}
              </div>
            )}
          </figure>

          <div className={styles.settings}>
            <h3 id="arm-candidates-heading">Forearm candidates</h3>
            <div className={armStyles.choices} role="group" aria-labelledby="arm-candidates-heading">
              {armCandidates.map((candidate, candidateIndex) => (
                <button
                  key={candidateIndex}
                  type="button"
                  onClick={() => select(candidateIndex)}
                  aria-label={candidateIndex === 0 ? "Baseline" : "Candidate " + (candidateIndex + 1)}
                  aria-pressed={candidateIndex === index}
                >
                  {candidateIndex + 1}
                </button>
              ))}
            </div>
            <button type="button" className={armStyles.run} onClick={toggleSearch}>
              {running ? "Stop search" : status === "complete" ? "Run again" : "Run search"}
            </button>
            <div className={armStyles.score}>
              <strong>{model.stress.toFixed(1)} <small>MPa</small></strong>
              <span>Nominal bending stress</span>
              <span>{index === 0 ? "Baseline" : Math.abs(baselineDrop).toFixed(0) + "% " + (baselineDrop >= 0 ? "below" : "above") + " baseline"}</span>
            </div>
            <dl className={styles.rows}>
              <div><dt>Shell mass / cap</dt><dd>{model.mass.toFixed(2)} / {armSearch.massCap.toFixed(2)} kg</dd></div>
              <div><dt>Section depth</dt><dd>{(model.depth * 1000).toFixed(0)} mm</dd></div>
              <div><dt>Wall</dt><dd>{(model.wall * 1000).toFixed(1)} mm</dd></div>
              <div><dt>Bulkheads</dt><dd>{model.bulkheads}</dd></div>
            </dl>
            <p className={armStyles.result} data-over-cap={!model.fits} role="status">
              {running ? "Testing " + (index + 1) + " of " + armCandidates.length + " · " : ""}{result}
            </p>
          </div>
        </div>

        <details className={styles.records}>
          <summary>How the search is scored</summary>
          <div className={armStyles.method}>
            <p>The search ranks six intact shell sections by nominal bending stress at the elbow end, subject to a {armSearch.massCap} kg shell mass cap. The calculation uses an {armSearch.load} N transverse tip load, a {armSearch.length * 1000} mm free span, and a {armSearch.width * 1000} mm width. Stress is bending moment divided by section modulus. Mass includes the shell and bulkheads at a common density of 2,700 kg/m³.</p>
            <p>The elbow hub runs between two bearing seats in the fork. At the wrist, two spaced bearings support a hollow spindle behind the tool flange. The search varies the forearm shell depth, wall thickness and bulkhead placement. The study covers nominal static forearm bending. Full-arm strength, joint capacity, fatigue and buckling require separate analysis.</p>
          </div>
        </details>
      </div>
    </section>
  );
}
