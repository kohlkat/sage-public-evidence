/** Deterministic 3D axial ground-structure FEM + constant-volume live sizing.
 * Public synthetic locked-pose study. No saved designs, network, random choices,
 * vendor geometry, solid-FEA claim, or actuator commands.
 */
export const ARM_DATUMS_MM=Object.freeze({base:Object.freeze([0,0,0]),shoulder:Object.freeze([0,210,0]),elbow:Object.freeze([270,600,0]),wrist:Object.freeze([750,472,0]),flange:Object.freeze([870,440,0])});
const clone=x=>JSON.parse(JSON.stringify(x));
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const norm=a=>Math.sqrt(dot(a,a));
const assert=(ok,message)=>{if(!ok)throw Error(`live-arm-solver: ${message}`);};
 const finiteForce=f=>Array.isArray(f)&&f.length===3&&f.every(Number.isFinite)&&Number.isFinite(Math.hypot(...f));

export function createLiveArmSolver(options={}){
 const hardpoints=clone(options.hardpoints_mm??ARM_DATUMS_MM);
 for(const name of ['shoulder','elbow','wrist','flange'])assert(finiteForce(hardpoints[name]),'invalid datum');
 const step=options.step_mm??70,young=options.youngs_modulus_pa??69e9,massDensity=options.material_density_kg_m3??2700;
 assert(step>=45&&step<=110&&Number.isFinite(young)&&young>0&&Number.isFinite(massDensity)&&massDensity>0,'invalid material/grid');
 assert(['shoulder','elbow','wrist','flange'].every(k=>hardpoints[k][2]===0),'initial public pose must lie in XY');
 const initialArea=(options.initial_area_mm2??180)*1e-6,minArea=initialArea*.05,maxArea=initialArea*4;
 const tolerance=options.relative_tolerance??1e-8,maxCG=options.max_cg_iterations??1500,move=.2;
 assert(initialArea>0&&Number.isFinite(initialArea)&&tolerance>0&&tolerance<=1e-5&&Number.isInteger(maxCG)&&maxCG>=1&&maxCG<=5000,'invalid solver settings');
 const priors=clone(options.prior_load_cases??[{force_n:[40,0,0],weight:.1},{force_n:[0,40,0],weight:.1},{force_n:[0,0,40],weight:.1}]);
 assert(priors.length>0&&priors.every(x=>finiteForce(x.force_n)&&norm(x.force_n)>0&&Number.isFinite(x.weight)&&x.weight>0),'invalid prior cases');
 const activeWeight=options.active_weight??1;
 assert(Number.isFinite(activeWeight)&&activeWeight>0,'invalid active weight');
 const names=['shoulder','elbow','wrist','flange'],points=names.map(k=>hardpoints[k]);
 const origin=[0,1,2].map(i=>Math.floor((Math.min(...points.map(p=>p[i]))-140)/step)*step);
 const shape=[0,1,2].map(i=>Math.ceil((Math.max(...points.map(p=>p[i]))+140-origin[i])/step));
 assert(shape.reduce((v,n)=>v*n,1)<=100000,'design envelope exceeds browser budget');
 const nodes=[],nodeMap=new Map(),edges=new Map();
 function node(p){const key=p.map(x=>x.toFixed(8)).join(',');if(!nodeMap.has(key)){nodeMap.set(key,nodes.length);nodes.push(p);}return nodeMap.get(key);}
 function edge(a,b){if(a===b)return;const i=Math.min(a,b),j=Math.max(a,b);edges.set(`${i}:${j}`,[i,j]);}
 const corners=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
 const segments=[['shoulder','elbow',100,90],['elbow','wrist',90,85],['wrist','flange',75,75]];
 // Connected occupied cubes; all 28 pairwise cube bars provide redundant 3D paths.
 for(let ix=0;ix<shape[0];ix++)for(let iy=0;iy<shape[1];iy++)for(let iz=0;iz<shape[2];iz++){
  const cell=[ix,iy,iz],q=cell.map((v,i)=>origin[i]+(v+.5)*step);
  let inside=false;
  for(const [an,bn,width,depth] of segments){
   const a=hardpoints[an],b=hardpoints[bn],d=sub(b,a),length=norm(d),v=sub(q,a);
   assert(length>step/2,'degenerate link');
   const along=dot(v,d)/length,transverse=Math.abs(-v[0]*d[1]+v[1]*d[0])/length;
   inside ||= along>=-step/2&&along<=length+step/2&&transverse<=width&&Math.abs(q[2])<=depth;
  }
  for(const name of ['shoulder','elbow','wrist'])inside ||= Math.hypot(q[0]-hardpoints[name][0],q[1]-hardpoints[name][1])<=105&&Math.abs(q[2])<=95;
  if(!inside)continue;
  const ids=corners.map(c=>node(c.map((v,i)=>origin[i]+(cell[i]+v)*step)));
  for(let a=0;a<8;a++)for(let b=a+1;b<8;b++)edge(ids[a],ids[b]);
 }
 const datumNodes={};
 // Embed exact load/joint datums through multiple non-coplanar neighboring ribs.
 for(const name of names){
  const id=node([...hardpoints[name]]);datumNodes[name]=id;
  const near=nodes.map((p,i)=>({i,d:norm(sub(p,hardpoints[name]))})).filter(x=>x.i!==id).sort((a,b)=>a.d-b.d||a.i-b.i).slice(0,16);
  assert(near.length>=8,'insufficient datum support');for(const n of near)edge(id,n.i);
 }
 const members=[...edges.values()].map(([a,b])=>{
  const delta=sub(nodes[b],nodes[a]).map(x=>x/1000),length=norm(delta),mid=nodes[a].map((x,i)=>(x+nodes[b][i])/2);
  let region='forearm',distance=Infinity;
  for(const name of ['shoulder','elbow','wrist']){const d=norm(sub(mid,hardpoints[name]));if(d<115&&d<distance){distance=d;region=name;}}
  if(distance===Infinity){const a=hardpoints.shoulder,b=hardpoints.elbow;region=norm(sub(mid,a))+norm(sub(mid,b))<norm(sub(b,a))+120?'upper_arm':'forearm';}
  assert(length>1e-8,'zero-length rib');return {a,b,length_m:length,direction:delta.map(x=>x/length),initial_area_m2:initialArea,min_area_m2:minArea,max_area_m2:maxArea,region};
 });
 const nd=nodes.length*3,fixed=new Uint8Array(nd),fixedDofs=[];
 for(let n=0;n<nodes.length;n++)if(n===datumNodes.shoulder||Math.hypot(nodes[n][0]-hardpoints.shoulder[0],nodes[n][1]-hardpoints.shoulder[1])<=step*1.1){
  for(let d=0;d<3;d++){fixed[n*3+d]=1;fixedDofs.push(n*3+d);}
 }
 assert(!fixed[datumNodes.flange*3],'flange overlaps shoulder clamp');
 const targetVolume=members.reduce((s,e)=>s+e.length_m*initialArea,0);
 let areas=new Float64Array(members.length).fill(initialArea),iteration=0,currentForce=clone(options.force_n??[0,0,40]),state=null;
 assert(finiteForce(currentForce),'invalid force');
 let warm=priors.map(()=>null).concat([null]),lastBefore=null,lastAccepted=false,lastStep=0;
 const lengths=Float64Array.from(members,e=>e.length_m);
 function multiply(v,A,out,constrain=true){
  out.fill(0);
  for(let i=0;i<members.length;i++){
   const e=members[i],a=e.a*3,b=e.b*3,n=e.direction;
   const extension=n[0]*(v[b]-v[a])+n[1]*(v[b+1]-v[a+1])+n[2]*(v[b+2]-v[a+2]);
   const force=young*A[i]/e.length_m*extension;
   for(let d=0;d<3;d++){out[a+d]-=force*n[d];out[b+d]+=force*n[d];}
  }
  if(constrain)for(const d of fixedDofs)out[d]=0;
  return out;
 }
 function solveCase(A,force,initial){
  const f=new Float64Array(nd);for(let d=0;d<3;d++)f[datumNodes.flange*3+d]=force[d];
  const fnorm=norm(force),u=initial?new Float64Array(initial):new Float64Array(nd);
  for(const d of fixedDofs)u[d]=0;
  if(fnorm===0)return {u:new Float64Array(nd),compliance:0,residual:0,cg_iterations:0,energies:new Float64Array(members.length),extensions:new Float64Array(members.length)};
  const diagonal=new Float64Array(nd),r=new Float64Array(nd),z=new Float64Array(nd),p=new Float64Array(nd),ap=new Float64Array(nd);
  for(let i=0;i<members.length;i++){const e=members[i],k=young*A[i]/e.length_m;for(let d=0;d<3;d++){const v=k*e.direction[d]**2;diagonal[e.a*3+d]+=v;diagonal[e.b*3+d]+=v;}}
  multiply(u,A,ap);let rz=0,rnorm=0;
  for(let d=0;d<nd;d++){assert(fixed[d]||diagonal[d]>0,'unsupported DOF');r[d]=f[d]-ap[d];z[d]=r[d]/(diagonal[d]||1);p[d]=z[d];rz+=r[d]*z[d];rnorm+=r[d]*r[d];}
  let count=0;
  while(Math.sqrt(rnorm)>tolerance*fnorm&&count<maxCG){
   multiply(p,A,ap);let denom=0;for(let d=0;d<nd;d++)denom+=p[d]*ap[d];
   assert(denom>0&&Number.isFinite(denom),'PCG lost positive definiteness');
   const alpha=rz/denom;let next=0;rnorm=0;
   for(let d=0;d<nd;d++){u[d]+=alpha*p[d];r[d]-=alpha*ap[d];z[d]=r[d]/(diagonal[d]||1);next+=r[d]*z[d];rnorm+=r[d]*r[d];}
   const beta=next/rz;for(let d=0;d<nd;d++)p[d]=z[d]+beta*p[d];rz=next;count++;
  }
  multiply(u,A,ap);let residual=0;for(let d=0;d<nd;d++)residual+=(ap[d]-f[d])**2;residual=Math.sqrt(residual)/fnorm;
  assert(Number.isFinite(residual)&&residual<=tolerance*1.2,`PCG did not converge (${residual})`);
  const compliance=force.reduce((s,v,d)=>s+v*u[datumNodes.flange*3+d],0),extensions=new Float64Array(members.length),energies=new Float64Array(members.length);
  let elementSum=0;
  for(let i=0;i<members.length;i++){const e=members[i],a=e.a*3,b=e.b*3;extensions[i]=e.direction.reduce((s,v,d)=>s+v*(u[b+d]-u[a+d]),0);energies[i]=.5*young*A[i]/e.length_m*extensions[i]**2;elementSum+=energies[i];}
  assert(compliance>0&&Math.abs(2*elementSum-compliance)/compliance<2e-7,'strain-energy balance failed');
  return {u,compliance,residual,cg_iterations:count,extensions,energies};
 }
 function evaluate(A,starts){
  const cases=[...priors,{force_n:currentForce,weight:activeWeight}],solutions=cases.map((c,i)=>solveCase(A,c.force_n,starts?.[i]));
  const totalWeight=cases.reduce((s,c)=>s+c.weight,0);
  const objective=solutions.reduce((s,x,i)=>s+x.compliance*cases[i].weight,0)/totalWeight;
  const gradient=new Float64Array(members.length);
  for(let i=0;i<members.length;i++)for(let j=0;j<cases.length;j++)gradient[i]-=young/members[i].length_m*solutions[j].extensions[i]**2*cases[j].weight/totalWeight;
  return {solutions,objective,gradient,cases};
 }
 function proposal(gradient){
  let low=0,high=1;
  const proposed=new Float64Array(areas.length),candidate=lambda=>{
   let volume=0;for(let i=0;i<areas.length;i++){
    const value=areas[i]*Math.sqrt(Math.max(0,-gradient[i]/(lambda*lengths[i])));
    proposed[i]=Math.max(minArea,areas[i]-move*initialArea,Math.min(maxArea,areas[i]+move*initialArea,value));volume+=proposed[i]*lengths[i];
   }return volume;
  };
  while(candidate(high)>targetVolume){high*=2;assert(Number.isFinite(high),'volume multiplier overflow');}
  for(let i=0;i<65;i++){const mid=(low+high)/2;if(candidate(mid)>targetVolume)low=mid;else high=mid;}
  candidate((low+high)/2);return proposed;
 }
 function snapshot(){
  if(!state){state=evaluate(areas,warm);warm=state.solutions.map(s=>s.u);}
  const active=state.solutions.at(-1),volume=areas.reduce((s,v,i)=>s+v*lengths[i],0),tip=[0,1,2].map(d=>active.u[datumNodes.flange*3+d]*1000);
  const regionVolumes={};for(let i=0;i<members.length;i++)regionVolumes[members[i].region]=(regionVolumes[members[i].region]??0)+areas[i]*lengths[i]*1e9;
  const reaction=multiply(active.u,areas,new Float64Array(nd),false),support=[0,0,0],supportMoment=[0,0,0];
  for(let n=0;n<nodes.length;n++)if(fixed[n*3]){
   const f=[reaction[n*3],reaction[n*3+1],reaction[n*3+2]],p=nodes[n].map(x=>x/1000);
   for(let d=0;d<3;d++)support[d]+=f[d];supportMoment[0]+=p[1]*f[2]-p[2]*f[1];supportMoment[1]+=p[2]*f[0]-p[0]*f[2];supportMoment[2]+=p[0]*f[1]-p[1]*f[0];
  }
  return {schema:'sage-live-arm-state/v1',evidence_class:'SIMULATED',physical_authority:'non-actuating',iteration,hardpoints_mm:clone(hardpoints),datum_nodes:{...datumNodes},nodes_mm:clone(nodes),
   members:members.map((e,i)=>({a:e.a,b:e.b,area_mm2:areas[i]*1e6,initial_area_mm2:initialArea*1e6,min_area_mm2:minArea*1e6,max_area_mm2:maxArea*1e6,radius_mm:Math.sqrt(areas[i]*1e6/Math.PI),region:e.region,
    axial_stress_mpa:young*active.extensions[i]/e.length_m/1e6,strain_energy_j:active.energies[i]})),
   force_n:[...currentForce],load_cases:clone(state.cases),displacements_mm:Array.from({length:nodes.length},(_,n)=>[active.u[3*n]*1000,active.u[3*n+1]*1000,active.u[3*n+2]*1000]),
   metrics:{volume_mm3:volume*1e9,target_volume_mm3:targetVolume*1e9,relative_volume_error:Math.abs(volume-targetVolume)/targetVolume,mass_kg:volume*massDensity,
    compliance_n_mm:active.compliance*1000,weighted_compliance_n_mm:state.objective*1000,tip_displacement_mm:tip,tip_deflection_mm:norm(tip),
    max_relative_residual:Math.max(...state.solutions.map(s=>s.residual)),max_cg_iterations:Math.max(...state.solutions.map(s=>s.cg_iterations)),
    before_weighted_compliance_n_mm:lastBefore===null?state.objective*1000:lastBefore*1000,accepted:lastAccepted,accepted_step_fraction:lastStep,
    region_volumes_mm3:regionVolumes,support_force_n:support,support_moment_about_origin_nm:supportMoment},
   caveats:['Live linear-elastic 3D axial ground-structure sizing, not solid/contact FEA or measured hardware.',
    'Nominal datums remain fixed; only shoulder mount is constrained in equilibrium. Other datum displacements are small-deflection predictions.',
    'Actual axial areas change under exact sum(A*L) volume constraint. Minimum-area ribs remain mechanically present; do not display removed geometry as a certified void.',
    'Circular bar radius derives from solved area. Ideal bar volume sums overlap at nodes; mass is model bookkeeping, not Boolean-union CAD mass.',
    'Locked joints are integrated lattice regions. No bearing, actuator, gravity, buckling, dynamics, yield or manufacturing validation.']};
 }
 function stepUpdate(force=currentForce,{iterations=1}={}){
  assert(finiteForce(force)&&Number.isInteger(iterations)&&iterations>=0&&iterations<=20,'invalid live update');
  currentForce=[...force];state=evaluate(areas,warm);warm=state.solutions.map(s=>s.u);lastBefore=state.objective;lastAccepted=false;lastStep=0;
  for(let iterationInStep=0;iterationInStep<iterations;iterationInStep++){
   const next=proposal(state.gradient);let accepted=null,trial=null,fraction=1;
   for(let line=0;line<7;line++,fraction/=2){
    trial=Float64Array.from(areas,(v,i)=>v+fraction*(next[i]-v));
    const evaluation=evaluate(trial,warm);
    if(evaluation.objective<=state.objective*(1+1e-10)){accepted=evaluation;break;}
   }
   if(!accepted)break;
   const volume=trial.reduce((s,v,i)=>s+v*lengths[i],0);
   assert(Math.abs(volume-targetVolume)/targetVolume<1e-9,'material volume changed');
   areas=trial;state=accepted;warm=state.solutions.map(s=>s.u);iteration++;lastAccepted=true;lastStep=fraction;
  }
  return snapshot();
 }
 function exportModel(){return {schema:'sage-live-arm-model/v1',evidence_class:'SIMULATED',physical_authority:'non-actuating',hardpoints_mm:clone(hardpoints),datum_nodes:{...datumNodes},nodes_mm:clone(nodes),members:clone(members),
  fixed_dofs:[...fixedDofs],flange_node:datumNodes.flange,youngs_modulus_pa:young,material_density_kg_m3:massDensity,initial_areas_m2:Array(members.length).fill(initialArea),target_volume_m3:targetVolume,
  prior_load_cases:clone(priors),active_weight:activeWeight,optimizer:{method:'linear-area OC with exact length-weighted volume and same-load backtracking',move_fraction:move,min_line_search:1/64},solver:{relative_tolerance:tolerance,max_iterations:maxCG},step_mm:step};}
 return {step:stepUpdate,snapshot,exportModel,reset(){areas.fill(initialArea);iteration=0;state=null;warm=priors.map(()=>null).concat([null]);lastBefore=null;lastAccepted=false;lastStep=0;return snapshot();}};
}
