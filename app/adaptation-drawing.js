const tau = Math.PI * 2;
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

export const sensorSampleAt = (seconds, count) => Math.floor(seconds * 5) % count;

export function drawLatentField(ctx, width, height, seconds, model) {
  const left = 35;
  const top = 17;
  const right = width - 16;
  const bottom = height - 33;
  const w = right - left;
  const h = bottom - top;
  const load = (value) => left + w * value / 80;
  const vibration = (value) => bottom - h * value / 1.2;
  const index = sensorSampleAt(seconds, model.samples.length);
  const { groups } = model.frames[index];
  const groupIds = new Set(groups.map(({ id }) => id));
  ctx.clearRect(0, 0, width, height);

  for (let i = 0; i <= 4; i++) {
    const x = left + w * i / 4;
    const y = bottom - h * i / 4;
    line(ctx, x, top, x, bottom, "#26383b");
    line(ctx, left, y, right, y, "#26383b");
    text(ctx, String(20 * i), x - 5, bottom + 14);
    text(ctx, (0.3 * i).toFixed(1), 6, y + 3);
  }
  text(ctx, "VIBRATION · g RMS", left, 10);
  text(ctx, "LOAD · %", right - 50, height - 3);

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, w, h);
  ctx.clip();
  // Fixed feature-space bins show observed density independently of group membership.
  const bins = new Map();
  for (const [x, y] of model.samples.slice(0, index + 1)) {
    const column = Math.floor(x / 4);
    const row = Math.floor(y / 0.06);
    const key = column + "," + row;
    bins.set(key, (bins.get(key) || 0) + 1);
  }
  for (const [key, count] of bins) {
    const [column, row] = key.split(",").map(Number);
    ctx.fillStyle = `rgba(169,211,198,${Math.min(.34, .04 * Math.sqrt(count))})`;
    ctx.fillRect(load(column * 4), vibration((row + 1) * .06), w / 20, h / 20);
  }
  const [currentLoad, currentVibration] = model.samples[index];
  ctx.setLineDash([2, 5]);
  line(ctx, load(currentLoad), top, load(currentLoad), bottom, "#65817a");
  line(ctx, left, vibration(currentVibration), right, vibration(currentVibration), "#65817a");
  ctx.setLineDash([]);
  for (const group of groups) {
    const [x, y] = [load(group.center[0]), vibration(group.center[1])];
    const color = group.id === 0 ? "139,221,205" : "116,166,241";
    for (const fraction of [0.66, 1]) {
      ctx.beginPath();
      ctx.ellipse(x, y, w * model.radius * model.scales[0] / 80 * fraction, h * model.radius * model.scales[1] / 1.2 * fraction, 0, 0, tau);
      ctx.fillStyle = "rgba(" + color + ",0.045)";
      ctx.strokeStyle = "rgba(" + color + ",0.34)";
      ctx.fill();
      ctx.stroke();
    }
    ring(ctx, x, y, 4, "rgba(" + color + ",0.8)");
  }
  for (let i = 0; i <= index; i++) {
    const [x, y] = [load(model.samples[i][0]), vibration(model.samples[i][1])];
    const id = model.assignments[i];
    const color = id === 0 ? "#8bddcd" : groupIds.has(id) ? "#74a6f1" : "#ffc478";
    ctx.globalAlpha = i === index ? 1 : 0.42 + 0.5 * Math.max(0, 1 - (index - i) / 16);
    dot(ctx, x, y, i === index ? 3.2 : 2, color);
    if (i === index) ring(ctx, x, y, 6 + (seconds * 5 % 1) * 5, color);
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
