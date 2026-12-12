/** Public analytic housing geometry. No assets, skins over a lattice, or
 * invented displacement. Keep this module dependency-free for evidence jobs. */
export type HousingVec = [number, number, number];
type Radii = [number, number];
export type HousingProfile = { axial_mm: number; outer_radii_mm: Radii; inner_radii_mm: Radii };
export type SolvedHousing = {
  id: "shoulder" | "elbow" | "wrist"; center_mm: HousingVec; axis: HousingVec;
  length_mm: number; clocking_rad: number; outer_radii_mm: Radii; inner_radii_mm: Radii;
  wall_mm: number; shaft_bore_radius_mm: number; seat_outer_radius_mm: number;
  bearing_span_mm: number; seat_width_mm: number; rib_thickness_mm: Radii;
  rib_extent_mm: Radii; profiles: HousingProfile[]; volume_mm3: number; initial_volume_mm3: number;
};
export type HousingLink = {
  id: string; start_mm: HousingVec; end_mm: HousingVec; outer_radii_mm: Radii;
  inner_radii_mm: Radii; clocking_rad: number;
  profiles?: { t: number; outer_radii_mm: Radii; inner_radii_mm: Radii }[];
};
export type LiveHousingSolution = {
  schema: string; iteration: number; hardpoints_mm: Record<string, HousingVec>; housings: SolvedHousing[];
  links: HousingLink[]; force_n: HousingVec;
  metrics: { volume_mm3: number; mass_kg: number; compliance_n_mm: number; weighted_compliance_n_mm: number;
    before_weighted_compliance_n_mm: number; tip_displacement_mm: HousingVec; tip_deflection_mm: number;
    accepted: boolean; relative_volume_error: number; max_symmetry_error: number };
};
export type HousingPart = { name: string; region: string; kind: "shell" | "cavity" | "seat" | "rib" | "cut" | "fixed" | "cover"; startVertex: number; vertexCount: number; fixed: boolean; structural: boolean };
export type HousingRenderMesh = { positions: Float32Array; normals: Float32Array; colors: Float32Array; memberCount: number; parts: HousingPart[]; view: "exterior" | "section" };
const add = (a: HousingVec, b: HousingVec): HousingVec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: HousingVec, b: HousingVec): HousingVec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: HousingVec, n: number): HousingVec => [a[0] * n, a[1] * n, a[2] * n];
const cross = (a: HousingVec, b: HousingVec): HousingVec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: HousingVec): HousingVec => mul(a, 1 / (Math.hypot(...a) || 1));
const COLOR = {
  orange: [0.84, 0.205, 0.035] as HousingVec,
  cream: [0.72, 0.73, 0.69] as HousingVec,
  cavity: [0.39, 0.43, 0.42] as HousingVec,
  steel: [0.46, 0.52, 0.55] as HousingVec,
  graphite: [0.075, 0.095, 0.105] as HousingVec,
  bronze: [0.48, 0.32, 0.12] as HousingVec,
  cut: [0.82, 0.57, 0.19] as HousingVec,
};

class SurfaceBuilder {
  positions: number[] = []; normals: number[] = []; colors: number[] = []; parts: HousingPart[] = [];
  part(name: string, region: string, kind: HousingPart["kind"], fn: () => void) {
    const startVertex = this.positions.length / 3;
    fn();
    this.parts.push({ name, region, kind, startVertex, vertexCount: this.positions.length / 3 - startVertex,
      fixed: kind === "fixed", structural: kind !== "fixed" && kind !== "cover" });
  }
  triangle(a: HousingVec, b: HousingVec, c: HousingVec, color: HousingVec, ns?: HousingVec[]) {
    const normal = unit(cross(sub(b, a), sub(c, a)));
    for (const [i, point] of [a, b, c].entries()) {
      this.positions.push(...point); this.normals.push(...(ns?.[i] ?? normal)); this.colors.push(...color);
    }
  }
  quad(a: HousingVec, b: HousingVec, c: HousingVec, d: HousingVec, color: HousingVec, ns?: HousingVec[]) {
    this.triangle(a, b, c, color, ns && [ns[0], ns[1], ns[2]]);
    this.triangle(a, c, d, color, ns && [ns[0], ns[2], ns[3]]);
  }
  finish(view: HousingRenderMesh["view"]): HousingRenderMesh {
    return { positions: new Float32Array(this.positions), normals: new Float32Array(this.normals),
      colors: new Float32Array(this.colors), memberCount: 0, parts: this.parts, view };
  }
}

type Frame = { center: HousingVec; axis: HousingVec; u: HousingVec; v: HousingVec };
const point = (frame: Frame, axial: number, x: number, y: number) =>
  add(add(add(frame.center, mul(frame.axis, axial)), mul(frame.u, x)), mul(frame.v, y));

/** Closed elliptical annular loft, including inner walls and end faces.
 * A longitudinal section uses a half ring and closes its exact wall cuts. */
function loft(builder: SurfaceBuilder, name: string, region: string, frame: Frame, profiles: HousingProfile[],
  color: HousingVec, options: { half?: boolean; fixed?: boolean; cutEnd?: boolean; detail?: number; fit?: (v: HousingVec, index: number) => HousingVec } = {}) {
  const count = options.detail ?? 64;
  const first = options.half ? Math.PI : 0, sweep = options.half ? Math.PI : 2 * Math.PI;
  const outer: HousingVec[][] = [], inner: HousingVec[][] = [], normals: HousingVec[][] = [];
  for (const [index, profile] of profiles.entries()) {
    const os: HousingVec[] = [], ins: HousingVec[] = [], ns: HousingVec[] = [];
    const before = profiles[Math.max(0, index - 1)], after = profiles[Math.min(profiles.length - 1, index + 1)];
    const length = after.axial_mm - before.axial_mm || 1;
    const da = (after.outer_radii_mm[0] - before.outer_radii_mm[0]) / length;
    const db = (after.outer_radii_mm[1] - before.outer_radii_mm[1]) / length;
    for (let j = 0; j <= count; j++) {
      const angle = first + sweep * j / count, co = Math.cos(angle), si = Math.sin(angle);
      os.push(point(frame, profile.axial_mm, profile.outer_radii_mm[0] * co, profile.outer_radii_mm[1] * si));
      ins.push(point(frame, profile.axial_mm, profile.inner_radii_mm[0] * co, profile.inner_radii_mm[1] * si));
      if (options.fit) {
        os[j] = options.fit(os[j], index);
        ins[j] = options.fit(ins[j], index);
      }
      ns.push(unit(add(add(mul(frame.u, co / profile.outer_radii_mm[0]), mul(frame.v, si / profile.outer_radii_mm[1])),
        mul(frame.axis, -(co * co * da / profile.outer_radii_mm[0] + si * si * db / profile.outer_radii_mm[1])))));
    }
    outer.push(os); inner.push(ins); normals.push(ns);
  }
  const kind = options.fixed ? "fixed" : "shell";
  builder.part(name + " / exterior", region, kind, () => {
    for (let i = 0; i < profiles.length - 1; i++) for (let j = 0; j < count; j++)
      builder.quad(outer[i][j], outer[i][j + 1], outer[i + 1][j + 1], outer[i + 1][j], color,
        [normals[i][j], normals[i][j + 1], normals[i + 1][j + 1], normals[i + 1][j]]);
  });
  builder.part(name + " / cavity wall", region, options.fixed ? "fixed" : "cavity", () => {
    for (let i = 0; i < profiles.length - 1; i++) for (let j = 0; j < count; j++) {
      const ni = (row: number, col: number) => mul(normals[row][col], -1);
      builder.quad(inner[i][j], inner[i + 1][j], inner[i + 1][j + 1], inner[i][j + 1], options.fixed ? color : COLOR.cavity,
        [ni(i, j), ni(i + 1, j), ni(i + 1, j + 1), ni(i, j + 1)]);
    }
  });
  const end = profiles.length - 1;
  builder.part(name + " / end faces", region, options.fixed ? "fixed" : options.cutEnd ? "cut" : "shell", () => {
    for (let j = 0; j < count; j++) {
      builder.quad(outer[0][j], inner[0][j], inner[0][j + 1], outer[0][j + 1], color);
      builder.quad(outer[end][j], outer[end][j + 1], inner[end][j + 1], inner[end][j], options.cutEnd ? COLOR.cut : color);
    }
  });
  if (options.half) builder.part(name + " / longitudinal wall cuts", region, "cut", () => {
    for (let i = 0; i < profiles.length - 1; i++) for (const j of [0, count])
      builder.quad(outer[i][j], inner[i][j], inner[i + 1][j], outer[i + 1][j], COLOR.cut);
  });
}

function sleeve(builder: SurfaceBuilder, name: string, region: string, frame: Frame, center: number, length: number,
  outer: number, inner: number, color: HousingVec, fixed = false, kind?: HousingPart["kind"]) {
  const first = builder.parts.length;
  loft(builder, name, region, frame, [-1, 1].map(sign => ({ axial_mm: center + sign * length / 2,
    outer_radii_mm: [outer, outer], inner_radii_mm: [inner, inner] })), color, { fixed, detail: 48 });
  if (kind) for (let i = first; i < builder.parts.length; i++) {
    builder.parts[i].kind = kind;
    builder.parts[i].structural = kind !== "fixed" && kind !== "cover";
  }
}

function box(builder: SurfaceBuilder, frame: Frame, center: HousingVec, size: HousingVec, color: HousingVec) {
  const vertices = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
    [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(signs =>
    point(frame, center[2] + signs[2] * size[2] / 2, center[0] + signs[0] * size[0] / 2, center[1] + signs[1] * size[1] / 2));
  for (const indices of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]])
    builder.quad(vertices[indices[0]], vertices[indices[1]], vertices[indices[2]], vertices[indices[3]], color);
}

function makeHousing(builder: SurfaceBuilder, housing: SolvedHousing, section: boolean) {
  const angle = housing.clocking_rad;
  const frame: Frame = { center: housing.center_mm, axis: housing.axis,
    u: [Math.cos(angle), Math.sin(angle), 0], v: [-Math.sin(angle), Math.cos(angle), 0] };
  // Remove the front half of the housing only. Retain the solved seats and
  // radial webs so both bearing planes remain inspectable on their fixed axis.
  const profiles = section ? [housing.profiles[0], { axial_mm: 0,
    outer_radii_mm: housing.outer_radii_mm, inner_radii_mm: housing.inner_radii_mm }] : housing.profiles;
  loft(builder, housing.id + " cast housing", housing.id, frame, profiles,
    housing.id === "wrist" ? COLOR.cream : COLOR.orange, { cutEnd: section });
  for (const sign of [-1, 1]) sleeve(builder, housing.id + (sign < 0 ? " rear bearing seat" : " front bearing seat"),
    housing.id, frame, sign * housing.bearing_span_mm / 2, housing.seat_width_mm,
    housing.seat_outer_radius_mm, housing.shaft_bore_radius_mm, COLOR.steel, false, "seat");
  builder.part(housing.id + " four solved radial webs", housing.id, "rib", () => {
    for (let axis = 0; axis < 2; axis++) for (const sign of [-1, 1]) {
      const outer = housing.inner_radii_mm[axis], seat = housing.seat_outer_radius_mm;
      const half = housing.rib_thickness_mm[axis] / 2;
      // Four strips follow the seat arc. A 0.25 mm casting union bridges
      // the chord error of the 48-sided ring across its full bearing width.
      const corner = (y: number, z: number, rim: boolean) => {
        const radial = rim ? outer + 0.25 : Math.sqrt(seat * seat - y * y) - 0.25;
        return axis === 0 ? point(frame,z,sign*radial,sign*y) : point(frame,z,-sign*y,sign*radial);
      };
      const [rear, front] = housing.rib_extent_mm;
      for (let j = 0; j < 4; j++) {
        const a = (j/2 - 1)*half, b = a + half/2;
        const corners = (z: number) => [corner(a,z,false), corner(a,z,true), corner(b,z,true), corner(b,z,false)];
        const [A,B,C,D] = corners(rear), [E,F,G,H] = corners(front);
        builder.quad(A,D,C,B,COLOR.cavity);
        builder.quad(E,F,G,H,COLOR.cavity);
        builder.quad(B,C,G,F,COLOR.cavity);
        builder.quad(D,A,E,H,COLOR.cavity);
        if (!j) builder.quad(A,B,F,E,COLOR.cavity);
        if (j === 3) builder.quad(C,D,H,G,COLOR.cavity);
      }
    }
  });
  // Fixed shaft/collars are explanatory interface hardware, not optimized
  // shells. Dimensions derive solely from the immutable bore and region ID.
  const shaftLength = { shoulder: 210, elbow: 180, wrist: 148 }[housing.id];
  const fixedFrame: Frame = { ...frame, u: [1, 0, 0], v: [0, 1, 0] };
  sleeve(builder, housing.id + " fixed hollow shaft", housing.id, fixedFrame, 0, shaftLength,
    housing.shaft_bore_radius_mm * 0.965, housing.shaft_bore_radius_mm * 0.56, COLOR.steel, true);
  for (const sign of [-1, 1]) {
    const at = sign * (shaftLength / 2 - 4);
    sleeve(builder, housing.id + " fixed locating collar", housing.id, fixedFrame, at, 8,
      housing.shaft_bore_radius_mm * 1.20, housing.shaft_bore_radius_mm * 0.97, COLOR.graphite, true);
    for (let bolt = 0; bolt < 6; bolt++) {
      const a = bolt * Math.PI / 3, radius = housing.shaft_bore_radius_mm * 1.09;
      const boltFrame = { ...fixedFrame, center: add(fixedFrame.center, [radius * Math.cos(a), radius * Math.sin(a), 0]) };
      sleeve(builder, housing.id + " collar fastener", housing.id, boltFrame, at + sign * 5, 2,
        1.6, 0.65, COLOR.steel, true);
    }
  }
  if (!section) {
    // Removable non-load-bearing visualization hardware. Its edge follows
    // the actual solved ellipse; it never substitutes for the structural shell.
    const start = builder.parts.length, face = housing.length_mm / 2;
    const aperture = housing.shaft_bore_radius_mm * 1.25;
    const coverProfiles = [[0.3, 0.997], [2, 0.985], [5, 0.88]].map(([offset, factor]) => ({
      axial_mm: face + offset,
      outer_radii_mm: housing.outer_radii_mm.map(radius => radius * factor) as Radii,
      inner_radii_mm: [aperture, aperture] as Radii,
    }));
    loft(builder, housing.id + " removable dust cover", housing.id, frame, coverProfiles,
      housing.id === "wrist" ? [0.58, 0.61, 0.59] : [0.69, 0.175, 0.031]);
    for (let i = start; i < builder.parts.length; i++) {
      builder.parts[i].kind = "cover"; builder.parts[i].structural = false;
    }
    for (let screw = 0; screw < 8; screw++) {
      const a = screw * Math.PI / 4;
      const screwFrame = { ...frame, center: point(frame, 0,
        housing.outer_radii_mm[0] * 0.79 * Math.cos(a), housing.outer_radii_mm[1] * 0.79 * Math.sin(a)) };
      sleeve(builder, housing.id + " dust-cover screw", housing.id, screwFrame, face + 6, 2,
        2.2, 0.8, COLOR.steel, false, "cover");
    }
  }
}

function makeLink(builder: SurfaceBuilder, link: HousingLink, section: boolean, housings: SolvedHousing[]) {
  const delta = sub(link.end_mm, link.start_mm), length = Math.hypot(...delta), axis = unit(delta);
  const u = unit([-axis[1], axis[0], 0]);
  const frame: Frame = { center: link.start_mm, axis, u, v: [0, 0, 1] };
  const profiles = link.profiles?.length ? link.profiles.map(p => ({ axial_mm: p.t * length,
    outer_radii_mm: p.outer_radii_mm, inner_radii_mm: p.inner_radii_mm })) :
    [0, length].map(axial_mm => ({ axial_mm, outer_radii_mm: link.outer_radii_mm, inner_radii_mm: link.inner_radii_mm }));
  // Intersect each generator with the mid-wall ellipse. The beam model
  // spans joint centres, but its visible casting stops inside the wall.
  function fit(vertex: HousingVec, index: number): HousingVec {
    if (index !== 0 && index !== profiles.length - 1) return vertex;
    const end = index ? link.end_mm : link.start_mm;
    const h = housings.find(j => j.center_mm.every((x,i) => x === end[i]));
    if (!h) return vertex;
    const [a,b] = h.outer_radii_mm.map(r => r - h.wall_mm/2);
    const co = Math.cos(h.clocking_rad), si = Math.sin(h.clocking_rad);
    const project = ([x,y]: HousingVec) => [(co*x+si*y)/a, (co*y-si*x)/b];
    const offset = sub(vertex,end);
    const width = profiles[index].outer_radii_mm[0];
    const scale = Math.min(1, 0.88*Math.min(a,b)/width);
    offset[0] *= scale; offset[1] *= scale;
    const [x,y] = project(offset), [dx,dy] = project(axis);
    const A = dx*dx+dy*dy, B = x*dx+y*dy;
    const t = (-B + (index ? -1 : 1)*Math.sqrt(B*B+A*(1-x*x-y*y)))/A;
    return add(add(end,offset),mul(axis,t));
  }
  loft(builder, link.id + " hollow link", link.id, frame, profiles,
    link.id === "upper_arm" ? COLOR.cream : link.id === "tool_adapter" ? COLOR.graphite : COLOR.orange, { half: section, fit });
}

function fixedBase(builder: SurfaceBuilder, solution: LiveHousingSolution) {
  const base = solution.hardpoints_mm.base ?? [0, 0, 0], shoulder = solution.hardpoints_mm.shoulder;
  const frame: Frame = { center: base, axis: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] };
  builder.part("Fixed pedestal foot", "base", "fixed", () => box(builder, frame, [0, 0, 12], [212, 196, 24], COLOR.graphite));
  const height = shoulder[1] - base[1];
  loft(builder, "Fixed shoulder pedestal", "base", frame, [
    { axial_mm: 24, outer_radii_mm: [78, 70], inner_radii_mm: [60, 52] },
    { axial_mm: 45, outer_radii_mm: [66, 58], inner_radii_mm: [48, 40] },
    { axial_mm: height - 85, outer_radii_mm: [52, 48], inner_radii_mm: [34, 30] },
    { axial_mm: height - 48, outer_radii_mm: [52, 48], inner_radii_mm: [34, 30] },
  ], COLOR.orange, { fixed: true, detail: 48 });
  for (const x of [-83, 83]) for (const z of [-75, 75]) {
    const boltFrame = { ...frame, center: add(base, [x, 0, z]) };
    sleeve(builder, "Fixed base anchor", "base", boltFrame, 27, 6, 7, 2.7, COLOR.steel, true);
  }
  const wrist = solution.hardpoints_mm.wrist, flange = solution.hardpoints_mm.flange;
  const axis = unit(sub(flange, wrist)), u = unit([-axis[1], axis[0], 0]);
  const interfaceFrame: Frame = { center: flange, axis, u, v: [0, 0, 1] };
  sleeve(builder, "Fixed tool flange", "tool_adapter", interfaceFrame, 0, 13, 34, 15, COLOR.steel, true);
  sleeve(builder, "Fixed tool register", "tool_adapter", interfaceFrame, 7, 4, 24, 15, COLOR.graphite, true);
}

export function buildLiveArmHousingMeshes(solution: LiveHousingSolution): { exterior: HousingRenderMesh; section: HousingRenderMesh } {
  if (!solution.housings?.length || !solution.links?.length) throw new Error("Continuous housing solution is missing geometry");
  const make = (section: boolean) => {
    const builder = new SurfaceBuilder();
    fixedBase(builder, solution);
    solution.links.forEach(link => makeLink(builder, link, section, solution.housings));
    solution.housings.forEach(housing => makeHousing(builder, housing, section));
    return builder.finish(section ? "section" : "exterior");
  };
  return { exterior: make(false), section: make(true) };
}

/** FNV-1a of exact rendered position bytes, optionally restricted to real part
 * ranges. Same hash is used for browser evidence and hosted numerical checks. */
export function housingBufferHash(mesh: HousingRenderMesh, filter?: { region?: string; kinds?: HousingPart["kind"][] }): string {
  const bytes = new Uint8Array(mesh.positions.buffer, mesh.positions.byteOffset, mesh.positions.byteLength);
  let hash = 2166136261;
  const parts = filter ? mesh.parts.filter(p => (!filter.region || p.region === filter.region) && (!filter.kinds || filter.kinds.includes(p.kind))) :
    [{ startVertex: 0, vertexCount: mesh.positions.length / 3 }];
  for (const part of parts) for (let i = part.startVertex * 12; i < (part.startVertex + part.vertexCount) * 12; i++) hash = Math.imul(hash ^ bytes[i], 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}
