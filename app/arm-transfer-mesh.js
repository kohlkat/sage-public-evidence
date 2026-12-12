const vertexSource = `
  attribute vec3 point;
  attribute vec3 normal;
  uniform vec3 center;
  uniform vec3 right;
  uniform vec3 up;
  uniform vec3 front;
  uniform vec2 scale;
  varying vec3 direction;
  varying float lateral;
  void main() {
    vec3 p = point - center;
    gl_Position = vec4(dot(p, right) * scale.x, dot(p, up) * scale.y, -dot(p, front) / 900.0, 1.0);
    direction = vec3(dot(normal, right), dot(normal, up), dot(normal, front));
    lateral = point.z;
  }
`;

const fragmentSource = `
  precision mediump float;
  uniform vec3 tint;
  uniform bool section;
  varying vec3 direction;
  varying float lateral;
  void main() {
    if (section && lateral > 0.0) discard;
    vec3 n = normalize(direction) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 light = normalize(vec3(-0.52, 0.8, 0.65));
    float diffuse = max(dot(n, light), 0.0);
    float rim = pow(1.0 - abs(n.z), 2.7);
    float specular = pow(max(dot(n, normalize(light + vec3(0, 0, 1))), 0.0), 27.0);
    gl_FragColor = vec4(tint * (0.36 + 0.65 * diffuse) + 0.12 * rim + 0.24 * specular, 1.0);
  }
`;

const dot = ([a, b, c], [x, y, z]) => a * x + b * y + c * z;
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];
const subtract = (a, b) => a.map((x, i) => x - b[i]);

export function armView(hardpoints, camera, width, height) {
  const section = camera === "section";
  const yaw = camera === "side" ? 0 : 0.43;
  const pitch = camera === "side" ? 0 : 0.30;
  const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const front = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  const up = cross(front, right);
  const center = hardpoints.shoulder.map((point, axis) => (point + hardpoints.flange[axis]) / 2);
  center[1] = (hardpoints.shoulder[1] + hardpoints.elbow[1]) / 2;
  const pixelsPerMm = Math.min(width / 1250, height / 690);
  const scale = [2 * pixelsPerMm / width, 2 * pixelsPerMm / height];
  const project = (point) => {
    const p = subtract(point, center);
    return [width / 2 + dot(p, right) * pixelsPerMm, height / 2 - dot(p, up) * pixelsPerMm];
  };
  return { right, front, up, center, scale, project, section };
}

function meshProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

export function mountArmMesh(canvas, design, color) {
  const gl = canvas.getContext("webgl", { antialias: true, alpha: true });
  if (!gl) return null;
  const program = meshProgram(gl);
  if (!program) return null;
  const { vertices_mm: vertices, faces } = design;
  const normals = new Float32Array(vertices.length * 3);
  for (const [a, b, c] of faces) {
    const normal = cross(subtract(vertices[b], vertices[a]), subtract(vertices[c], vertices[a]));
    for (const index of [a, b, c]) {
      for (let axis = 0; axis < 3; axis++) normals[index * 3 + axis] += normal[axis];
    }
  }
  const positions = [];
  const directions = [];
  for (const face of faces) {
    for (const index of face) {
      positions.push(...vertices[index]);
      const n = normals.subarray(index * 3, index * 3 + 3);
      const length = Math.hypot(...n) || 1;
      directions.push(...n.map((x) => x / length));
    }
  }
  gl.useProgram(program);
  const buffers = [["point", positions], ["normal", directions]].map(([name, values]) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
    return buffer;
  });
  const uniforms = Object.fromEntries(["right", "up", "front", "center", "scale", "tint", "section"].map((name) => [name, gl.getUniformLocation(program, name)]));
  return {
    draw(view) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      for (const key of ["right", "up", "front", "center"]) gl.uniform3fv(uniforms[key], view[key]);
      gl.uniform2fv(uniforms.scale, view.scale);
      gl.uniform3fv(uniforms.tint, color);
      gl.uniform1i(uniforms.section, Number(view.section));
      gl.drawArrays(gl.TRIANGLES, 0, positions.length / 3);
    },
    dispose() {
      buffers.forEach((buffer) => gl.deleteBuffer(buffer));
      gl.deleteProgram(program);
    },
  };
}

function clipAtMidplane(points) {
  return points.flatMap((point, i) => {
    const previous = points[(i + points.length - 1) % points.length];
    const crosses = (previous[2] > 0) !== (point[2] > 0);
    const clipped = [];
    if (crosses) {
      const t = previous[2] / (previous[2] - point[2]);
      clipped.push(previous.map((value, axis) => value + t * (point[axis] - value)));
    }
    if (point[2] <= 0) clipped.push(point);
    return clipped;
  });
}

export function drawArmMeshFallback(canvas, design, view, width, height, color) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const { vertices_mm: vertices, faces } = design;
  const visible = faces.flatMap(([a, b, c]) => {
    const normal = cross(subtract(vertices[b], vertices[a]), subtract(vertices[c], vertices[a]));
    const facing = dot(normal, view.front);
    if (facing <= 0 && !view.section) return [];
    const face = [vertices[a], vertices[b], vertices[c]];
    const points = view.section ? clipAtMidplane(face) : face;
    if (points.length < 3) return [];
    const luminance = dot(normal, view.up) * 0.5 + facing * 0.6 - dot(normal, view.right) * 0.5;
    const light = Math.max(0, Math.sign(facing) * luminance) / Math.hypot(...normal);
    const depth = points.reduce((sum, point) => sum + dot(point, view.front), 0) / points.length;
    return [{ points, light, depth }];
  }).sort((a, b) => a.depth - b.depth);
  for (const { points, light } of visible) {
    ctx.fillStyle = `rgb(${color.map((value) => Math.round(255 * value * (0.44 + 0.65 * light))).join(",")})`;
    ctx.beginPath();
    ctx.moveTo(...view.project(points[0]));
    points.slice(1).forEach((point) => ctx.lineTo(...view.project(point)));
    ctx.closePath();
    ctx.fill();
  }
}
