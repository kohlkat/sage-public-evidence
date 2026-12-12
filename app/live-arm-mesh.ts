export type ArmVec = [number, number, number];
export type ArmMember = { a: number; b: number; area_mm2: number; initial_area_mm2: number; min_area_mm2: number; max_area_mm2: number; radius_mm: number; region: string };
export type LiveArmSolution = {
  schema: string; iteration: number; hardpoints_mm: Record<string, ArmVec>; nodes_mm: ArmVec[];
  members: ArmMember[]; force_n: ArmVec; model_hash?: string;
  metrics: { volume_mm3: number; mass_kg: number; compliance_n_mm: number; weighted_compliance_n_mm: number;
    tip_displacement_mm: ArmVec; tip_deflection_mm: number; max_relative_residual: number;
    before_weighted_compliance_n_mm: number; accepted: boolean };
};
export type ArmRenderMesh = { positions: Float32Array; normals: Float32Array; colors: Float32Array; memberCount: number };
export type ArmView = { right: ArmVec; up: ArmVec; front: ArmVec; center: ArmVec; scale: [number, number]; px: number; project: (p: ArmVec) => [number, number] };
const subtract = (a: ArmVec, b: ArmVec): ArmVec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const armDot = (a: ArmVec, b: ArmVec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: ArmVec, b: ArmVec): ArmVec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: ArmVec): ArmVec => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

// Same pose, camera and scale for every solve. Displacements are measurements,
// never applied to the nodes; there is no exaggerated deformation or skin.
export function liveArmView(width: number, height: number): ArmView {
  const right: ArmVec = [Math.cos(0.34), 0, -Math.sin(0.34)];
  const front: ArmVec = [Math.sin(0.34) * Math.cos(0.23), Math.sin(0.23), Math.cos(0.34) * Math.cos(0.23)];
  const up = cross(front, right);
  const center: ArmVec = [430, 325, 0];
  const px = Math.min((width - 28) / 1100, (height - 48) / 730);
  return { right, front, up, center, px, scale: [2 * px / width, 2 * px / height],
    project: p => { const v = subtract(p, center); return [width / 2 + armDot(v, right) * px, height / 2 - armDot(v, up) * px]; } };
}

/** Nominal cylinder radius comes directly from the solved area. Eight-sided
 * display tessellation approximates its circular cross-section. Overlapping
 * opaque members show the compound envelope, without an invented housing. */
export function buildLiveArmMesh(solution: LiveArmSolution): ArmRenderMesh {
  const sides = 8;
  const count = solution.members.length * sides * 12;
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3), colors = new Float32Array(count * 3);
  let cursor = 0;
  function vertex(p: ArmVec, n: ArmVec, color: ArmVec) {
    positions.set(p, cursor); normals.set(n, cursor); colors.set(color, cursor); cursor += 3;
  }
  for (const member of solution.members) {
    const a = solution.nodes_mm[member.a], b = solution.nodes_mm[member.b];
    if (!a || !b || !(member.area_mm2 > 0)) throw new Error("Invalid solved arm member");
    const axis = unit(subtract(b, a));
    const u = unit(cross(axis, Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]));
    const v = cross(axis, u), radius = Math.sqrt(member.area_mm2 / Math.PI);
    const region = String(member.region);
    const joint = /shoulder|elbow|wrist|joint|bearing|shaft/.test(region);
    const color: ArmVec = joint ? [0.29, 0.45, 0.49] : [0.42, 0.47, 0.48];
    const normal = (angle: number): ArmVec => u.map((value, i) => value * Math.cos(angle) + v[i] * Math.sin(angle)) as ArmVec;
    const point = (center: ArmVec, n: ArmVec): ArmVec => center.map((value, i) => value + radius * n[i]) as ArmVec;
    for (let side = 0; side < sides; side++) {
      const n0 = normal(side * Math.PI * 2 / sides), n1 = normal((side + 1) * Math.PI * 2 / sides);
      const a0 = point(a, n0), a1 = point(a, n1), b0 = point(b, n0), b1 = point(b, n1);
      vertex(a0, n0, color); vertex(a1, n1, color); vertex(b1, n1, color);
      vertex(a0, n0, color); vertex(b1, n1, color); vertex(b0, n0, color);
      const negative: ArmVec = axis.map(x => -x) as ArmVec;
      vertex(a, negative, color); vertex(a1, negative, color); vertex(a0, negative, color);
      vertex(b, axis, color); vertex(b0, axis, color); vertex(b1, axis, color);
    }
  }
  return { positions, normals, colors, memberCount: solution.members.length };
}

const VERTEX = `attribute vec3 previous; attribute vec3 target; attribute vec3 normal; attribute vec3 color;
uniform vec3 right; uniform vec3 up; uniform vec3 front; uniform vec3 center; uniform vec2 scale; uniform float blend;
varying vec3 n; varying vec3 tint; varying float lateral;
void main(){vec3 point=mix(previous,target,blend); vec3 p=point-center;
gl_Position=vec4(dot(p,right)*scale.x,dot(p,up)*scale.y,-dot(p,front)/1800.0,1.0);
n=vec3(dot(normal,right),dot(normal,up),dot(normal,front)); tint=color; lateral=point.z;}`;
const FRAGMENT = `precision mediump float; varying vec3 n; varying vec3 tint; varying float lateral; uniform bool section;
void main(){if(section && lateral>0.0)discard; vec3 normal=normalize(n)*(gl_FrontFacing?1.0:-1.0);
vec3 light=normalize(vec3(-0.5,0.75,0.85)); float diffuse=max(dot(normal,light),0.0);
float spec=pow(max(dot(normal,normalize(light+vec3(0.0,0.0,1.0))),0.0),36.0);
vec3 color=tint*(0.35+0.72*diffuse)+vec3(0.18)*spec;
if(section && abs(lateral)<0.85)color=mix(color,vec3(0.68,0.44,0.16),0.7);
gl_FragColor=vec4(pow(clamp(color,0.0,1.0),vec3(0.8)),1.0);}`;

export type LiveArmRenderer = { update: (mesh: ArmRenderMesh, from?: Float32Array) => void; draw: (view: ArmView, section: boolean, blend: number) => void; dispose: () => void };
export function mountLiveArmRenderer(canvas: HTMLCanvasElement): LiveArmRenderer | null {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram(); if (!program) return null;
  const shaders: WebGLShader[] = [], buffers: WebGLBuffer[] = [];
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type); if (!shader) throw new Error("Shader unavailable"); shaders.push(shader);
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error("Shader compile failed");
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Shader link failed");
    gl.useProgram(program);
    const attributes = ["previous", "target", "normal", "color"].map(name => {
      const buffer = gl.createBuffer(); if (!buffer) throw new Error("Buffer unavailable"); buffers.push(buffer);
      return { buffer, location: gl.getAttribLocation(program, name) };
    });
    const uniforms = Object.fromEntries(["right", "up", "front", "center", "scale", "blend", "section"].map(name => [name, gl.getUniformLocation(program, name)]));
    let count = 0;
    shaders.forEach(shader => gl.deleteShader(shader));
    return {
      update(mesh, from) {
        const values = [from?.length === mesh.positions.length ? from : mesh.positions, mesh.positions, mesh.normals, mesh.colors];
        attributes.forEach(({ buffer, location }, i) => {
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, values[i], gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
        });
        count = mesh.positions.length / 3;
      },
      draw(view, section, blend) {
        gl.useProgram(program); gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
        for (const key of ["right", "up", "front", "center"] as const) gl.uniform3fv(uniforms[key], view[key]);
        gl.uniform2fv(uniforms.scale, view.scale); gl.uniform1f(uniforms.blend, blend); gl.uniform1i(uniforms.section, Number(section));
        gl.drawArrays(gl.TRIANGLES, 0, count);
      },
      dispose() { buffers.forEach(buffer => gl.deleteBuffer(buffer)); gl.deleteProgram(program); },
    };
  } catch {
    shaders.forEach(shader => gl.deleteShader(shader)); buffers.forEach(buffer => gl.deleteBuffer(buffer)); gl.deleteProgram(program); return null;
  }
}

function clipSection(points: ArmVec[]): ArmVec[] {
  return points.flatMap((p, i) => {
    const previous = points[(i + points.length - 1) % points.length], out: ArmVec[] = [];
    if ((p[2] > 0) !== (previous[2] > 0)) {
      const t = previous[2] / (previous[2] - p[2]);
      out.push(previous.map((value, axis) => value + t * (p[axis] - value)) as ArmVec);
    }
    if (p[2] <= 0) out.push(p);
    return out;
  });
}

/** Depth-sorted software surface of the same members, not a saved fallback plate. */
export function drawLiveArmFallback(canvas: HTMLCanvasElement, mesh: ArmRenderMesh, view: ArmView, section: boolean, width: number, height: number) {
  const ctx = canvas.getContext("2d"); if (!ctx) return;
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0); ctx.clearRect(0, 0, width, height);
  const faces: { points: ArmVec[]; depth: number; color: string }[] = [];
  const light = unit([-0.5, 0.75, 0.85]);
  for (let i = 0; i < mesh.positions.length; i += 9) {
    const raw = [0, 3, 6].map(j => [mesh.positions[i + j], mesh.positions[i + j + 1], mesh.positions[i + j + 2]] as ArmVec);
    const points = section ? clipSection(raw) : raw; if (points.length < 3) continue;
    const normal = unit(cross(subtract(raw[1], raw[0]), subtract(raw[2], raw[0])));
    const facing = armDot(normal, view.front); const sign = facing < 0 ? -1 : 1;
    const n: ArmVec = [armDot(normal, view.right) * sign, armDot(normal, view.up) * sign, Math.abs(facing)];
    const intensity = 0.35 + 0.72 * Math.max(0, armDot(n, light));
    const rgb = [0, 1, 2].map(j => Math.round(255 * Math.pow(Math.min(1, mesh.colors[i + j] * intensity), 0.8)));
    faces.push({ points, depth: points.reduce((sum, p) => sum + armDot(p, view.front), 0) / points.length, color: `rgb(${rgb.join(",")})` });
  }
  faces.sort((a, b) => a.depth - b.depth);
  for (const face of faces) {
    ctx.fillStyle = face.color; ctx.beginPath();
    face.points.forEach((p, i) => { const xy = view.project(p); if (i) ctx.lineTo(...xy); else ctx.moveTo(...xy); });
    ctx.closePath(); ctx.fill();
  }
}
