import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveArmHousing} from '../lib/live-arm-housing.mjs';
import {createLiveFactory} from '../lib/live-factory.mjs';
const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);
const surfacePoint=h=>[h.outer_radii_mm[0]*Math.cos(h.clocking_rad),h.outer_radii_mm[0]*Math.sin(h.clocking_rad)];
const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));

function checkVolume(h){
 const [a,b]=h.outer_radii_mm,[ai,bi]=h.inner_radii_mm,[tx,ty]=h.rib_thickness_mm,r=h.shaft_bore_radius_mm,rs=h.seat_outer_radius_mm;
 const shell=Math.PI*(a*b-ai*bi)*h.length_mm;
 const webs=(2*(ai-rs)*tx+2*(bi-rs)*ty)*(h.bearing_span_mm+h.seat_width_mm);
 const seats=2*Math.PI*(rs**2-r**2)*h.seat_width_mm;
 close(shell+webs+seats,h.initial_volume_mm3,1e-12);
 close(h.volume_mm3,h.initial_volume_mm3,1e-12);
 assert.ok(h.wall_mm>=2&&h.wall_mm<=10);
 assert.ok(Math.min(ai,bi)>rs+7);
 assert.ok(h.rib_thickness_mm.every(v=>v>=.4&&v<=14));
 assert.ok(h.bearing_span_mm+h.seat_width_mm<h.length_mm-8);
}

test('geometry integrates to exact per-joint material; tapered sections converge',()=>{
 const solver=createLiveArmHousing(),initial=solver.snapshot();
 const current=solver.step([50,15,-35],{iterations:20});
 for(let i=0;i<3;i++){
  checkVolume(current.housings[i]);assert.deepEqual(current.housings[i].center_mm,initial.housings[i].center_mm);
  assert.equal(current.housings[i].shaft_bore_radius_mm,initial.housings[i].shaft_bore_radius_mm);
  assert.equal(current.housings[i].seat_outer_radius_mm,initial.housings[i].seat_outer_radius_mm);
 }
 close(current.metrics.mass_kg,initial.metrics.mass_kg,1e-12);
 assert.ok(current.metrics.link_quadrature_relative_error<2e-5);
 for(const link of current.links)assert.notDeepEqual(link.profiles[0].outer_radii_mm,link.profiles[1].outer_radii_mm);
});

test('fixed geometry is reciprocal, positive, linear, and work-conjugate',()=>{
 const solver=createLiveArmHousing(),a=solver.step([30,10,-25],{iterations:0}),b=solver.step([-5,20,15],{iterations:0});
 const combined=solver.step([25,30,-10],{iterations:0}),reversed=solver.step([-30,-10,25],{iterations:0});
 for(let i=0;i<3;i++){
  close(combined.metrics.tip_displacement_mm[i],a.metrics.tip_displacement_mm[i]+b.metrics.tip_displacement_mm[i]);
  close(reversed.metrics.tip_displacement_mm[i],-a.metrics.tip_displacement_mm[i]);
  for(let j=0;j<3;j++)close(a.flange_compliance_mm_per_n[i][j],a.flange_compliance_mm_per_n[j][i]);
 }
 close(reversed.metrics.compliance_n_mm,a.metrics.compliance_n_mm);
 close(a.metrics.strain_energy_j*2000,a.metrics.compliance_n_mm);
 assert.ok(a.metrics.compliance_n_mm>0&&b.metrics.compliance_n_mm>0);
 const c=a.flange_compliance_mm_per_n;
 assert.ok(c[0][0]>0&&c[0][0]*c[1][1]-c[0][1]**2>0);
 const determinant=c[0][0]*(c[1][1]*c[2][2]-c[1][2]**2)-c[0][1]*(c[0][1]*c[2][2]-c[1][2]*c[0][2])+c[0][2]*(c[0][1]*c[1][2]-c[1][1]*c[0][2]);
 assert.ok(determinant>0);
 close(solver.step([0,0,0],{iterations:0}).metrics.tip_deflection_mm,0);
});

test('matched-magnitude direction changes exterior AND interior at every joint; crossed scores win',t=>{
 const A=[0,0,60],B=[60,0,0],a=createLiveArmHousing(),b=createLiveArmHousing();
 for(let i=0;i<60;i++){a.step(A);b.step(B);}
 const sa=a.snapshot(),sb=b.snapshot();
 for(let i=0;i<3;i++){
  assert.ok(distance(surfacePoint(sa.housings[i]),surfacePoint(sb.housings[i]))>.5,`${sa.housings[i].id} exterior did not respond`);
  assert.ok(distance(sa.housings[i].rib_thickness_mm,sb.housings[i].rib_thickness_mm)>.1,`${sa.housings[i].id} internal web did not respond`);
  checkVolume(sa.housings[i]);checkVolume(sb.housings[i]);
 }
 const aa=a.step(A,{iterations:0}),ab=a.step(B,{iterations:0}),ba=b.step(A,{iterations:0}),bb=b.step(B,{iterations:0});
 assert.ok(aa.metrics.weighted_compliance_n_mm<ba.metrics.weighted_compliance_n_mm);
 assert.ok(bb.metrics.weighted_compliance_n_mm<ab.metrics.weighted_compliance_n_mm);
 assert.deepEqual(aa.hardpoints_mm,bb.hardpoints_mm);
 close(aa.metrics.mass_kg,bb.metrics.mass_kg,1e-12);
 t.diagnostic(JSON.stringify({weighted_matrix_n_mm:[[aa.metrics.weighted_compliance_n_mm,ab.metrics.weighted_compliance_n_mm],[ba.metrics.weighted_compliance_n_mm,bb.metrics.weighted_compliance_n_mm]]}));
});

test('actual delivered factory trajectory adapts shells and webs across all regions',t=>{
 const plant=createLiveFactory({seed:41001}),solver=createLiveArmHousing(),initial=solver.snapshot(),observations=[];
 for(let i=0;i<48;i++){
  const cell=plant.step(16).cells[1],f=cell.forceN;
  if(!f||Math.hypot(...f)<15||Math.hypot(...f)>145)continue;
  const result=solver.step(f);observations.push({source_frame:cell.lastSourceFrame,magnitude_n:Math.hypot(...f)});
  assert.ok(result.metrics.weighted_compliance_n_mm<=result.metrics.before_weighted_compliance_n_mm+1e-10);
  assert.ok(result.metrics.relative_volume_error<1e-12);
 }
 assert.ok(observations.length>=20);
 const final=solver.snapshot();
 for(let i=0;i<3;i++){
  assert.ok(distance(surfacePoint(initial.housings[i]),surfacePoint(final.housings[i]))>3);
  assert.ok(distance(initial.housings[i].rib_thickness_mm,final.housings[i].rib_thickness_mm)>.2);
  assert.deepEqual(initial.housings[i].center_mm,final.housings[i].center_mm);checkVolume(final.housings[i]);
 }
 close(initial.metrics.mass_kg,final.metrics.mass_kg,1e-12);
 t.diagnostic(JSON.stringify({actual_receipts:observations.length,min_force_n:Math.min(...observations.map(x=>x.magnitude_n)),max_force_n:Math.max(...observations.map(x=>x.magnitude_n)),first_source:observations[0].source_frame,last_source:observations.at(-1).source_frame}));
});

test('deterministic replay, reset, malformed input rejection',()=>{
 const a=createLiveArmHousing(),b=createLiveArmHousing();
 for(const force of [[30,20,-15],[55,-12,30],[-20,35,15]])assert.deepEqual(a.step(force).housings,b.step(force).housings);
 const initial=createLiveArmHousing().snapshot();assert.deepEqual(a.reset().housings,initial.housings);
 assert.throws(()=>a.step([1,Infinity,0]));assert.throws(()=>a.step([1,0,0],{iterations:-1}));
 assert.throws(()=>createLiveArmHousing({prior_load_cases:[{force_n:[0,0,0],weight:1}]}));
});
