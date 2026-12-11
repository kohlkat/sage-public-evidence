const tau = Math.PI * 2;
const clusters = [
  { x: 0.27, y: 0.37, sx: 0.071, sy: 0.09, angle: -0.5, color: "73, 221, 216" },
  { x: 0.53, y: 0.64, sx: 0.09, sy: 0.063, angle: -0.36, color: "132, 166, 255" },
  { x: 0.74, y: 0.32, sx: 0.064, sy: 0.079, angle: 0.64, color: "117, 238, 177" },
];

function random(seed) {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

const particles = Array.from({ length: 150 }, (_, index) => {
  const seed = index * 7;
  return {
    cluster: index % clusters.length,
    phase: random(seed + 1),
    angle: random(seed + 2) * tau,
    radius: Math.sqrt(-2 * Math.log(Math.max(0.03, random(seed + 3)))) * 0.72,
    direction: random(seed + 4),
  };
});

function line(ctx, x1, y1, x2, y2, stroke) {
  ctx.strokeStyle = stroke;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function dot(ctx, x, y, radius, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, tau);
  ctx.fill();
}

function ring(ctx, x, y, radius, stroke) {
  ctx.strokeStyle = stroke;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, tau);
  ctx.stroke();
}

function text(ctx, value, x, y, color = "#91a6a8") {
  ctx.fillStyle = color;
  ctx.font = "10px ui-monospace, monospace";
  ctx.fillText(value, x, y);
}

function smooth(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

export function drawLatentField(ctx, width, height, seconds) {
  const left = 32;
  const top = 15;
  const w = width - left - 16;
  const h = height - top - 32;
  ctx.clearRect(0, 0, width, height);

  for (let i = 0; i <= 10; i += 1) {
    const x = left + w * i / 10;
    const y = top + h * i / 10;
    line(ctx, x, top, x, top + h, "#203034");
    line(ctx, left, y, left + w, y, "#203034");
  }
  text(ctx, "LATENT AXIS 1 →", width - 110, height - 3);
  ctx.save();
  ctx.translate(12, top + 89);
  ctx.rotate(-Math.PI / 2);
  text(ctx, "LATENT AXIS 2", 0, 0);
  ctx.restore();

  const centers = clusters.map((cluster, index) => ({
    ...cluster,
    cx: left + w * (cluster.x + 0.026 * Math.sin(seconds * 0.45 + index * 2)),
    cy: top + h * (cluster.y + 0.027 * Math.cos(seconds * 0.36 + index * 2)),
  }));

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, w, h);
  ctx.clip();
  for (const center of centers) {
    for (let band = 3; band >= 1; band -= 1) {
      const scale = band * (0.62 + 0.055 * Math.sin(seconds * 0.7 + band));
      ctx.beginPath();
      ctx.ellipse(center.cx, center.cy, w * center.sx * scale, h * center.sy * scale, center.angle, 0, tau);
      ctx.fillStyle = `rgba(${center.color},0.055)`;
      ctx.strokeStyle = `rgba(${center.color},0.32)`;
      ctx.fill();
      ctx.stroke();
    }
    ring(ctx, center.cx, center.cy, 6, `rgba(${center.color},0.85)`);
  }

  for (const point of particles) {
    const center = centers[point.cluster];
    const age = (seconds / 11 + point.phase) % 1;
    const angle = point.angle + 0.16 * Math.sin(seconds * 0.62 + point.phase * 18);
    const dx = w * center.sx * point.radius * Math.cos(angle);
    const dy = h * center.sy * point.radius * Math.sin(angle);
    const cos = Math.cos(center.angle);
    const sin = Math.sin(center.angle);
    const settledX = center.cx + dx * cos - dy * sin;
    const settledY = center.cy + dx * sin + dy * cos;
    const arriving = 1 - smooth(age / 0.26);
    const edgeX = left + w * (point.direction < 0.5 ? 0.02 : 0.98);
    const edgeY = top + h * point.direction;
    const x = settledX + (edgeX - settledX) * arriving;
    const y = settledY + (edgeY - settledY) * arriving - Math.sin(arriving * Math.PI) * h * 0.11;
    const alpha = Math.min(1, age * 43, (1 - age) * 17);

    if (arriving > 0.03) {
      line(ctx, x, y, x + (edgeX - settledX) * 0.045, y + (edgeY - settledY) * 0.045, `rgba(${center.color},${alpha * 0.25})`);
    }
    dot(ctx, x, y, arriving > 0.03 ? 2 : 1.7, `rgba(${center.color},${alpha * 0.86})`);
  }

  const outliers = [[0.12, 0.76], [0.43, 0.14], [0.83, 0.86], [0.91, 0.66]];
  for (let i = 0; i < outliers.length; i += 1) {
    const [u, v] = outliers[i];
    const x = left + w * (u + 0.009 * Math.sin(seconds * 0.52 + i));
    const y = top + h * (v + 0.013 * Math.cos(seconds * 0.37 + i));
    if (i === 2) {
      const closest = centers.reduce((a, b) =>
        Math.hypot(a.cx - x, a.cy - y) < Math.hypot(b.cx - x, b.cy - y) ? a : b,
      );
      ctx.setLineDash([3, 4]);
      line(ctx, x, y, closest.cx, closest.cy, "#c38e50");
      ctx.setLineDash([]);
      text(ctx, "NOVELTY", x - 53, y + 20, "#ffc883");
    }
    ring(ctx, x, y, i === 2 ? 6 : 4, "#ffc478");
    dot(ctx, x, y, 1.7, "#ffc478");
  }
  ctx.restore();
}

export const candidates = [
  { flutes: 3, helix: 25, rake: 7, spacing: 0.89, stiffness: 0.85 },
  { flutes: 5, helix: 42, rake: 14, spacing: 1.12, stiffness: 1.14 },
  { flutes: 2, helix: 31, rake: 9, spacing: 0.97, stiffness: 0.93 },
  { flutes: 4, helix: 36, rake: 12, spacing: 1.06, stiffness: 1.07 },
];

export const candidateSeconds = 5;

export function candidateAt(seconds) {
  const index = Math.floor(seconds / candidateSeconds) % candidates.length;
  const blend = smooth((seconds % candidateSeconds) / 1.4);
  const current = candidates[index];
  const previous = candidates[(index + candidates.length - 1) % candidates.length];
  const interpolate = (key) => previous[key] + (current[key] - previous[key]) * blend;
  return {
    index, flutes: current.flutes,
    helix: interpolate("helix"), rake: interpolate("rake"),
    spacing: interpolate("spacing"), stiffness: interpolate("stiffness"),
  };
}

function drawCutter(ctx, width, height, model, rotate, depth = 0.33) {
  const scale = Math.min(width / 450, height / 330);
  const centerX = width * 0.5;
  const centerY = height * 0.365;
  const radius = 47;
  const angleSteps = model.flutes * 14;
  const lengthSteps = 26;
  const tilt = -0.31;
  const projectedLength = Math.sqrt(1 - depth ** 2);

  function project(axial, y, z) {
    const u = axial * projectedLength - z * depth;
    return [
      centerX + (u * Math.cos(tilt) - y * Math.sin(tilt)) * scale,
      centerY + (u * Math.sin(tilt) + y * Math.cos(tilt)) * scale,
      axial * depth + z * projectedLength,
    ];
  }

  const rings = [];
  for (let row = 0; row <= lengthSteps; row += 1) {
    const progress = row / lengthSteps;
    const axial = -179 + 235 * progress;
    const turn = progress * Math.tan(model.helix * Math.PI / 180) * 4.7;
    const flute = [];
    for (let column = 0; column < angleSteps; column += 1) {
      const phase = (column % 14) / 14;
      const lip = 0.2 + (model.rake - 5) / 42;
      const groove = phase < lip
        ? Math.sin(phase / lip * Math.PI / 2)
        : Math.cos((phase - lip) / (1 - lip) * Math.PI / 2);
      const theta = column / angleSteps * tau + rotate + turn;
      const r = radius * (1 - 0.43 * groove ** 1.4);
      flute.push(project(axial, Math.cos(theta) * r, Math.sin(theta) * r));
    }
    rings.push(flute);
  }

  const shankSteps = 56;
  for (const axial of [56, 63, 169, 176]) {
    const r = axial === 56 || axial === 176 ? radius * 0.88 : radius;
    rings.push(Array.from({ length: shankSteps }, (_, i) => {
      const angle = i / shankSteps * tau + rotate;
      return project(axial, Math.cos(angle) * r, Math.sin(angle) * r);
    }));
  }

  const faces = [];
  function face(points, mode) {
    const [a, b, c] = points;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = (b[2] - a[2]) * scale;
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = (c[2] - a[2]) * scale;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    const light = Math.max(0, (-0.28 * nx - 0.77 * ny + 0.56 * nz) / length);
    const shine = Math.max(0, (-0.17 * nx - 0.58 * ny + 0.8 * nz) / length) ** 6;
    faces.push({
      points,
      depth: points.reduce((sum, point) => sum + point[2], 0) / points.length,
      shade: Math.round(27 + light * 90 + shine * 114),
      mode,
    });
  }

  for (let row = 1; row < rings.length; row += 1) {
    if (row === lengthSteps + 1) continue;
    const ringA = rings[row - 1];
    const ringB = rings[row];
    for (let col = 0; col < ringA.length; col += 1) {
      const next = (col + 1) % ringA.length;
      const mode = row > lengthSteps ? "shank" : col % 14 === 0 ? "edge" : "flute";
      face([ringA[col], ringA[next], ringB[next], ringB[col]], mode);
    }
  }

  const tip = project(-179, 0, 0);
  for (let col = 0; col < angleSteps; col += 1) {
    face([tip, rings[0][(col + 1) % angleSteps], rings[0][col]], "tip");
  }
  const shoulder = project(56, 0, 0);
  for (let col = 0; col < shankSteps; col += 1) {
    face([shoulder, rings[lengthSteps + 1][(col + 1) % shankSteps], rings[lengthSteps + 1][col]], "flute");
  }
  const cap = project(176, 0, 0);
  for (let col = 0; col < shankSteps; col += 1) {
    face([cap, rings.at(-1)[col], rings.at(-1)[(col + 1) % shankSteps]], "shank");
  }

  const start = project(-205, 0, 0);
  const end = project(205, 0, 0);
  ctx.setLineDash([5, 5]);
  line(ctx, start[0], start[1], end[0], end[1], "#5c7778");
  ctx.setLineDash([]);

  for (const { points, shade, mode } of faces.sort((a, b) => a.depth - b.depth)) {
    const edge = mode === "edge";
    const red = Math.min(255, shade * (edge ? 0.76 : 0.89));
    const green = Math.min(255, shade + (edge ? 61 : 15));
    const blue = Math.min(255, shade + (edge ? 55 : 20));
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const point of points.slice(1)) ctx.lineTo(point[0], point[1]);
    ctx.closePath();
    ctx.fillStyle = `rgb(${red}, ${green}, ${blue})`;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.fill();
    ctx.lineWidth = 0.55;
    ctx.stroke();
  }
  ctx.lineWidth = 1;
}

function drawLayout(ctx, width, height, model, showValues = true) {
  const y = height - 66;
  const center = width / 2;
  const half = Math.min(145, width * 0.36);
  const spacing = half * 0.73 * model.spacing;
  const spring = 15 / model.stiffness;
  ctx.strokeStyle = "#34484c";
  ctx.strokeRect(center - half - 16, y - 24, (half + 16) * 2, 48);
  line(ctx, center - half - 23, y, center + half + 23, y, "#6b8284");
  ctx.fillStyle = "#516a70";
  ctx.fillRect(center - half, y - 2, half * 2, 4);

  for (const side of [-1, 1]) {
    const motor = center + side * spacing;
    ctx.fillStyle = "#183b3e";
    ctx.strokeStyle = "#6dd6cf";
    ctx.fillRect(motor - 15, y - 14, 30, 28);
    ctx.strokeRect(motor - 15, y - 14, 30, 28);
    for (let x = motor - 9; x < motor + 13; x += 6) {
      line(ctx, x, y - 9, x, y + 9, "#477e7f");
    }

    const bearing = center + side * half * 0.32;
    ctx.strokeStyle = "#c3a675";
    ctx.strokeRect(bearing - spring / 2 - 3, y - 11, spring + 6, 22);
    ctx.beginPath();
    ctx.moveTo(bearing - spring / 2, y);
    for (let turn = 1; turn <= 7; turn += 1) {
      ctx.lineTo(bearing - spring / 2 + turn * spring / 8, y + (turn % 2 ? -6 : 6));
    }
    ctx.lineTo(bearing + spring / 2, y);
    ctx.stroke();
  }
  text(ctx, showValues ? "INTERNAL LAYOUT" : "DRIVE LAYOUT", center - half - 16, y - 35, "#b1c0c0");
  if (!showValues) return;
  text(ctx, `SPACING ${model.spacing.toFixed(2)}×`, center - half - 16, y + 42, "#85d9d1");
  ctx.save();
  ctx.textAlign = "right";
  text(ctx, `STIFFNESS ${model.stiffness.toFixed(2)}×`, center + half + 16, y + 42, "#dbbd8d");
  ctx.restore();
}

export function drawMorphology(ctx, width, height, seconds) {
  ctx.clearRect(0, 0, width, height);
  const spacing = 26;
  for (let x = width % spacing / 2; x < width; x += spacing) {
    line(ctx, x, 0, x, height, "#1a272c");
  }
  for (let y = 0; y < height; y += spacing) {
    line(ctx, 0, y, width, y, "#1a272c");
  }
  const model = candidateAt(seconds);
  drawCutter(ctx, width, height, model, seconds * 0.64 + 0.38);
  drawLayout(ctx, width, height, model);
}

export function drawCutterStudy(ctx, width, height, model, rollDegrees) {
  ctx.clearRect(0, 0, width, height);
  drawCutter(ctx, width, height, model, rollDegrees * Math.PI / 180 + 0.38, -0.48);
  drawLayout(ctx, width, height + 32, model, false);
}
