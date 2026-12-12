import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveArmSolver,ARM_DATUMS_MM} from '../lib/live-arm-solver.mjs';
import {createLiveFactory} from '../lib/live-factory.mjs';

const norm=v=>Math.hypot(...v);
const close=(a,b,rtol=1e-6,atol=1e-9)=>assert.ok(Math.abs(a-b)<=atol+rtol*Math.max(Math.abs(a),Math.abs(b)),`${a} != ${b}`);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

test('3D equilibrium, strain energy, exact datums, and material/radius units',()=>{
 const solver=createLiveArmSolver(),model=solver.exportModel(),state=solver.step([30,-25,40],{iterations:0});
 assert.deepEqual(state.hardpoints_mm,ARM_DATUMS_MM);
 for(const [name,n] of Object.entries(model.datum_nodes))assert.deepEqual(model.nodes_mm[n],ARM_DATUMS_MM[name]);
 const fixed=new Set(model.fixed_dofs);
 for(const d of fixed)close(state.displacements_mm[Math.floor(d/3)][d%3],0,0,1e-15);
 state.metrics.support_force_n.forEach((f,i)=>close(f,-state.force_n[i],1e-6,1e-6));
 const moment=cross(ARM_DATUMS_MM.flange.map(x=>x/1000),state.force_n);
 state.metrics.support_moment_about_origin_nm.forEach((m,i)=>close(m,-moment[i],1e-6,1e-6));
 close(2*state.members.reduce((s,m)=>s+m.strain_energy_j,0)*1000,state.metrics.compliance_n_mm,1e-7);
 state.members.forEach(m=>close(Math.PI*m.radius_mm**2,m.area_mm2,1e-12));
 close(model.members.reduce((s,m,i)=>s+m.length_m*state.members[i].area_mm2*1e-6,0)*1e9,state.metrics.volume_mm3,1e-12);
 assert.ok(state.metrics.max_relative_residual<1.2e-8);
});

test('unchanged material obeys load superposition, reversal and quadratic compliance',()=>{
 const solver=createLiveArmSolver(),a=solver.step([25,5,-20],{iterations:0}),b=solver.step([-10,30,15],{iterations:0});
 const sum=solver.step([15,35,-5],{iterations:0}),reversed=solver.step([-25,-5,20],{iterations:0}),double=solver.step([50,10,-40],{iterations:0});
 for(let n=0;n<a.nodes_mm.length;n++)for(let d=0;d<3;d++){
  close(sum.displacements_mm[n][d],a.displacements_mm[n][d]+b.displacements_mm[n][d],1e-5,1e-8);
  close(reversed.displacements_mm[n][d],-a.displacements_mm[n][d],1e-5,1e-8);
 }
 close(reversed.metrics.compliance_n_mm,a.metrics.compliance_n_mm);
 close(double.metrics.compliance_n_mm,4*a.metrics.compliance_n_mm);
 assert.equal(solver.step([0,0,0],{iterations:0}).metrics.compliance_n_mm,0);
});

test('each accepted live update improves its same-load objective at constant volume',()=>{
 const solver=createLiveArmSolver(),initial=solver.snapshot();
 for(const f of [[40,10,-30],[-20,40,20],[30,-15,45],[10,30,-15]]){
  const state=solver.step(f,{iterations:3});
  assert.ok(state.metrics.accepted);
  assert.ok(state.metrics.weighted_compliance_n_mm<=state.metrics.before_weighted_compliance_n_mm*(1+1e-9));
  assert.ok(state.metrics.relative_volume_error<1e-9);
  assert.deepEqual(state.nodes_mm,initial.nodes_mm);
  assert.ok(state.members.every(m=>m.area_mm2>=m.min_area_mm2-1e-9&&m.area_mm2<=m.max_area_mm2+1e-9));
 }
 const reset=solver.reset();assert.equal(reset.iteration,0);
 assert.ok(reset.members.every(m=>m.area_mm2===m.initial_area_mm2));
});

function actualReceiptPair(){
 const plant=createLiveFactory({seed:41001}),receipts=[];
 for(let i=0;i<64;i++)for(const cell of plant.step(8).cells)
  if(cell.forceN&&norm(cell.forceN)>15)receipts.push({cell:cell.id,source_frame:cell.lastSourceFrame,force_n:cell.forceN});
 let pair,distance=-Infinity;
 // Select maximally separated observed directions; no force rotation or invented loads.
 for(let i=0;i<receipts.length;i++)for(let j=i+1;j<receipts.length;j++){
  const a=receipts[i].force_n,b=receipts[j].force_n,d=1-a.reduce((s,v,k)=>s+v*b[k],0)/(norm(a)*norm(b));
  if(d>distance){distance=d;pair=[receipts[i],receipts[j]];}
 }
 return pair;
}

test('actual live receipts produce four-way own-load wins and distinct joint ribs above area floor',t=>{
 const pair=actualReceiptPair(),[A,B]=pair.map(r=>r.force_n),a=createLiveArmSolver(),b=createLiveArmSolver();
 const sa=a.step(A,{iterations:12}),sb=b.step(B,{iterations:12});
 const aa=a.step(A,{iterations:0}),ba=b.step(A,{iterations:0}),ab=a.step(B,{iterations:0}),bb=b.step(B,{iterations:0});
 assert.ok(aa.metrics.compliance_n_mm<ba.metrics.compliance_n_mm);
 assert.ok(bb.metrics.compliance_n_mm<ab.metrics.compliance_n_mm);
 assert.ok(aa.metrics.weighted_compliance_n_mm<ba.metrics.weighted_compliance_n_mm);
 assert.ok(bb.metrics.weighted_compliance_n_mm<ab.metrics.weighted_compliance_n_mm);
 close(sa.metrics.volume_mm3,sb.metrics.volume_mm3,1e-10);
 for(const region of ['shoulder','elbow','wrist']){
  const changed=sa.members.filter((m,i)=>m.region===region&&m.area_mm2>m.min_area_mm2*1.1&&sb.members[i].area_mm2>m.min_area_mm2*1.1&&Math.abs(m.area_mm2-sb.members[i].area_mm2)>m.initial_area_mm2*.1);
  assert.ok(changed.length>=5,`${region}: only ${changed.length} materially changed ribs above floor`);
 }
 assert.ok(sa.metrics.max_relative_residual<1.2e-8&&sb.metrics.max_relative_residual<1.2e-8);
 t.diagnostic(JSON.stringify({receipts:pair,weighted_matrix_n_mm:[[aa.metrics.weighted_compliance_n_mm,ab.metrics.weighted_compliance_n_mm],[ba.metrics.weighted_compliance_n_mm,bb.metrics.weighted_compliance_n_mm]]}));
});

test('same force history is deterministic, ground graph connected, invalid inputs fail closed',()=>{
 const a=createLiveArmSolver(),b=createLiveArmSolver(),history=[[20,35,10],[40,10,-15]];
 for(const f of history)assert.deepEqual(a.step(f).members,b.step(f).members);
 const m=a.exportModel(),adj=Array.from({length:m.nodes_mm.length},()=>[]);
 for(const e of m.members){adj[e.a].push(e.b);adj[e.b].push(e.a);}
 const seen=new Set([m.flange_node]),stack=[m.flange_node];while(stack.length)for(const n of adj[stack.pop()])if(!seen.has(n)){seen.add(n);stack.push(n);}
 assert.equal(seen.size,m.nodes_mm.length);
 assert.throws(()=>a.step([NaN,0,0]));assert.throws(()=>a.step([1,0,0],{iterations:-1}));
 assert.throws(()=>createLiveArmSolver({initial_area_mm2:0}));assert.throws(()=>createLiveArmSolver({youngs_modulus_pa:Infinity}));
 assert.throws(()=>createLiveArmSolver({prior_load_cases:[{force_n:[0,0,0],weight:1}]}));
});
