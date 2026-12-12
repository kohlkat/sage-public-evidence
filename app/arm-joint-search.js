"use client";

import { useEffect, useRef, useState } from "react";
import { ArmJointPackage } from "./arm-joint-package";
import { armView, drawArmMeshFallback } from "./arm-transfer-mesh";
import styles from "./arm-joint-search.module.css";

const recordUrl = "/data/sage-public-arm-joint-search-v1.json";
const linkRecordUrl = "/data/sage-public-arm-load-transfer-v1.json";
const joints = [
  ["shoulder", "Shoulder"],
  ["elbow", "Elbow"],
  ["wrist", "Wrist"],
];
const selections = [
  ["lightest", "Lightest"],
  ["balanced", "Balanced"],
  ["stiffest", "Least deflection"],
];
const cuts = {
  "edge-entry": "Edge entry",
  "slot-clearing": "Slot clearing",
  "wall-finishing": "Wall finishing",
};
const links = {
  "slot-only": "Slot-only mesh",
  "all-operations": "Three-cut mesh",
};
const formatMicrons = (mm) => Math.round(mm * 1000) + " µm";

function Frontier({ points, feasible, active, select }) {
  const ref = useRef(null);
  const positions = useRef([]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    function paint() {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const density = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(width * density);
      const h = Math.round(height * density);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const plot = {
        left: 44,
        right: width - 17,
        top: 14,
        bottom: height - 26,
      };
      const masses = feasible.map((point) => point.mass_kg);
      const displacements = feasible.map((point) => point.peak_mm * 1000);
      const firstMass = Math.floor(Math.min(...masses)) - 1;
      const lastMass = Math.ceil(Math.max(...masses)) + 1;
      const firstDisplacement = Math.max(
        0,
        Math.floor(Math.min(...displacements) / 50) * 50 - 25,
      );
      const lastDisplacement =
        Math.ceil(Math.max(...displacements) / 50) * 50 + 25;
      const x = (kg) =>
        plot.left +
        ((kg - firstMass) / (lastMass - firstMass)) * (plot.right - plot.left);
      const y = (microns) =>
        plot.bottom -
        ((microns - firstDisplacement) /
          (lastDisplacement - firstDisplacement)) *
          (plot.bottom - plot.top);
      ctx.fillStyle = "#a1b2b7";
      ctx.font = "11px ui-monospace, monospace";
      ctx.strokeStyle = "#3b4b51";
      ctx.lineWidth = 1;
      for (const fraction of [0, 0.5, 1]) {
        const displacement =
          firstDisplacement + fraction * (lastDisplacement - firstDisplacement);
        ctx.textAlign = "right";
        ctx.fillText(
          String(Math.round(displacement)),
          plot.left - 8,
          y(displacement) + 4,
        );
        ctx.beginPath();
        ctx.moveTo(plot.left, y(displacement));
        ctx.lineTo(plot.right, y(displacement));
        ctx.stroke();
        const mass = firstMass + fraction * (lastMass - firstMass);
        ctx.textAlign = "center";
        ctx.fillText(mass.toFixed(1), x(mass), plot.bottom + 17);
      }
      ctx.fillStyle = "#658086";
      for (const point of feasible) {
        ctx.beginPath();
        ctx.arc(x(point.mass_kg), y(point.peak_mm * 1000), 2, 0, Math.PI * 2);
        ctx.fill();
      }
      positions.current = points.map((point) => ({
        id: point.id,
        x: x(point.mass_kg),
        y: y(point.peak_mm * 1000),
      }));
      ctx.strokeStyle = "#72969a";
      ctx.beginPath();
      positions.current.forEach((p, i) =>
        i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
      );
      ctx.stroke();
      for (const p of positions.current) {
        ctx.fillStyle = p.id === active ? "#f2c68d" : "#9dc4c6";
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.id === active ? 5 : 2.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [points, feasible, active]);

  function selectPoint(event) {
    const rect = ref.current.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    let closest = null;
    let distance = 19;
    for (const point of positions.current) {
      const offset = Math.hypot(point.x - x, point.y - y);
      if (offset < distance) {
        closest = point;
        distance = offset;
      }
    }
    if (closest) select(closest.id);
  }

  return (
    <canvas
      ref={ref}
      onClick={selectPoint}
      role="img"
      className={styles.frontier}
      aria-label="Mass and worst flange deflection for feasible layouts. Use the solution slider to explore the Pareto frontier."
    />
  );
}

function LinkPreview({ data, id }) {
  const ref = useRef(null);
  useEffect(() => {
    const design = data.designs.find((mesh) => mesh.id === id);
    const view = armView(data.hardpoints_mm, "oblique", 97, 44);
    drawArmMeshFallback(ref.current, design, view, 97, 44, [0.53, 0.81, 0.84]);
  }, [data, id]);
  return (
    <canvas
      className={styles.linkPreview}
      ref={ref}
      width="194"
      height="88"
      aria-hidden="true"
    />
  );
}

function JointBench({ record, linkData }) {
  const [active, setActive] = useState(record.selections.balanced);
  const [joint, setJoint] = useState("elbow");
  const [mode, setMode] = useState("section");
  const [requested] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const operation = params.get("cut");
    const sample = params.has("sample") ? Number(params.get("sample")) : -1;
    return { cut: Object.hasOwn(cuts, operation) ? operation : "worst", sample: Number.isInteger(sample) && sample >= 0 ? sample : -1 };
  });
  const [cut, setCut] = useState(requested.cut);
  const index = record.pareto.findIndex(({ id }) => id === active);
  const result = record.pareto[index];
  const pack = record.packages[result.package_ids[joint]];
  const operation = cut === "worst" ? result.peak_operation : cut;
  const response = result.operations[operation];
  const sample = cut === requested.cut ? requested.sample : -1;
  const force = linkData?.operations.find(({ id }) => id === operation)?.forces_n[sample];
  const structure = linkData?.designs.find(({ id }) => id === result.link_design)?.results
    .find(({ operation: name }) => name === operation)?.flange_displacement_mm[sample];
  const exact = force && structure && cut !== "worst";
  const total = exact ? result.total_flange_compliance_mm_per_n.map((row) =>
    row.reduce((value, coefficient, axis) => value + coefficient * force[axis], 0)) : null;
  const displayed = total ? {
    total: Math.hypot(...total), structure: Math.hypot(...structure),
    joints: Math.hypot(...total.map((value, axis) => value - structure[axis])),
  } : { total: response.peak_mm, structure: response.peak_structure_mm, joints: response.peak_joints_mm };

  function choose(id) {
    const next = record.pareto.find((layout) => layout.id === id);
    if (next.package_ids[joint] === result.package_ids[joint]) {
      const changed = joints.find(
        ([key]) => next.package_ids[key] !== result.package_ids[key],
      );
      if (changed) setJoint(changed[0]);
    }
    setActive(id);
  }

  return (
    <div className={styles.instrument}>
      <div
        className={styles.selections}
        role="group"
        aria-label="Design selection"
      >
        {selections.map(([key, name]) => (
          <button
            key={key}
            type="button"
            aria-pressed={active === record.selections[key]}
            onClick={() => choose(record.selections[key])}
          >
            {name}
          </button>
        ))}
        <span className={styles.disclosure}>SIMULATED</span>
      </div>
      <div className={styles.stage}>
        <div className={styles.hardware}>
          <div className={styles.hardwareToolbar}>
            <div role="group" aria-label="Joint to inspect">
              {joints.map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={joint === id}
                  onClick={() => setJoint(id)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Joint package view">
              <button
                type="button"
                aria-pressed={mode === "section"}
                onClick={() => setMode("section")}
              >
                Section
              </button>
              <button
                type="button"
                aria-pressed={mode === "exterior"}
                onClick={() => setMode("exterior")}
              >
                Exterior
              </button>
            </div>
          </div>
          <ArmJointPackage joint={joint} packageSpec={pack} mode={mode} />
          <dl className={styles.specs}>
            <div>
              <dt>Bearing span</dt>
              <dd>{pack.bearing_span_mm} mm</dd>
            </div>
            <div>
              <dt>Reduction</dt>
              <dd>{pack.ratio}:1</dd>
            </div>
            <div>
              <dt>Package mass</dt>
              <dd>{pack.mass_kg.toFixed(1)} kg</dd>
            </div>
          </dl>
        </div>
        <div className={styles.response}>
          <div className={styles.plotLabels}>
            <span>Worst flange deflection · µm</span>
            <span>Mass · kg</span>
          </div>
          <Frontier
            points={record.pareto}
            feasible={record.feasible_points}
            active={active}
            select={choose}
          />
          <input
            className={styles.solution}
            type="range"
            min={0}
            max={Math.max(1, record.pareto.length - 1)}
            disabled={record.pareto.length < 2}
            value={index}
            aria-label="Explore mass and deflection tradeoff"
            aria-valuetext={`${result.mass_kg.toFixed(1)} kilograms, ${formatMicrons(result.peak_mm)} peak flange deflection`}
            onChange={(event) =>
              choose(record.pareto[Number(event.target.value)].id)
            }
          />
          <div className={styles.masses}>
            <span>
              {linkData && (
                <LinkPreview data={linkData} id={result.link_design} />
              )}
              {links[result.link_design]}
            </span>
            <strong>{result.mass_kg.toFixed(1)} kg</strong>
          </div>
          <label className={styles.cutSelect}>
            <span>Load case</span>
            <select
              value={cut}
              onChange={(event) => setCut(event.target.value)}
            >
              <option value="worst">Worst of three cuts</option>
              {Object.entries(cuts).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.peak} data-load-sample={exact ? sample : undefined}>
            <div>
              <span>{cuts[operation]} {exact ? `· sample ${sample + 1}` : "peak"}</span>
              <strong>{formatMicrons(displayed.total)}</strong>
            </div>
            <p>
              Links {formatMicrons(displayed.structure)}{" "}· joints {formatMicrons(displayed.joints)}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ArmJointSearch() {
  const ref = useRef(null);
  const [record, setRecord] = useState(null);
  const [failed, setFailed] = useState(false);
  const [linkData, setLinkData] = useState(null);

  useEffect(() => {
    const abort = new AbortController();
    const section = ref.current;
    const anchorFrame = window.location.hash === "#arm-joint-search"
      ? requestAnimationFrame(() => section.scrollIntoView({ block: "start", behavior: "instant" }))
      : null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        fetch(recordUrl, { signal: abort.signal })
          .then((response) => {
            if (!response.ok) throw new Error("Joint search unavailable");
            return response.json();
          })
          .then(setRecord)
          .catch(() => {
            if (!abort.signal.aborted) setFailed(true);
          });
        fetch(linkRecordUrl, { signal: abort.signal, cache: "force-cache" })
          .then((response) => {
            if (response.ok) return response.json();
          })
          .then((value) => {
            if (value) setLinkData(value);
          })
          .catch(() => {});
      },
      { rootMargin: "380px 0px" },
    );
    observer.observe(section);
    return () => {
      if (anchorFrame !== null) cancelAnimationFrame(anchorFrame);
      observer.disconnect();
      abort.abort();
    };
  }, []);

  return (
    <section
      ref={ref}
      id="arm-joint-search"
      className={styles.section}
      aria-labelledby="arm-joint-search-heading"
    >
      <header className={styles.heading}>
        <h3 id="arm-joint-search-heading">Joint hardware search</h3>
        <p>
          The arm stays in one pose while the search pairs solved link meshes
          with different reducers, motors, and bearing spans.
        </p>
      </header>
      {record ? (
        <JointBench record={record} linkData={linkData} />
      ) : (
        <div className={styles.pending} role="status">
          {failed
            ? "The joint search could not load."
            : "Loading joint layouts…"}
        </div>
      )}
      <div className={styles.note}>
        <p>
          Quasi-static cutting loads and assumed joint stiffness.{" "}
          {record &&
            `${record.feasible_candidates.toLocaleString("en-US")} of ${record.total_candidates.toLocaleString("en-US")} combinations passed the cut-load and envelope checks.`}
        </p>
        <a href={recordUrl} download>
          Download search record
        </a>
      </div>
      <details className={styles.method}>
        <summary>Model and research</summary>
        <p>
          Linear springs with assumed stiffness values represent bearing and
          drivetrain flex alongside previously solved link meshes. The section
          shows generic hardware at each package’s nominal dimensions.
        </p>
        <p>
          Estimated mass ranks the layouts. Capacity checks use cutting loads
          alone at the fixed pose. The two displacement components are vector
          magnitudes at the same sample. The balanced option is closest to the
          ideal after normalizing mass and deflection over the frontier.
        </p>
        <p>
          Joint stiffness maps to flange motion through the pose Jacobian.
          Published co-design work uses hardware package selection to feed mass
          back into the structural design.{" "}
          <a href="https://www.sciencedirect.com/science/article/pii/S0736584511000342">
            Joint stiffness identification
          </a>{" "}
          ·{" "}
          <a href="https://arxiv.org/abs/2610.36996">
            Structure–actuation co-design
          </a>
        </p>
      </details>
    </section>
  );
}
