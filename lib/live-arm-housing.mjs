/** Live continuous housing + internal-web engineering model; public synthetic only.
 * Exact nominal component material budgets, approximate elastic section model.
 * No lattice, saved designs, network, vendor geometry, or actuator authority.
 */
const DATUMS={base:[0,0,0],shoulder:[0,210,0],elbow:[270,600,0],wrist:[750,472,0],flange:[870,440,0]};
const copy=x=>JSON.parse(JSON.stringify(x)),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),norm=a=>Math.hypot(...a);
const sub=(a,b)=>a.map((v,i)=>v-b[i]),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const zero=()=>Array.from({length:3},()=>[0,0,0]),sum=(a,b)=>a.map((r,i)=>r.map((v,j)=>v+b[i][j]));
const mv=(a,f)=>a.map(r=>dot(r,f)),scaled=(a,k)=>a.map(r=>r.map(v=>v*k));
const forceOK=f=>Array.isArray(f)&&f.length===3&&f.every(Number.isFinite)&&Number.isFinite(norm(f));
const require=(ok,message)=>{if(!ok)throw Error(`live-arm-housing: ${message}`);};
const BASIS=[[1,0,0],[0,1,0],[0,0,1]],PI=Math.PI;
const CONFIG=[
 {id:'shoulder',radius_mm:98,length_mm:166,bore_mm:28,seat_outer_mm:38,rib_area_mm2:600,initial_wall_mm:5.5,span_bounds_mm:[80,130],seat_width_bounds_mm:[8,20]},
 {id:'elbow',radius_mm:80,length_mm:149,bore_mm:24,seat_outer_mm:34,rib_area_mm2:450,initial_wall_mm:5,span_bounds_mm:[60,110],seat_width_bounds_mm:[8,18]},
 {id:'wrist',radius_mm:52,length_mm:110,bore_mm:16.5,seat_outer_mm:24.5,rib_area_mm2:180,initial_wall_mm:4,span_bounds_mm:[40,75],seat_width_bounds_mm:[6,14]},
];
const INITIAL=[.62,.5,.5,.5,.5];
const lerp=(a,b,t)=>a+(b-a)*t;
function ellipse(a,b,t){
 const ai=a-t,bi=b-t,am=a-t/2,bm=b-t/2;
 const perimeter=PI*(3*(am+bm)-Math.sqrt((3*am+bm)*(am+3*bm)));
 return {area:PI*(a*b-ai*bi),ix:PI/4*(a*b**3-ai*bi**3),iy:PI/4*(b*a**3-bi*ai**3),j:4*(PI*am*bm)**2*t/perimeter};
}
function positive(a){const l=zero();for(let i=0;i<3;i++)for(let j=0;j<=i;j++){let v=a[i][j];for(let k=0;k<j;k++)v-=l[i][k]*l[j][k];if(i===j){if(!(v>0))return false;l[i][j]=Math.sqrt(v);}else l[i][j]=v/l[j][j];}return true;}

export function createLiveArmHousing(options={}){
 const hardpoints=copy(options.hardpoints_mm??DATUMS),E=69e9,nu=.33,G=E/(2*(1+nu)),density=2700;
 for(const k of ['shoulder','elbow','wrist','flange'])require(forceOK(hardpoints[k])&&hardpoints[k][2]===0,'invalid public planar datum');
 const tip=hardpoints.flange.map(v=>v/1000),prior=copy(options.prior_load_cases??[{force_n:[40,0,0],weight:.1},{force_n:[0,40,0],weight:.1},{force_n:[0,0,40],weight:.1}]);
 require(prior.length>0&&prior.every(c=>forceOK(c.force_n)&&norm(c.force_n)>0&&Number.isFinite(c.weight)&&c.weight>0),'invalid priors');
 const config=copy(CONFIG);
 for(const c of config){
  const q=.06,a=c.radius_mm*Math.exp(q),b=c.radius_mm*Math.exp(-q),s=(c.span_bounds_mm[0]+c.span_bounds_mm[1])/2,w=(c.seat_width_bounds_mm[0]+c.seat_width_bounds_mm[1])/2;
  c.target_volume_mm3=ellipse(a,b,c.initial_wall_mm).area*c.length_mm+c.rib_area_mm2*(s+w)+2*PI*(c.seat_outer_mm**2-c.bore_mm**2)*w;
 }
 const links=[['upper_arm','shoulder','elbow',[78,64],[56,50],4.8],['forearm','elbow','wrist',[58,54],[40,38],4.2],['tool_adapter','wrist','flange',[38,35],[30,28],4]].map(([id,start,end,a,b,wall])=>({id,start_mm:[...hardpoints[start]],end_mm:[...hardpoints[end]],wall_mm:wall,clocking_rad:0,
  outer_radii_mm:a,inner_radii_mm:a.map(v=>v-wall),profiles:[{t:0,outer_radii_mm:a,inner_radii_mm:a.map(v=>v-wall)},{t:1,outer_radii_mm:b,inner_radii_mm:b.map(v=>v-wall)}]}));
 function decode(c,x){
  const q=lerp(-.25,.25,x[0]),angle=lerp(-PI/2,PI/2,x[1]),share=lerp(.2,.8,x[2]);
  const a=c.radius_mm*Math.exp(q),b=c.radius_mm*Math.exp(-q),s=lerp(...c.span_bounds_mm,x[3]),w=lerp(...c.seat_width_bounds_mm,x[4]);
  const seatArea=PI*(c.seat_outer_mm**2-c.bore_mm**2),shellArea=(c.target_volume_mm3-c.rib_area_mm2*(s+w)-2*seatArea*w)/c.length_mm;
  const discriminant=(a+b)**2-4*shellArea/PI;
  require(discriminant>0,'invalid material budget');
  const t=((a+b)-Math.sqrt(discriminant))/2,ai=a-t,bi=b-t,rs=c.seat_outer_mm;
  const tx=c.rib_area_mm2*share/(2*(ai-rs)),ty=c.rib_area_mm2*(1-share)/(2*(bi-rs));
  require(t>=2&&t<=10&&Math.min(ai,bi)>rs+7&&tx>=.4&&ty>=.4&&tx<=14&&ty<=14&&s+w<c.length_mm-8,'wall/clearance/seat limits violated');
  return {id:c.id,center_mm:[...hardpoints[c.id]],axis:[0,0,1],length_mm:c.length_mm,clocking_rad:angle,aspect_log:q,rib_allocation:share,
   outer_radii_mm:[a,b],inner_radii_mm:[ai,bi],wall_mm:t,shaft_bore_radius_mm:c.bore_mm,seat_outer_radius_mm:rs,bearing_span_mm:s,seat_width_mm:w,
   rib_thickness_mm:[tx,ty],rib_extent_mm:[-(s+w)/2,(s+w)/2],profiles:[{axial_mm:-c.length_mm/2,outer_radii_mm:[a,b],inner_radii_mm:[ai,bi]},{axial_mm:c.length_mm/2,outer_radii_mm:[a,b],inner_radii_mm:[ai,bi]}],
   volume_mm3:ellipse(a,b,t).area*c.length_mm+2*((ai-rs)*tx+(bi-rs)*ty)*(s+w)+2*seatArea*w,initial_volume_mm3:c.target_volume_mm3};
 }
 // Unit-load energy integration. Each component is an elastic beam ending at a
 // rigid interface; section moment uses the actual flange-to-section lever.
 function integrate(start,axis,ex,ey,breaks,section){
  const C=zero();
  for(let k=0;k<breaks.length-1;k++){
   const mid=(breaks[k]+breaks[k+1])/2,half=(breaks[k+1]-breaks[k])/2;
   for(const g of [-1/Math.sqrt(3),1/Math.sqrt(3)]){
    const z=mid+g*half,p=start.map((v,i)=>v+axis[i]*z),r=sub(tip,p),s=section(z);
    const f=BASIS.map(v=>[dot(v,ex),dot(v,ey),dot(v,axis)]),m=BASIS.map(v=>{const moment=cross(r,v);return [dot(moment,ex),dot(moment,ey),dot(moment,axis)];});
    for(let i=0;i<3;i++)for(let j=i;j<3;j++){
     const v=half*(m[i][0]*m[j][0]/(E*s.ix)+m[i][1]*m[j][1]/(E*s.iy)+m[i][2]*m[j][2]/(G*s.j)+f[i][2]*f[j][2]/(E*s.area)+(f[i][0]*f[j][0]+f[i][1]*f[j][1])/(5/6*G*s.area));
     C[i][j]+=v;if(i!==j)C[j][i]+=v;
    }
   }
  }
  return C;
 }
 function linkModel(n=8){
  let C=zero(),volume=0;
  for(const link of links){
   const start=link.start_mm.map(v=>v/1000),delta=sub(link.end_mm,link.start_mm).map(v=>v/1000),length=norm(delta);
   require(length>0,'zero-length link');const axis=delta.map(v=>v/length),ex=[-axis[1],axis[0],0],ey=[0,0,1];
   const section=z=>{const u=z/length,[a,b]=link.profiles[0].outer_radii_mm.map((v,i)=>lerp(v,link.profiles[1].outer_radii_mm[i],u)/1000);return ellipse(a,b,link.wall_mm/1000);};
   C=sum(C,integrate(start,axis,ex,ey,Array.from({length:n+1},(_,i)=>length*i/n),section));
   volume+=length/6*(section(0).area+4*section(length/2).area+section(length).area);
  }
  return {C,volume};
 }
 const linkResult=linkModel(),fineLink=linkModel(16);
 const quadratureError=norm(sub(linkResult.C.flat(),fineLink.C.flat()))/norm(fineLink.C.flat());
 require(quadratureError<2e-5,'link integration convergence failed');
 function housingMatrix(h){
  const [a,b]=h.outer_radii_mm.map(v=>v/1000),[ai,bi]=h.inner_radii_mm.map(v=>v/1000),[tx,ty]=h.rib_thickness_mm.map(v=>v/1000);
  const t=h.wall_mm/1000,r=h.shaft_bore_radius_mm/1000,rs=h.seat_outer_radius_mm/1000,s=h.bearing_span_mm/1000,w=h.seat_width_mm/1000,L=h.length_mm/1000;
  const shell=ellipse(a,b,t),rib={area:2*(ai-rs)*tx+2*(bi-rs)*ty,
   ix:2*(ai-rs)*tx**3/12+2*ty*(bi**3-rs**3)/3,iy:2*tx*(ai**3-rs**3)/3+2*(bi-rs)*ty**3/12};
  const seatArea=PI*(rs*rs-r*r),seatI=PI/4*(rs**4-r**4),ex=[Math.cos(h.clocking_rad),Math.sin(h.clocking_rad),0],ey=[-ex[1],ex[0],0];
  const breaks=[-L/2,-(s+w)/2,-(s-w)/2,(s-w)/2,(s+w)/2,L/2];
  const section=z=>{
   const web=Math.abs(z)<(s+w)/2,seat=Math.abs(Math.abs(z)-s/2)<w/2;
   return {area:shell.area+(web?rib.area:0)+(seat?seatArea:0),ix:shell.ix+(web?rib.ix:0)+(seat?seatI:0),iy:shell.iy+(web?rib.iy:0)+(seat?seatI:0),j:shell.j};
  };
  const shellC=integrate(h.center_mm.map(v=>v/1000),[0,0,1],ex,ey,breaks,section);
  // Diametral thin-ring flexibility + two axial support webs in series.
  // This is a declared elastic seat surrogate, NOT rolling-bearing contact data.
  const ringI=w*(rs-r)**3/12,ringR=(rs+r)/2,ringK=E*ringI/(ringR**3*(PI/4-2/PI));
  const kx=1/(1/ringK+1/(2*E*tx*w/(ai-rs))),ky=1/(1/ringK+1/(2*E*ty*w/(bi-rs))),ka=2*E*seatArea/w;
  const lever=sub(tip,h.center_mm.map(v=>v/1000)),bearingC=zero();
  const localF=BASIS.map(f=>[dot(f,ex),dot(f,ey),f[2]]),localM=BASIS.map(f=>{const m=cross(lever,f);return [dot(m,ex),dot(m,ey),m[2]];});
  for(let i=0;i<3;i++)for(let j=i;j<3;j++){
   const v=localF[i][0]*localF[j][0]/(2*kx)+localF[i][1]*localF[j][1]/(2*ky)+localF[i][2]*localF[j][2]/ka+2*localM[i][0]*localM[j][0]/(ky*s*s)+2*localM[i][1]*localM[j][1]/(kx*s*s);
   bearingC[i][j]=v;bearingC[j][i]=v;
  }
  return {C:sum(shellC,bearingC),shellC,bearingC,radial_stiffness_n_per_m:[kx,ky],axial_stiffness_n_per_m:ka};
 }
 let design=config.flatMap(()=>INITIAL),force=copy(options.force_n??[30,15,-25]),iteration=0,accepted=false,alpha=0,lastBefore=null;
 require(forceOK(force),'invalid initial force');
 const cases=()=>[...prior,{force_n:force,weight:1}];
 function evaluate(x){
  const housings=config.map((c,i)=>decode(c,x.slice(i*5,i*5+5))),parts=housings.map(housingMatrix);
  const C=parts.reduce((m,p)=>sum(m,p.C),linkResult.C),loads=cases(),weight=loads.reduce((s,c)=>s+c.weight,0);
  require(positive(C),'nonpositive compliance');
  const objective=loads.reduce((s,c)=>s+c.weight*dot(c.force_n,mv(C,c.force_n)),0)/weight;
  return {housings,parts,C,objective};
 }
 let state=evaluate(design);
 function snapshot(){
  const displacement=mv(state.C,force).map(v=>v*1000),compliance=dot(force,displacement),volume=linkResult.volume*1e9+state.housings.reduce((s,h)=>s+h.volume_mm3,0);
  const maxVolume=Math.max(...state.housings.map(h=>Math.abs(h.volume_mm3-h.initial_volume_mm3)/h.initial_volume_mm3));
  const contributions=state.parts.map((part,i)=>({id:config[i].id,compliance_n_mm:dot(force,mv(part.C,force))*1000,shell_compliance_n_mm:dot(force,mv(part.shellC,force))*1000,seat_compliance_n_mm:dot(force,mv(part.bearingC,force))*1000,radial_stiffness_n_per_m:part.radial_stiffness_n_per_m}));
  return {schema:'sage-live-arm-housing-state/v1',evidence_class:'SIMULATED',physical_authority:'non-actuating',iteration,hardpoints_mm:copy(hardpoints),housings:copy(state.housings),links:copy(links),force_n:[...force],load_cases:copy(cases()),design_parameters:[...design],
   flange_compliance_mm_per_n:scaled(state.C,1000),metrics:{volume_mm3:volume,mass_kg:volume*1e-9*density,compliance_n_mm:compliance,weighted_compliance_n_mm:state.objective*1000,
    before_weighted_compliance_n_mm:(lastBefore??state.objective)*1000,tip_displacement_mm:displacement,tip_deflection_mm:norm(displacement),accepted,accepted_step_fraction:alpha,relative_volume_error:maxVolume,
    max_symmetry_error:Math.max(...state.C.flatMap((r,i)=>r.map((v,j)=>Math.abs(v-state.C[j][i])))),link_quadrature_relative_error:quadratureError,strain_energy_j:compliance/2000,per_joint:contributions},
   caveats:['Analytical thin-wall housing and tapered beam section model with elastic ring/web seat surrogates; not solid FEA, real rolling-bearing data or measured hardware.',
    'Fixed nominal datums and circular bores. Housing aspect/clocking, wall, radial web thickness, bearing-seat span and width derive from the accepted design variables.',
    'Per-housing nominal material volume held constant analytically; intersections/fillets and component overlaps are not Boolean-union CAD mass.',
    'Torsion uses thin-wall Bredt approximation; rib/seat torsion contribution ignored. Shear uses assumed 5/6 area correction. No local stress, buckling, yield, fatigue, contact or manufacturing claims.',
    'Clamped housing idealization spans its axial length and transmits flange wrench through a rigid nominal interface; serial elastic contributions added. Locked shaft torque path assumed ideal beyond housing.',
    'Live synthetic static forces only. No gravity, inertia, servo dynamics or actuator commands.']};
 }
 function step(nextForce=force,{iterations=1}={}){
  require(forceOK(nextForce)&&Number.isInteger(iterations)&&iterations>=0&&iterations<=30,'invalid step');force=[...nextForce];state=evaluate(design);lastBefore=state.objective;accepted=false;alpha=0;
  for(let k=0;k<iterations;k++){
   const gradient=[],epsilon=1e-4;
   for(let i=0;i<design.length;i++){
    const plus=[...design],minus=[...design];plus[i]=Math.min(1,design[i]+epsilon);minus[i]=Math.max(0,design[i]-epsilon);
    gradient[i]=(evaluate(plus).objective-evaluate(minus).objective)/(plus[i]-minus[i]);
    if((design[i]<=0&&gradient[i]>0)||(design[i]>=1&&gradient[i]<0))gradient[i]=0;
   }
   // Each housing receives a normalized descent block, preventing the shoulder
   // lever from numerically freezing wrist design. Global line search is decisive.
   const direction=gradient.map((g,i)=>{const start=Math.floor(i/5)*5,max=Math.max(...gradient.slice(start,start+5).map(Math.abs));return max>0?-g/max:0;});
   let updated=null,trial=null,rate=.06;
   for(let ls=0;ls<12;ls++,rate/=2){
    trial=design.map((v,i)=>Math.max(0,Math.min(1,v+rate*direction[i])));
    const result=evaluate(trial);
    if(result.objective<state.objective-1e-14*Math.max(state.objective,1e-20)){updated=result;break;}
   }
   if(!updated)break;
   design=trial;state=updated;iteration++;accepted=true;alpha=rate;
  }
  return snapshot();
 }
 function exportModel(){return {schema:'sage-live-arm-housing-model/v1',hardpoints_mm:copy(hardpoints),config:copy(config),links:copy(links),initial_design_parameters:config.flatMap(()=>INITIAL),prior_load_cases:copy(prior),youngs_modulus_pa:E,poisson_ratio:nu,material_density_kg_m3:density,
  variable_order:['aspect_normalized','clocking_normalized','rib_allocation_normalized','span_normalized','seat_width_normalized'],variable_bounds:[[0,1],[0,1],[0,1],[0,1],[0,1]],
  mapping:{aspect_log:[-.25,.25],clocking_rad:[-PI/2,PI/2],rib_share:[.2,.8]},constraints:{wall_mm:[2,10],minimum_radial_clearance_mm:7,rib_thickness_mm:[.4,14],minimum_axial_end_clearance_mm:8},optimizer:{finite_difference_step:1e-4,block_normalization:'max absolute projected gradient per joint; zero outward gradients at active bounds',initial_step:.06,backtracking_trials:12},integration:{link_segments:8,gauss_points_per_segment:2,housing_breakpoints:'shell ends, web ends, seat inner edges'},
  model_basis:'Independent serial unit-load energy contributions: tapered link beams + variable elliptical housing beam sections + paired ring/web bearing-seat compliance. SI assembly; outputs mm/N.'};}
 return {step,snapshot,exportModel,reset(){design=config.flatMap(()=>INITIAL);iteration=0;accepted=false;alpha=0;lastBefore=null;state=evaluate(design);return snapshot();}};
}
export const createLiveArmHousingSolver=createLiveArmHousing;
