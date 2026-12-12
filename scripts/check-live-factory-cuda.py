#!/usr/bin/env python3
"""Numerically audit complete Node trajectories. Requires NumPy and PyTorch.

node scripts/run-live-factory-validation.mjs --prepare scratch
node scripts/run-live-factory-validation.mjs --run scratch
python scripts/check-live-factory-cuda.py scratch --device cuda --output validation.json
"""
import argparse
import hashlib
import json
import math
import platform
import subprocess
from pathlib import Path

import numpy as np
import torch


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def run(directory, device):
    m = json.loads((directory / "manifest.json").read_bytes())
    projection = directory / "design-inputs.json"
    assert sha(projection) == m["designInputsSha256"]
    assert sha(directory / "traces.f64le") == m["tracesSha256"]
    root = Path(__file__).resolve().parents[1]
    assert all(sha(root / name) == digest for name, digest in m["sources"].items())
    design = json.loads(projection.read_bytes())
    trials, frames, columns = m["trials"], m["frames"], m["columns"]
    count, cells = len(trials), 6
    raw = np.fromfile(directory / "traces.f64le", dtype="<f8").reshape(count, frames, cells, len(columns))
    trace = torch.from_numpy(raw).to(device).transpose(0, 1)
    field = lambda k: trace[..., columns.index(k)]
    arr = lambda a: torch.tensor(a, device=device)
    seeds = arr([x["seed"] for x in trials])
    shared = arr([x["disturbance"] == "shared" for x in trials])
    peer = arr([x["control"] != "localOnly" for x in trials])
    morph = arr([x["control"] != "morphologyOff" for x in trials])
    f = torch.arange(frames, device=device)
    ids = torch.arange(cells, device=device)
    def uniform(lane):
        x = (seeds[None, :, None] ^ ((f[:,None,None]+1)*0x9e3779b1) ^
             ((ids[None,None,:]+1)*0x85ebca6b) ^ ((lane+1)*0xc2b2ae35)) & 0xffffffff
        x = ((x ^ (x >> 16))*0x7feb352d) & 0xffffffff
        x = ((x ^ (x >> 15))*0x846ca68b) & 0xffffffff
        return ((x ^ (x >> 16)) & 0xffffffff).to(torch.float64) / 2**32
    noise = lambda lane: (2*uniform(lane)-1)*math.sqrt(3)
    delay = (12 * uniform(3)).long() + 1
    due = torch.where(uniform(4) < .085, -1, f[:,None,None]+delay)
    phase = ((f[:,None] + arr([178,0,96,360,432,259])) % 576) / 576
    scheduled = 0.42 + 0.24*torch.sin(2*math.pi*phase) + 0.10*torch.sin(4*math.pi*phase-.7)
    angle = f[:,None]*(2*math.pi/576) + ids
    robot = (ids % 2) == 1
    pole = torch.where(robot, .84, .72)
    gain = field("gain")
    feed = field("feed")
    n0,n1,n2 = noise(0),noise(1),noise(2)
    zero = torch.zeros((count,cells), device=device)
    load, drift, vib = zero.clone(), zero.clone(), zero.clone()
    nominal, observed, force = [], [], []
    noises = [noise(k) for k in (5,6,7)]
    for t in range(frames):
        load = pole*load + (1-pole)*scheduled[t]*feed[t]**2
        nom = .20 + torch.where(robot,.19,.15)*load*gain[t]
        drift = .966*drift + .011*torch.where(shared[:,None],n0[t,:,:1],n0[t])
        vib = .73*vib + .005*n1[t]
        nominal.append(nom)
        observed.append(nom+gain[t]*(drift+vib)+.007*n2[t])
        scale=torch.where(robot,360.,300.)*load*(1+.55*(gain[t]-1))
        force.append(torch.stack([
            scale*(.82+.1*torch.cos(angle[t]))+110*drift+3*noises[0][t],
            scale*(.19+.22*torch.sin(angle[t]))+4*noises[1][t],
            -scale*(.24+.20*torch.cos(2*angle[t]))+90*vib+3*noises[2][t],
        ],dim=-1))
    nom, y, xyz = map(torch.stack,(nominal,observed,force))
    deviations = {}
    def compare(name, predicted, actual, tolerance=2e-9):
        error = float((predicted-actual).abs().max())
        if not math.isfinite(error) or error > tolerance:
            raise ValueError(f"{name}: {error} > {tolerance}")
        deviations[name] = error
    compare("nominal",nom,field("nominal"))
    # Receive only from an earlier issued frame whose generated delivery tick equals t.
    latest = torch.full((count,cells),-1000,device=device,dtype=torch.int64)
    offset = zero.clone()
    cross = torch.zeros((count,cells,cells),device=device)
    power = torch.zeros_like(cross)
    available_history, differences = [],[]
    estimates,baselines,weights = [],[],[]
    count_history,score_history,base_score_history,latest_history,arrival_history = [],[],[],[],[]
    n_total, squares,local_squares = zero.clone(),zero.clone(),zero.clone()
    last_source,last_arrival = torch.full_like(latest,-1),torch.full_like(latest,-1)
    for t in range(frames):
        for s in range(max(0,t-12),t):
            seen = due[s] == t
            err = y[s] - baselines[s]
            valid_delta = seen[:,:,None] & available_history[s]
            delta = differences[s]
            cross = torch.where(valid_delta,.965*cross+delta*err[:,:,None],cross)
            power = torch.where(valid_delta,.965*power+delta*delta,power)
            fresh = seen & (s>latest)
            offset = torch.where(fresh,.66*(y[s]-nom[s])+.34*offset*(.966**(s-latest).clamp(min=0)),offset)
            latest = torch.where(fresh,s,latest)
            squares += torch.where(seen,(y[s]-estimates[s])**2,0.)
            local_squares += torch.where(seen,err**2,0.)
            n_total += seen
            last_source = torch.where(seen,s,last_source)
            last_arrival = torch.where(seen,t,last_arrival)
        age = t-latest
        faded = offset * (.966**age)
        valid = ((age<28)[:,None,:] & (ids[None,:]!=ids[:,None]) & peer[:,None,None])
        delta = faded[:,None,:]-faded[:,:,None]
        freshness = valid * (.91**age)[:,None,:]
        w = .9*freshness*(cross/(power+.0008)).clamp(0,1)/freshness.sum(-1,keepdim=True).clamp(min=1)
        local = nom[t]+faded
        baselines.append(local)
        estimates.append(local+(w*delta).sum(-1))
        available_history.append(valid)
        differences.append(delta)
        weights.append(w)
        count_history.append(n_total.clone())
        score_history.append((squares/n_total.clamp(min=1)).sqrt())
        base_score_history.append((local_squares/n_total.clamp(min=1)).sqrt())
        latest_history.append(last_source)
        arrival_history.append(last_arrival)
    base, pred, wgt, received, scored, base_scored, last, arrival = map(torch.stack,
        (baselines,estimates,weights,count_history,score_history,base_score_history,latest_history,arrival_history))
    compare("localForecast",base,field("local"))
    compare("adaptiveForecast",pred,field("forecast"))
    expected_w = trace[...,columns.index("weight1"):columns.index("weight6")+1]
    compare("allDonorWeights",wgt,expected_w)
    compare("deliveredCounts",received,field("received"),0)
    compare("lastDeliveredSource",last,field("source"),0)
    compare("lastDeliveryFrame",arrival,field("arrival"),0)
    compare("runningRmse",scored,field("rmse"))
    compare("runningLocalRmse",base_scored,field("localRmse"))
    compare("localLearnerCounts",received*morph[None,:,None],field("localSamples"),0)
    total = received.sum(-1,keepdim=True)
    compare("fleetLearnerCounts",total*morph[None,:,None],field("fleetSamples"),0)
    compare("fleetSourceCounts",received*morph[None,:,None],field("fleetSourceCount"),0)
    mentor_n=(total-received)*(morph & peer)[None,:,None]
    compare("leaveOneOutMentorCounts",mentor_n,field("mentorSamples"),0)
    mentor_weight=.2*(mentor_n>0)
    compare("mentorMix",mentor_weight,field("mentorWeight"))
    b,c = torch.arange(count,device=device)[None,:,None], ids[None,None,:]
    visible=last>=0
    point=xyz[last.clamp(min=0),b,c]*visible[...,None]
    compare("deliveredSignedForceN",point,torch.stack([field(k) for k in ["fx","fy","fz"]],dim=-1))
    compare("deliveredLoadN",point.norm(dim=-1),field("load"))
    compare("deliveredVibration",y[last.clamp(min=0),b,c]*visible,field("vibration"))
    # Independent matrix/vector solves and cutter proxy scores from public design
    # constants and the CPU learner's masked prediction/reconstruction diagnostics.
    matrix=arr(design["matricesUmPerN"])
    displacement=torch.einsum("aij,tbcj->tbcai",matrix,point).norm(dim=-1)
    idx=displacement.argmin(-1)
    candidates=design["cutterCandidates"]
    flutes=arr([x["flutes"] for x in candidates])
    stiffness=arr([x["stiffness"] for x in candidates])
    fractions=flutes/5
    support=.12+.33*(field("masked").abs()/.35).clamp(0,2)+.18*field("reconstruction").clamp(0,1)
    cost=point.norm(dim=-1,keepdim=True)/80*fractions**2+support[...,None]/(fractions*stiffness)
    learned=visible & morph[None,:,None]
    compare("selectedArm",torch.where(learned,idx,-1),field("arm"),0)
    compare("selectedCutter",torch.where(learned,flutes[cost.argmin(-1)],0),field("flutes"),0)
    relative_motion=displacement.min(-1).values/displacement.mean(-1).clamp(min=1e-9)-1
    relative_cost=cost.min(-1).values/cost.mean(-1)-1
    expected_gain=torch.where(learned,(1+.1*relative_motion+.12*relative_cost).clamp(.94,1.06),1.)
    compare("localArmCutterGain",expected_gain,field("localGain"))
    mixed_gain=(1-mentor_weight)*expected_gain+mentor_weight*field("mentorGain")
    compare("nextTickMechanicalFeedback",mixed_gain[:-1],gain[1:])
    compare("initialMechanicalFeedback",torch.ones_like(gain[0]),gain[0])
    next_feed=.65*feed+.35*(1-2.1*(pred-.27)).clamp(.65,1.25)
    compare("nextPlan",next_feed,field("plan"))
    compare("feedAppliedNextTick",next_feed[:-1],feed[1:])
    compare("initialFeed",torch.ones_like(feed[0]),feed[0])
    if not bool(torch.all((gain>=.94-1e-12)&(gain<=1.06+1e-12))):raise ValueError("Unbounded design feedback")
    cohorts=[]
    for disturbance in ["shared","independent"]:
        for control in ["integrated","localOnly","morphologyOff"]:
            ids_here=[i for i,r in enumerate(trials) if r["disturbance"]==disturbance and r["control"]==control]
            coverage=int(n_total[ids_here].sum())
            cohorts.append({"disturbance":disturbance,"control":control,"matched":coverage,
                            "adaptiveRmse":math.sqrt(float(squares[ids_here].sum())/coverage),
                            "localRmse":math.sqrt(float(local_squares[ids_here].sum())/coverage)})
    consequences={}
    integrated=list(range(0,count,3))
    for relative, control in [(1,"localOnly"),(2,"morphologyOff")]:
        compared=[i+relative for i in integrated]
        consequences[control]={}
        for name in ("forecast","feed","load","vibration"):
            a=field(name)[:,integrated,:]
            diff=(a-field(name)[:,compared,:]).abs()
            consequences[control][name]={"rowsChanged":int((diff>1e-7).sum()),
              "minimumChangedPerCellAndTrial":int((diff>1e-7).sum(0).min()),"maxAbsoluteDifference":float(diff.max())}
            assert consequences[control][name]["minimumChangedPerCellAndTrial"]>0
    result={"schema":"sage-live-factory-validation/v1","evidenceClass":"SIMULATED",
        "observedSampleCount":0,"physicalAuthority":"NONE","fps":m["fps"],"framesPerTrial":frames,
        "seedCount":m["seedCount"],"seeds":sorted(set(x["seed"] for x in trials)),
        "trialCount":count,"sixCellForecasts":frames*count*cells,"donorWeightsCompared":frames*count*cells*cells,
        "sources":m["sources"],"publicDesignSourceSha256":design["sourceSha256"],
        "designInputsSha256":m["designInputsSha256"],"hostTraceSha256":m["tracesSha256"],
        "cohorts":cohorts,"pairedChanges":consequences,"maximumAbsoluteDeviation":deviations,
        "execution":{"plant":"Node CPU","node":m["node"],"audit":"PyTorch "+device,
                     "torch":str(torch.__version__),"python":platform.python_version(),"numpy":np.__version__},
        "scoreScope":"Every packet delivered by the final tick. In-flight and dropped packets excluded from both forecasts.",
        "auditScope":"CPU runs complete plants, communication, representation, clusters, local and peer-only design learners. The tensor audit recreates seeded physics, transport, donor trust, forecasts and receipt-matched scores. It checks reported learner counts, arm/cutter choice from CPU latent diagnostics, and next-frame actuation with CPU mentor gains. It does not independently fit the representation or mentor models.",
        "replay":["node scripts/run-live-factory-validation.mjs --prepare scratch",
          "node scripts/run-live-factory-validation.mjs --run scratch",
          "python scripts/check-live-factory-cuda.py scratch --device cuda --output validation.json"]}
    if device=="cuda":
        result["execution"].update(device=torch.cuda.get_device_name(),cuda=str(torch.version.cuda),
          driver=subprocess.check_output(["nvidia-smi","--query-gpu=driver_version","--format=csv,noheader"],text=True).splitlines()[0])
    return result


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    parser.add_argument("--device",choices=("cpu","cuda"),default="cuda")
    parser.add_argument("--output",type=Path,required=True)
    args=parser.parse_args()
    torch.set_default_dtype(torch.float64)
    torch.set_num_threads(1)
    with torch.inference_mode(): result=run(args.directory,args.device)
    args.output.write_text(json.dumps(result,indent=2,sort_keys=True,allow_nan=False)+"\n")
    print("Audited",result["sixCellForecasts"],"cell forecasts on",args.device)
