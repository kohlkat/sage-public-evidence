import { armCandidates, armSearch } from "./arm-search-model";

const tau = 2 * Math.PI;
const shell = [153, 176, 175];
const rim = [211, 225, 219];
const inside = [56, 77, 81];
const steel = [108, 139, 146];
const iron = [64, 82, 87];
const bronze = [207, 161, 94];

const add = (a, b) => a.map((value, i) => value + b[i]);
const sub = (a, b) => a.map((value, i) => value - b[i]);
const scale = (a, factor) => a.map((value) => value * factor);
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a) => scale(a, 1 / (Math.hypot(...a) || 1));

const camera = unit([0.30, 0.26, 1]);
const right = unit(cross([0, 1, 0], camera));
const up = cross(camera, right);
const light = unit([-0.45, 0.88, 0.65]);

function linkFrame(start, end) {
  const axis = sub(end, start);
  const length = Math.hypot(...axis);
  const across = unit([-axis[1], axis[0], 0]);
  return {
    length,
    at: (t, offset = 0, z = 0) => add(add(start, scale(axis, t)), [
      across[0] * offset, across[1] * offset, z,
    ]),
  };
}

function armMesh(model, cutaway) {
  const faces = [];
  const face = (points, material) => faces.push({ points, material });

  function join(a, b, material) {
    for (let i = 0; i < a.length; i += 1) {
      const next = (i + 1) % a.length;
      face([a[i], a[next], b[next], b[i]], material);
    }
  }

  function block(frame, start, end, low, high, back, front, material) {
    const ring = (t) => [
      frame.at(t, low, back), frame.at(t, high, back),
      frame.at(t, high, front), frame.at(t, low, front),
    ];
    const a = ring(start);
    const b = ring(end);
    join(a, b, material);
    face(a, material);
    face(b, material);
  }

  function tube(start, end, outer, bore, material, segments = 24) {
    const axis = unit(sub(end, start));
    const u = Math.abs(axis[2]) < 0.9 ? unit(cross(axis, [0, 0, 1])) : [1, 0, 0];
    const v = cross(axis, u);
    const circle = (center, radius) => Array.from({ length: segments }, (_, i) => {
      const angle = tau * i / segments;
      return add(center, add(scale(u, radius * Math.cos(angle)), scale(v, radius * Math.sin(angle))));
    });
    const a = circle(start, outer);
    const b = circle(end, outer);
    join(a, b, material);
    if (bore > 0) {
      const innerA = circle(start, bore);
      const innerB = circle(end, bore);
      join(innerA, innerB, iron);
      join(a, innerA, material);
      join(b, innerB, material);
    } else {
      face(a, material);
      face(b, material);
    }
  }

  const shoulder = [0.05, 1.12, 0];
  const elbow = [1.73, 3.32, 0];
  const upper = linkFrame(shoulder, elbow);
  const forearm = linkFrame([1.91, 3.25, 0], [4.21, 2.51, 0]);
  const factor = forearm.length / armSearch.length;
  const h = model.depth * factor / 2;
  const w = armSearch.width * factor / 2;
  const wall = model.wall * factor;
  const lip = armSearch.bulkheadLip * factor;

  // Base, shoulder and fixed upper link.
  tube([0, 0.04, 0], [0, 0.19, 0], 0.79, 0, iron, 32);
  tube([0, 0.19, 0], [0, 0.64, 0], 0.61, 0, steel, 32);
  tube([0, 0.62, 0], [0, 0.77, 0], 0.64, 0, shell, 32);
  const riser = linkFrame([0, 0.58, 0], shoulder);
  block(riser, 0, 1, -0.37, 0.37, -0.45, 0.45, shell);
  for (let i = 0; i < 6; i += 1) {
    const angle = i * tau / 6;
    const x = 0.69 * Math.cos(angle);
    const z = 0.69 * Math.sin(angle);
    tube([x, 0.18, z], [x, 0.22, z], 0.043, 0, rim, 6);
  }
  tube([shoulder[0], shoulder[1], -0.59], [shoulder[0], shoulder[1], 0.60], 0.52, 0, iron);
  const upperRing = (t, halfHeight, halfWidth) => [
    upper.at(t, -halfHeight * 0.78, -halfWidth), upper.at(t, halfHeight * 0.78, -halfWidth),
    upper.at(t, halfHeight, -halfWidth * 0.68), upper.at(t, halfHeight, halfWidth * 0.68),
    upper.at(t, halfHeight * 0.78, halfWidth), upper.at(t, -halfHeight * 0.78, halfWidth),
    upper.at(t, -halfHeight, halfWidth * 0.68), upper.at(t, -halfHeight, -halfWidth * 0.68),
  ];
  const start = upperRing(0.04, 0.40, 0.46);
  const mid = upperRing(0.48, 0.35, 0.38);
  const neck = upperRing(0.81, 0.29, 0.37);
  join(start, mid, shell);
  join(mid, neck, shell);
  face(neck, rim);
  tube([shoulder[0], shoulder[1], 0.52], [shoulder[0], shoulder[1], 0.65], 0.44, 0, rim);
  tube([shoulder[0], shoulder[1], 0.65], [shoulder[0], shoulder[1], 0.69], 0.33, 0, iron);

  // Fork cheeks, two bearing seats and the driven hub between them.
  const elbowAxis = (z) => [elbow[0], elbow[1], z];
  for (const side of [-1, 1]) {
    const z0 = side * 0.39;
    const z1 = side * 0.53;
    block(upper, 0.73, 0.88, -0.28, 0.28, Math.min(z0, z1), Math.max(z0, z1), shell);
    tube(elbowAxis(z0), elbowAxis(z1), 0.39, 0.30, shell);
    tube(elbowAxis(z0 + side * 0.02), elbowAxis(z1 + side * 0.018), 0.298, 0.21, cutaway ? bronze : iron);
  }
  tube(elbowAxis(-0.44), elbowAxis(0.46), 0.20, 0, steel);
  tube(elbowAxis(-0.36), elbowAxis(0.37), 0.33, 0.21, iron);
  tube(elbowAxis(0.52), elbowAxis(0.58), cutaway ? 0.20 : 0.36, 0, rim);
  tube(elbowAxis(-0.63), elbowAxis(-0.54), 0.31, 0, iron);

  // Remesh the shell at the bulkheads and the inspection-window edges.
  const bulkheadStations = Array.from({ length: model.bulkheads }, (_, i) => (i + 1) / (model.bulkheads + 1));
  const subdivisions = Array.from({ length: 13 }, (_, i) => i / 12);
  const stations = [...new Set([...subdivisions, ...bulkheadStations])].sort((a, b) => a - b);
  const openStart = 1 / 12;
  const openEnd = 11 / 12;
  const exposed = (a, b) => cutaway && a >= openStart && b <= openEnd;
  for (let i = 1; i < stations.length; i += 1) {
    const a = stations[i - 1];
    const b = stations[i];
    block(forearm, a, b, -h, h, -w, -w + wall, inside);
    block(forearm, a, b, h - wall, h, -w + wall, w - wall, shell);
    block(forearm, a, b, -h, -h + wall, -w + wall, w - wall, shell);
    if (!exposed(a, b)) {
      block(forearm, a, b, -h, h, w - wall, w, shell);
    } else {
      block(forearm, a, b, h - wall, h, w - wall, w, rim);
      block(forearm, a, b, -h, -h + wall, w - wall, w, rim);
    }
  }
  if (cutaway) {
    const thickness = armSearch.bulkheadThickness / armSearch.length;
    for (const t of bulkheadStations) {
      const a = t - thickness / 2;
      const b = t + thickness / 2;
      block(forearm, a, b, -h + wall, h - wall, -w + wall, -w + wall + lip, bronze);
      block(forearm, a, b, h - wall - lip, h - wall, -w + wall + lip, w - wall, bronze);
      block(forearm, a, b, -h + wall, -h + wall + lip, -w + wall + lip, w - wall, bronze);
      block(forearm, a, b, -h + wall + lip, h - wall - lip, w - wall - lip, w - wall, bronze);
    }
    tube(forearm.at(0.025, -0.04, -0.12), forearm.at(1.04, -0.04, -0.12), 0.027, 0, steel, 8);
  }

  // Wrist roll cartridge: hollow spindle on two axially separated bearings.
  tube(forearm.at(0.975), forearm.at(1.36), 0.116, 0.070, steel);
  for (const t of [1.045, 1.24]) {
    tube(forearm.at(t - 0.024), forearm.at(t + 0.024), 0.212, 0.118, iron);
    tube(forearm.at(t - 0.025), forearm.at(t + 0.025), 0.181, 0.121, bronze);
  }
  if (cutaway) {
    // Keep the back of the housing so both bearing seats have a load path.
    for (let i = 0; i < 12; i += 1) {
      const a = Math.PI * (1 + i / 12);
      const b = Math.PI * (1 + (i + 1) / 12);
      const wallPoint = (t, angle) => forearm.at(t, 0.242 * Math.cos(angle), 0.242 * Math.sin(angle));
      face([wallPoint(0.99, a), wallPoint(0.99, b), wallPoint(1.31, b), wallPoint(1.31, a)], shell);
    }
  } else {
    tube(forearm.at(0.99), forearm.at(1.31), 0.242, 0.218, shell);
  }
  tube(forearm.at(1.31), forearm.at(1.38), 0.188, 0.074, rim);
  tube(forearm.at(1.37), forearm.at(1.43), 0.124, 0.069, iron);

  const top = (t, z = w) => forearm.at(t, h, z);
  const bottom = (t) => forearm.at(t, -h, w);
  const meshPanels = [];
  for (let i = 1; i < stations.length; i += 1) {
    const a = stations[i - 1];
    const b = stations[i];
    meshPanels.push([top(a), top(a, -w), top(b, -w), top(b)]);
    if (!exposed(a, b)) meshPanels.push([top(a), bottom(a), bottom(b), top(b)]);
  }

  const baseDepth = armCandidates[0].depth * factor / 2;
  const frontProfile = (halfDepth, z = w) => [
    forearm.at(0, halfDepth, z), forearm.at(1, halfDepth, z),
    forearm.at(1, -halfDepth, z), forearm.at(0, -halfDepth, z),
  ];

  return {
    faces,
    meshPanels,
    profile: frontProfile(h),
    baseline: frontProfile(baseDepth),
    markers: [
      { point: elbowAxis(0.42), offset: [-0.27, -0.64] },
      { point: forearm.at(0.53, h * 0.72, w), offset: [0.10, -0.63] },
      { point: forearm.at(1.22, 0.07, 0.12), offset: [0.15, 0.63] },
    ],
  };
}

export function drawArmSearch(ctx, width, height, model, cutaway, showMesh) {
  const size = Math.min(width / 6.55, height / 4.74);
  const centerX = width / 2 - 2.02 * size;
  const centerY = height / 2 + 1.62 * size;
  const project = (p) => [centerX + dot(p, right) * size, centerY - dot(p, up) * size];
  ctx.clearRect(0, 0, width, height);

  const ground = project([0, 0, 0]);
  const shadow = ctx.createRadialGradient(ground[0], ground[1], 0, ground[0], ground[1], size * 1.2);
  shadow.addColorStop(0, "rgba(0,0,0,.62)");
  shadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.save();
  ctx.translate(...ground);
  ctx.scale(1, 0.34);
  ctx.translate(-ground[0], -ground[1]);
  ctx.fillStyle = shadow;
  ctx.fillRect(ground[0] - size * 1.3, ground[1] - size * 1.3, size * 2.6, size * 2.6);
  ctx.restore();

  const { faces, meshPanels, profile, baseline, markers } = armMesh(model, cutaway);
  const ranked = faces.map(({ points, material }) => ({
    points, material, depth: points.reduce((sum, p) => sum + dot(p, camera), 0) / points.length,
  })).sort((a, b) => a.depth - b.depth);

  for (const { points, material } of ranked) {
    const [a, b, c] = points;
    let normal = unit(cross(sub(b, a), sub(c, a)));
    if (dot(normal, camera) < 0) normal = scale(normal, -1);
    const lighting = 0.40 + 0.61 * Math.max(0, dot(normal, light));
    const color = material.map((channel) => Math.round(channel * lighting));
    ctx.fillStyle = "rgb(" + color.join(" ") + ")";
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 0.48;
    ctx.beginPath();
    ctx.moveTo(...project(a));
    for (const point of points.slice(1)) ctx.lineTo(...project(point));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (showMesh) {
    ctx.save();
    const wire = (points, close = false) => {
      ctx.beginPath();
      ctx.moveTo(...project(points[0]));
      for (const point of points.slice(1)) ctx.lineTo(...project(point));
      if (close) ctx.closePath();
      ctx.stroke();
    };

    ctx.strokeStyle = "rgba(34, 77, 77, .88)";
    ctx.lineWidth = 0.9;
    for (const panel of meshPanels) {
      wire(panel, true);
      wire([panel[0], panel[2]]);
    }

    ctx.strokeStyle = "#9fd3c7";
    ctx.lineWidth = 1.2;
    // Guide both live shell edges without covering the bearings at either end.
    wire(profile.slice(0, 2));
    wire(profile.slice(2));

    if (Math.abs(model.depth - armCandidates[0].depth) > 0.0005) {
      ctx.strokeStyle = "#dfb779";
      ctx.setLineDash([4, 4]);
      wire(baseline.slice(0, 2));
      wire(baseline.slice(2));
    }
    ctx.restore();
  }

  if (!cutaway) return;

  markers.forEach(({ point, offset }, i) => {
    const [x, y] = project(point);
    const lx = x + offset[0] * size;
    const ly = y + offset[1] * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(lx, ly);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#b8a485";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lx, ly, 8.5, 0, tau);
    ctx.fillStyle = "#202a2c";
    ctx.fill();
    ctx.stroke();
    ctx.font = "600 10px ui-monospace, monospace";
    ctx.fillStyle = "#f5dbaf";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(i + 1), lx, ly + 0.5);
  });
}
