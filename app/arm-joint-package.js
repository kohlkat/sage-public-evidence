"use client";

import { createElement, useEffect, useRef } from "react";

// Generic public construction, not vendor CAD or a mechanically validated
// reducer design. All supplied envelope dimensions are used in millimetres.
// Tooth/roller counts and winding detail are illustrative. Ratio is metadata:
// it does not falsely imply that these generic teeth resolve that gear ratio.
const DIMENSIONS = [
  "bearing_span_mm",
  "bearing_outer_mm",
  "bearing_inner_mm",
  "motor_diameter_mm",
  "motor_length_mm",
  "reducer_diameter_mm",
  "reducer_length_mm",
  "housing_outer_mm",
  "height_mm",
  "ratio",
];
const PALETTE = {
  housing: [0.19, 0.27, 0.3],
  steel: [0.46, 0.53, 0.56],
  dark: [0.055, 0.075, 0.085],
  copper: [0.48, 0.23, 0.085],
  bronze: [0.38, 0.29, 0.13],
  cut: [0.62, 0.43, 0.19],
};
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const sub = (a, b) => a.map((value, index) => value - b[index]);
const dot = (a, b) =>
  a.reduce((total, value, index) => total + value * b[index], 0);
const unit = (v) => {
  const length = Math.hypot(...v) || 1;
  return v.map((n) => n / length);
};

function readSpec(input) {
  if (
    !input ||
    DIMENSIONS.some((key) => !Number.isFinite(input[key]) || input[key] <= 0)
  )
    return null;
  if (input.bearing_inner_mm >= input.bearing_outer_mm) return null;
  return Object.fromEntries(
    ["id", ...DIMENSIONS].map((key) => [key, input[key]]),
  );
}

/** Pure geometry builder, also usable by non-browser dimension checks. */
export function buildJointPackageGeometry(packageSpec, mode = "section") {
  const spec = readSpec(packageSpec);
  if (!spec) return null;
  const data = [],
    triangles = [],
    parts = [];
  const isSection = mode !== "exterior";
  const h = spec.height_mm;
  const outer = spec.housing_outer_mm / 2;
  const bore = spec.bearing_inner_mm / 2;
  const bearingOuter = spec.bearing_outer_mm / 2;
  const shaftRadius = bore * 0.97;
  const boreRadius = shaftRadius * 0.58;
  const wall = Math.max(1.2, outer * 0.045);
  const stackAllowance =
    h - spec.bearing_span_mm - spec.motor_length_mm - spec.reducer_length_mm;
  const axialGap = Math.min(1, Math.max(0.1, stackAllowance / 10));
  const bearingWidth = Math.min(
    8,
    Math.max(1, stackAllowance - 2 * axialGap),
    (bearingOuter - bore) * 0.24,
  );
  // The pair translates together to accommodate unequal motor/reducer lengths.
  // Its exact center-to-center span is preserved; neither bearing intersects
  // the adjacent motor or reducer axial envelope.
  const pairCenter = (spec.motor_length_mm - spec.reducer_length_mm) / 2;
  const rearBearing = pairCenter - spec.bearing_span_mm / 2;
  const frontBearing = pairCenter + spec.bearing_span_mm / 2;

  function triangle(points, normals, color, polish) {
    points.forEach((point, index) =>
      data.push(...point, ...normals[index], ...color, polish),
    );
    triangles.push({
      points: points.map((p) => [...p]),
      normal: unit(cross(sub(points[1], points[0]), sub(points[2], points[0]))),
      color,
      polish,
    });
  }
  function quad(a, b, c, d, color, polish = 0.5, normals) {
    const flat = unit(cross(sub(b, a), sub(c, a)));
    const n = normals || [flat, flat, flat, flat];
    triangle([a, b, c], [n[0], n[1], n[2]], color, polish);
    triangle([a, c, d], [n[0], n[2], n[3]], color, polish);
  }
  function ring(
    name,
    x,
    length,
    radius,
    inner,
    color,
    cut = false,
    polish = 0.5,
    options = {},
  ) {
    const first = data.length / 10;
    const start = cut ? Math.PI / 2 : 0;
    const sweep = cut ? Math.PI * 1.5 : Math.PI * 2;
    const segments = options.segments || (cut ? 72 : 96);
    const elliptic = options.elliptic || 1;
    const innerElliptic = options.innerElliptic || elliptic;
    const radial = (r, theta, axial, inside = false) => [
      axial,
      r * Math.cos(theta),
      r * Math.sin(theta) * (inside ? innerElliptic : elliptic),
    ];
    const normal = (theta, sign = 1) =>
      unit([
        0,
        Math.cos(theta) * sign,
        (Math.sin(theta) * sign) / (sign < 0 ? innerElliptic : elliptic),
      ]);
    for (let i = 0; i < segments; i++) {
      const a = start + (sweep * i) / segments,
        b = start + (sweep * (i + 1)) / segments;
      const back = x - length / 2,
        front = x + length / 2;
      const oa = radial(radius, a, back),
        ob = radial(radius, b, back);
      const oc = radial(radius, b, front),
        od = radial(radius, a, front);
      const ia = radial(inner, a, back, true),
        ib = radial(inner, b, back, true);
      const ic = radial(inner, b, front, true),
        id = radial(inner, a, front, true);
      quad(oa, ob, oc, od, color, polish, [
        normal(a),
        normal(b),
        normal(b),
        normal(a),
      ]);
      quad(ia, id, ic, ib, color, polish, [
        normal(a, -1),
        normal(a, -1),
        normal(b, -1),
        normal(b, -1),
      ]);
      quad(oa, ia, ib, ob, color, polish);
      quad(od, oc, ic, id, color, polish);
    }
    if (cut) {
      for (const angle of [start, start + sweep]) {
        const a = radial(radius, angle, x - length / 2),
          b = radial(inner, angle, x - length / 2, true);
        const c = radial(inner, angle, x + length / 2, true),
          d = radial(radius, angle, x + length / 2);
        quad(a, b, c, d, PALETTE.cut, 0.22);
      }
    }
    parts.push({
      name,
      first,
      count: data.length / 10 - first,
      centerX: x,
      length,
      outerDiameter: radius * 2,
      innerDiameter: inner * 2,
    });
  }
  function box(name, center, size, color, polish = 0.5, angle = 0) {
    const corners = [
      [-1, -1, -1],
      [1, -1, -1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ].map((signs) => {
      const [x, y, z] = signs.map((sign, index) => (sign * size[index]) / 2);
      return [
        center[0] + x,
        center[1] + y * Math.cos(angle) - z * Math.sin(angle),
        center[2] + y * Math.sin(angle) + z * Math.cos(angle),
      ];
    });
    const first = data.length / 10;
    for (const face of [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ]) {
      quad(...face.map((index) => corners[index]), color, polish);
    }
    parts.push({ name, first, count: data.length / 10 - first });
  }

  // Housing, rear mounting lip and output lip share one continuous axial frame.
  ring("Housing", 0, h, outer, outer - wall, PALETTE.housing, isSection, 0.35);
  for (const side of [-1, 1]) {
    ring(
      "Housing flange",
      side * (h / 2 - wall),
      wall * 1.8,
      outer,
      outer - wall * 1.7,
      PALETTE.housing,
      isSection,
      0.35,
    );
    // Fasteners sit on the remaining shell; they never bridge the section void.
    for (let index = 0; index < 12; index++) {
      const angle = (index * Math.PI) / 6;
      if (isSection && angle > 0 && angle < Math.PI / 2) continue;
      const r = outer - wall * 0.7;
      const first = data.length;
      ring(
        "Flange fastener",
        side * (h / 2 + wall * 0.12),
        wall * 0.8,
        wall * 0.43,
        wall * 0.18,
        PALETTE.steel,
        false,
        0.8,
        { segments: 6 },
      );
      // Translate generated axial fastener geometry in the radial plane.
      for (let i = first; i < data.length; i += 10) {
        data[i + 1] += r * Math.cos(angle);
        data[i + 2] += r * Math.sin(angle);
      }
      const count = (data.length - first) / 30;
      for (const tri of triangles.slice(-count))
        tri.points.forEach((p) => {
          p[1] += r * Math.cos(angle);
          p[2] += r * Math.sin(angle);
        });
    }
  }

  // Motor and reducer occupy their stated axial lengths; no fitting/scale
  // operation silently changes the supplied envelope dimensions.
  const motorCenter =
    rearBearing - bearingWidth / 2 - axialGap - spec.motor_length_mm / 2;
  const reducerCenter =
    frontBearing + bearingWidth / 2 + axialGap + spec.reducer_length_mm / 2;
  const motorRadius = spec.motor_diameter_mm / 2;
  const reducerRadius = spec.reducer_diameter_mm / 2;
  const rotorOuter = Math.min(
    motorRadius * 0.775,
    Math.max(motorRadius * 0.72, shaftRadius + motorRadius * 0.035),
  );
  const rotorInner = Math.min(rotorOuter * 0.98, shaftRadius * 1.025);
  ring(
    "Motor stator",
    motorCenter,
    spec.motor_length_mm,
    motorRadius,
    motorRadius * 0.79,
    PALETTE.dark,
    isSection,
    0.25,
  );
  ring(
    "Motor rotor",
    motorCenter,
    spec.motor_length_mm * 0.88,
    rotorOuter,
    rotorInner,
    PALETTE.steel,
    isSection,
    0.65,
  );
  for (let index = 0; index < 24; index++) {
    const angle = (index * Math.PI * 2) / 24;
    if (isSection && angle >= 0 && angle <= Math.PI / 2) continue;
    const r = motorRadius * 0.865;
    box(
      "Copper winding",
      [motorCenter, r * Math.cos(angle), r * Math.sin(angle)],
      [spec.motor_length_mm * 0.93, motorRadius * 0.105, motorRadius * 0.09],
      PALETTE.copper,
      0.45,
      angle,
    );
  }
  ring(
    "Reducer circular spline",
    reducerCenter,
    spec.reducer_length_mm,
    reducerRadius,
    reducerRadius * 0.84,
    PALETTE.steel,
    isSection,
    0.65,
  );
  ring(
    "Reducer flexspline cup",
    reducerCenter,
    spec.reducer_length_mm * 0.83,
    reducerRadius * 0.79,
    reducerRadius * 0.73,
    PALETTE.dark,
    isSection,
    0.55,
  );
  ring(
    "Reducer wave generator",
    reducerCenter,
    spec.reducer_length_mm * 0.3,
    Math.max(reducerRadius * 0.68, (shaftRadius * 1.025 + 1) / 0.87),
    shaftRadius * 1.025,
    PALETTE.bronze,
    false,
    0.65,
    { elliptic: 0.87, innerElliptic: 1 },
  );
  for (let index = 0; index < 48; index++) {
    const angle = (index * Math.PI * 2) / 48;
    if (isSection && angle >= 0 && angle <= Math.PI / 2) continue;
    const r = reducerRadius * 0.82;
    box(
      "Generic spline tooth",
      [reducerCenter, r * Math.cos(angle), r * Math.sin(angle)],
      [
        spec.reducer_length_mm * 0.55,
        reducerRadius * 0.075,
        reducerRadius * 0.035,
      ],
      PALETTE.steel,
      0.65,
      angle,
    );
  }

  // Bearing centers move together with the specified span. Inner bores
  // and the output spindle stay coaxial; every ring is actual triangle mesh.
  for (const side of [-1, 1]) {
    const x = pairCenter + (side * spec.bearing_span_mm) / 2;
    const race = (bearingOuter - bore) * 0.18;
    ring(
      "Bearing outer race",
      x,
      bearingWidth,
      bearingOuter,
      bearingOuter - race,
      PALETTE.steel,
      isSection,
      0.9,
    );
    ring(
      "Bearing inner race",
      x,
      bearingWidth,
      bore + race,
      bore,
      PALETTE.steel,
      isSection,
      0.9,
    );
    const rollerRadius = (bearingOuter - bore - 2 * race) * 0.46;
    const pitchRadius = (bearingOuter + bore) / 2;
    for (let index = 0; index < 18; index++) {
      const angle = (index * Math.PI * 2) / 18;
      const first = data.length;
      ring(
        "Bearing roller",
        x,
        bearingWidth * 0.76,
        rollerRadius,
        rollerRadius * 0.03,
        PALETTE.steel,
        false,
        0.9,
        { segments: 12 },
      );
      const dy = pitchRadius * Math.cos(angle),
        dz = pitchRadius * Math.sin(angle);
      for (let i = first; i < data.length; i += 10) {
        data[i + 1] += dy;
        data[i + 2] += dz;
      }
      const count = (data.length - first) / 30;
      for (const tri of triangles.slice(-count))
        tri.points.forEach((p) => {
          p[1] += dy;
          p[2] += dz;
        });
    }
    ring(
      "Bearing retainer",
      x - bearingWidth * 0.44,
      bearingWidth * 0.1,
      bearingOuter - race * 0.7,
      bore + race * 0.7,
      PALETTE.bronze,
      isSection,
      0.45,
    );
  }
  ring(
    "Hollow output spindle",
    wall * 1.4,
    h + wall * 6,
    shaftRadius,
    boreRadius,
    PALETTE.steel,
    false,
    0.85,
  );
  ring(
    "Output interface",
    h / 2 + wall * 4.2,
    wall * 2.2,
    Math.min(bearingOuter * 0.88, outer * 0.66),
    boreRadius,
    PALETTE.steel,
    false,
    0.8,
  );

  const bounds = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  };
  for (let i = 0; i < data.length; i += 10) {
    for (let axis = 0; axis < 3; axis++) {
      bounds.min[axis] = Math.min(bounds.min[axis], data[i + axis]);
      bounds.max[axis] = Math.max(bounds.max[axis], data[i + axis]);
    }
  }
  return { buffer: new Float32Array(data), triangles, parts, bounds, spec };
}

const VERTEX = `
attribute vec3 position; attribute vec3 normal; attribute vec3 color; attribute float polish;
uniform vec3 right; uniform vec3 up; uniform vec3 front; uniform vec2 scale;
varying vec3 n; varying vec3 base; varying float metal;
void main(){
  gl_Position=vec4(dot(position,right)*scale.x,dot(position,up)*scale.y,-dot(position,front)/2000.0,1.0);
  n=vec3(dot(normal,right),dot(normal,up),dot(normal,front)); base=color; metal=polish;
}`;
const FRAGMENT = `
precision mediump float; varying vec3 n; varying vec3 base; varying float metal;
void main(){
  vec3 normal=normalize(n)*(gl_FrontFacing?1.0:-1.0);
  vec3 key=normalize(vec3(-0.55,0.78,0.85)); vec3 fill=normalize(vec3(0.65,0.12,0.55));
  float diffuse=max(dot(normal,key),0.0); float second=max(dot(normal,fill),0.0);
  float highlight=pow(max(dot(normal,normalize(key+vec3(0.0,0.0,1.0))),0.0),mix(18.0,80.0,metal));
  float edge=pow(1.0-abs(normal.z),3.0);
  vec3 linear=base*(0.24+0.76*diffuse+0.20*second)+vec3(0.55,0.62,0.67)*highlight*(0.15+0.45*metal)+edge*base*0.12;
  gl_FragColor=vec4(pow(clamp(linear,0.0,1.0),vec3(0.4545)),1.0);
}`;

function mountWebGL(canvas, geometry) {
  const gl = canvas.getContext("webgl", {
    antialias: true,
    alpha: true,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const shaders = [],
    program = gl.createProgram();
  let buffer;
  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ]) {
      const shader = gl.createShader(type);
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error("Joint mesh shader unavailable");
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error("Joint mesh program unavailable");
    gl.useProgram(program);
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.buffer, gl.STATIC_DRAW);
    for (const [name, count, offset] of [
      ["position", 3, 0],
      ["normal", 3, 12],
      ["color", 3, 24],
      ["polish", 1, 36],
    ]) {
      const location = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, count, gl.FLOAT, false, 40, offset);
    }
    const uniforms = Object.fromEntries(
      ["right", "up", "front", "scale"].map((name) => [
        name,
        gl.getUniformLocation(program, name),
      ]),
    );
    shaders.forEach((shader) => gl.deleteShader(shader));
    return {
      draw(view) {
        gl.useProgram(program);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        for (const key of ["right", "up", "front"])
          gl.uniform3fv(uniforms[key], view[key]);
        gl.uniform2fv(uniforms.scale, view.scale);
        gl.drawArrays(gl.TRIANGLES, 0, geometry.buffer.length / 10);
      },
      dispose() {
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      },
    };
  } catch {
    shaders.forEach((shader) => gl.deleteShader(shader));
    if (buffer) gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    return null;
  }
}

function viewFor(geometry, joint, width, height) {
  const front = unit([0.5, 0.4, 1]);
  const right = unit([front[2], 0, -front[0]]);
  const up = cross(front, right);
  const fixedHeight = { shoulder: 260, elbow: 220, wrist: 170 }[joint] || 260;
  // Keep a stable per-joint scale for ordinary comparisons. Oversized inputs
  // are fitted only to prevent cropping; dimensions are never changed.
  const corners = [];
  for (const x of [geometry.bounds.min[0], geometry.bounds.max[0]])
    for (const y of [geometry.bounds.min[1], geometry.bounds.max[1]])
      for (const z of [geometry.bounds.min[2], geometry.bounds.max[2]])
        corners.push([x, y, z]);
  const horizontal =
    Math.max(...corners.map((p) => Math.abs(dot(p, right)))) * 2.35;
  const vertical = Math.max(...corners.map((p) => Math.abs(dot(p, up)))) * 2.35;
  const worldHeight = Math.max(
    fixedHeight,
    vertical,
    (horizontal * height) / width,
  );
  const pixelsPerMm = height / worldHeight;
  return {
    front,
    right,
    up,
    scale: [(2 * pixelsPerMm) / width, (2 * pixelsPerMm) / height],
    pixelsPerMm,
    project: (p) => [
      width / 2 + dot(p, right) * pixelsPerMm,
      height / 2 - dot(p, up) * pixelsPerMm,
    ],
  };
}

function drawFallback(canvas, geometry, view, width, height) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const light = unit([-0.55, 0.78, 0.85]);
  const ordered = geometry.triangles
    .map((triangle) => ({
      ...triangle,
      depth:
        triangle.points.reduce(
          (sum, point) => sum + dot(point, view.front),
          0,
        ) / 3,
    }))
    .sort((a, b) => a.depth - b.depth);
  for (const triangle of ordered) {
    const n = [
      dot(triangle.normal, view.right),
      dot(triangle.normal, view.up),
      dot(triangle.normal, view.front),
    ];
    const sign = n[2] < 0 ? -1 : 1;
    const amount =
      0.26 +
      0.76 *
        Math.max(
          0,
          dot(
            n.map((v) => v * sign),
            light,
          ),
        );
    const color = triangle.color.map((value) =>
      Math.round(Math.pow(Math.min(1, value * amount), 1 / 2.2) * 255),
    );
    ctx.fillStyle = `rgb(${color.join(",")})`;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 0.3;
    ctx.beginPath();
    triangle.points.forEach((point, index) => {
      const p = view.project(point);
      if (index) ctx.lineTo(...p);
      else ctx.moveTo(...p);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/** Visual only. Parent owns controls, captions, selected package and mode. */
export function ArmJointPackage({
  joint = "shoulder",
  packageSpec,
  mode = "section",
}) {
  const canvasRef = useRef(null),
    fallbackRef = useRef(null);
  const signature = JSON.stringify([
    packageSpec?.id,
    ...DIMENSIONS.map((key) => packageSpec?.[key]),
  ]);
  const section = mode !== "exterior";
  const spec = readSpec(packageSpec);
  const description = spec
    ? `Generic ${joint} coaxial joint ${section ? "quarter-section" : "exterior"}, package ${spec.id}. ` +
      `Paired bearings: ${spec.bearing_span_mm} mm center span, ${spec.bearing_outer_mm} mm outside diameter, ${spec.bearing_inner_mm} mm bore. ` +
      `Motor: ${spec.motor_diameter_mm} by ${spec.motor_length_mm} mm. Reducer: ${spec.reducer_diameter_mm} by ${spec.reducer_length_mm} mm, nominal ${spec.ratio}:1 ratio. ` +
      `Housing: ${spec.housing_outer_mm} mm diameter, ${spec.height_mm} mm axial length. Hollow spindle, rotor, stator and generic reducer internals. Spindle and fasteners protrude as illustrative interfaces beyond the nominal housing. Synthetic visualization; illustrative internal details, not manufacturing CAD.`
    : "Joint package geometry unavailable: complete positive dimensions and a valid bearing bore are required.";

  useEffect(() => {
    const canvas = canvasRef.current,
      fallback = fallbackRef.current;
    const values = JSON.parse(signature);
    const input = Object.fromEntries(
      ["id", ...DIMENSIONS].map((key, index) => [key, values[index]]),
    );
    const geometry = buildJointPackageGeometry(
      input,
      section ? "section" : "exterior",
    );
    if (!geometry) {
      canvas.width = canvas.width;
      fallback.width = fallback.width;
      return;
    }
    let renderer = mountWebGL(canvas, geometry),
      frame = 0,
      stopped = false;
    function paint() {
      frame = 0;
      if (stopped) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      for (const surface of [canvas, fallback]) {
        const w = Math.max(1, Math.round(width * ratio)),
          h = Math.max(1, Math.round(height * ratio));
        if (surface.width !== w) surface.width = w;
        if (surface.height !== h) surface.height = h;
      }
      const view = viewFor(geometry, joint, width, height);
      if (renderer) renderer.draw(view);
      else drawFallback(fallback, geometry, view, width, height);
      canvas.style.visibility = renderer ? "visible" : "hidden";
      fallback.style.visibility = renderer ? "hidden" : "visible";
      canvas.dataset.renderer = renderer ? "webgl" : "canvas-fallback";
    }
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const lost = (event) => {
      event.preventDefault();
      renderer = null;
      queue();
    };
    const restored = () => {
      renderer = mountWebGL(canvas, geometry);
      queue();
    };
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);
    const resize =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(queue) : null;
    resize?.observe(canvas);
    window.addEventListener("resize", queue);
    paint();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      resize?.disconnect();
      window.removeEventListener("resize", queue);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      renderer?.dispose();
    };
  }, [signature, joint, section]);

  const surfaceStyle = {
    position: "absolute",
    inset: 0,
    display: "block",
    width: "100%",
    height: "100%",
  };
  return createElement(
    "div",
    {
      role: "img",
      "aria-label": description,
      "data-joint-package": packageSpec?.id || "unavailable",
      style: {
        position: "relative",
        width: "100%",
        aspectRatio: "2 / 1",
        overflow: "hidden",
        background:
          "radial-gradient(ellipse at 48% 42%, #29383d 0%, #172226 65%, #11191c 100%)",
      },
    },
    createElement("canvas", {
      ref: canvasRef,
      "aria-hidden": true,
      style: surfaceStyle,
    }),
    createElement("canvas", {
      ref: fallbackRef,
      "aria-hidden": true,
      style: { ...surfaceStyle, visibility: "hidden" },
    }),
  );
}

export default ArmJointPackage;
