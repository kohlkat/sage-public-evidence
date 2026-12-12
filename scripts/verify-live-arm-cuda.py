#!/usr/bin/env python3
"""Independent whole-arm verification of the CPU browser solver.

node scripts/run-live-arm-validation.mjs scratch
python scripts/verify-live-arm-cuda.py scratch --device cuda --output record.json

The typed truss graph is public input. Torch independently assembles each full
global stiffness matrix, constrains the mount and performs dense Cholesky solves.
"""
import argparse
import hashlib
import json
import math
import platform
import subprocess
from pathlib import Path

import torch


class Truss:
    def __init__(self, model, device):
        self.device=device
        tensor=lambda x: torch.tensor(x,device=device,dtype=torch.float64)
        ids=lambda x: torch.tensor(x,device=device,dtype=torch.int64)
        self.xyz=tensor(model["nodes_mm"])/1000
        members=model["members"]
        self.a=ids([e["a"] for e in members])
        self.b=ids([e["b"] for e in members])
        diff=self.xyz[self.b]-self.xyz[self.a]
        self.length=diff.norm(dim=1)
        self.n=diff/self.length[:,None]
        self.directions=torch.cat([-self.n,self.n],dim=1)
        self.initial=tensor(model["initial_areas_m2"])
        self.low=tensor([e["min_area_m2"] for e in members])
        self.high=tensor([e["max_area_m2"] for e in members])
        self.regions=[e["region"] for e in members]
        self.modulus=float(model["youngs_modulus_pa"])
        self.volume=float(model["target_volume_m3"])
        self.move=float(model["optimizer"]["move_fraction"])
        self.minimum_step=float(model["optimizer"]["min_line_search"])
        self.fixed=ids(model["fixed_dofs"])
        self.tip=int(model["flange_node"])
        self.full_size=len(self.xyz)*3
        all_dofs=torch.arange(self.full_size,device=device)
        free_mask=torch.ones_like(all_dofs,dtype=torch.bool)
        free_mask[self.fixed]=False
        self.free=all_dofs[free_mask]
        self.nd=len(self.free)
        axes=torch.arange(3,device=device)
        self.ends=torch.cat([3*self.a[:,None]+axes,3*self.b[:,None]+axes],dim=1)
        node_index=torch.full_like(all_dofs,-1)
        node_index[self.free]=torch.arange(self.nd,device=device)
        local=node_index[self.ends]
        valid=(local[:,:,None]>=0)&(local[:,None,:]>=0)
        self.kindex=(local[:,:,None]*self.nd+local[:,None,:])[valid]
        element=torch.arange(len(members),device=device)[:,None,None].expand(-1,6,6)
        self.kelement=element[valid]
        self.kvalues=(self.directions[:,:,None]*self.directions[:,None,:]*
                      (self.modulus/self.length)[:,None,None])[valid]
        self.prior=[x["force_n"] for x in model["prior_load_cases"]]
        self.weights=tensor([x["weight"] for x in model["prior_load_cases"]]+[model["active_weight"]])
        self.tensor=tensor
        self.ids=ids
        assert float((self.length-tensor([e["length_m"] for e in members])).abs().max())<1e-12
        self.maximum_residual=0.
        self.maximum_force_imbalance=0.
        self.maximum_moment_imbalance=0.

    def solve(self, areas, current):
        forces=self.tensor([*self.prior,current]).T
        rhs=torch.zeros((self.full_size,forces.shape[1]),device=self.device)
        rhs[self.tip*3:self.tip*3+3]=forces
        K=torch.zeros(self.nd*self.nd,device=self.device)
        K.scatter_add_(0,self.kindex,self.kvalues*areas[self.kelement])
        K=K.view(self.nd,self.nd)
        cholesky=torch.linalg.cholesky((K+K.T)*.5)
        u=torch.zeros_like(rhs)
        u[self.free]=torch.cholesky_solve(rhs[self.free],cholesky)
        extension=(u[self.ends]*self.directions[:,:,None]).sum(1)
        axial=(self.modulus*areas/self.length)[:,None]*extension
        internal=torch.zeros_like(rhs).index_add(0,self.ends.flatten(),
            (self.directions[:,:,None]*axial[:,None,:]).reshape(-1,forces.shape[1]))
        residual=internal-rhs
        norm=forces.norm(dim=0).clamp(min=1)
        self.maximum_residual=max(self.maximum_residual,float((residual[self.free].norm(dim=0)/norm).max()))
        reaction=torch.zeros_like(rhs)
        reaction[self.fixed]=residual[self.fixed]
        total=(reaction+rhs).reshape(-1,3,forces.shape[1]).permute(2,0,1)
        self.maximum_force_imbalance=max(self.maximum_force_imbalance,float(total.sum(dim=1).norm(dim=1).max()))
        self.maximum_moment_imbalance=max(self.maximum_moment_imbalance,
            float(torch.linalg.cross(self.xyz[None,:,:].expand_as(total),total).sum(dim=1).norm(dim=1).max()))
        compliance=(forces*u[self.tip*3:self.tip*3+3]).sum(0)
        weights=self.weights/self.weights.sum()
        objective=float(compliance@weights)
        descent=self.modulus/self.length * (extension.square()@weights)
        tip=u[self.tip*3:self.tip*3+3,-1]*1e6
        return objective,descent,tip

    def optimize(self, areas, force):
        before,descent,_=self.solve(areas,force)
        lower=torch.maximum(self.low,areas-self.move*self.initial)
        upper=torch.minimum(self.high,areas+self.move*self.initial)
        demand=(descent/self.length).clamp(min=0.)
        def candidate(lagrange):
            return torch.maximum(lower,torch.minimum(upper,areas*torch.sqrt(demand/lagrange)))
        hi=self.tensor(1.)
        while float((candidate(hi)*self.length).sum())>self.volume:hi=hi*2
        lo=self.tensor(0.)
        for _ in range(65):
            mid=(hi+lo)*.5
            too_much=(candidate(mid)*self.length).sum()>self.volume
            lo,hi=torch.where(too_much,mid,lo),torch.where(too_much,hi,mid)
        limit=candidate((hi+lo)/2)
        fraction=1.
        while fraction>=self.minimum_step:
            proposed=areas+fraction*(limit-areas)
            after,_,tip=self.solve(proposed,force)
            if after<=before*(1+1e-10):return proposed,before,after,tip
            fraction/=2
        after,_,tip=self.solve(areas,force)
        return areas,before,after,tip


def sha(blob):
    return hashlib.sha256(blob).hexdigest()


def validate(directory,device):
    blob=(directory/"oracle.json").read_bytes()
    o=json.loads(blob)
    source_root=Path(__file__).resolve().parents[1]
    assert all(sha((source_root/name).read_bytes())==value for name,value in o["sources"].items())
    model=o["model"]
    truss=Truss(model,device)
    baseline=truss.initial
    all_areas={}
    results=[]
    max_volume_error=0.
    max_area_delta=0.
    max_area_relative=0.
    max_tip_error=0.
    max_objective_error=0.
    max_render_radius_error=0.
    max_browser_residual=0.
    hardpoints=None
    for record in o["records"]:
        areas=baseline.clone()
        steps=[]
        history=[]
        for step in record["steps"]:
            packet=step["load"]
            force=packet["forceN"]
            assert packet["sourceFrame"]<packet["arrivalFrame"]<=packet["frame"]
            assert force==step["forceN"]
            areas,before,after,tip=truss.optimize(areas,force)
            comparison=truss.tensor(step["areasMm2"])*1e-6
            area_diff=float((areas-comparison).abs().max())
            max_area_delta=max(max_area_delta,area_diff*1e6)
            max_area_relative=max(max_area_relative,area_diff/float(baseline.max()))
            tip_expected=truss.tensor(step["tipDisplacementUm"])
            max_tip_error=max(max_tip_error,float((tip-tip_expected).abs().max()))
            max_objective_error=max(max_objective_error,abs(before-step["objectiveBeforeNm"]),abs(after-step["objectiveAfterNm"]))
            max_render_radius_error=max(max_render_radius_error,float((torch.sqrt(areas/math.pi)*1000-truss.tensor(step["radiiMm"])).abs().max()))
            max_browser_residual=max(max_browser_residual,step["cgResidual"])
            vol=float(areas@truss.length)
            max_volume_error=max(max_volume_error,abs(vol-truss.volume)/truss.volume)
            assert bool(torch.all((areas>=truss.low-1e-13)&(areas<=truss.high+1e-13)))
            if hardpoints is None:hardpoints=step["hardpoints"]
            assert hardpoints==step["hardpoints"]
            history.append(areas.clone())
            steps.append({"frame":packet["frame"],"sourceFrame":packet["sourceFrame"],
                "arrivalFrame":packet["arrivalFrame"],"cell":packet["cell"],"forceN":force,
                "weightedComplianceBeforeNm":before,"weightedComplianceAfterNm":after,
                "tipDisplacementUm":tip.tolist()})
        all_areas[record["id"]]=torch.stack(history)
        radius=torch.sqrt(areas/math.pi)*1000
        region_summary={}
        for region in sorted(set(truss.regions)):
            group=truss.ids([i for i,v in enumerate(truss.regions) if v==region])
            region_summary[region]={"initialVolumeCm3":float(baseline[group]@truss.length[group])*1e6,
                                    "finalVolumeCm3":float(areas[group]@truss.length[group])*1e6}
        results.append({"id":record["id"],"kind":record["kind"],"steps":steps,
            "endRadiusMm":[float(radius.min()),float(radius.max())],"regions":region_summary})
    main=all_areas["repeated-direction"]
    repeat=float((main-all_areas["exact-repeat"]).abs().max())*1e6
    sign=float((main-all_areas["opposite-direction"]).abs().max())*1e6
    transverse=all_areas["transverse-direction"][-1]
    final=main[-1]
    different_radius=(torch.sqrt(final/math.pi)-torch.sqrt(transverse/math.pi)).abs()*1000
    affected=int((different_radius>1e-3).sum())
    a_xyz,b_xyz=truss.xyz[truss.a],truss.xyz[truss.b]
    zmax=float(truss.xyz[:,2].abs().max())
    outer=(a_xyz[:,2].abs()-zmax).abs()<1e-12
    outer &= (a_xyz[:,2]-b_xyz[:,2]).abs()<1e-12
    interior=(a_xyz[:,2].abs()<1e-12)&(b_xyz[:,2].abs()<1e-12)
    bands={}
    for name,mask in [("outerFaceRibs",outer),("centerPlaneRibs",interior)]:
        bands[name]={"total":int(mask.sum()),"changedRadiiOverOneMicron":int(((different_radius>1e-3)&mask).sum()),
                    "maximumRadiusDifferenceMm":float(different_radius[mask].max())}
        assert bands[name]["changedRadiiOverOneMicron"]>0
    forces=o["loadSwap"]["forcesN"]
    matrix=[]
    for areas in [final,transverse]:
        row=[]
        for force in forces:
            _,_,tip=truss.solve(areas,force)
            row.append(float(tip@truss.tensor(force))*.001)
        matrix.append(row)
    cpu_data=o["loadSwap"]["rows"]
    swap_error=float((truss.tensor(matrix)-truss.tensor(cpu_data)).abs().max())
    own_wins=matrix[0][0]<matrix[1][0]-1e-5 and matrix[1][1]<matrix[0][1]-1e-5
    assert own_wins and swap_error<.05,(matrix,swap_error)
    assert abs(math.hypot(*forces[0])-math.hypot(*forces[1]))<1e-8
    for name,index in model["datum_nodes"].items():
        assert model["nodes_mm"][index]==hardpoints[name]
    assert repeat<1e-8 and sign<1e-7 and affected>0
    assert max_objective_error<2e-5,("weighted compliance N m",max_objective_error)
    assert max_render_radius_error<1e-3,("rib radius mm",max_render_radius_error)
    assert max_browser_residual<=model["solver"]["relative_tolerance"]*1.2
    assert max_area_relative<2e-4,("area",max_area_relative)
    assert max_tip_error<.1,("tip um",max_tip_error)
    assert max_volume_error<1e-8,("volume",max_volume_error)
    assert truss.maximum_residual<1e-7
    assert truss.maximum_force_imbalance<1e-5 and truss.maximum_moment_imbalance<1e-5
    execution={"plant":"Seeded JavaScript synthetic factory","browserSolver":"Node CPU",
      "node":o["node"],"audit":"PyTorch "+device,"torch":str(torch.__version__),"python":platform.python_version()}
    if device=="cuda":
        execution.update(device=torch.cuda.get_device_name(),cuda=torch.version.cuda,
            driver=subprocess.check_output(["nvidia-smi","--query-gpu=driver_version","--format=csv,noheader"],text=True).splitlines()[0])
    return {"schema":"sage-live-arm/v1","evidenceClass":"SIMULATED","observedSampleCount":0,
        "physicalAuthority":"NONE","execution":execution,"sources":o["sources"],"oracleSha256":sha(blob),"nominalNodesSha256":o["nodesSha256"],
        "loadSwap":{"forceAN":forces[0],"forceBN":forces[1],"cpuComplianceNmm":cpu_data,
                    "gpuComplianceNmm":matrix,"ownDirectionWins":own_wins,"maxDifferenceNmm":swap_error,
                    "rows":"Repeated-direction design, then transverse-direction design.",
                    "columns":"Repeated-direction force, then equal-magnitude transverse force."},
        "renderedMesh":o["render"],
        "protocol":{"seed":o["seed"],"fps":o["fps"],"factoryFrames":o["frames"],
            "loadSelection":"Latest delivered synthetic Cartesian force from each cell every 72 frames.",
            "directionControls":"Fix first delivered cell 2 direction and preserve the eight original magnitudes. Repeat, reverse or rotate that direction for controlled trials.",
            "numericMethod":"Independent global three-dimensional axial truss assembly and dense constrained Cholesky solves, followed by fixed-volume member-area updates."},
        "model":{"method":"Three-dimensional, pin-jointed linear axial ground structure. Circular member areas are sized at fixed reference geometry and total bar volume.",
            "limits":"The model reports axial compliance and small-displacement elastic response. Physical joint compliance, bearing contact, buckling, fatigue and solid-shell stresses require separate models and measurements.",
            "nominalNodeSha256":o["nodesSha256"],"materialYoungsModulusPa":truss.modulus,
            "loadCasesPerSolve":len(truss.weights),"nodes":len(truss.xyz),"members":len(truss.initial),"freeDofs":truss.nd,"fixedDofs":len(truss.fixed),
            "targetVolumeM3":truss.volume,"hardpointsMm":hardpoints,"densityKgM3":model["material_density_kg_m3"]},
        "checks":{"passed":True,"maxRelativeEquilibriumResidual":truss.maximum_residual,"maxBrowserRelativeResidual":max_browser_residual,
            "maxCpuGpuWeightedComplianceDifferenceNm":max_objective_error,"maxCpuGpuRenderedRadiusDifferenceMm":max_render_radius_error,
            "directionRibGroups":bands,
            "maxNetForceErrorN":truss.maximum_force_imbalance,"maxNetMomentErrorNm":truss.maximum_moment_imbalance,
            "maxRelativeVolumeError":max_volume_error,"maxAreaDifferenceCpuGpuMm2":max_area_delta,
            "maxRelativeAreaDifferenceCpuGpu":max_area_relative,"maxTipDifferenceCpuGpuUm":max_tip_error,
            "repeatMaxAreaDifferenceMm2":repeat,"signReversalMaxAreaDifferenceMm2":sign,
            "directionChangedMemberRadiiOverOneMicron":affected,"directionMaxRadiusDifferenceMm":float(different_radius.max()),
            "fixedDatumCoordinatesUnchanged":True,
            "fixedDatumMeaning":"All nominal center positions and connectivity stay fixed. Elastic displacements are solved for unconstrained joints and flange."},
        "trials":results,"replay":["node scripts/run-live-arm-validation.mjs scratch",
          "python scripts/verify-live-arm-cuda.py scratch --device cuda --output record.json"]}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    parser.add_argument("--device",choices=("cpu","cuda"),default="cuda")
    parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    torch.set_default_dtype(torch.float64)
    torch.set_num_threads(1)
    with torch.inference_mode(): result=validate(args.directory,args.device)
    args.output.write_text(json.dumps(result,allow_nan=False,indent=2)+"\n")
    print("Validated",len(result["trials"]),"whole-arm histories on",args.device)
