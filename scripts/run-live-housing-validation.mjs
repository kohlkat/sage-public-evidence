// NODE_OPTIONS=--experimental-strip-types node scripts/run-live-housing-validation.mjs scratch
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLiveFactory } from '../lib/live-factory.mjs';
import { createLiveArmHousingSolver } from '../lib/live-arm-housing.mjs';
import { buildLiveArmHousingMeshes } from '../app/live-arm-housing-mesh.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(process.argv[2] || 'housing-scratch');
mkdirSync(output, { recursive: true });
const digest = data => createHash('sha256').update(data).digest('hex');
const sources = Object.fromEntries([
  'app/live-arm-housing-mesh.ts', 'lib/live-arm-housing.mjs',
  'lib/live-factory.mjs', 'lib/live-morphology.mjs', 'app/adaptation-drawing.js',
  'scripts/run-live-housing-validation.mjs', 'scripts/verify-live-housing-cuda.py',
].map(name => [name, digest(readFileSync(join(root, name)))]));

const seed = 51201;
const factory = createLiveFactory({ seed });
const histories = Array.from({ length: 6 }, () => []);
for (let frame = 0; frame < 576; frame++) {
  const world = factory.step();
  if ((frame + 1) % 72) continue;
  for (const cell of world.cells) {
    if (!cell.forceN || cell.lastSourceFrame >= cell.lastArrival || cell.lastArrival > frame) {
      throw Error('A scheduled sample has no delivered force.');
    }
    histories[cell.id - 1].push({
      frame, cell: cell.id, sourceFrame: cell.lastSourceFrame, arrivalFrame: cell.lastArrival, forceN: cell.forceN,
    });
  }
}

const reference = histories[1];
const magnitude = Math.hypot(...reference[0].forceN);
const axis = reference[0].forceN.map(value => value / magnitude);
const transverse = [-axis[1], axis[0], 0].map(value => value / Math.hypot(axis[0], axis[1]));
function directionControl(id, direction) {
  return { id, kind: 'matchedMagnitudeDirectionControl',
    loads: reference.map(packet => ({ ...packet, forceN: direction.map(value => value * Math.hypot(...packet.forceN)) })) };
}
const trials = [
  ...histories.map((loads, index) => ({ id: `live-cell-${index + 1}`, kind: 'asDelivered', loads })),
  directionControl('repeated-direction', axis), directionControl('exact-repeat', axis),
  directionControl('opposite-direction', axis.map(x => -x)), directionControl('transverse-direction', transverse),
  directionControl('half-magnitude', axis.map(x => 0.5*x)), directionControl('double-magnitude', axis.map(x => 2*x)),
];
const matchingForce = Math.hypot(...reference.at(-1).forceN);
const forces = [axis, transverse].map(direction => direction.map(value => value * matchingForce));
const loadSwap = { forcesN: forces, rows: [] };
const magnitudeSweep = [];
const meshes = {};
const records = [];

function meshDigest(mesh) {
  return digest(Buffer.from(mesh.positions.buffer, mesh.positions.byteOffset, mesh.positions.byteLength));
}

function compareSurface(first, second) {
  if (first.positions.length !== second.positions.length || JSON.stringify(first.parts) !== JSON.stringify(second.parts)) {
    throw Error('Corresponding housing control meshes must have matching part ranges and vertex ordering.');
  }
  function measure(start, count) {
    let maxMovementMm = 0;
    let movedOverOneMicron = 0;
    for (let v = start; v < start + count; v++) {
      const k = 3 * v;
      const shift = Math.hypot(
        first.positions[k] - second.positions[k],
        first.positions[k + 1] - second.positions[k + 1],
        first.positions[k + 2] - second.positions[k + 2],
      );
      maxMovementMm = Math.max(maxMovementMm, shift);
      if (shift > 0.001) movedOverOneMicron++;
    }
    return { vertices: count, movedOverOneMicron, maxMovementMm };
  }
  const count = first.positions.length / 3;
  const parts = first.parts.map(part => ({
    name: part.name, region: part.region, kind: part.kind, fixed: part.fixed, structural:part.structural,
    ...measure(part.startVertex, part.vertexCount),
  }));
  for (const part of parts) {
    if (part.fixed && part.maxMovementMm > 1e-6) throw Error(`Fixed hardware moved: ${part.name}`);
  }
  return { ...measure(0, count), parts };
}

// Test the triangle soup, including the inner edges of the saddle strips.
// Projected triangle edges must clear the seat. Reject faces covering its centre too.
function checkFit(s, mesh) {
  const v = mesh.positions;
  for (const h of s.housings) {
    const [cx,cy] = h.center_mm, r = h.seat_outer_radius_mm;
    let contacts = 0;
    for (const p of mesh.parts) {
      const rib = p.kind === 'rib' && p.region === h.id;
      if (!rib && !/hollow link|shoulder pedestal/.test(p.name)) continue;
      for (let i = 3*p.startVertex; i < 3*(p.startVertex+p.vertexCount); i+=9) {
        let winding = 0;
        for (let j = 0; j < 9; j+=3) {
          const k = i+(j+3)%9, x = v[i+j]-cx, y = v[i+j+1]-cy;
          const dx = v[k]-cx-x, dy = v[k+1]-cy-y;
          const t = Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy || 1)));
          const d = Math.hypot(x+t*dx,y+t*dy);
          if (!(d > (rib ? h.shaft_bore_radius_mm : r))) throw Error(h.id+' clearance: '+p.name);
          if (rib && Math.hypot(x,y) < r*Math.cos(Math.PI/48)) contacts++;
          winding += Math.sign(x*dy-y*dx);
        }
        if (Math.abs(winding) === 3) throw Error(h.id+' axis intersection: '+p.name);
      }
    }
    // Every one of four webs has four strips with a recessed inner face
    // (two triangles per strip) extending between the two outer seat planes.
    if (contacts < 4*4*6) throw Error('Insufficient saddle contact: '+h.id);
  }
}
const initial = createLiveArmHousingSolver();
const model = initial.exportModel();
for (const trial of trials) {
  const solver = createLiveArmHousingSolver();
  const steps = [];
  for (const load of trial.loads) {
    const s = solver.step(load.forceN, { iterations: 3 });
    checkFit(s, buildLiveArmHousingMeshes(s).exterior);
    steps.push({ load, iteration:s.iteration, design: s.design_parameters, workNmm: s.metrics.compliance_n_mm,
      objectiveBeforeNmm: s.metrics.before_weighted_compliance_n_mm, objectiveAfterNmm: s.metrics.weighted_compliance_n_mm,
      tipMm: s.metrics.tip_displacement_mm, flexibilityMmPerN: s.flange_compliance_mm_per_n,
      housings: s.housings.map(h=>({id:h.id,outer:h.outer_radii_mm,inner:h.inner_radii_mm,wall:h.wall_mm,
        span:h.bearing_span_mm,seatWidth:h.seat_width_mm,ribThickness:h.rib_thickness_mm,volume:h.volume_mm3,
        boreRadiusMm:h.shaft_bore_radius_mm,centerMm:h.center_mm})), hardpoints:s.hardpoints_mm });
  }
  if (trial.kind === 'matchedMagnitudeDirectionControl') {
    meshes[trial.id] = buildLiveArmHousingMeshes(solver.snapshot());
  }
  if (trial.id === 'repeated-direction') {
    for (const factor of [0, 0.5, 1, 2]) {
      const fixed = solver.step(forces[0].map(value => value * factor), { iterations: 0 });
      magnitudeSweep.push({ factor, complianceNmm: fixed.metrics.compliance_n_mm, tipMm: fixed.metrics.tip_displacement_mm });
    }
  }
  if (['repeated-direction', 'transverse-direction'].includes(trial.id)) {
    loadSwap.rows.push(forces.map(force => solver.step(force, { iterations: 0 }).metrics.compliance_n_mm));
  }
  records.push({ id: trial.id, kind: trial.kind, steps });
}
const render = {};
for (const view of ['exterior', 'section']) {
  const positionBufferSha256 = Object.fromEntries(Object.entries(meshes).map(([id, pair]) => [id, meshDigest(pair[view])]));
  if (positionBufferSha256['exact-repeat'] !== positionBufferSha256['repeated-direction']) throw Error('Repeated housing mesh diverged');
  render[view] = { positionBufferSha256,
    ...compareSurface(meshes['repeated-direction'][view], meshes['transverse-direction'][view]) };
  if (!render[view].movedOverOneMicron) throw Error(`No directional geometry response in ${view}`);
}
function group(parts,region,kinds) {
  const selected=parts.filter(p=>p.region===region && kinds.includes(p.kind));
  const total=selected.reduce((n,p)=>n+p.vertices,0);
  return {vertices:total,movedOverOneMicron:selected.reduce((n,p)=>n+p.movedOverOneMicron,0),
    maxMovementMm:Math.max(0,...selected.map(p=>p.maxMovementMm))};
}
render.byJoint={};
for(const name of ['shoulder','elbow','wrist']) {
  const exterior=group(render.exterior.parts,name,['shell']);
  const interior=group(render.section.parts,name,['rib','seat']);
  const cavity=group(render.section.parts,name,['cavity']);
  if(!exterior.movedOverOneMicron || !interior.movedOverOneMicron) throw Error(`Joint has no measured surface response: ${name}`);
  render.byJoint[name]={exterior,interior,cavity};
}
writeFileSync(join(output, 'oracle.json'), JSON.stringify({
  schema: 'sage-live-arm-housing-oracle/v1', seed, iterationsPerPacket:3, frames: 576, fps: 24, node: process.version,
  sources, model, loadSwap, magnitudeSweep, render, records,
}) + '\n');
console.log(`Solved ${trials.length} housing histories and compared both rendered surfaces.`);
