#!/usr/bin/env python3
"""Independent float64 section-energy and housing shape replay.

node --experimental-strip-types scripts/run-live-housing-validation.mjs scratch
python scripts/verify-live-housing-cuda.py scratch --device cuda --output record.json
"""
import argparse
import hashlib
import json
import math
import platform
import subprocess
from pathlib import Path

import torch


def digest(data):
    return hashlib.sha256(data).hexdigest()


class Deviation:
    def __init__(self):
        self.maxima = {}

    def check(self, name, actual, expected, tolerance):
        a = torch.as_tensor(actual)
        b = torch.as_tensor(expected, device=a.device)
        difference = float((a-b).abs().max())
        if not math.isfinite(difference) or difference > tolerance:
            raise AssertionError(f"{name} difference {difference} exceeds {tolerance}")
        self.maxima[name] = max(self.maxima.get(name, 0.), difference)


def execution(device, node):
    value = {"plant":"Seeded JavaScript synthetic factory", "browserSolver":"Node CPU", "node":node,
             "audit":"PyTorch " + device, "torch":str(torch.__version__), "python":platform.python_version()}
    if device == "cuda":
        value.update(device=torch.cuda.get_device_name(), cuda=torch.version.cuda,
            driver=subprocess.check_output(["nvidia-smi","--query-gpu=driver_version","--format=csv,noheader"],text=True).splitlines()[0])
    return value

def section_geometry(a, b, thickness, ring_radius, bore_radius, radial_area, fraction):
    """Use area differences and the parallel-axis theorem for shell, plates and bearings."""
    ai, bi = a-thickness, b-thickness
    length_x, length_y = ai-ring_radius, bi-ring_radius
    plate_x = radial_area*fraction/(2*length_x)
    plate_y = radial_area*(1-fraction)/(2*length_y)
    shell_area = math.pi*(a*b-ai*bi)
    shell_ix = math.pi*(a*b**3-ai*bi**3)/4
    shell_iy = math.pi*(a**3*b-ai**3*bi)/4
    # Two rectangular webs along x and two along y. Off-center second moments
    # use the web centroids and an exact rectangular intrinsic term.
    ax, ay = length_x*plate_x, length_y*plate_y
    center_x, center_y = (ai+ring_radius)/2, (bi+ring_radius)/2
    web_ix = 2*ax*plate_x**2/12 + 2*ay*(length_y**2/12 + center_y**2)
    web_iy = 2*ay*plate_y**2/12 + 2*ax*(length_x**2/12 + center_x**2)
    ring_area = math.pi*(ring_radius**2-bore_radius**2)
    ring_i = math.pi*(ring_radius**4-bore_radius**4)/4
    return shell_area, shell_ix, shell_iy, web_ix, web_iy, ring_area, ring_i, plate_x, plate_y

def principal_displacement(work):
    """Build the symmetric flange flexibility from six virtual loads."""
    cxx, cyy, czz, cxy, cxz, cyz = work.unbind(-1)
    cxy = (cxy-cxx-cyy)/2
    cxz = (cxz-cxx-czz)/2
    cyz = (cyz-cyy-czz)/2
    return torch.stack([cxx,cxy,cxz,cxy,cyy,cyz,cxz,cyz,czz],dim=-1).reshape(*work.shape[:-1],3,3)

class HousingModel:
    """All geometry is in mm; forces are N and E/G are N/mm².

    Integrate scalar work for six virtual forces, then infer the full 3×3
    flexibility by polarization. Housing section moments are integrated
    analytically through each constant-section interval.
    """
    def __init__(self, model, device):
        self.device = device
        self.tensor = lambda x: torch.as_tensor(x,device=device,dtype=torch.float64)
        self.young = model["youngs_modulus_pa"]/1e6
        self.shear = self.young/(2*(1+model["poisson_ratio"]))
        self.initial = self.tensor(model["initial_design_parameters"])
        self.config = model["config"]
        self.joints = [c["id"] for c in self.config]
        self.tip = self.tensor(model["hardpoints_mm"]["flange"])
        self.center = self.tensor([model["hardpoints_mm"][j] for j in self.joints])
        self.force = self.tensor([[1,0,0],[0,1,0],[0,0,1],[1,1,0],[1,0,1],[0,1,1]])
        self.prior = self.tensor([c["force_n"] for c in model["prior_load_cases"]])
        self.weights = self.tensor([c["weight"] for c in model["prior_load_cases"]]+[1.])
        self.fd = model["optimizer"]["finite_difference_step"]
        self.step_size = model["optimizer"]["initial_step"]
        self.backtracks = model["optimizer"]["backtracking_trials"]
        self.link_energy = self.fixed_links(model["links"],model["integration"]["link_segments"])

    @staticmethod
    def shell_torsion(a,b,thickness):
        mid_a,mid_b=a-thickness/2,b-thickness/2
        enclosed=math.pi*mid_a*mid_b
        perimeter=math.pi*(3*(mid_a+mid_b)-torch.sqrt((3*mid_a+mid_b)*(mid_a+3*mid_b)))
        return 4*enclosed.square()*thickness/perimeter

    def fixed_links(self, links, segments):
        work=torch.zeros(6,device=self.device)
        # Each changing link section uses the exported taper and the same declared
        # quadrature order; compute scalar strain energies, not copied matrices.
        for link in links:
            start=self.tensor(link["start_mm"])
            vec=self.tensor(link["end_mm"])-start
            length=vec.norm()
            axis=vec/length
            ex=torch.stack([-axis[1],axis[0],axis[2]*0])
            ey=self.tensor([0,0,1])
            rx0=self.tensor(link["profiles"][0]["outer_radii_mm"])
            rx1=self.tensor(link["profiles"][1]["outer_radii_mm"])
            t=link["wall_mm"]
            f=self.force
            for step in range(segments):
                for gauss in [-1/math.sqrt(3),1/math.sqrt(3)]:
                    span=(step+.5+.5*gauss)/segments
                    a,b=(rx0+span*(rx1-rx0)).unbind()
                    ai,bi=a-t,b-t
                    area=math.pi*(a*b-ai*bi)
                    ix=math.pi*(a*b**3-ai*bi**3)/4
                    iy=math.pi*(b*a**3-bi*ai**3)/4
                    torsion=self.shell_torsion(a,b,t)
                    m=torch.linalg.cross((self.tip-start-span*vec).expand_as(f),f)
                    work=work+length/(2*segments)*(
                        (m@ex).square()/(self.young*ix)+(m@ey).square()/(self.young*iy)
                        +(m@axis).square()/(self.shear*torsion)+(f@axis).square()/(self.young*area)
                        +((f@ex).square()+(f@ey).square())/((5/6)*self.shear*area))
        return work

    def geometry(self,design):
        x=design.reshape(-1,3,5)
        col=lambda key:self.tensor([j[key] for j in self.config])
        lerp=lambda bounds,z:bounds[:,0]+z*(bounds[:,1]-bounds[:,0])
        aspect=-.25+.5*x[:,:,0]
        a,b=col("radius_mm")*aspect.exp(),col("radius_mm")*(-aspect).exp()
        angle=(x[:,:,1]-.5)*math.pi
        share=.2+.6*x[:,:,2]
        span=lerp(col("span_bounds_mm"),x[:,:,3])
        width=lerp(col("seat_width_bounds_mm"),x[:,:,4])
        r,rs=col("bore_mm"),col("seat_outer_mm")
        length,area_web,target=col("length_mm"),col("rib_area_mm2"),col("target_volume_mm3")
        ring_area=math.pi*(rs**2-r**2)
        needed=(target-area_web*(span+width)-2*ring_area*width)/length
        # Rationalized positive root avoids cancellation in the thin-wall regime.
        t=2*(needed/math.pi)/(a+b+torch.sqrt((a+b)**2-4*needed/math.pi))
        shell_a,ix,iy,web_ix,web_iy,ring_a,ring_i,tx,ty=section_geometry(a,b,t,rs,r,area_web,share)
        vol=length*shell_a+(2*(a-t-rs)*tx+2*(b-t-rs)*ty)*(span+width)+2*ring_a*width
        return dict(a=a,b=b,angle=angle,t=t,ai=a-t,bi=b-t,span=span,width=width,rs=rs,r=r,
            length=length,webA=area_web,tx=tx,ty=ty,sa=shell_a,ix=ix,iy=iy,wx=web_ix,wy=web_iy,
            ra=ring_a,ri=ring_i,volume=vol,relativeVolume=(vol-target)/target)

    def virtual_work(self,design):
        g=self.geometry(design)
        span,width,length=g["span"],g["width"],g["length"]
        ends=torch.stack([(-length/2).expand_as(span),-(span+width)/2,-(span-width)/2,
            (span-width)/2,(span+width)/2,(length/2).expand_as(span)],dim=-1)
        h=ends.diff(dim=-1)
        z=(ends[:,:,1:]+ends[:,:,:-1])/2
        web=self.tensor([0,1,1,1,0])
        seat=self.tensor([0,1,0,1,0])
        A=g["sa"][...,None]+g["webA"][:,None]*web+g["ra"][:,None]*seat
        ix=g["ix"][...,None]+g["wx"][...,None]*web+g["ri"][:,None]*seat
        iy=g["iy"][...,None]+g["wy"][...,None]*web+g["ri"][:,None]*seat
        torsion=self.shell_torsion(g["a"],g["b"],g["t"])
        # Principal force and moment at the housing center for each virtual force.
        fx,fy,fz=self.force.unbind(-1)
        ca,sa=g["angle"].cos()[...,None],g["angle"].sin()[...,None]
        X,Y=ca*fx+sa*fy,-sa*fx+ca*fy
        lever=self.tip-self.center
        mx,my,mz=torch.linalg.cross(lever[:,None,:],self.force[None,:,:]).unbind(-1)
        Mx,My=ca*mx+sa*my,-sa*mx+ca*my
        # r(z)×F has constant slope. Its squared interval average is
        # moment(mid)² + slope² times width²/12, an exact integral here.
        sx,sy=ca*fy-sa*fx,-sa*fy-ca*fx
        def avg_m2(mid,slope):
            return (mid[:,:,None,:]+slope[:,:,None,:]*z[:,:,:,None]).square()+slope[:,:,None,:].square()*h[:,:,:,None].square()/12
        e=self.young
        s=self.shear
        bending=avg_m2(Mx,sx)/(e*ix[:,:,:,None])+avg_m2(My,sy)/(e*iy[:,:,:,None])
        axial=fz.square()/(e*A[:,:,:,None])
        shear=(X.square()+Y.square())[:,:,None,:]/((5/6)*s*A[:,:,:,None])
        twist=mz.square()[None,:,:,None].transpose(-1,-2)/(s*torsion[:,:,None,None])
        shell_work=((bending+axial+shear+twist)*h[:,:,:,None]).sum(-2)
        # Series flexibility of an annular bearing seat and its two supporting
        # webs; span converts local housing moments into a pair of seat forces.
        rs,r=g["rs"],g["r"]
        ring_flex=((rs+r)/2)**3*(math.pi/4-2/math.pi)/(e*width*(rs-r)**3/12)
        flex_x=ring_flex+(g["ai"]-rs)/(2*e*g["tx"]*width)
        flex_y=ring_flex+(g["bi"]-rs)/(2*e*g["ty"]*width)
        bearing=(X.square()*flex_x[...,None]/2+Y.square()*flex_y[...,None]/2+
            fz.square()*(width/(2*e*g["ra"]))[...,None]+
            2*(Mx.square()*flex_y[...,None]+My.square()*flex_x[...,None])/span[...,None].square())
        return self.link_energy+(shell_work+bearing).sum(1)

    def flexibility(self,design):
        answer=principal_displacement(self.virtual_work(design))
        return answer[0] if design.ndim==1 else answer

    def objective(self,design,f):
        forces=torch.cat([self.prior,f[None,:]])
        matrix=self.flexibility(design)
        work=torch.einsum("ki,...ij,kj->...k",forces,matrix,forces)
        return (work*self.weights).sum(-1)/self.weights.sum()

    def update(self,design,f):
        before=self.objective(design,f)
        perturb=torch.eye(len(design),device=self.device)*self.fd
        plus=(design+perturb).clamp(max=1)
        minus=(design-perturb).clamp(min=0)
        batch=self.objective(torch.cat([plus,minus]),f)
        difference=batch[:len(design)]-batch[len(design):]
        gradient=(difference/(plus-minus).diagonal()).reshape(3,5)
        grouped=design.reshape(3,5)
        gradient=torch.where(((grouped<=0)&(gradient>0))|((grouped>=1)&(gradient<0)),0.,gradient)
        maximum=gradient.abs().amax(dim=-1,keepdim=True)
        descent=(-gradient/maximum.clamp(min=1e-30)).flatten()
        rate=self.step_size
        for _ in range(self.backtracks):
            candidate=(design+rate*descent).clamp(0,1)
            work=self.objective(candidate,f)
            if work<before-1e-14*max(float(before),1e-17):
                return candidate,before,work
            rate/=2
        return design,before,before


def validate(directory, device):
    raw = (directory/"oracle.json").read_bytes()
    oracle = json.loads(raw)
    source_root = Path(__file__).resolve().parents[1]
    for name, checksum in oracle["sources"].items():
        if digest((source_root/name).read_bytes()) != checksum:
            raise ValueError(f"Source digest mismatch for {name}")
    model = HousingModel(oracle["model"], device)
    deviation = Deviation()
    trials, final_designs = [], {}
    reference_datums = oracle["model"]["hardpoints_mm"]
    min_eigenvalue = math.inf
    max_symmetry = 0.
    min_wall = math.inf
    max_wall = 0.
    min_clearance = math.inf
    for experiment in oracle["records"]:
        design = model.initial.clone()
        steps = []
        iteration=0
        for record in experiment["steps"]:
            load = record["load"]
            if not load["sourceFrame"] < load["arrivalFrame"] <= load["frame"]:
                raise ValueError("Force was unavailable at time of use")
            if record["hardpoints"] != reference_datums:
                raise ValueError("Nominal datum geometry changed")
            f = model.tensor(load["forceN"])
            before = model.objective(design,f)
            for _ in range(oracle["iterationsPerPacket"]):
                next_design, _, after = model.update(design, f)
                if not torch.equal(design,next_design):
                    iteration += 1
                design=next_design
            if iteration != record["iteration"]:
                raise ValueError("CPU/CUDA accepted sizing counts differ")
            flexibility = model.flexibility(design)
            tip = flexibility@f
            deviation.check("normalizedDesignVariables",design,record["design"],1e-5)
            deviation.check("weightedComplianceBeforeNmm",before,record["objectiveBeforeNmm"],1e-5)
            deviation.check("weightedComplianceAfterNmm",after,record["objectiveAfterNmm"],1e-5)
            deviation.check("activeComplianceNmm",tip@f,record["workNmm"],2e-5)
            deviation.check("tipDisplacementMm",tip,record["tipMm"],1e-6)
            # A single integration can also score all signed virtual load directions.
            deviation.check("flangeFlexibilityMmPerN", flexibility,record["flexibilityMmPerN"],1e-6)
            min_eigenvalue=min(min_eigenvalue,float(torch.linalg.eigvalsh(flexibility).min()))
            max_symmetry=max(max_symmetry,float((flexibility-flexibility.T).abs().max()))
            if min_eigenvalue <= 0:
                raise ValueError("Expected positive symmetric flange flexibility")
            geometry = model.geometry(design)
            deviation.check("relativeJointVolumeError",geometry["relativeVolume"],torch.zeros_like(geometry["relativeVolume"]),1e-9)
            min_wall=min(min_wall,float(geometry["t"].min()))
            max_wall=max(max_wall,float(geometry["t"].max()))
            min_clearance=min(min_clearance,float((torch.minimum(geometry["ai"],geometry["bi"])-geometry["rs"]).min()))
            for j,h in enumerate(record["housings"]):
                def number(key):
                    return float(geometry[key][0,j])
                expected=[*h["outer"],*h["inner"],h["wall"],h["span"],h["seatWidth"],*h["ribThickness"]]
                calculated=[number(k) for k in ["a","b","ai","bi","t","span","width","tx","ty"]]
                deviation.check("jointGeometricDimensionsMm",model.tensor(calculated),expected,2e-4)
                deviation.check("nominalJointVolumeMm3",geometry["volume"][0,j],h["volume"],1e-4)
                assert h["centerMm"]==reference_datums[h["id"]]
                assert h["boreRadiusMm"]==model.config[j]["bore_mm"]
            steps.append({**load,"weightedComplianceBeforeNm":float(before)*.001,
                "weightedComplianceAfterNm":float(after)*.001,"tipDisplacementUm":(tip*1000).tolist(),"acceptedSizingIterationsTotal":iteration})
        final_designs[experiment["id"]] = design
        trials.append({"id":experiment["id"],"kind":experiment["kind"],"steps":steps,"finalDesign":design.tolist()})

    left = final_designs["repeated-direction"]
    right = final_designs["transverse-direction"]
    deviation.check("exactReplayDesign",left,final_designs["exact-repeat"],1e-10)
    deviation.check("signReversalDesign",left,final_designs["opposite-direction"],1e-7)
    a, b = (model.tensor(f) for f in oracle["loadSwap"]["forcesN"])
    deviation.check("matchedForceMagnitudesN",a.norm(),b.norm(),1e-10)
    matrix=[]
    for design in (left,right):
        flexibility = model.flexibility(design)
        matrix.append([float(f@flexibility@f) for f in (a,b)])
    deviation.check("loadSwapComplianceNmm",model.tensor(matrix),oracle["loadSwap"]["rows"],1e-5)
    wins = matrix[0][0] < matrix[1][0]-1e-7 and matrix[1][1] < matrix[0][1]-1e-7
    if not wins:
        raise ValueError(f"Expected both matched designs to outperform their counterpart on their own load: {matrix}")
    fixed_flexibility = model.flexibility(left)
    for row in oracle["magnitudeSweep"]:
        force = a*row["factor"]
        tip = fixed_flexibility@force
        deviation.check("fixedDesignSweepTipMm",tip,row["tipMm"],1e-6)
        deviation.check("fixedDesignSweepComplianceNmm",force@tip,row["complianceNmm"],1e-5)
    # A rotating ellipse changes parameterized vertices even if its radii are equal.
    # Compare physical support distances in fixed world directions as a second,
    # parameterization-independent check of the outer envelope and cavity.
    first_section,second_section=model.geometry(left),model.geometry(right)
    angles=torch.arange(720,device=device)*(math.pi/360)
    for j,name in enumerate(model.joints):
        part=oracle["render"]["byJoint"][name]
        for category,ak,bk in [("exterior","a","b"),("cavity","ai","bi")]:
            def support(g):
                t=angles-g["angle"][0,j]
                return ((g[ak][0,j]*t.cos()).square()+(g[bk][0,j]*t.sin()).square()).sqrt()
            delta=float((support(first_section)-support(second_section)).abs().max())
            if delta <= 0.001:
                raise ValueError(f"Physical {category} envelope failed to respond in {name}")
            part[category]["maxSupportDistanceChangeMm"]=delta
        part["designChanges"]={
            label:float((first_section[key]-second_section[key])[0,j].abs())
            for key,label in [("width","seatWidthMm"),("span","bearingSpanMm"),("t","wallMm"),
                              ("tx","firstRibThicknessMm"),("ty","secondRibThicknessMm"),("angle","clockingRad")]
        }
    constraints=oracle["model"]["constraints"]
    if min_wall < constraints["wall_mm"][0] or max_wall > constraints["wall_mm"][1] or min_clearance < constraints["minimum_radial_clearance_mm"]:
        raise ValueError("Housing overlap or thickness constraint exceeded")
    return {"schema":"sage-live-arm-housing/v1","evidenceClass":"SIMULATED","observedSampleCount":0,
        "physicalAuthority":"NONE","execution":execution(device,oracle["node"]),
        "oracleSha256":digest(raw),"sources":oracle["sources"],"renderedHousing":oracle["render"],
        "protocol":{"factorySeed":oracle["seed"],"factoryFrames":576,"fps":24,"iterationsPerPacket":oracle["iterationsPerPacket"],
            "issuedLoads":sum(len(t["steps"]) for t in trials),"acceptedSizingIterations":sum(t["steps"][-1]["acceptedSizingIterationsTotal"] for t in trials),
            "loadSelection":"Every 72 frames use each cell's latest delivered Cartesian force. The six unchanged histories and six matched directional or magnitude controls all start from the same material design.",
            "meshMetric":"Aligned triangle-buffer vertex positions. Counts include every stored vertex within each labeled view and part."},
        "model":{"method":"Linear elastic closed-section and internal-support strain energy under a locked nominal pose.",
            "hardpointsMm":reference_datums,"config":oracle["model"]["config"],
            "variableOrder":oracle["model"]["variable_order"],"constraints":constraints,
            "scope":"Unit-load energy model of tapered links, elliptical closed sections, radial webs and elastic paired bearing-seat surrogates. Local contact, stress and fatigue require separate evaluation."},
        "checks":{"passed":True,"maximumAbsoluteDeviation":deviation.maxima,"fixedDatumCoordinatesUnchanged":True,"shaftBoreRadiiUnchanged":True,
            "minimumFlangeFlexibilityEigenvalueMmPerN":min_eigenvalue,"maximumFlexibilityAsymmetryMmPerN":max_symmetry,
            "minimumWallMm":min_wall,"maximumWallMm":max_wall,"minimumRadialClearanceMm":min_clearance},
        "loadSwap":{"forceAN":a.tolist(),"forceBN":b.tolist(),"cpuComplianceNmm":oracle["loadSwap"]["rows"],
                    "gpuComplianceNmm":matrix,"ownDirectionWins":wins,
                    "rows":"Repeated-direction design, then transverse-direction design.","columns":"Equal-magnitude repeated and transverse loads."},
        "magnitudeSweep":oracle["magnitudeSweep"],"trials":trials,
        "replay":["node --experimental-strip-types scripts/run-live-housing-validation.mjs scratch",
                  "python scripts/verify-live-housing-cuda.py scratch --device cuda --output record.json"]}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    parser.add_argument("--device",choices=("cpu","cuda"),default="cuda")
    parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    torch.set_default_dtype(torch.float64)
    torch.set_num_threads(1)
    with torch.inference_mode(): result=validate(args.directory,args.device)
    args.output.write_text(json.dumps(result,indent=2,allow_nan=False)+"\n")
    print("Validated",len(result["trials"]),"housing histories on",args.device)
