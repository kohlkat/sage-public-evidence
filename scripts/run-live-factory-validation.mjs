// Run from the repository root with Node 22+. Output is a private scratch
// directory until the independent CUDA validator emits its compact JSON record.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLiveFactory } from '../lib/live-factory.mjs';
import { candidates } from '../app/adaptation-drawing.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const sourceNames = [
  'lib/live-factory.mjs', 'lib/live-morphology.mjs', 'app/adaptation-drawing.js',
  'scripts/run-live-factory-validation.mjs', 'scripts/check-live-factory-cuda.py',
];
const sources = Object.fromEntries(sourceNames.map((name) => [name, sha(readFileSync(join(root, name)))]));
const out = resolve(process.argv[3] || 'live-factory-scratch');
mkdirSync(out, { recursive: true });
const inputsPath = join(out, 'design-inputs.json');
if (process.argv[2] === '--prepare') {
  const path = 'public/data/sage-public-cell-load-path-12mm-v1.json';
  const bytes = readFileSync(join(root, path));
  const digest = sha(bytes);
  if (digest !== 'f921bf8b3ba95067adfd927ec626388565b093e3402d03ac17aa200642fadfe7') throw Error('Invalid frozen public arm record');
  const study = JSON.parse(bytes);
  const design = {
    source: path, sourceSha256: digest,
    matricesUmPerN: study.designs.map(d => d.receptance.matrixUmPerN),
    cutterCandidates: candidates.map(({ flutes, stiffness }) => ({ flutes, stiffness })),
  };
  writeFileSync(inputsPath, JSON.stringify(design) + '\n');
} else if (process.argv[2] === '--run') {
  const columns = [
    'forecast','local','nominal','feed','plan','gain','localGain','mentorGain','mentorWeight',
    'source','arrival','vibration','fx','fy','fz','load','arm','flutes','masked','reconstruction',
    'received','localSamples','mentorSamples','rmse','localRmse','fleetSamples','fleetSourceCount',
    'weight1','weight2','weight3','weight4','weight5','weight6',
  ];
  const frames = 1152;
  const seeds = Array.from({length: 8}, (_, i) => 51201 + i);
  const trials = [];
  const fd = openSync(join(out, 'traces.f64le'), 'w');
  const blobHash = createHash('sha256');
  try {
    for (const seed of seeds) for (const disturbance of ['shared','independent']) {
      for (const control of ['integrated','localOnly','morphologyOff']) {
        const world = createLiveFactory({ seed, disturbance,
          mode: control === 'localOnly' ? 'local' : 'peer', morphology: control !== 'morphologyOff' });
        const values = Buffer.alloc(frames * 6 * columns.length * 8);
        let cursor = 0, last;
        for (let t = 0; t < frames; t++) {
          last = world.step();
          for (const c of last.cells) {
            const m=c.morphology, d=m.learning, weights=Array(6).fill(0);
            for (const e of c.donors) weights[e.id-1]=e.weight;
            const row = [c.forecast,c.localForecast,c.issuedNominal,c.feed,c.plan,m.appliedGain,m.feedback,m.mentorGain,m.mentorWeight,
              c.lastSourceFrame??-1,c.lastArrival??-1,c.vibration??0,...(c.forceN??[0,0,0]),c.loadN??0,
              m.arm ? Number(m.arm.id === 'alternate') : -1,m.cutter?.flutes??0,d?.maskedPrediction??0,
              d?.reconstructionError??0,c.received,m.samples,m.mentorSamples,c.rmse??0,c.localRmse??0,
              last.fleetMorphology.samples,last.fleetMorphology.sourceCounts[c.id-1],...weights];
            for (const n of row) { values.writeDoubleLE(n,cursor); cursor += 8; }
          }
        }
        if (cursor !== values.length) throw Error('Trace row width mismatch');
        writeSync(fd,values); blobHash.update(values);
        trials.push({seed,disturbance,control,delivered:last.delivered,dropped:last.dropped,inFlight:last.inFlight});
      }
    }
  } finally { closeSync(fd); }
  const metadata = { schema:'sage-live-factory-trace/v1', sources,
    designInputsSha256:sha(readFileSync(inputsPath)), tracesSha256:blobHash.digest('hex'),
    node:process.version, frames, fps:24, seedCount:seeds.length, columns, trials };
  writeFileSync(join(out,'manifest.json'),JSON.stringify(metadata)+'\n');
  console.log(`Closed-loop Node simulation: ${trials.length} trajectories, ${frames*6*trials.length} issues.`);
} else {
  throw Error('Use --prepare SCRATCH, then --run SCRATCH.');
}
