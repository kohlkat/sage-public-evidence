"use client";

import { useEffect, useRef } from "react";
import { candidates, drawCutterStudy } from "./adaptation-drawing";
import styles from "./live-morphology.module.css";

type Coordinates = [number, number];
type Pattern = { id: number; weight: number; code: Coordinates };
type Learning = {
  maskedPrediction: number; maskedRmse: number; reconstructionError: number;
  code: Coordinates; patterns: Pattern[]; group: number; density: number | null; novelty: number | null;
};
export type LiveMorphologySnapshot = {
  samples: number; feedback: number; appliedGain?: number; enabled?: boolean;
  sourceFrame?: number; arrivalFrame?: number; forceN?: number[]; vibration?: number;
  cutter?: { flutes: number; cost: number; chipCost: number; supportCost: number };
  learning?: Learning;
};

const number = (value: number | null | undefined, digits = 3) => typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "—";

function CutterPlate({ flutes }: { flutes: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = candidates.find(candidate => candidate.flutes === flutes);
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || !model) return;
    function paint() {
      if (!element || !context || !model) return;
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      const scale = Math.min(2, window.devicePixelRatio || 1);
      element.width = Math.round(width * scale);
      element.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      drawCutterStudy(context, width, height, model, 0);
    }
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(element);
    return () => observer.disconnect();
  }, [model]);
  return <figure><canvas ref={canvas} className={styles.cutter} role="img" aria-label={`Schematic ${flutes}-flute cutter and drive layout`} />
    <figcaption>{flutes} flutes · {model?.helix}° helix · {model?.rake}° rake</figcaption></figure>;
}

function PatternPlot({ learning }: { learning: Learning }) {
  const { code, patterns } = learning;
  // Symmetric axes in normalized coordinates. Include every point and keep a
  // one-unit minimum half-width so small motion remains visible at the same scale.
  const limit = Math.max(1, Math.ceil(Math.max(...[code, ...patterns.map(p => p.code)].flat().map(Math.abs))));
  const x = (value: number) => 130 + 108 * value / limit;
  const y = (value: number) => 70 - 52 * value / limit;
  return <figure className={styles.scatter}>
    <svg viewBox="0 0 260 140" role="img" aria-label={`Two-axis sensor encoding at ${number(code[0], 2)}, ${number(code[1], 2)}; ${patterns.length} learned patterns`}>
      <path d="M22 70H238M130 18V122" fill="none" stroke="#62685e" />
      {patterns.map(pattern => <circle key={pattern.id} cx={x(pattern.code[0])} cy={y(pattern.code[1])}
        r={3.5 + 7 * Math.sqrt(pattern.weight)} fill="none" stroke={pattern.id === learning.group ? "#e9ed75" : "#96a498"} strokeWidth="1.4" />)}
      <circle cx={x(code[0])} cy={y(code[1])} r="3" fill="#f4f2e9" />
      <text x="236" y="86" textAnchor="end">PC1</text><text x="137" y="23">PC2</text>
    </svg>
    <figcaption>Reading (dot) and learned patterns (rings) · axes ±{limit}</figcaption>
  </figure>;
}

export function LiveMorphology({ morphology, cellId }: { morphology?: LiveMorphologySnapshot | null; cellId: number }) {
  const m = morphology, c = m?.cutter, l = m?.learning;
  if (!m || m.enabled === false || !m.samples || !c || !l || !Array.isArray(l.code) || !Array.isArray(l.patterns) ||
      !l.patterns.every(pattern => Array.isArray(pattern.code))) {
    return <p className={styles.wait}>{m?.enabled === false ? "Morphology feedback is disabled for this run." : "Waiting for a delivered learning and geometry update."}</p>;
  }
  return <section className={styles.panel} aria-labelledby="live-morphology-heading">
    <header className={styles.heading}><div><h3 id="live-morphology-heading">How Cell {String(cellId).padStart(2, "0")} adapts</h3>
      <p>Reading issued at frame {m.sourceFrame}, delivered at {m.arrivalFrame}. Model updated from {m.samples.toLocaleString("en-US")} delivered readings.</p></div></header>
    <div className={styles.split}>
      <PatternPlot learning={l} />
      <div><h4>Learning from the delivered reading</h4><dl className={styles.readings}>
        <div><dt>Masked vibration estimate</dt><dd>{number(l.maskedPrediction)} g RMS</dd></div>
        <div><dt>Delivered vibration</dt><dd>{number(m.vibration)} g RMS</dd></div>
        <div><dt>Masked prediction RMSE</dt><dd>{number(l.maskedRmse)} g RMS</dd></div>
        <div><dt>Reconstruction error</dt><dd>{number(l.reconstructionError)} normalized RMS</dd></div>
        <div><dt>Pattern support / novelty distance</dt><dd>{number(l.density, 2)} / {number(l.novelty, 2)}</dd></div>
      </dl></div>
    </div>
    <h4>Schematic cutter selection</h4>
    <div className={styles.plates}>
      <CutterPlate flutes={c.flutes} />
      <dl className={styles.results}>
        <div><dt>Lowest cutter proxy cost</dt><dd>{c.flutes} flutes · {number(c.cost, 2)}</dd></div>
        <div><dt>Applied plant response</dt><dd>{number(m.appliedGain)}×</dd></div>
      </dl>
    </div>
    <details className={styles.method}><summary>Models and units</summary>
      <p>The issued forecast and force/feed inputs estimate withheld vibration. Its delivered value then updates the predictor. Two online principal components reconstruct normalized flange force and vibration. Up to four groups estimate local support and distance to the nearest prior group.</p>
      <p>The schematic cutter minimizes chip-space cost ({number(c.chipCost, 3)}) plus support cost ({number(c.supportCost, 3)}). The plant uses its original reduced-order design model and peer-trained response to bound the simulated gain. The separate structural solve uses the same delivered flange loads to explore whole-arm geometry.</p>
    </details>
  </section>;
}
