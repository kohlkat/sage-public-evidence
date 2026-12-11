"use client";

import { useEffect, useRef, useState } from "react";
import { morphologyDocumentDownload, morphologyIntake } from "../lib/morphology-intake";
import { candidates, drawCutterStudy } from "./adaptation-drawing";
import styles from "./morphology-study.module.css";

const candidatesByFlutes = candidates.toSorted((a, b) => a.flutes - b.flutes);

function CutterViewport({ model, roll }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas.getContext("2d");
    if (!context) return;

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
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawCutterStudy(context, width, height, model, roll);
    }

    paint();
    const resize = new ResizeObserver(paint);
    resize.observe(canvas);
    return () => resize.disconnect();
  }, [model, roll]);

  return (
    <canvas
      ref={ref}
      className={styles.canvas}
      role="img"
      aria-label={`Schematic ${model.flutes}-flute end mill and a separate motor and bearing layout.`}
    />
  );
}

export function MorphologyStudy() {
  const [model, setModel] = useState(candidates[0]);
  const [roll, setRoll] = useState(0);
  const { parameters, published_runs: runs } = morphologyIntake;

  return (
    <section className={styles.section} id="morphology" aria-labelledby="morphology-heading">
      <div className={styles.inner}>
        <header className={styles.heading}>
          <h2 id="morphology-heading">Cutter geometry study</h2>
          <p>Compare how flute geometry and internal layout vary between candidates.</p>
        </header>

        <div className={styles.study}>
          <figure className={styles.viewport}>
            <figcaption>SIMULATED · SCHEMATIC</figcaption>
            <CutterViewport model={model} roll={roll} />
            <label className={styles.roll}>
              <span>Cutter rotation</span>
              <input
                type="range"
                min="0"
                max="360"
                value={roll}
                aria-valuetext={`${roll} degrees`}
                onChange={(event) => setRoll(event.currentTarget.valueAsNumber)}
              />
              <span aria-hidden="true">{roll}°</span>
            </label>
          </figure>

          <div className={styles.settings}>
            <h3 id="flute-heading">Candidate flute count</h3>
            <div className={styles.choices} role="group" aria-labelledby="flute-heading">
              {candidatesByFlutes.map((candidate) => (
                <button
                  type="button"
                  key={candidate.flutes}
                  aria-label={`${candidate.flutes} flutes`}
                  aria-pressed={candidate === model}
                  onClick={() => setModel(candidate)}
                >
                  {candidate.flutes}
                </button>
              ))}
            </div>
            <dl className={styles.rows} aria-live="polite">
              <div><dt>Helix</dt><dd>{model.helix}°</dd></div>
              <div><dt>Rake</dt><dd>{model.rake}°</dd></div>
              <div><dt>Motor spacing</dt><dd>{model.spacing.toFixed(2)}×</dd></div>
              <div><dt>Bearing stiffness</dt><dd>{model.stiffness.toFixed(2)}×</dd></div>
            </dl>
          </div>
        </div>

        <details className={styles.records}>
          <summary>Search ranges and run records</summary>
          <div className={styles.recordContent}>
            <dl className={styles.rows}>
              {parameters.map(({ id, label, low, high, unit }) => (
                <div key={id}>
                  <dt>{label}</dt>
                  <dd>{low}–{high} {unit}</dd>
                </div>
              ))}
            </dl>
            <div>
              <p>Reviewed simulation runs published: {runs.length}</p>
              <a href={morphologyDocumentDownload} download>Download intake record (JSON)</a>
              {runs.length > 0 && (
                <ul>
                  {runs.map((run) => <li key={run.media}><a href={run.media}>{run.title || run.media}</a></li>)}
                </ul>
              )}
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}
