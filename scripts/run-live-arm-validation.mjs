// Reproducible synthetic loading and browser-solver oracle. Node 22+ from repo root:
// node scripts/run-live-arm-validation.mjs scratch
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLiveFactory } from '../lib/live-factory.mjs';
import { buildLiveArmMesh } from '../app/live-arm-mesh.ts';
import { createLiveArmSolver } from '../lib/live-arm-solver.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = resolve(process.argv[2] || 'live-arm-scratch');
mkdirSync(directory, {recursive:true});
const sha = data => createHash('sha256').update(data).digest('hex');
const paths = [
  'app/live-arm-mesh.ts','lib/live-arm-solver.mjs','lib/live-factory.mjs','lib/live-morphology.mjs','app/adaptation-drawing.js',
  'scripts/run-live-arm-validation.mjs','scripts/verify-live-arm-cuda.py',
];
const sources = Object.fromEntries(paths.map(p => [p,sha(readFileSync(join(root,p)))]));
const seed=51201, factory=createLiveFactory({seed});
const histories=Array.from({length:6},()=>[]);
for (let frame=0;frame<576;frame++) {
  const view=factory.step();
  if ((frame+1)%72) continue;
  for (const cell of view.cells) {
    if (!(cell.lastArrival <= frame && cell.lastSourceFrame < cell.lastArrival && cell.forceN)) {
      throw Error('Lost source/arrival alignment');
    }
    histories[cell.id-1].push({frame,cell:cell.id,sourceFrame:cell.lastSourceFrame,
      arrivalFrame:cell.lastArrival,forceN:cell.forceN});
  }
}
const live=histories.map((loads,i)=>({id:`live-cell-${i+1}`,kind:'asDelivered',loads}));
const reference=histories[1];
const q=reference[0].forceN.map(x=>x/Math.hypot(...reference[0].forceN));
const transverse=[-q[1],q[0],0].map(x=>x/Math.hypot(q[0],q[1]));
const controlled=(id,axis)=>({id,kind:'matchedMagnitudeDirectionControl',
  loads:reference.map(packet=>({...packet,forceN:axis.map(x=>x*Math.hypot(...packet.forceN))}))});
const trials=[...live,controlled('repeated-direction',q),controlled('exact-repeat',q),
  controlled('opposite-direction',q.map(x=>-x)),controlled('transverse-direction',transverse)];
const model=createLiveArmSolver().exportModel();
const records=[];
const renderPositions={};
const renderProof={};
function meshFingerprint(position) {
  return sha(Buffer.from(position.buffer,position.byteOffset,position.byteLength));
}
const loadedForce = Math.hypot(...reference.at(-1).forceN);
const forceA=q.map(x=>x*loadedForce), forceB=transverse.map(x=>x*loadedForce);
const loadSwap={forcesN:[forceA,forceB],rows:[]};
const nodesSha256=sha(JSON.stringify(model.nodes_mm));
for (const trial of trials) {
  const solver=createLiveArmSolver();
  const steps=[];
  for (const load of trial.loads) {
    const snapshot=solver.step(load.forceN,{iterations:1});
    if (sha(JSON.stringify(snapshot.nodes_mm)) !== nodesSha256) throw Error('Nominal topology moved');
    if (JSON.stringify(snapshot.datum_nodes) !== JSON.stringify(model.datum_nodes)) throw Error('Datum IDs changed');
    const metric=snapshot.metrics;
    steps.push({load,areasMm2:snapshot.members.map(e=>e.area_mm2),forceN:snapshot.force_n,
      radiiMm:snapshot.members.map(e=>e.radius_mm), tipDisplacementUm:metric.tip_displacement_mm.map(x=>x*1000),
      objectiveBeforeNm:metric.before_weighted_compliance_n_mm/1000,objectiveAfterNm:metric.weighted_compliance_n_mm/1000,
      cgResidual:metric.max_relative_residual,hardpoints:snapshot.hardpoints_mm});
  }
  if (trial.kind === 'matchedMagnitudeDirectionControl') {
    const position=buildLiveArmMesh(solver.snapshot()).positions;
    renderPositions[trial.id]=position;
    renderProof[trial.id]=meshFingerprint(position);
  }
  if (['repeated-direction','transverse-direction'].includes(trial.id)) {
    loadSwap.rows.push([forceA,forceB].map(f=>solver.step(f,{iterations:0}).metrics.compliance_n_mm));
  }
  records.push({id:trial.id,kind:trial.kind,steps});
}
const first=renderPositions['repeated-direction'], rotated=renderPositions['transverse-direction'];
let maxVertexMovementMm=0, movedVertices=0;
for(let i=0;i<first.length;i+=3) {
  const move=Math.hypot(first[i]-rotated[i],first[i+1]-rotated[i+1],first[i+2]-rotated[i+2]);
  maxVertexMovementMm=Math.max(maxVertexMovementMm,move);
  if(move>0.001) movedVertices++;
}
if(renderProof['repeated-direction'] !== renderProof['exact-repeat'] || !movedVertices) throw Error('Rendered mesh direction controls failed');
const render={positionBufferSha256:renderProof,vertices:first.length/3,movedVerticesOverOneMicron:movedVertices,maxVertexMovementMm};
const output={schema:'sage-live-arm-oracle/v1',seed,fps:24,frames:576,node:process.version,
  sources,model,nodesSha256,records,loadSwap,render};
writeFileSync(join(directory,'oracle.json'),JSON.stringify(output)+'\n');
console.log(`CPU browser solver completed ${trials.length} trajectories on synthetic delivered force histories.`);
