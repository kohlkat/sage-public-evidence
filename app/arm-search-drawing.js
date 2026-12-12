import { armStudy } from "./arm-search-model";

const tau = 2 * Math.PI;
const mm = 0.005;
const steel = [127, 147, 155];
const shell = [147, 172, 174];
const edges = [194, 211, 211];
const dark = [50, 66, 71];
const bronze = [222, 167, 93];
const add = (a, b) => a.map((x, i) => x + b[i]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const mul = (a, k) => a.map((x) => x * k);
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const unit = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const light = unit([-0.55, 0.86, 0.68]);
const { shoulder, elbow, wrist, flange } = Object.fromEntries(
  Object.entries(armStudy.hardpoints_mm).map(([name, point]) => [name, mul(point, mm)]),
);
const pivotAxis = [0, 0, 1];
const rollAxis = unit(sub(flange, wrist));

function sectionFrame(start, end) {
  const line = sub(end, start);
  const side = unit(cross([0, 0, 1], line));
  return (t, y = 0, z = 0) => add(add(start, mul(line, t)), [side[0] * y, side[1] * y, z]);
}

function cartridge(name, geometry) {
  const center = { shoulder, elbow, wrist }[name];
  const isWrist = name === "wrist";
  const axis = isWrist ? rollAxis : pivotAxis;
  const at = (position) => add(center, mul(axis, position));
  const length = geometry.housing_length_mm * mm;
  const span = geometry.bearing_span_mm * mm;
  const end = isWrist ? Math.hypot(...sub(flange, wrist)) - 0.105 : length / 2;
  const frontSeat = isWrist ? end - 0.08 : span / 2;
  const radius = geometry.diameter_mm * mm / 2;
  const inside = radius - geometry.wall_mm * mm;
  const shaft = geometry.shaft_mm * mm / 2;
  return { at, axis, start: end - length, end, frontSeat, rearSeat: frontSeat - span, radius, inside, shaft };
}

function makeMesh(geometry, cutaway) {
  const faces = [];
  const casing = [];
  const mark = [];
  function push(points, material, lattice = false) {
    faces.push({ points, material, lattice });
  }

  function box(at, a, b, bottom, top, back, front, material, lattice = false) {
    const corners = (t) => [
      at(t, bottom, back), at(t, top, back), at(t, top, front), at(t, bottom, front),
    ];
    const start = corners(a);
    const end = corners(b);
    for (let i = 0; i < start.length; i += 1) {
      const j = (i + 1) % start.length;
      push([start[i], start[j], end[j], end[i]], material, lattice);
    }
    push(start, material);
    push(end, material);
  }

  function sleeve(a, b, outer, inner, material, sector = {}) {
    const { angle = 0, sweep = tau, lattice = false, segments = 24 } = sector;
    const axis = unit(sub(b, a));
    const u = Math.abs(axis[2]) > 0.95 ? [1, 0, 0] : unit(cross(axis, pivotAxis));
    const v = cross(axis, u);
    const point = (center, radius, p) =>
      add(center, add(mul(u, radius * Math.cos(p)), mul(v, radius * Math.sin(p))));
    for (let i = 0; i < segments; i += 1) {
      const p = angle + sweep * i / segments;
      const q = angle + sweep * (i + 1) / segments;
      const a0 = point(a, outer, p), a1 = point(a, outer, q);
      const b0 = point(b, outer, p), b1 = point(b, outer, q);
      push([a0, a1, b1, b0], material, lattice);
      if (inner > 0) {
        const ai0 = point(a, inner, p), ai1 = point(a, inner, q);
        const bi0 = point(b, inner, p), bi1 = point(b, inner, q);
        push([ai0, ai1, bi1, bi0], dark);
        push([a0, a1, ai1, ai0], material);
        push([b0, b1, bi1, bi0], material);
        if (sweep < tau && i === 0) push([a0, ai0, bi0, b0], edges);
        if (sweep < tau && i === segments - 1) push([a1, ai1, bi1, b1], edges);
      } else {
        push([a0, a1, a], material);
        push([b0, b1, b], material);
      }
    }
  }

  function link(name, start, end, trimStart, trimEnd) {
    const model = geometry[name];
    const full = sectionFrame(start, end);
    const at = (t, y, z) => full(trimStart + (1 - trimStart - trimEnd) * t, y, z);
    const h = model.depth_mm * mm / 2;
    const w = model.width_mm * mm / 2;
    const gauge = model.wall_mm * mm;
    const rib = 0.045;
    const ribs = Array.from({ length: model.bulkheads }, (_, i) => (i + 1) / (1 + model.bulkheads));
    const stations = [0, 0.09, ...ribs, 0.91, 1].sort((a, b) => a - b);
    for (let i = 1; i < stations.length; i += 1) {
      const a = stations[i - 1], b = stations[i];
      box(at, a, b, -h, h, -w, -w + gauge, dark);
      box(at, a, b, h - gauge, h, -w + gauge, w, shell, true);
      box(at, a, b, -h, -h + gauge, -w + gauge, w, shell, true);
      if (!cutaway || a < 0.09 || b > 0.91) {
        box(at, a, b, -h + gauge, h - gauge, w - gauge, w, shell, true);
      }
    }
    if (cutaway) {
      for (const t of ribs) {
        const a = t - 0.006, b = t + 0.006;
        box(at, a, b, -h + gauge, h - gauge, -w + gauge, -w + gauge + rib, bronze);
        box(at, a, b, h - gauge - rib, h - gauge, -w + gauge + rib, w - gauge, bronze);
        box(at, a, b, -h + gauge, -h + gauge + rib, -w + gauge + rib, w - gauge, bronze);
        box(at, a, b, -h + gauge + rib, h - gauge - rib, w - gauge - rib, w - gauge, bronze);
      }
    }
    casing.push([at(0, h, w), at(1, h, w)], [at(0, -h, w), at(1, -h, w)]);
  }

  const shoulderPack = cartridge("shoulder", geometry.shoulder);
  const elbowPack = cartridge("elbow", geometry.elbow);
  const wristPack = cartridge("wrist", geometry.wrist);
  const vertical = sectionFrame([0, 0.47, 0], shoulder);
  // The mounting plinth and bolt pattern stay fixed while the shoulder cheeks grow.
  sleeve([0, 0.015, 0], [0, 0.15, 0], 0.77, 0, dark);
  sleeve([0, 0.15, 0], [0, 0.47, 0], 0.62, 0, steel);
  sleeve([0, 0.45, 0], [0, 0.51, 0], 0.67, 0, edges);
  for (let i = 0; i < 6; i += 1) {
    const angle = i * tau / 6;
    const x = 0.70 * Math.cos(angle), z = 0.70 * Math.sin(angle);
    sleeve([x, 0.15, z], [x, 0.185, z], 0.043, 0, edges, { segments: 6 });
  }
  for (const seat of [shoulderPack.rearSeat, shoulderPack.frontSeat]) {
    box(vertical, 0, 0.82, -shoulderPack.radius * 0.57, shoulderPack.radius * 0.57,
      Math.min(seat, 0) - 0.05, Math.max(seat, 0) + 0.05, shell, true);
  }

  link("upper_arm", shoulder, elbow, 0.12, 0.13);
  link("forearm", elbow, wrist, 0.10, 0.06);
  const upper = sectionFrame(shoulder, elbow);
  // The two elbow cheeks follow their bearing seats and leave the hub between them.
  for (const seat of [elbowPack.rearSeat, elbowPack.frontSeat]) {
    box(upper, 0.78, 0.94, -elbowPack.radius * 0.62, elbowPack.radius * 0.62,
      seat - 0.065, seat + 0.065, shell, true);
  }

  for (const [name, pack] of Object.entries({ shoulder: shoulderPack, elbow: elbowPack, wrist: wristPack })) {
    const { at, start, end, frontSeat, rearSeat, radius, inside, shaft } = pack;
    const isWrist = name === "wrist";
    const sector = cutaway
      ? { angle: isWrist ? 0.13 : 0.48, sweep: isWrist ? 3.30 : 4.55, lattice: true }
      : { lattice: true };
    sleeve(at(start), at(end), radius, inside, shell, sector);
    if (cutaway) {
      const shellWidth = geometry[name].wall_mm * mm;
      const seatWidth = Math.min(0.04, shellWidth);
      for (const position of [rearSeat, frontSeat]) {
        sleeve(at(position - seatWidth), at(position + seatWidth), inside, shaft + 0.008, bronze);
      }
      sleeve(at(start - 0.03), at(end + 0.09), shaft, isWrist ? shaft * 0.55 : 0, steel);
    }
    if (!isWrist) {
      const cap = cutaway ? shaft * 1.12 : radius * 0.86;
      sleeve(at(end), at(end + 0.045), cap, 0, edges);
    }
    mark.push({ name });
  }

  // This flange stays fixed in space with the wrist-roll axis.
  sleeve(add(flange, mul(rollAxis, -0.105)), flange, 0.195, 0.059, edges);
  return { faces, casing, mark };
}

function guidePath(ctx, project, points, close = false) {
  ctx.beginPath();
  ctx.moveTo(...project(points[0]));
  for (const point of points.slice(1)) ctx.lineTo(...project(point));
  if (close) ctx.closePath();
  ctx.stroke();
}

export function drawArmSearch(ctx, width, height, model, cutaway, showMesh, focus) {
  const full = focus === "arm";
  const centers = { shoulder, elbow, wrist };
  const target = full ? [1.84, 1.51, 0] : centers[focus];
  const camera = unit(full ? [0.27, 0.24, 1] : [0.55, 0.28, 1]);
  const right = unit(cross([0, 1, 0], camera));
  const up = cross(camera, right);
  const size = full ? Math.min(width / 5.95, height / 4.2) :
    Math.min(width / 2.25, height / 1.88);
  const project = (p) => [
    width / 2 + dot(sub(p, target), right) * size,
    height / 2 - dot(sub(p, target), up) * size,
  ];
  ctx.clearRect(0, 0, width, height);

  const { faces, casing, mark } = makeMesh(model.geometry, cutaway);
  for (const face of faces) {
    face.depth = face.points.reduce((sum, p) => sum + dot(p, camera), 0) / face.points.length;
  }
  faces.sort((a, b) => a.depth - b.depth);
  for (const { points, material, lattice } of faces) {
    const [a, b, c] = points;
    let normal = unit(cross(sub(b, a), sub(c, a)));
    if (dot(normal, camera) < 0) normal = mul(normal, -1);
    const shading = 0.38 + 0.66 * Math.max(0, dot(normal, light));
    const color = material.map((channel) => Math.min(255, Math.round(channel * shading)));
    ctx.fillStyle = "rgb(" + color.join(" ") + ")";
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(...project(a));
    for (const point of points.slice(1)) ctx.lineTo(...project(point));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (lattice && showMesh) {
      ctx.strokeStyle = "rgba(24, 58, 61, .48)";
      ctx.stroke();
      guidePath(ctx, project, [a, c]);
    }
  }

  if (showMesh) {
    ctx.lineWidth = 0.85;
    ctx.strokeStyle = "#a2ccc6";
    for (const path of casing) guidePath(ctx, project, path);
    ctx.save();
    ctx.strokeStyle = "#e6bc7d";
    ctx.setLineDash([4, 4]);
    for (const { name } of mark.filter(({ name }) => full || name === focus)) {
      const baseline = armStudy.candidates[0].geometry[name];
      if (model.geometry[name].diameter_mm === baseline.diameter_mm) continue;
      const former = cartridge(name, baseline);
      const plane = former.at(former.end);
      const radial = name === "wrist" ? unit(cross(pivotAxis, rollAxis)) : [1, 0, 0];
      const tangent = cross(former.axis, radial);
      const path = Array.from({ length: 41 }, (_, i) => {
        const t = tau * i / 40;
        return add(plane, add(mul(radial, former.radius * Math.cos(t)), mul(tangent, former.radius * Math.sin(t))));
      });
      guidePath(ctx, project, path);
    }
    ctx.restore();
  }

  if (full) {
    const offsets = [[-0.51, 0.36], [-0.40, 0.52], [0.40, -0.17]];
    mark.forEach(({ name }, i) => {
      const center = centers[name];
      const [x, y] = project(center);
      const [lx, ly] = project(add(center, [...offsets[i], 0]));
      ctx.strokeStyle = "#d8b882";
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(lx, ly, 8.5, 0, tau);
      ctx.fillStyle = "#233034";
      ctx.fill();
      ctx.stroke();
      ctx.font = "600 10px ui-monospace, monospace";
      ctx.fillStyle = "#f7dfb8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), lx, ly + 0.5);
    });
  }
}
