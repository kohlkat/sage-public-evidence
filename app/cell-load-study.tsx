"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { drawArmMeshFallback, mountArmMesh } from "./arm-transfer-mesh";
import styles from "./cell-load-study.module.css";

type Grid = 12 | 16;
const gridRecords: Record<Grid, string> = {
  12: "/data/sage-public-cell-load-path-12mm-v1.json",
  16: "/data/sage-public-cell-load-path-v1.json",
};
const refinementUrl = "/data/sage-public-arm-grid-refinement-v1.json";
type Vec = [number, number, number];
type CellId = number | string;
type Cell = { id: CellId; kind: string };
type Mesh = { vertices_mm: Vec[]; faces: number[][] };
const jointNames = ["shoulder", "elbow", "wrist"] as const;
type JointName = typeof jointNames[number];
type JointInterface = { boreRadiusMm: number; outerRadiusMm: number; axialExtentsMm: [number, number] };
type Sleeve = { innerRadiusMm: number; outerRadiusMm: number; zMinMm: number; zMaxMm: number; nominalInnerRadiusMm?: number; nominalWallMm?: number };
type RollingElements = { shape: "ball" | "roller"; pitchRadiusMm: number; radiusMm: number; axialLengthMm: number };
type Bearing = { centerZMm: number; widthMm: number; innerRadiusMm: number; outerRadiusMm: number; innerRaceOuterRadiusMm: number; outerRaceInnerRadiusMm: number; rollingElements?: RollingElements };
type Joint = { id: JointName; selectedSpanMm: number; shaft: Sleeve; housing: Sleeve; bearings: Bearing[]; retainingRings?: Sleeve[]; outputFlange?: Sleeve };
type Plates = { solid: string; section: string };
type PlateView = { width: number; height: number; pxPerMm: number; center: Vec };
type ShaftState = "initial" | "selected";
type SearchStage = { iteration: number; mesh: Mesh; sectionMesh: Mesh; volumeFraction: number; plates?: Plates; packageState?: string };
type Design = {
  id: string; label: string; mesh: Mesh; sectionMesh: Mesh; searchStages: SearchStage[];
  metrics: { iteration: number; volume_fraction: number }; plates?: Plates; packageState?: string; trainingPackets?: { cell: CellId; fusionFrame: number }[]; joints?: Joint[]; nominalJoints?: Joint[];
};
type Receipt = {
  cell: CellId; sourceFrame: number; edgeFrame: number; fusionFrame: number;
  operation: string; cutId: string; cycle: number; forceN: Vec; spindleA: number; vibrationG: number;
};
type Study = {
  schema: string; evidenceClass: string; physicalAuthority: string; observedSampleCount: number;
  grid: { step_mm: Grid }; solver: { element_count: number }; sensorSha256: string;
  fps: number; frameCount: number; cells: Cell[]; receipts: Receipt[]; designs: Design[];
  plateView?: PlateView;
  jointInterfaces?: Record<JointName, JointInterface>;
  benchmark?: { unit: string; score: { rmse: { local: number; adaptive: number } } };
  postDecision?: { overall: { packetCount: number; selectedWins: number; selectedLosses: number; ties: number } };
  hardpoints: Record<"shoulder" | "elbow" | "wrist" | "flange", Vec>;
  decision: {
    cell: CellId; sourceFrame: number; edgeFrame: number; fusionFrame: number; decisionFrame: number;
    evaluations: { designId: string; displacementUm: number }[]; selectedDesignId: string; baselineDesignId: string;
  };
};
type GridResult = {
  gridStepMm: number; elementCount: number; selectedDesignId: string;
  candidates: { designId: string; displacementUm: number }[];
  laterLoads: { packetCount: number; selectedWins: number; selectedLosses: number; ties: number };
};
type Refinement = {
  schema: string; evidenceClass: string; physicalAuthority: string; observedSampleCount: number; sensorSha256: string;
  heldOutPacket: { cell: CellId; sourceFrame: number; fusionFrame: number }; rows: GridResult[];
};

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const right: Vec = [Math.cos(0.43), 0, -Math.sin(0.43)];
const front: Vec = [Math.sin(0.43) * Math.cos(0.27), Math.sin(0.27), Math.cos(0.43) * Math.cos(0.27)];
const up: Vec = [-Math.sin(0.43) * Math.sin(0.27), Math.cos(0.27), -Math.cos(0.43) * Math.sin(0.27)];
const surfaceColor = [0.38, 0.59, 0.64];
const hardpointNames = ["shoulder", "elbow", "wrist", "flange"] as const;
const cellName = (id: CellId) => /^\d+$/.test(String(id)) ? "Cell " + String(id).padStart(2, "0") : String(id);
const operationName = (value: string) => value.replace(/[-_]/g, " ");
const sameCell = (a: CellId, b: CellId) => String(a) === String(b);
const number = (value: number, decimals: number) => value.toFixed(decimals);

function meshBounds(study: Study) {
  if (study.plateView) {
    const { center, pxPerMm, width, height } = study.plateView;
    const x = dot(center, right), y = dot(center, up);
    const halfWidth = width / (2 * pxPerMm), halfHeight = height / (2 * pxPerMm);
    return { left: x - halfWidth, right: x + halfWidth, top: y + halfHeight, bottom: y - halfHeight };
  }
  const bounds = { left: Infinity, right: -Infinity, top: -Infinity, bottom: Infinity };
  function include(vertex: Vec) {
    const x = dot(vertex, right), y = dot(vertex, up);
    bounds.left = Math.min(bounds.left, x);
    bounds.right = Math.max(bounds.right, x);
    bounds.bottom = Math.min(bounds.bottom, y);
    bounds.top = Math.max(bounds.top, y);
  }
  for (const design of study.designs) {
    design.mesh.vertices_mm.forEach(include);
    design.sectionMesh.vertices_mm.forEach(include);
    for (const stage of design.searchStages) stage.mesh.vertices_mm.forEach(include);
  }
  Object.values(study.hardpoints).forEach(include);
  return bounds;
}

function meshView(bounds: ReturnType<typeof meshBounds>, width: number, height: number) {
  const xMid = (bounds.left + bounds.right) / 2, yMid = (bounds.top + bounds.bottom) / 2;
  const center: Vec = [0, 1, 2].map(i => right[i] * xMid + up[i] * yMid) as Vec;
  const px = Math.min((width - Math.min(96, width * 0.19)) / Math.max(1, bounds.right - bounds.left),
    (height - 62) / Math.max(1, bounds.top - bounds.bottom));
  function project(v: Vec): [number, number] {
    return [width / 2 + (dot(v, right) - xMid) * px, height / 2 - (dot(v, up) - yMid) * px];
  }
  return { center, right, up, front, px, scale: [2 * px / width, 2 * px / height], project, section: false };
}

function ModelPlate({ mesh, bounds, hardpoints, label, force, capture, plateView, joint }: {
  mesh: Mesh; bounds: ReturnType<typeof meshBounds>; hardpoints: Study["hardpoints"]; label: string; force?: Vec;
  capture?: string; plateView?: PlateView; joint?: JointName;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [software, setSoftware] = useState(false);
  const [view, setView] = useState<ReturnType<typeof meshView> | null>(null);
  const [loadedCapture, setLoadedCapture] = useState<string | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = software ? null : mountArmMesh(canvas, mesh, surfaceColor);
    if (!software && !renderer) { setSoftware(true); return; }
    function draw() {
      if (!canvas) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      const next = meshView(bounds, width, height);
      if (renderer) renderer.draw(next);
      else drawArmMeshFallback(canvas, mesh, next, width, height, surfaceColor);
      setView(next);
    }
    function lost(event: Event) { event.preventDefault(); setSoftware(true); }
    canvas.addEventListener("webglcontextlost", lost);
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => {
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      renderer?.dispose();
    };
  }, [mesh, bounds, software]);

  const direction = force && Math.hypot(...force) > 0 ? [dot(force, right), -dot(force, up)] : null;
  const flange = view?.project(hardpoints.flange);
  const scaleMm = view && view.px * 100 < 98 ? 100 : 50;
  const plateOrigin = view && plateView && view.project(plateView.center);
  const plateReady = Boolean(capture && loadedCapture === capture && plateOrigin && plateView);
  return <div className={styles.plate}>
    <canvas ref={canvasRef} key={software ? "canvas" : "webgl"} style={{ opacity: plateReady ? 0 : 1 }} role="img" aria-label={label + " at a fixed pose, with shoulder, elbow, wrist and flange reference points."} />
    {capture && view && plateView && plateOrigin && <img key={capture} className={styles.capture} src={capture} alt="" aria-hidden="true"
      onLoad={() => setLoadedCapture(capture)} onError={() => setLoadedCapture(null)}
      style={{ opacity: plateReady ? 1 : 0, left: plateOrigin[0], top: plateOrigin[1], width: plateView.width * view.px / plateView.pxPerMm, height: plateView.height * view.px / plateView.pxPerMm }} />}
    {plateReady && <span className={styles.captureCredit}>RTX capture{joint && " · ochre marks sectioned material"}</span>}
    {view && hardpointNames.map(name => {
      const [left, top] = view.project(hardpoints[name]);
      return <span key={name} className={styles.datum} data-point={name} data-active={name === joint} style={{ left, top }} aria-hidden="true">
        <i /><b>{name}</b>
      </span>;
    })}
    {flange && direction && Math.hypot(...direction) > 0.001 && <span aria-hidden="true" className={styles.loadArrow}
      style={{ left: flange[0], top: flange[1], transform: "rotate(" + Math.atan2(direction[1], direction[0]) + "rad)" }} />}
    {view && <span className={styles.scale} aria-hidden="true"><i style={{ width: view.px * scaleMm }} />{scaleMm} mm · Y up</span>}
  </div>;
}

function JointSection({ joint: selectedJoint, nominalJoint, stageState, datum, candidates, selected, onSelect }: {
  joint: Joint; nominalJoint?: Joint; stageState: ShaftState; datum: JointInterface; candidates: Design[]; selected: JointName; onSelect: (id: JointName) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [manualShaft, setManualShaft] = useState<ShaftState | null>(null);
  const initial = useMemo(() => {
    if (nominalJoint) return nominalJoint;
    const shaft = selectedJoint.shaft;
    const bore = shaft.nominalInnerRadiusMm ?? (typeof shaft.nominalWallMm === "number" ? shaft.outerRadiusMm - shaft.nominalWallMm : undefined);
    if (bore === undefined) return null;
    const flange = selectedJoint.outputFlange;
    const initialFlange = flange && { ...flange, innerRadiusMm: flange.nominalInnerRadiusMm ??
      (flange.innerRadiusMm === shaft.innerRadiusMm ? bore : flange.innerRadiusMm) };
    return { ...selectedJoint, shaft: { ...shaft, innerRadiusMm: bore }, outputFlange: initialFlange };
  }, [nominalJoint, selectedJoint]);
  const allocation = manualShaft ?? stageState;
  const joint = allocation === "initial" && initial ? initial : selectedJoint;
  const bearings = useMemo(() => [...joint.bearings].sort((a, b) => a.centerZMm - b.centerZMm), [joint]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || bearings.length !== 2) return;
    function draw() {
      if (!canvas || !ctx) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      let minZ = datum.axialExtentsMm[0], maxZ = datum.axialExtentsMm[1];
      let maxR = datum.boreRadiusMm;
      for (const design of candidates) {
        for (const peer of [...(design.joints ?? []), ...(design.nominalJoints ?? [])].filter(j => j.id === selected)) {
          for (const part of [peer.shaft, peer.housing, ...(peer.retainingRings ?? []), ...(peer.outputFlange ? [peer.outputFlange] : [])]) {
            minZ = Math.min(minZ, part.zMinMm); maxZ = Math.max(maxZ, part.zMaxMm);
            maxR = Math.max(maxR, part.outerRadiusMm);
          }
        }
      }
      const scale = Math.min((width - 28) / (maxZ - minZ), (height - 36) / maxR);
      const x = (z: number) => width * .5 + (z - (minZ + maxZ) / 2) * scale;
      const y = (r: number) => height - 15 - r * scale;
      function material(z0: number, z1: number, inner: number, outer: number, color: string) {
        if (!ctx) return;
        ctx.fillStyle = color;
        ctx.fillRect(x(z0), y(outer), (z1 - z0) * scale, (outer - inner) * scale);
      }
      ctx.strokeStyle = "#9a7245"; ctx.setLineDash([3, 3]); ctx.beginPath();
      ctx.moveTo(x(datum.axialExtentsMm[0]), y(datum.boreRadiusMm)); ctx.lineTo(x(datum.axialExtentsMm[1]), y(datum.boreRadiusMm)); ctx.stroke();
      ctx.setLineDash([]);
      for (const [sleeve, color] of [[joint.housing, "#617477"], [joint.shaft, "#445b65"]] as const) {
        material(sleeve.zMinMm, sleeve.zMaxMm, sleeve.innerRadiusMm, sleeve.outerRadiusMm, color);
      }
      for (const part of joint.retainingRings ?? []) material(part.zMinMm, part.zMaxMm, part.innerRadiusMm, part.outerRadiusMm, "#926339");
      const flange = joint.outputFlange;
      if (flange) material(flange.zMinMm, flange.zMaxMm, flange.innerRadiusMm, flange.outerRadiusMm, "#445b65");
      for (const bearing of bearings) {
        const z0 = bearing.centerZMm - bearing.widthMm / 2, z1 = bearing.centerZMm + bearing.widthMm / 2;
        material(z0, z1, bearing.innerRadiusMm, bearing.outerRadiusMm, "#c4dcd8");
        material(z0, z1, bearing.innerRadiusMm, bearing.innerRaceOuterRadiusMm, "#147765");
        material(z0, z1, bearing.outerRaceInnerRadiusMm, bearing.outerRadiusMm, "#147765");
        const element = bearing.rollingElements;
        if (element?.shape === "ball") {
          ctx.fillStyle = "#21545a"; ctx.beginPath();
          ctx.arc(x(bearing.centerZMm), y(element.pitchRadiusMm), element.radiusMm * scale, 0, Math.PI * 2); ctx.fill();
        } else if (element?.shape === "roller") {
          material(bearing.centerZMm - element.axialLengthMm / 2, bearing.centerZMm + element.axialLengthMm / 2,
            element.pitchRadiusMm - element.radiusMm, element.pitchRadiusMm + element.radiusMm, "#21545a");
        }
        ctx.strokeStyle = "#436562"; ctx.lineWidth = 0.8;
        ctx.strokeRect(x(z0), y(bearing.outerRadiusMm), bearing.widthMm * scale, (bearing.outerRadiusMm - bearing.innerRadiusMm) * scale);
      }
      ctx.strokeStyle = "#657d80"; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(x(minZ) - 7, y(0)); ctx.lineTo(x(maxZ) + 7, y(0)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = "bold 11px ui-monospace, monospace"; ctx.fillStyle = "#174d47"; ctx.textAlign = "center";
      bearings.forEach((bearing, i) => {
        ctx.setLineDash([2, 3]); ctx.beginPath();
        ctx.moveTo(x(bearing.centerZMm), 15); ctx.lineTo(x(bearing.centerZMm), y(bearing.outerRadiusMm)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillText(i === 0 ? "A" : "B", x(bearing.centerZMm), 12);
      });
      ctx.textAlign = "right"; ctx.font = "10px ui-monospace, monospace"; ctx.fillText("+Z", x(maxZ) + 8, height - 3);
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [joint, datum, selected, candidates, bearings]);
  if (bearings.length !== 2) return null;
  const signed = (n: number) => (n > 0 ? "+" : "") + number(n, 1);
  const peerSpans = candidates.flatMap(d => {
    const part = d.joints?.find(j => j.id === selected);
    return part ? [part.selectedSpanMm] : [];
  });
  const sameSpan = peerSpans.length > 1 && peerSpans.every(span => Math.abs(span - joint.selectedSpanMm) < 1e-6) &&
    (!initial || Math.abs(initial.selectedSpanMm - selectedJoint.selectedSpanMm) < 1e-6);
  return <div className={styles.axial}>
    <div className={styles.axialHead}><strong>Joint axial section</strong>
      <select aria-label="Joint axial section" value={selected} onChange={e => onSelect(e.target.value as JointName)}>
        {jointNames.map(name => <option value={name} key={name}>{name[0].toUpperCase() + name.slice(1)}</option>)}
      </select>
    </div>
    {initial && <div className={styles.shaftMode}>
      <div><strong>Shaft allocation</strong><small>{manualShaft ? "Manual inset · offline" : "Follows stage · offline"}</small></div>
      <div className={styles.switch} role="group" aria-label="Shaft allocation in axial drawing">
        {(["initial", "selected"] as const).map(s => <button type="button" key={s} aria-pressed={allocation === s}
          onClick={() => setManualShaft(s)}>{s === "initial" ? "Initial" : "Selected"}</button>)}
      </div>
      {manualShaft && <button type="button" className={styles.follow} onClick={() => setManualShaft(null)}>Follow stage ↗</button>}
    </div>}
    <div className={styles.axialBody}>
      <canvas ref={ref} role="img" aria-label={"Schematic axial half-section of the " + selected + ". Bearing centers at " + bearings.map(b => signed(b.centerZMm)).join(" and ") + " mm along the joint axis."} />
      <div className={styles.axialData}><span>Hollow shaft bore diameter</span>
        <div className={styles.bore}>{initial && <span>Initial → selected</span>}
          <b>Ø {initial && number(2 * initial.shaft.innerRadiusMm, 1) + " → "}{number(2 * selectedJoint.shaft.innerRadiusMm, 1)} mm</b></div>
        <small className={styles.sharedSpan}>{sameSpan ? "Shared bearing span" : "Bearing span"} {number(joint.selectedSpanMm, 1)} mm</small>
        {bearings.map((bearing, i) => <small key={i}>{i === 0 ? "A" : "B"} {signed(bearing.centerZMm)} mm {bearing.rollingElements?.shape}</small>)}
      </div>
    </div>
    <div className={styles.axialNote}>Bearing layout is schematic.</div>
  </div>;
}

function SignalTrace({ rows, receipt, frameCount, frame, field, name, units, color }: {
  rows: Receipt[]; receipt?: Receipt; frameCount: number; frame: number; field: "spindleA" | "vibrationG"; name: string; units: string; color: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const range = useMemo(() => {
    let low = Infinity, high = -Infinity;
    for (const r of rows) { low = Math.min(low, r[field]); high = Math.max(high, r[field]); }
    return { low, high };
  }, [rows, field]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const points = [...rows].sort((a, b) => a.sourceFrame - b.sourceFrame);
    function draw() {
      if (!canvas || !ctx) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (!points.length) return;
      const y = (v: number) => range.low === range.high ? height / 2 : 4 + (range.high - v) * (height - 8) / (range.high - range.low);
      const x = (f: number) => 3 + f / Math.max(1, frameCount - 1) * (width - 6);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      points.forEach((r, i) => {
        if (i === 0 || r.cutId !== points[i - 1].cutId || r.cycle !== points[i - 1].cycle) ctx.moveTo(x(r.sourceFrame), y(r[field]));
        else ctx.lineTo(x(r.sourceFrame), y(r[field]));
      });
      ctx.stroke();
      for (const row of points) {
        ctx.beginPath(); ctx.arc(x(row.sourceFrame), y(row[field]), 1.7, 0, Math.PI * 2); ctx.fill();
      }
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [rows, frameCount, field, color, range]);
  return <div className={styles.signal}>
    <div><span>{name}</span><strong>{receipt ? number(receipt[field], field === "spindleA" ? 2 : 3) : "—"} <small>{units}</small></strong></div>
    <div className={styles.signalPlot}>
      <canvas ref={ref} aria-hidden="true" />
      <i style={{ left: (100 * frame / Math.max(1, frameCount - 1)) + "%" }} />
    </div>
    {rows.length > 1 && <small className={styles.range}>Range {number(range.low, field === "spindleA" ? 2 : 3)}–{number(range.high, field === "spindleA" ? 2 : 3)} {units}</small>}
  </div>;
}

type PacketNavigation = { frame: number; packetId?: string | null; onSeek: (frame: number, packetId?: string) => void };
const receiptId = (r: {cell: CellId; sourceFrame: number}) => `${r.cell}:${r.sourceFrame}`;

function LoadInstrument({ study, frame: rawFrame, packetId, onSeek, visible }: PacketNavigation & { study: Study; visible: boolean }) {
  const { decision } = study;
  const frame = Math.max(0, Math.min(study.frameCount - 1, Math.floor(rawFrame)));
  const [chosenCell, setCellId] = useState<string | null>(null);
  const earliestCell = useMemo(() => study.receipts.reduce<Receipt | undefined>((first, r) =>
    !first || r.fusionFrame < first.fusionFrame ? r : first, undefined)?.cell ?? decision.cell, [study, decision.cell]);
  const pinned = packetId ? study.receipts.find(row => receiptId(row) === packetId && row.fusionFrame <= frame) : undefined;
  const cellId = pinned ? String(pinned.cell) : chosenCell ?? String(frame < decision.decisionFrame ? earliestCell : decision.cell);
  const [section, setSection] = useState(false);
  const initialJoint = useMemo(() => {
    let name: JointName = "elbow", widestDifference = 0;
    for (const axis of jointNames) {
      const parts = study.designs.flatMap(d => d.joints?.filter(j => j.id === axis) ?? []);
      if (parts.length < 2) continue;
      const spans = parts.map(j => j.selectedSpanMm);
      const bores = parts.flatMap(j => [2 * j.shaft.innerRadiusMm, 2 * (j.shaft.nominalInnerRadiusMm ?? j.shaft.innerRadiusMm)]);
      const difference = Math.max(Math.max(...spans) - Math.min(...spans), Math.max(...bores) - Math.min(...bores));
      if (difference > widestDifference) { widestDifference = difference; name = axis; }
    }
    return name;
  }, [study]);
  const [jointId, setJointId] = useState<JointName>(initialJoint);
  const [manualDesign, setManualDesign] = useState<string | null>(null);
  const [searchStep, setSearchStep] = useState<number | null>(null);
  const [playingSearch, setPlayingSearch] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(motion.matches);
    update(); motion.addEventListener("change", update);
    return () => motion.removeEventListener("change", update);
  }, []);
  const bounds = useMemo(() => meshBounds(study), [study]);
  const allRows = useMemo(() => study.receipts.filter(r => sameCell(r.cell, cellId)).sort((a, b) => a.fusionFrame - b.fusionFrame || a.sourceFrame - b.sourceFrame), [study, cellId]);
  const receiptCount = allRows.findIndex(row => row.fusionFrame > frame);
  const end = receiptCount < 0 ? allRows.length : receiptCount;
  const received = useMemo(() => allRows.slice(0, end), [allRows, end]);
  const receipt = pinned ?? received[received.length - 1];
  const cell = study.cells.find(c => sameCell(c.id, cellId));
  const baseline = study.designs.find(d => d.id === decision.baselineDesignId)!;
  const selected = study.designs.find(d => d.id === decision.selectedDesignId)!;
  const decided = frame >= decision.decisionFrame;
  const design = study.designs.find(d => d.id === manualDesign) ?? (decided ? selected : baseline);
  const stages = useMemo(() => {
    const final = { iteration: design.metrics.iteration, mesh: design.mesh, sectionMesh: design.sectionMesh, volumeFraction: design.metrics.volume_fraction, plates: design.plates, packageState: design.packageState };
    return [...design.searchStages.filter(s => s.iteration < final.iteration), final].sort((a, b) => a.iteration - b.iteration);
  }, [design]);
  const trainEnd = useMemo(() => {
    if (!study.designs.every(d => d.trainingPackets?.length)) return Infinity;
    return Math.max(...study.designs.flatMap(d => d.trainingPackets!.map(r => r.fusionFrame)));
  }, [study]);
  const filmSearch = !reducedMotion && !decided && manualDesign === null && frame >= trainEnd && trainEnd < decision.decisionFrame;
  const filmIndex = filmSearch ? Math.floor((frame - trainEnd) * stages.length / (decision.decisionFrame - trainEnd)) : decided ? stages.length - 1 : 0;
  const index = Math.min(searchStep ?? filmIndex, stages.length - 1);
  const stage = stages[index];
  const stageState: ShaftState = stage.packageState === "selected" || stage.packageState === "optimized" ? "selected"
    : stage.packageState === "initial" || stage.packageState === "nominal" ? "initial" : index === stages.length - 1 ? "selected" : "initial";
  useEffect(() => {
    if (!study.plateView) return;
    for (const sample of stages) {
      const src = sample.plates?.[section ? "section" : "solid"];
      if (src) {
        const img = new Image();
        img.fetchPriority = "low";
        img.src = src;
      }
    }
  }, [stages, section, study.plateView]);
  useEffect(() => {
    if (!playingSearch || !visible) return;
    if (index >= stages.length - 1) { setPlayingSearch(false); return; }
    const timer = window.setTimeout(() => setSearchStep(index + 1), 950);
    return () => window.clearTimeout(timer);
  }, [playingSearch, visible, index, stages.length]);
  const force = sameCell(cellId, decision.cell) ? receipt?.forceN : undefined;
  const mesh = section ? stage.sectionMesh : stage.mesh;
  const joint = design.joints?.find(j => j.id === jointId);
  const datum = study.jointInterfaces?.[jointId];
  const metrics = decision.evaluations;
  const trainingCells = [...new Set(design.trainingPackets?.map(p => cellName(p.cell)) ?? [])];
  const later = study.postDecision?.overall;
  const errors = study.benchmark?.score.rmse;
  function seekDecision() {
    setCellId(String(decision.cell));
    followFilm(); onSeek(decision.decisionFrame, receiptId(decision));
  }
  function followFilm() {
    setPlayingSearch(false); setSearchStep(null); setManualDesign(null);
  }
  function seekPacket(packet: Receipt) {
    onSeek(packet.fusionFrame, receiptId(packet));
  }
  function toggleSearch() {
    if (playingSearch) { setPlayingSearch(false); return; }
    setManualDesign(design.id);
    setSearchStep(index === stages.length - 1 ? 0 : index);
    setPlayingSearch(true);
  }
  return <div hidden={!visible}>
    <div className={styles.body}>
      <div className={styles.drawing}>
        <div className={styles.drawingBar}>
          <div><span className={styles.eyebrow}>{trainingCells.length ? trainingCells.join(", ") + " training → " : ""}{cellName(decision.cell)} · fixed pose</span><h3>{design.label}</h3></div>
          <div className={styles.switch} role="group" aria-label="Mesh view">
            <button type="button" aria-pressed={!section} onClick={() => setSection(false)}>Solid</button>
            <button type="button" aria-pressed={section} onClick={() => setSection(true)}>{datum ? "Structural section" : "Midplane"}</button>
          </div>
        </div>
        <ModelPlate key={study.grid.step_mm} mesh={mesh} bounds={bounds} hardpoints={study.hardpoints} label={design.label + (section ? ", midplane section" : ", solid surface")} force={force}
          capture={stage.plates?.[section ? "section" : "solid"]} plateView={study.plateView} joint={section && joint && datum ? jointId : undefined} />
        <div className={styles.drawingFoot}><span>{section ? "Internal material · midplane" : "External surface"} · {mesh.faces.length.toLocaleString("en-US")} triangles</span>
          {force && Math.hypot(...force) > 0 && <span className={styles.forceKey}>Flange force direction</span>}
        </div>
        {section && joint && datum && <JointSection joint={joint} nominalJoint={design.nominalJoints?.find(j => j.id === jointId)}
          stageState={stageState} datum={datum} candidates={study.designs} selected={jointId} onSelect={setJointId} />}
        <div className={styles.search}>
          <div className={styles.searchHead}><strong>Recorded design search</strong><span>{searchStep !== null ? "Manual replay · offline" : filmSearch ? "Film-synced replay · offline" : decided ? "Final candidate geometry" : "Initial reference geometry"}</span></div>
          <div className={styles.transport}>
            <button type="button" onClick={toggleSearch} disabled={stages.length < 2}>{playingSearch ? "Pause" : "Play search"}</button>
            <input type="range" aria-label="Recorded optimizer iteration" aria-valuetext={"Iteration " + stage.iteration} min={0} max={stages.length - 1} step={1} value={index}
              disabled={stages.length < 2} onChange={e => { setManualDesign(design.id); setPlayingSearch(false); setSearchStep(Number(e.target.value)); }} />
            <output>Iter {stage.iteration}</output>
          </div>
          {(searchStep !== null || manualDesign !== null) && <button type="button" className={styles.follow} onClick={followFilm}>Follow film frame ↗</button>}
        </div>
      </div>
      <div className={styles.telemetry}>
        <div className={styles.telemetryHead}><h3>Packet telemetry</h3>
          <select aria-label="Telemetry cell" value={cellId} onChange={e => { setCellId(e.target.value); onSeek(frame); }}>
            {study.cells.map(cell => <option key={cell.id} value={String(cell.id)}>{cellName(cell.id)} · {cell.kind}</option>)}
          </select>
        </div>
        <div className={styles.packetLine}><strong>{receipt ? operationName(receipt.operation) : "Awaiting first admission"}</strong><span>Film F{frame}</span></div>
        <SignalTrace name="Spindle current" units="A" field="spindleA" color="#a5e7d2" rows={received} receipt={receipt} frame={frame} frameCount={study.frameCount} />
        <SignalTrace name="Head vibration" units="g RMS" field="vibrationG" color="#e6b574" rows={received} receipt={receipt} frame={frame} frameCount={study.frameCount} />
        <div className={styles.forceTitle}>{cell?.kind.toLowerCase() === "robot" ? "Arm-frame force" : "Simulated force"} <span>N</span></div>
        <dl className={styles.loads}>{["X", "Y", "Z"].map((axis, i) => <div key={axis}><dt>{axis}</dt><dd>{receipt ? number(receipt.forceN[i], 1) : "—"}</dd></div>)}</dl>
        {receipt && <div className={styles.times}><span>Source F{receipt.sourceFrame}</span><span>Edge F{receipt.edgeFrame}</span><span>Fusion F{receipt.fusionFrame}</span><span>{received.length} admitted {received.length === 1 ? "sample" : "samples"}</span></div>}
        {receipt && <button type="button" className={styles.textButton} onClick={() => seekPacket(receipt)}>Seek to packet admission →</button>}
      </div>
    </div>
    <div className={styles.decision}>
      <div><span className={styles.eyebrow}>Recorded design decision</span><p>{cellName(decision.cell)} · source F{decision.sourceFrame} · decision F{decision.decisionFrame}</p></div>
      <button type="button" className={styles.seek} onClick={seekDecision}>View decision packet →</button>
    </div>
    {decided && <div className={styles.compare}>
      <span>Final flange displacement <small>Same decision load and pose</small></span>
      <div className={styles.candidateButtons} role="group" aria-label="Compare designs at the recorded decision load">
        {study.designs.map(d => {
          const result = metrics.find(e => e.designId === d.id);
          if (!result) return null;
          const role = [d.id === baseline.id ? "Baseline" : "", d.id === selected.id ? "Selected" : ""].filter(Boolean).join(" · ");
          return <button key={d.id} type="button" aria-pressed={d.id === design.id} onClick={() => { setManualDesign(d.id); setPlayingSearch(false); setSearchStep(null); }}>
            <span>{d.label}{role ? " · " + role : ""}</span><strong>{number(result.displacementUm, 1)} µm</strong>
          </button>;
        })}
      </div>
    </div>}
    {decided && (later || errors) && <div className={styles.results}>
      {later && <p>Selected shape deflected less on <strong>{later.selectedWins} of {later.packetCount}</strong> later simulated loads. {later.ties > 0 && <span>{later.ties} tied.</span>}</p>}
      {errors && Number.isFinite(errors.local) && Number.isFinite(errors.adaptive) && <details>
        <summary>Sensor forecast errors</summary>
        <p>Held-out vibration RMSE · local {number(errors.local, 5)} · fleet {number(errors.adaptive, 5)} {study.benchmark?.unit}.</p>
      </details>}
    </div>}
    <a className={styles.researchLink} href="/research/#arm-joint-search">Proposed motor and bearing package ↗</a>
  </div>;
}

function validRefinement(data: Refinement) {
  const packet = data.heldOutPacket;
  return data.schema === "sage-public-arm-grid-refinement/v1" && data.evidenceClass === "SIMULATED" &&
    data.physicalAuthority === "non-actuating" && data.observedSampleCount === 0 &&
    packet && Number.isInteger(packet.sourceFrame) && Number.isInteger(packet.fusionFrame) &&
    Array.isArray(data.rows) && data.rows.length === 3 && [12, 16, 24].every(step => {
      const row = data.rows.find(r => r.gridStepMm === step);
      if (!row || !Number.isInteger(row.elementCount) || row.elementCount <= 0) return false;
      const later = row.laterLoads;
      return row.candidates.length === 2 && ["baseline", "alternate"].every(id =>
        row.candidates.some(c => c.designId === id && Number.isFinite(c.displacementUm) && c.displacementUm >= 0)) &&
        row.candidates.some(c => c.designId === row.selectedDesignId) &&
        [later.selectedWins, later.selectedLosses, later.ties, later.packetCount].every(n => Number.isInteger(n) && n >= 0) &&
        later.packetCount === later.selectedWins + later.selectedLosses + later.ties;
    });
}

function GridComparison({ grid, study }: { grid: Grid; study?: Study }) {
  const [opened, setOpened] = useState(false);
  const [data, setData] = useState<Refinement | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!opened || data) return;
    const controller = new AbortController();
    async function load() {
      const response = await fetch(refinementUrl, { signal: controller.signal });
      if (!response.ok) throw new Error("Comparison unavailable");
      const result: Refinement = await response.json();
      if (!validRefinement(result)) throw new Error("Incomplete grid comparison");
      if (!controller.signal.aborted) setData(result);
    }
    setFailed(false);
    load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [opened, data]);
  const mismatch = data && study && (data.sensorSha256 !== study.sensorSha256 ||
    !sameCell(data.heldOutPacket.cell, study.decision.cell) || data.heldOutPacket.sourceFrame !== study.decision.sourceFrame ||
    data.heldOutPacket.fusionFrame !== study.decision.fusionFrame);
  return <details className={styles.refinement} onToggle={e => setOpened(e.currentTarget.open)}>
    <summary>Compare grid results</summary>
    {failed || mismatch ? <p role="status">Grid comparison unavailable. <a href={refinementUrl}>Open comparison data</a></p>
      : !data ? <p role="status">Loading recorded results…</p>
      : <>
        <table>
          <caption>Held-out {cellName(data.heldOutPacket.cell)} · source F{data.heldOutPacket.sourceFrame} · fusion F{data.heldOutPacket.fusionFrame}</caption>
          <thead><tr><th scope="col">Grid</th><th scope="col">Baseline<br />µm</th><th scope="col">Alternate<br />µm</th><th scope="col">Later wins<br />/ loads</th></tr></thead>
          <tbody>{[...data.rows].sort((a, b) => a.gridStepMm - b.gridStepMm).map(row => <tr key={row.gridStepMm} data-current={row.gridStepMm === grid}>
            <th scope="row">{row.gridStepMm} mm<small>{row.elementCount.toLocaleString("en-US")} elements</small></th>
            {["baseline", "alternate"].map(id => <td key={id}>{number(row.candidates.find(c => c.designId === id)!.displacementUm, 2)}</td>)}
            <td>{row.laterLoads.selectedWins} / {row.laterLoads.packetCount}<small>{row.selectedDesignId} selected</small></td>
          </tr>)}</tbody>
        </table>
        <p>Displacement is at the flange. Later wins count loads where the selected shape deflected less.</p>
        <p>Smoothing spans 1.5 grid cells, so its physical radius changes with grid spacing. Agreement tests ranking sensitivity. Physical strength remains unvalidated.</p>
        <a href={refinementUrl} download>Grid comparison data ↓</a>
      </>}
  </details>;
}

async function fetchStudy(grid: Grid, signal: AbortSignal) {
  const response = await fetch(gridRecords[grid], { signal });
  if (!response.ok) throw new Error("Study unavailable");
  const data: Study = await response.json();
  const { baselineDesignId, selectedDesignId } = data.decision;
  if (!(data.schema === "sage-public-cell-load-path/v1" && data.grid.step_mm === grid &&
    data.evidenceClass === "SIMULATED" && data.physicalAuthority === "non-actuating" && data.observedSampleCount === 0 &&
    data.solver.element_count > 0 && data.frameCount > 0 && data.fps > 0 && data.cells.length && Array.isArray(data.receipts) &&
    hardpointNames.every(k => data.hardpoints[k]?.length === 3) &&
    data.designs.length && data.designs.every(d => Array.isArray(d.searchStages) && Number.isFinite(d.metrics.iteration) && d.mesh.faces.length && d.sectionMesh.faces.length) &&
    [baselineDesignId, selectedDesignId].every(id => data.designs.some(d => d.id === id) &&
      data.decision.evaluations.some(e => e.designId === id && Number.isFinite(e.displacementUm))))) throw new Error("Incomplete study");
  return data;
}

type StudyNavigation = PacketNavigation & { grid?: Grid; onGridChange?: (grid: Grid) => void };

export function CellLoadStudy({ frame, packetId, onSeek, grid: requested, onGridChange }: StudyNavigation) {
  const [localGrid, setLocalGrid] = useState<Grid>(12);
  const grid = requested ?? localGrid;
  const [studies, setStudies] = useState<Partial<Record<Grid, Study>>>({});
  const [failedGrid, setFailedGrid] = useState<Grid | null>(null);
  const current = studies[grid];
  const other = grid === 12 ? 16 : 12;
  // Keep the user's view controls mounted while the requested mesh is loading.
  const mounted = current ?? studies[other];
  useEffect(() => {
    if (current) return;
    const controller = new AbortController();
    setFailedGrid(null);
    fetchStudy(grid, controller.signal).then(study => {
      if (!controller.signal.aborted) setStudies(previous => ({ ...previous, [grid]: study }));
    }).catch(() => { if (!controller.signal.aborted) setFailedGrid(grid); });
    return () => controller.abort();
  }, [grid, current]);
  function choose(next: Grid) {
    setLocalGrid(next);
    onGridChange?.(next);
  }
  return <section className={styles.instrument} id="cell-load-study" aria-labelledby="cell-load-study-title">
    <header className={styles.heading}>
      <div><span className={styles.kicker}>Factory replay <i /> Simulated</span><h2 id="cell-load-study-title">Structure under load</h2></div>
      <div className={styles.provenance}><span>Six simulated cells · original film timing</span><a href={gridRecords[grid]} download>Study data ↓</a></div>
    </header>
    <div className={styles.gridBar}>
      <label>Grid spacing <select value={grid} onChange={e => choose(Number(e.target.value) as Grid)}>
        <option value={12}>12 mm</option><option value={16}>16 mm</option>
      </select></label>
      {current && <span>{current.solver.element_count.toLocaleString("en-US")} elements</span>}
    </div>
    {!current && <div className={styles.gridStatus} role="status">
      {failedGrid === grid ? <><strong>{grid} mm study unavailable.</strong> <a href={gridRecords[grid]}>Open {grid} mm data</a>
        <button type="button" onClick={() => choose(other)}>View {other} mm grid</button></> : <>Loading {grid} mm study…</>}
    </div>}
    {mounted && <LoadInstrument study={mounted} visible={Boolean(current)} frame={frame} packetId={packetId} onSeek={onSeek} />}
    <GridComparison grid={grid} study={current} />
  </section>;
}
