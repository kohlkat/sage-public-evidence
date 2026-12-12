"use client";

import { useEffect, useRef, useState } from "react";
import { armView, drawArmMeshFallback, mountArmMesh } from "./arm-transfer-mesh";
import styles from "./arm-load-transfer.module.css";

const recordUrl = "/data/sage-public-arm-load-transfer-v1.json";
const operationNames = { "edge-entry": "Edge entry", "slot-clearing": "Slot clearing", "wall-finishing": "Wall finishing" };
const designNames = { "slot-only": "Slot only", "all-operations": "All three cuts" };
const palette = [[0.88, 0.70, 0.50], [0.54, 0.80, 0.83]];
const traces = ["#e5b578", "#87cdd5"];
const cameras = [["oblique", "Oblique"], ["side", "Side"], ["section", "Section"]];
const magnitude = (v) => Math.hypot(...v);
const displacement = (mm) => (mm * 1000).toFixed(1) + " µm";

function measure(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.max(1, Math.round(width * ratio));
  const pixelHeight = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  return { width, height };
}

export function ArmDesignMesh({ design, color, hardpoints, force, camera, sampleDisplacement, material }) {
  const ref = useRef(null);
  const stage = useRef(null);
  const renderer = useRef(null);
  const [fallback, setFallback] = useState(false);
  const [frame, setFrame] = useState(null);

  useEffect(() => {
    if (fallback) return;
    const canvas = ref.current;
    const mounted = mountArmMesh(canvas, design, color);
    if (!mounted) setFallback(true);
    renderer.current = mounted;
    const lost = (event) => { event.preventDefault(); setFallback(true); };
    canvas.addEventListener("webglcontextlost", lost);
    return () => {
      renderer.current = null;
      mounted?.dispose();
      canvas.removeEventListener("webglcontextlost", lost);
    };
  }, [design, color, fallback]);

  useEffect(() => {
    function draw() {
      const canvas = ref.current;
      const { width, height } = measure(canvas);
      if (!width || !height) return;
      const view = armView(hardpoints, camera, width, height);
      if (fallback) drawArmMeshFallback(canvas, design, view, width, height, color);
      else renderer.current?.draw(view);
      setFrame(view);
    }
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(stage.current);
    return () => resize.disconnect();
  }, [camera, color, design, fallback, hardpoints]);

  let arrow = null;
  if (frame && magnitude(force) > 0.01) {
    const [x, y] = frame.project(hardpoints.flange);
    const tip = frame.project(hardpoints.flange.map((position, axis) => position + force[axis] * 0.6));
    const dx = tip[0] - x;
    const dy = tip[1] - y;
    const width = Math.hypot(dx, dy);
    if (width >= 3) arrow = { left: x, top: y, width, transform: `rotate(${Math.atan2(dy, dx)}rad)` };
  }

  return (
    <div className={styles.design}>
      <div ref={stage} className={styles.meshStage}>
        <canvas key={fallback ? "fallback" : "webgl"} ref={ref} role="img" aria-label={designNames[design.id] + (camera === "section" ? " density surface cut at the lateral midplane" : " density surface in the fixed arm pose")} />
        {frame && ["shoulder", "elbow", "wrist", "flange"].map((key) => {
          const [left, top] = frame.project(hardpoints[key]);
          return <span key={key} className={styles.hardpoint} style={{ left, top }} aria-hidden="true" />;
        })}
        {arrow && <span className={styles.forceArrow} style={arrow} aria-hidden="true" />}
      </div>
      <div className={styles.designCaption}>
        <span><i aria-hidden="true" style={{ background: material }} />{designNames[design.id]}</span>
        <strong>{displacement(sampleDisplacement)}</strong>
      </div>
    </div>
  );
}

function Trace({ values, sample }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    function draw() {
      const { width, height } = measure(canvas);
      if (!width || !height) return;
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const max = Math.max(1, Math.ceil(Math.max(...values.flat()) * 1000 / 10) * 10);
      const top = 13, bottom = height - 16, left = 38, right = width - 12;
      const x = (index) => left + index / (values[0].length - 1) * (right - left);
      const y = (micrometers) => bottom - micrometers / max * (bottom - top);
      ctx.font = "10px ui-monospace, monospace";
      ctx.fillStyle = "#9facaf";
      ctx.strokeStyle = "#36484b";
      ctx.lineWidth = 1;
      for (const value of [max, max / 2, 0]) {
        ctx.fillText(String(value), 5, y(value) + 3);
        ctx.beginPath(); ctx.moveTo(left, y(value)); ctx.lineTo(right, y(value)); ctx.stroke();
      }
      ctx.strokeStyle = "#aebfc2";
      ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(x(sample), top); ctx.lineTo(x(sample), bottom); ctx.stroke();
      ctx.setLineDash([]);
      values.forEach((series, i) => {
        ctx.strokeStyle = traces[i]; ctx.lineWidth = 1.8;
        ctx.beginPath();
        series.forEach((v, index) => {
          if (index === 0) ctx.moveTo(x(index), y(v * 1000));
          else ctx.lineTo(x(index), y(v * 1000));
        });
        ctx.stroke();
        ctx.fillStyle = traces[i];
        ctx.beginPath(); ctx.arc(x(sample), y(series[sample] * 1000), 3, 0, 2 * Math.PI); ctx.fill();
      });
    }
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    return () => resize.disconnect();
  }, [values, sample]);

  return <canvas ref={ref} className={styles.trace} role="img" aria-label={"Flange displacement over one revolution. The slot design peaks at " + displacement(Math.max(...values[0])) + ". The three-cut design peaks at " + displacement(Math.max(...values[1])) + "."} />;
}

function peakSample(record, id) {
  const result = record.designs[1].results.find((row) => row.operation === id);
  return result.compliance_n_mm.indexOf(Math.max(...result.compliance_n_mm));
}

function initialLoad(record) {
  const params = new URLSearchParams(window.location.search);
  const operation = record.operations.find(({ id }) => id === params.get("cut")) ?? record.operations.find(({ id }) => id === "wall-finishing");
  const rawSample = params.get("sample");
  const sample = rawSample === null ? -1 : Number(rawSample);
  return {
    operation: operation.id,
    sample: Number.isInteger(sample) && sample >= 0 && sample < operation.forces_n.length ? sample : peakSample(record, operation.id),
  };
}

function Comparison({ record }) {
  const [initial] = useState(() => initialLoad(record));
  const [operationId, setOperationId] = useState(initial.operation);
  const [camera, setCamera] = useState("oblique");
  const [sample, setSample] = useState(initial.sample);
  const [playing, setPlaying] = useState(false);
  const operation = record.operations.find(({ id }) => id === operationId);
  const { forces_n: forces } = operation;
  const results = record.designs.map((design) => design.results.find(({ operation }) => operation === operationId));
  const values = results.map((result) => result.flange_displacement_mm.map(magnitude));
  const totalCompliance = results.map((result) => result.compliance_n_mm.reduce((sum, value) => sum + value, 0));
  const change = Math.round(100 * (totalCompliance[1] / totalCompliance[0] - 1));
  const force = forces[sample];

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setSample((index) => (index + 1) % forces.length), 83);
    return () => clearInterval(timer);
  }, [forces.length, playing]);

  return (
    <div className={styles.instrument}>
      <div className={styles.toolbar}>
        <div className={styles.switches} role="group" aria-label="Milling operation">
          {record.operations.map(({ id }) => <button type="button" key={id} aria-pressed={operationId === id} onClick={() => { setOperationId(id); setSample(peakSample(record, id)); setPlaying(false); }}>{operationNames[id]}</button>)}
        </div>
        <div className={styles.cameras} role="group" aria-label="Fixed camera angle">
          {cameras.map(([id, name]) => <button type="button" key={id} aria-pressed={camera === id} onClick={() => setCamera(id)}>{name}</button>)}
        </div>
      </div>
      <div className={styles.meshPair}>
        {record.designs.map((design, i) => <ArmDesignMesh key={design.id} design={design} color={palette[i]} hardpoints={record.hardpoints_mm} force={force} camera={camera} sampleDisplacement={values[i][sample]} material={traces[i]} />)}
      </div>
      <div className={styles.traceArea}>
        <div className={styles.traceHeader}>
          <span>Flange displacement · µm</span>
          <span>Applied load {magnitude(force).toFixed(0)} N</span>
        </div>
        <Trace values={values} sample={sample} />
        <div className={styles.scrub}>
          <button type="button" onClick={() => setPlaying(!playing)}>{playing ? "Pause sweep" : "Play sweep"}</button>
          <input aria-label="Spindle angle" aria-valuetext={`${Math.round(sample * 360 / forces.length)} degrees`} type="range" value={sample} min={0} max={forces.length - 1} onChange={(event) => { setPlaying(false); setSample(Number(event.target.value)); }} />
          <output aria-hidden="true">{Math.round(sample * 360 / forces.length)}°</output>
        </div>
        <p className={styles.readout}>{change === 0 ? "Both designs have similar mean compliance." : `The three-cut design has ${Math.abs(change)}% ${change < 0 ? "lower" : "higher"} mean compliance for ${operationNames[operationId].toLowerCase()}.`}</p>
      </div>
    </div>
  );
}

function ResearchNotes() {
  return (
    <details className={styles.research}>
      <summary>Research behind the study</summary>
      <dl>
        <div><dt>Test beyond the design load</dt><dd>SGLDBench evaluates several 3D material layouts on shared meshes and varied loads. SAGE applies that comparison to two equal-material arm designs. <a href="https://arxiv.org/abs/2501.03068">Wang et al., 2025</a></dd></div>
        <div><dt>Resolve finer details</dt><dd>TOF3D uses matrix-free multigrid to run finer Hex8 grids on consumer GPUs. Its authors check round-off and compare the solver against Ansys. <a href="https://arxiv.org/abs/2611.12027">Pedrini et al., 2026 preprint</a></dd></div>
        <div><dt>Couple structure and actuation</dt><dd>A recent manipulator study feeds motor, gear and screw package mass back into the structural search. That matters when the internals themselves are design variables. <a href="https://arxiv.org/abs/2610.36996">Bahari et al., 2026 preprint</a></dd></div>
        <div><dt>Design for cutter access</dt><dd>Trimmed neural fields can steer optimized surfaces toward geometry that a cutter can reach and efficiently mill. <a href="https://arxiv.org/abs/2610.15301">Chen and Kara, 2026 preprint</a></dd></div>
        <div><dt>Account for machining dynamics</dt><dd>Robot posture and tool flexibility can both affect milling chatter. The comparison above uses a fixed pose and quasi-static loads. <a href="https://www.sciencedirect.com/science/article/pii/S0890695526000349">Robotic machining dynamics review, 2026</a></dd></div>
      </dl>
    </details>
  );
}

export function ArmLoadTransfer() {
  const ref = useRef(null);
  const [record, setRecord] = useState(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      setVisible(true);
    }, { rootMargin: "360px 0px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const abort = new AbortController();
    fetch(recordUrl, { signal: abort.signal }).then((response) => {
      if (!response.ok) throw new Error("Load comparison unavailable");
      return response.json();
    }).then(setRecord).catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [visible]);

  return (
    <section ref={ref} id="arm-load-transfer" className={styles.section} aria-labelledby="arm-transfer-heading">
      <header className={styles.heading}>
        <h3 id="arm-transfer-heading">Structural response across cuts</h3>
        <p>Two meshes, one built for slot clearing and one for three cuts. Both use a 50% material budget at the same pose.</p>
      </header>
      {record ? <Comparison record={record} /> : <div className={styles.placeholder} role="status">{failed ? "The comparison could not load." : "Loading density meshes…"}</div>}
      <div className={styles.notes}>
        <p><strong>SIMULATED</strong> · Synthetic loads over one revolution. Quasi-static link structure, 20 mm Hex8 grid.</p>
        <a href={recordUrl} download>Download solver record</a>
      </div>
      <ResearchNotes />
    </section>
  );
}
