"use client";

import { useEffect, useRef, useState } from "react";
import { armCandidates, armStudy, bestArmIndex, interpolateArm } from "./arm-search-model";
import { ArmLoadTransfer } from "./arm-load-transfer";
import { ArmJointSearch } from "./arm-joint-search";
import { drawArmSearch } from "./arm-search-drawing";
import styles from "./morphology-study.module.css";
import armStyles from "./arm-search-study.module.css";

const views = [
  ["arm", "Whole arm"],
  ["shoulder", "Shoulder"],
  ["elbow", "Elbow"],
  ["wrist", "Wrist"],
];
const jointNotes = {
  shoulder: "The fork supports widen with their bearing seats.",
  elbow: "The cheeks, bearings and shaft move together around the hinge.",
  wrist: "The housing extends rearward. The front bearing and tool flange stay in place.",
};

function ArmViewport({ model, cutaway, showMesh, focus }) {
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
      drawArmSearch(ctx, width, height, shown.current, cutaway, showMesh, focus);
    }

    const from = shown.current;
    const motion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    if (from !== model && motion) {
      const start = performance.now();
      function tick(now) {
        const t = Math.min(1, (now - start) / 430);
        const ease = t * t * (3 - 2 * t);
        shown.current = t === 1 ? model : interpolateArm(from, model, ease);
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
  }, [model, cutaway, showMesh, focus]);

  return (
    <canvas
      ref={ref}
      className={armStyles.canvas}
      role="img"
      aria-label={(cutaway ? "Schematic cutaway" : "Schematic exterior") +
        (focus === "arm" ? " of the fixed-pose arm." : " of the fixed " + focus + " joint.")}
    />
  );
}

export function ArmSearchStudy() {
  const [inspect, setInspect] = useState(false);
  const [index, setIndex] = useState(0);
  const [cutaway, setCutaway] = useState(true);
  const [showMesh, setShowMesh] = useState(true);
  const [focus, setFocus] = useState("arm");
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

  const baselineDrop = 100 * (1 - model.relative_peak);
  const result = status === "complete"
    ? "Lowest peak demand within the mass cap"
    : model.fits_mass_cap ? "Within the mass cap" : "Over the mass cap";

  return (
    <section className={styles.section} id="arm-morphology" aria-labelledby="arm-morphology-heading">
      <div className={styles.inner}>
        <header className={styles.heading}>
          <h2 id="arm-morphology-heading">Cutting-load topology study</h2>
          <p>Loads from three simulated milling operations drive the mesh search. The joint centers and tool flange stay fixed.</p>
        </header>

        <a href="/?film=arm#simulation">Watch the fixed-pose topology film ↗</a>
        <ArmLoadTransfer />
        <ArmJointSearch />

        <details className={styles.records} onToggle={(event) => setInspect(event.currentTarget.open)}>
          <summary>Open the earlier section study</summary>
          {inspect && <div className={styles.study}>
          <figure className={styles.viewport}>
            <figcaption>SIMULATED · SCHEMATIC</figcaption>
            <div className={armStyles.viewSwitch} role="group" aria-label="Arm view">
              <button type="button" aria-pressed={cutaway} onClick={() => setCutaway(true)}>Cutaway</button>
              <button type="button" aria-pressed={!cutaway} onClick={() => setCutaway(false)}>Exterior</button>
              <button type="button" aria-pressed={showMesh} onClick={() => setShowMesh(!showMesh)}>Mesh edges</button>
            </div>
            <ArmViewport model={model} cutaway={cutaway} showMesh={showMesh} focus={focus} />
            <div className={armStyles.joints} role="group" aria-label="Inspect a joint">
              {views.map(([view, label], i) => (
                <button type="button" key={view} aria-pressed={focus === view} onClick={() => setFocus(view)}>
                  {i > 0 && <span aria-hidden="true">{i}</span>}{label}
                </button>
              ))}
            </div>
            <div className={armStyles.legend}>
              {showMesh && <span className={armStyles.meshKey}><i aria-hidden="true" />Baseline housing</span>}
              {focus === "arm" ? <span>Fixed pose</span> : <span>{jointNotes[focus]}</span>}
            </div>
          </figure>

          <div className={styles.settings}>
            <h3 id="arm-candidates-heading">Arm candidates</h3>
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
              <strong>{model.relative_peak.toFixed(2)}<small>×</small></strong>
              <span>Peak modeled demand vs. baseline</span>
              <span>{index === 0 ? "Baseline" : Math.abs(baselineDrop).toFixed(0) + "% " + (baselineDrop >= 0 ? "below" : "above") + " baseline"}</span>
            </div>
            <dl className={styles.rows}>
              <div><dt>Structural mass / cap</dt><dd>{model.mass_kg.toFixed(2)} / {armStudy.mass_cap_kg} kg</dd></div>
              {focus === "arm" ? (
                views.slice(1).map(([joint, label]) => (
                  <div key={joint}><dt>{label} bearing span</dt><dd>{model.geometry[joint].bearing_span_mm} mm</dd></div>
                ))
              ) : (
                <>
                  <div><dt>Housing diameter</dt><dd>{model.geometry[focus].diameter_mm} mm</dd></div>
                  <div><dt>Bearing span</dt><dd>{model.geometry[focus].bearing_span_mm} mm</dd></div>
                  <div><dt>Shaft diameter</dt><dd>{model.geometry[focus].shaft_mm} mm</dd></div>
                </>
              )}
            </dl>
            <p className={armStyles.result} data-over-cap={!model.fits_mass_cap} role="status">
              {running ? "Testing " + (index + 1) + " of " + armCandidates.length + " · " : ""}{result}
            </p>
          </div>
          </div>}
        </details>

        <details className={styles.records}>
          <summary>Section study inputs and results</summary>
          <div className={armStyles.method}>
            <p>SAGE’s offline embodiment search evaluates {armCandidates.length} synthetic assemblies under a {armStudy.load_n[2]} N lateral tool load. It ranks candidates within the {armStudy.mass_cap_kg} kg cap by their worst modeled demand relative to the corresponding baseline. The index includes nominal bending in both links and all three housings, plus estimated radial bearing reactions.</p>
            <p>Structural mass covers the link shells, bulkheads, housings and bearing seats. This static model covers one pose and one load. Drive sizing, torsion, bearing life, fatigue, contact and clearances require separate studies.</p>
            <a href="/data/sage-public-arm-geometry-study-v1.json" download>Download the SAGE study (JSON)</a>
          </div>
        </details>
      </div>
    </section>
  );
}
