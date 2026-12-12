"use client";

import { useEffect, useRef } from "react";
import { candidates, drawCutterStudy } from "./adaptation-drawing";
import styles from "./live-morphology.module.css";

type ArmId = "baseline" | "alternate";
type Coordinates = [number, number];
type Pattern = { id: number; weight: number; code: Coordinates };
type Learning = {
  maskedPrediction: number; maskedRmse: number; reconstructionError: number;
  code: Coordinates; patterns: Pattern[]; group: number; density: number | null; novelty: number | null;
};
export type LiveMorphologySnapshot = {
  samples: number; feedback: number; appliedGain?: number; enabled?: boolean;
  sourceFrame?: number; arrivalFrame?: number; forceN?: number[]; vibration?: number;
  arm?: { id: ArmId; cases: { id: ArmId; displacementUm: number }[] };
  cutter?: { flutes: number; cost: number; chipCost: number; supportCost: number };
  learning?: Learning;
};

const record = "/data/sage-public-cell-load-path-12mm-v1.json";
const armName = { baseline: "First-direction arm", alternate: "Second-direction arm" };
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
  const m = morphology, a = m?.arm, c = m?.cutter, l = m?.learning;
  if (!m || m.enabled === false || !m.samples || !a || !(a.id in armName) || !Array.isArray(a.cases) ||
      !c || !l || !Array.isArray(l.code) || !Array.isArray(l.patterns) ||
      !l.patterns.every(pattern => Array.isArray(pattern.code))) {
    return <p className={styles.wait}>{m?.enabled === false ? "Morphology feedback is disabled for this run." : "Waiting for a delivered learning and geometry update."}</p>;
  }
  const plate = (view: string) => `/media/sage-cell-load-12mm-${a.id}-14-${view}-v1.webp`;
  return <section className={styles.panel} aria-labelledby="live-morphology-heading">
    <header className={styles.heading}><div><h3 id="live-morphology-heading">How Cell {String(cellId).padStart(2, "0")} adapts</h3>
      <p>Reading issued at frame {m.sourceFrame}, delivered at {m.arrivalFrame}. Model updated from {m.samples.toLocaleString("en-US")} delivered readings.</p></div>
      <a href={record} download>Fixed-pose arm record ↓</a></header>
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
    <h4>Whole-arm and cutter selection</h4>
    <p className={styles.note}>Both frozen arms receive this cell’s synthetic flange force [{m.forceN?.map(value => number(value, 1)).join(", ")}] N.
      {" "}{armName[a.id]} has the lowest predicted tip displacement.</p>
    <div className={styles.plates}>
      <figure><img width="1376" height="800" src={plate("solid")} alt={armName[a.id] + ", exterior at the fixed pose"} />
        <figcaption>Selected exterior · 12 mm grid</figcaption></figure>
      <figure><img width="1376" height="800" src={plate("section")} alt={armName[a.id] + ", open section showing the internal load path"} />
        <figcaption>Same arm and camera · z = 0 mm section</figcaption></figure>
      <CutterPlate flutes={c.flutes} />
    </div>
    <dl className={styles.results}>
      {a.cases.map(option => <div key={option.id}><dt>{armName[option.id]}</dt><dd>{number(option.displacementUm, 2)} µm</dd></div>)}
      <div><dt>Lowest cutter proxy cost</dt><dd>{c.flutes} flutes · {number(c.cost, 2)}</dd></div>
      <div><dt>Local design response</dt><dd>{number(m.feedback)}×</dd></div>
    </dl>
    <details className={styles.method}><summary>Models and units</summary>
      <p>The issued forecast and force/feed inputs estimate withheld vibration. Its delivered value then updates the predictor. Two online principal components reconstruct normalized flange force and vibration. Up to four groups estimate local support and distance to the nearest prior group.</p>
      <p>Each recorded 3×3 receptance matrix maps the same force to tip displacement at one fixed pose. Online selection reuses the offline 12 mm finite-element solutions. Both plates share the recorded datums, camera, and scale.</p>
      <p>The schematic cutter minimizes chip-space cost ({number(c.chipCost, 3)}) plus support cost ({number(c.supportCost, 3)}). The model combines this cell’s design response with its peer-trained response for a future simulated step, bounded to 0.94–1.06×. The current applied gain is {number(m.appliedGain)}×.</p>
    </details>
  </section>;
}
