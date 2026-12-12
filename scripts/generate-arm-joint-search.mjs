#!/usr/bin/env node
// Deterministic public synthetic fixed-pose structure/interface-compliance search.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(import.meta.url),
  root = path.dirname(path.dirname(script));
const digest = (x) => crypto.createHash("sha256").update(x).digest("hex");
function read(name) {
  const raw = fs.readFileSync(path.join(root, "public/data", name));
  return [JSON.parse(raw), digest(raw)];
}
const [transfer, transferHash] = read("sage-public-arm-load-transfer-v1.json");
const [study, geometryHash] = read("sage-public-arm-geometry-study-v1.json");
const [loads, loadsHash] = read("sage-public-arm-cutting-loads-v1.json");
if ([transfer, study, loads].some((x) => x.evidence_class !== "SIMULATED"))
  throw Error("SIMULATED public inputs required");
if (
  JSON.stringify(transfer.hardpoints_mm) !== JSON.stringify(study.hardpoints_mm)
)
  throw Error("Hardpoints mismatch");
if (
  transfer.source_sha256.geometry !== geometryHash ||
  transfer.source_sha256.loads !== loadsHash
)
  throw Error("Source hashes mismatch");
const joints = ["shoulder", "elbow", "wrist"],
  points = study.hardpoints_mm;
const add = (a, b) => a.map((v, i) => v + b[i]),
  sub = (a, b) => a.map((v, i) => v - b[i]);
const norm = (a) => Math.hypot(...a),
  dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const zero = () => Array.from({ length: 3 }, () => [0, 0, 0]);
const mv = (m, v) => m.map((row) => dot(row, v));
const mplus = (a, b) => a.map((row, i) => row.map((v, j) => v + b[i][j]));
const scaled = (m, s) => m.map((row) => row.map((v) => v * s));
function assert(x, message) {
  if (!x) throw Error(message);
}
function positive(m) {
  const l = zero();
  for (let i = 0; i < 3; i++)
    for (let j = 0; j <= i; j++) {
      let v = m[i][j];
      for (let k = 0; k < j; k++) v -= l[i][k] * l[j][k];
      if (i === j) {
        if (!(v > 0)) return false;
        l[i][j] = Math.sqrt(v);
      } else l[i][j] = v / l[j][j];
    }
  return true;
}
const params = {
  shoulder: {
    spans: [60, 95, 130],
    inner: 72,
    outer: 112,
    motor: 110,
    reducer: 125,
    motorLengths: [35, 45, 55],
    reducerLengths: [25, 32, 40],
    baseMass: 1.8,
    gear: 90000,
    torques: [70, 160, 280],
    radial: [1400, 2600, 4200],
  },
  elbow: {
    spans: [45, 70, 95],
    inner: 60,
    outer: 94,
    motor: 85,
    reducer: 100,
    motorLengths: [28, 36, 44],
    reducerLengths: [20, 26, 32],
    baseMass: 1.1,
    gear: 65000,
    torques: [60, 120, 200],
    radial: [1200, 2200, 3600],
  },
  wrist: {
    spans: [28, 44, 60],
    inner: 41,
    outer: 68,
    motor: 55,
    reducer: 68,
    motorLengths: [22, 28, 34],
    reducerLengths: [16, 21, 26],
    baseMass: 0.5,
    gear: 28000,
    torques: [20, 45, 80],
    radial: [700, 1300, 2200],
  },
};
const envelope = Object.fromEntries(
  joints.map((j) => [
    j,
    {
      diameter_mm: study.candidates[study.best_index].geometry[j].diameter_mm,
      height_mm:
        study.candidates[study.best_index].geometry[j].housing_length_mm,
    },
  ]),
);
const packages = {},
  byJoint = {};
for (const joint of joints) {
  const p = params[joint];
  byJoint[joint] = [];
  for (let drive = 0; drive < 3; drive++)
    for (let spanIndex = 0; spanIndex < 3; spanIndex++) {
      const id = `${joint}-d${drive + 1}-s${spanIndex + 1}`,
        span = p.spans[spanIndex],
        s = span / 1000;
      const kr = [0.8e8, 1.3e8, 2e8][drive],
        ratio = [50, 80, 110][drive],
        servo = [45, 65, 85][drive];
      const gear = p.gear * [1, 1.7, 2.8][drive],
        torsion = 1 / (1 / gear + 1 / (ratio ** 2 * servo));
      const motorDiameter = p.motor + 14 * drive,
        reducerDiameter = p.reducer + 14 * drive,
        outer = p.outer + 12 * drive;
      const housing = Math.max(outer, motorDiameter, reducerDiameter) + 10;
      const height =
        span + p.motorLengths[drive] + p.reducerLengths[drive] + 20;
      const mass = p.baseMass * [1, 1.45, 2.1][drive] + span * 0.008;
      const item = {
        id,
        joint,
        bearing_span_mm: span,
        bearing_outer_mm: outer,
        bearing_inner_mm: p.inner,
        motor_diameter_mm: motorDiameter,
        motor_length_mm: p.motorLengths[drive],
        reducer_diameter_mm: reducerDiameter,
        reducer_length_mm: p.reducerLengths[drive],
        housing_outer_mm: housing,
        height_mm: height,
        ratio,
        mass_kg: mass,
        radial_stiffness_n_per_m_per_bearing: kr,
        axial_pair_stiffness_n_per_m: kr * 0.6,
        tilt_stiffness_nm_per_rad: (kr * s * s) / 2,
        output_torsional_stiffness_nm_per_rad: torsion,
        reducer_torsional_stiffness_nm_per_rad: gear,
        assumed_motor_holding_stiffness_nm_per_rad: servo,
        output_torque_nm: p.torques[drive],
        radial_capacity_n_per_bearing: p.radial[drive],
        axial_pair_capacity_n: p.radial[drive] * 0.8,
        envelope_fits:
          housing <= envelope[joint].diameter_mm &&
          height <= envelope[joint].height_mm,
      };
      assert(
        outer > p.inner &&
          span > 0 &&
          positive([
            [2 * kr, 0, 0],
            [0, 2 * kr, 0],
            [0, 0, kr * 0.6],
          ]),
        "Invalid package",
      );
      packages[id] = item;
      byJoint[joint].push(id);
    }
}
const operations = transfer.operations;
assert(
  operations.length === 3 &&
    operations.every(
      (o) =>
        o.forces_n.length === 72 &&
        o.forces_n.every((f) => f.length === 3 && f.every(Number.isFinite)),
    ),
  "Expected 216 force samples",
);
const demand = {};
for (const joint of joints) {
  const r = sub(points.flange, points[joint]).map((v) => v / 1000);
  demand[joint] = operations.flatMap((o) =>
    o.forces_n.map((f, sample) => ({
      operation: o.id,
      sample,
      f,
      m: cross(r, f),
    })),
  );
}
function jointMatrix(joint, p) {
  const r = sub(points.flange, points[joint]).map((v) => v / 1000);
  // A=-skew(r) maps rotation into theta cross r.
  const a = [
    [0, r[2], -r[1]],
    [-r[2], 0, r[0]],
    [r[1], -r[0], 0],
  ];
  const ct = [
    1 / (2 * p.radial_stiffness_n_per_m_per_bearing),
    1 / (2 * p.radial_stiffness_n_per_m_per_bearing),
    1 / p.axial_pair_stiffness_n_per_m,
  ];
  const cr = [
    1 / p.tilt_stiffness_nm_per_rad,
    1 / p.tilt_stiffness_nm_per_rad,
    1 / p.output_torsional_stiffness_nm_per_rad,
  ];
  return a.map((row, i) =>
    row.map(
      (_, j) =>
        (i === j ? ct[i] : 0) +
        cr.reduce((sum, v, k) => sum + a[i][k] * v * a[j][k], 0),
    ),
  );
}
const compliance = {},
  screen = {};
let maxVirtualWorkError = 0;
for (const p of Object.values(packages)) {
  let torque = 0,
    radial = 0,
    axial = 0;
  for (const { f, m } of demand[p.joint]) {
    torque = Math.max(torque, Math.abs(m[2]));
    axial = Math.max(axial, Math.abs(f[2]));
    const s = p.bearing_span_mm / 1000;
    radial = Math.max(
      radial,
      Math.hypot(f[0] / 2 + m[1] / s, f[1] / 2 - m[0] / s),
      Math.hypot(f[0] / 2 - m[1] / s, f[1] / 2 + m[0] / s),
    );
  }
  const reasons = [];
  if (!p.envelope_fits) reasons.push("envelope");
  if (torque > p.output_torque_nm) reasons.push("output-torque");
  if (radial > p.radial_capacity_n_per_bearing) reasons.push("bearing-radial");
  if (axial > p.axial_pair_capacity_n) reasons.push("bearing-axial");
  screen[p.id] = {
    feasible: reasons.length === 0,
    rejection_reasons: reasons,
    peak_output_torque_nm: torque,
    peak_radial_bearing_load_n: radial,
    peak_pair_axial_load_n: axial,
  };
  compliance[p.id] = jointMatrix(p.joint, p);
  assert(positive(compliance[p.id]), "Joint compliance not positive definite");
  for (const { f, m } of demand[p.joint]) {
    const viaWrench =
      (f[0] ** 2 + f[1] ** 2) / (2 * p.radial_stiffness_n_per_m_per_bearing) +
      f[2] ** 2 / p.axial_pair_stiffness_n_per_m +
      (m[0] ** 2 + m[1] ** 2) / p.tilt_stiffness_nm_per_rad +
      m[2] ** 2 / p.output_torsional_stiffness_nm_per_rad;
    maxVirtualWorkError = Math.max(
      maxVirtualWorkError,
      Math.abs(dot(f, mv(compliance[p.id], f)) - viaWrench) /
        Math.max(viaWrench, 1e-30),
    );
  }
}
assert(
  maxVirtualWorkError < 1e-12,
  "Jacobian/wrench virtual-work identity failed",
);
let maxSymmetry = 0,
  maxDecomposition = 0,
  maxReversal = 0;
const candidates = [],
  densityKgM3 = 2700;
let total = 0;
for (const design of transfer.designs) {
  const structure = scaled(design.flange_compliance_mm_per_n, 0.001);
  assert(positive(structure), "Structure compliance not positive definite");
  const linkMass =
    design.element_densities.reduce((s, x) => s + x, 0) *
    transfer.grid.step_mm ** 3 *
    1e-9 *
    densityKgM3;
  for (const shoulder of byJoint.shoulder)
    for (const elbow of byJoint.elbow)
      for (const wrist of byJoint.wrist) {
        total++;
        const ids = { shoulder, elbow, wrist };
        if (Object.values(ids).some((id) => !screen[id].feasible)) continue;
        const jointC = Object.values(ids).reduce(
            (c, id) => mplus(c, compliance[id]),
            zero(),
          ),
          c = mplus(structure, jointC);
        assert(positive(c), "Total compliance not positive definite");
        maxSymmetry = Math.max(
          maxSymmetry,
          ...c.flatMap((row, i) =>
            row.map(
              (v, j) =>
                Math.abs(v - c[j][i]) / Math.max(...c.flat().map(Math.abs)),
            ),
          ),
        );
        const opResults = {};
        let peak = -1,
          peakOperation = "",
          peakSample = -1;
        for (const op of operations) {
          let opPeak = -1,
            record;
          for (let sample = 0; sample < op.forces_n.length; sample++) {
            const f = op.forces_n[sample],
              ds = mv(structure, f),
              dj = mv(jointC, f),
              dt = mv(c, f),
              deflection = norm(dt) * 1000;
            maxDecomposition = Math.max(
              maxDecomposition,
              norm(sub(dt, add(ds, dj))),
            );
            maxReversal = Math.max(
              maxReversal,
              norm(
                add(
                  dt,
                  mv(
                    c,
                    f.map((x) => -x),
                  ),
                ),
              ),
            );
            if (deflection > opPeak) {
              opPeak = deflection;
              record = {
                peak_mm: deflection,
                peak_structure_mm: norm(ds) * 1000,
                peak_joints_mm: norm(dj) * 1000,
                peak_sample: sample,
                force_n: f,
                total_displacement_mm: dt.map((v) => v * 1000),
                structure_displacement_mm: ds.map((v) => v * 1000),
                joints_displacement_mm: dj.map((v) => v * 1000),
                compliance_n_mm: dot(f, dt) * 1000,
              };
            }
          }
          opResults[op.id] = record;
          if (opPeak > peak) {
            peak = opPeak;
            peakOperation = op.id;
            peakSample = record.peak_sample;
          }
        }
        const packageMass = Object.values(ids).reduce(
          (s, id) => s + packages[id].mass_kg,
          0,
        );
        candidates.push({
          id: `${design.id}__${shoulder}__${elbow}__${wrist}`,
          link_design: design.id,
          mass_kg: linkMass + packageMass,
          link_mass_kg: linkMass,
          joint_package_mass_kg: packageMass,
          peak_mm: peak,
          peak_operation: peakOperation,
          peak_sample: peakSample,
          package_ids: ids,
          operations: opResults,
          total_flange_compliance_mm_per_n: scaled(c, 1000),
        });
      }
}
assert(candidates.length > 0, "No feasible candidates");
const sorted = [...candidates].sort(
  (a, b) =>
    a.mass_kg - b.mass_kg || a.peak_mm - b.peak_mm || a.id.localeCompare(b.id),
);
// Treat floating mass differences below 1e-9 kg as equal for dominance.
const pareto = sorted.filter(
  (a) =>
    !candidates.some(
      (b) =>
        b.id !== a.id &&
        b.mass_kg <= a.mass_kg + 1e-9 &&
        b.peak_mm <= a.peak_mm + 1e-12 &&
        (b.mass_kg < a.mass_kg - 1e-9 || b.peak_mm < a.peak_mm - 1e-12),
    ),
);
const lightest = [...pareto].sort(
  (a, b) =>
    a.mass_kg - b.mass_kg || a.peak_mm - b.peak_mm || a.id.localeCompare(b.id),
)[0];
const stiffest = [...pareto].sort(
  (a, b) =>
    a.peak_mm - b.peak_mm || a.mass_kg - b.mass_kg || a.id.localeCompare(b.id),
)[0];
const minMass = Math.min(...pareto.map((x) => x.mass_kg)),
  maxMass = Math.max(...pareto.map((x) => x.mass_kg));
const minPeak = Math.min(...pareto.map((x) => x.peak_mm)),
  maxPeak = Math.max(...pareto.map((x) => x.peak_mm));
const kneeScore = (x) =>
  Math.hypot(
    (x.mass_kg - minMass) / (maxMass - minMass || 1),
    (x.peak_mm - minPeak) / (maxPeak - minPeak || 1),
  );
const balanced = [...pareto].sort(
  (a, b) =>
    kneeScore(a) - kneeScore(b) ||
    a.mass_kg - b.mass_kg ||
    a.id.localeCompare(b.id),
)[0];
// Analytic limit checks separate tilt-only response from unchanged translation/torsion.
const samplePackage = packages[byJoint.shoulder[0]];
const doubledTilt =
  (samplePackage.radial_stiffness_n_per_m_per_bearing *
    ((2 * samplePackage.bearing_span_mm) / 1000) ** 2) /
  2;
assert(
  Math.abs(samplePackage.tilt_stiffness_nm_per_rad / doubledTilt - 0.25) <
    1e-14,
  "Span scaling failed",
);
let stiffLimitError = 0;
for (const design of transfer.designs) {
  const c = scaled(design.flange_compliance_mm_per_n, 0.001);
  assert(
    JSON.stringify(mplus(c, zero())) === JSON.stringify(c),
    "Zero-joint recovery failed",
  );
  const stiff = {
    ...samplePackage,
    radial_stiffness_n_per_m_per_bearing:
      samplePackage.radial_stiffness_n_per_m_per_bearing * 1e15,
    axial_pair_stiffness_n_per_m:
      samplePackage.axial_pair_stiffness_n_per_m * 1e15,
    tilt_stiffness_nm_per_rad: samplePackage.tilt_stiffness_nm_per_rad * 1e15,
    output_torsional_stiffness_nm_per_rad:
      samplePackage.output_torsional_stiffness_nm_per_rad * 1e15,
  };
  const correction = jointMatrix("shoulder", stiff);
  stiffLimitError = Math.max(
    stiffLimitError,
    norm(correction.flat()) / norm(c.flat()),
  );
}
assert(stiffLimitError < 1e-12, "Infinite-stiffness recovery failed");
for (const joint of joints) {
  const p = packages[byJoint[joint][0]],
    r = sub(points.flange, points[joint]).map((x) => x / 1000);
  const projectedPeakTorque = Math.max(
    ...demand[joint].map(({ f }) => Math.abs(r[0] * f[1] - r[1] * f[0])),
  );
  assert(
    Math.abs(screen[p.id].peak_output_torque_nm - projectedPeakTorque) < 1e-9,
    "Output torque screen disagrees with the in-plane moment",
  );
  for (const { f, m } of demand[joint]) {
    const s = p.bearing_span_mm / 1000,
      top = [f[0] / 2 + m[1] / s, f[1] / 2 - m[0] / s, 0],
      bottom = [f[0] / 2 - m[1] / s, f[1] / 2 + m[0] / s, 0];
    const recovered = add(
      cross([0, 0, s / 2], top),
      cross([0, 0, -s / 2], bottom),
    );
    assert(
      norm(sub(add(top, bottom), [f[0], f[1], 0])) < 1e-9 &&
        norm(sub(recovered, [m[0], m[1], 0])) < 1e-9,
      "Bearing resultant check failed",
    );
    assert(norm(sub(m, cross(r, f))) < 1e-12, "Wrench check failed");
  }
}
assert(
  maxSymmetry < 1e-8 && maxDecomposition < 1e-12 && maxReversal < 1e-12,
  "Compliance validation failed",
);
const output = {
  schema: "sage-public-arm-joint-search/v1",
  evidence_class: "SIMULATED",
  physical_authority: "non-actuating",
  source_sha256: {
    load_transfer: transferHash,
    geometry: geometryHash,
    cutting_loads: loadsHash,
    generator: digest(fs.readFileSync(script)),
  },
  hardpoints_mm: points,
  total_candidates: total,
  feasible_candidates: candidates.length,
  pareto,
  selections: {
    lightest: lightest.id,
    balanced: balanced.id,
    stiffest: stiffest.id,
  },
  packages,
  feasible_points: candidates.map((c) => ({
    id: c.id,
    link_design: c.link_design,
    mass_kg: c.mass_kg,
    peak_mm: c.peak_mm,
  })),
  package_screening: screen,
  envelope_caps: envelope,
  selection_rule:
    "Balanced minimizes Euclidean distance to the unattainable ideal (minimum mass, minimum peak displacement) after min-max normalization across this Pareto frontier; ties choose lower mass then lexical ID. This discrete knee depends on the declared catalog, not a user utility function.",
  model: {
    joint_axis:
      "All synthetic motor/reducer and bearing axes are global z at the unchanged public joint centers.",
    formula:
      "C_total=C_structure+sum(J*C_joint*J^T), J=[I,-skew(flange-joint)]; all assembly in SI, exported flange compliance in mm/N.",
    bearing_formula:
      "Translation: diag(1/(2kr),1/(2kr),1/ka). Rotation: diag(2/(kr*s^2),2/(kr*s^2),1/kt).",
    drivetrain_formula:
      "1/kt=1/kgear+1/(ratio^2*assumed_motor_holding_stiffness). Output torque ratings are independently assumed synthetic limits.",
    mass_formula:
      "Link mass=sum(existing solved densities)*voxel volume*2700 kg/m^3. Additional package mass excludes existing FEM protected core/housing material.",
    package_mass_formula:
      "joint_base_mass*[1,1.45,2.1][drive]+bearing_span_mm*0.008 kg/mm; explicit synthetic bookkeeping, not vendor CAD or inferred ratings.",
    material_density_kg_m3: densityKgM3,
    operation_samples: 216,
    gravity_included: false,
    envelope_basis:
      "Diameter and axial-length caps taken from public geometry study best_index joint envelopes; no collision or assembly-fit certification.",
    peak_contribution_basis:
      "Structure and joint displacement norms are evaluated at each operation total-displacement peak sample. Vector contributions add; their norms generally do not.",
  },
  validation: {
    passed: true,
    source_hashes_match: true,
    hardpoints_unchanged: true,
    all_compliance_matrices_positive_definite: true,
    max_relative_symmetry_error: maxSymmetry,
    max_vector_decomposition_error_m: maxDecomposition,
    max_force_reversal_error_m: maxReversal,
    max_relative_jacobian_virtual_work_error: maxVirtualWorkError,
    doubled_span_tilt_compliance_ratio:
      samplePackage.tilt_stiffness_nm_per_rad / doubledTilt,
    bearing_force_moment_balance_passed: true,
    zero_joint_compliance_recovers_structure: true,
    relative_stiff_joint_limit_error: stiffLimitError,
    output_torque_screen_matches_in_plane_moment: true,
    pareto_points: pareto.length,
  },
  caveats: [
    "Synthetic fixed-pose structure–joint compliance study; no vendor hardware, measured force, purchase recommendation or certified robot design.",
    "The structure matrices come from actual solved density FEM; the added interfaces are analytical springs in series, not re-meshed joint contacts. Existing core flexibility remains.",
    "Holding-control stiffness is assumed, not inferred from torque rating. Capacity checks include only supplied cutting loads; gravity, dynamics, accelerations, friction, fatigue, buckling and thermal duty are excluded.",
    "Material mass uses declared generic aluminium density. Added package masses exclude FEM core/housing material by assumption; this is conceptual accounting, not a collision-checked assembly bill of materials.",
    "Envelope screening checks only diameter and axial stack length; nominal shaft-interface dimensions are synthetic. No mechanical fit or local clearance is proven.",
    "Worst displacement is over all 216 provided samples only. Pareto choices are optimal only within this finite declared catalog and fixed-pose model.",
  ],
};
const encoded = JSON.stringify(output) + "\n",
  destination = path.join(
    root,
    "public/data/sage-public-arm-joint-search-v1.json",
  );
if (process.argv.includes("--check"))
  assert(
    fs.readFileSync(destination, "utf8") === encoded,
    "Generated artifact differs byte-for-byte",
  );
else fs.writeFileSync(destination, encoded);
console.log(
  JSON.stringify({
    check: process.argv.includes("--check"),
    total,
    feasible: candidates.length,
    pareto: pareto.length,
    selections: Object.fromEntries(
      [
        ["lightest", lightest],
        ["balanced", balanced],
        ["stiffest", stiffest],
      ].map(([name, x]) => [
        name,
        {
          id: x.id,
          mass_kg: x.mass_kg,
          peak_mm: x.peak_mm,
          peak_operation: x.peak_operation,
        },
      ]),
    ),
  }),
);
