#!/usr/bin/env python3
"""Replay the six-cell synthetic paired study with Python 3, NumPy and PyTorch.

From the repository root:
    python scripts/run-paired-factory.py --device cuda --output paired.json
    python scripts/run-paired-factory.py --device cpu --output cpu.json --audit cube.npz

--prepare projects only public force magnitudes, operation windows and cell
metadata to a small input file. --inputs consumes that file on a clean worker.
"""
import argparse
import hashlib
import json
import math
import platform
import statistics
import subprocess
from pathlib import Path

FRAMES, FPS, CELLS = 576, 24, 6
SEEDS = list(range(41001, 41033))
LAG, PEER_WINDOW = 12, 24
INPUT_SHA256 = "bb1d41a3c5d8badbc3f36ba7ad3e8d3b8f807337b506b683950f342dad9b5161"
COMMIT = "ba888d2dcb2b1f035c1093fa7cd8be3ce32f581f"
SOURCES = {
    "sage-public-factory-part-cycle-v2.json": "dda374307f5689e023b74f8fb19bc528abdd23ca542876601f5c8d19d0d9f8cb",
    "sage-public-factory-fusion-v1.json": "af19475933416b9356c70e52e2fc00386abdae22b91030a2c462b639969419d1",
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(data):
    return (json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode()


def prepare():
    directory = Path(__file__).resolve().parents[1] / "public/data"
    files = {}
    for name, expected in SOURCES.items():
        raw = (directory / name).read_bytes()
        if digest(raw) != expected:
            raise ValueError(f"Public input digest mismatch for {name}")
        files[name] = json.loads(raw)
    cycle, fleet = files.values()
    cuts = [row for row in cycle["frames"] if row["operation"] is not None]
    assert [r["frame"] for r in cuts] == list(range(216))
    return {
        "schema": "sage-paired-factory-input/v1", "sourceCommit": COMMIT, "sources": SOURCES,
        "forceMagnitudeN": [round(math.sqrt(sum(v*v for v in r["forceN"])), 8) for r in cuts],
        "cutPhases": cycle["phases"][:3], "sideCutSeconds": fleet["source"]["sideCutSeconds"],
        "referenceCell": fleet["source"]["referenceCell"],
        "cells": [{k: c[k] for k in ("id", "kind", "offsetSeconds")} for c in fleet["cells"]],
    }


def forcing(data, device):
    # Integer tenths of a frame preserve fractional start positions at both ends of the cycle.
    cells = data["cells"]
    offsets = torch.tensor([round(c["offsetSeconds"]*FPS*10) for c in cells], device=device)
    phase = (torch.arange(FRAMES, device=device)[:, None]*10 + offsets) % (10*FRAMES)
    side = torch.full((CELLS,), round(data["sideCutSeconds"]*FPS*10), device=device)
    side[data["referenceCell"]-1] = len(data["forceMagnitudeN"])*10
    active = phase < side
    force = torch.tensor(data["forceMagnitudeN"], device=device, dtype=torch.float64)
    index = ((phase * len(force)) // side).clamp(max=len(force)-1)
    return active, torch.where(active, force[index], 0.0)


def draws(device):
    # Counter-based 32-bit integer mixing. Distinct (seed, frame, cell, stream) counters;
    # floating conversion only after the final mask, identical on CPU and CUDA.
    seed = torch.tensor(SEEDS, device=device)[None, :, None, None]
    frame = torch.arange(FRAMES, device=device)[:, None, None, None]
    cell = torch.arange(CELLS, device=device)[None, None, :, None]
    stream = torch.arange(6, device=device)[None, None, None, :]
    x = ((seed*FRAMES + frame)*CELLS + cell)*6 + stream
    for _ in range(2):
        x = (((x >> 16) ^ x)*0x45D9F3B) & 0xffffffff
    return (((x >> 16) ^ x).to(torch.float64) + 0.5) / (2**32)


def plant(data, force, uniform, shared):
    device = force.device
    noise = (2*uniform - 1)*math.sqrt(3)
    # Known operation envelope drives a first-order structural response. The
    # unknown load drift, local dynamics and sensor noise are separate states.
    robot = torch.tensor([c["kind"] == "Robot" for c in data["cells"]], device=device)
    pole = torch.where(robot, .82, .70).to(torch.float64)
    gain = torch.where(robot, .00041, .00028).to(torch.float64)
    nominal = torch.zeros((FRAMES, CELLS), device=device, dtype=torch.float64)
    response = torch.zeros_like(gain)
    drift = torch.zeros_like(uniform[0, :, :, 0])
    vibration = .008 * noise[0, :, :, 5]
    measurement = torch.empty_like(uniform[:, :, :, 0])
    for t in range(FRAMES):
        response = pole*response + (1-pole)*gain*force[t]
        nominal[t] = .24 + response
        innovation = noise[t, :, :1, 0] if shared else noise[t, :, :, 0]
        drift = .964*drift + .012*innovation
        vibration = .76*vibration + .005*noise[t, :, :, 1]
        measurement[t] = nominal[t] + drift + vibration + .007*noise[t, :, :, 2]
    return nominal, measurement


def issue(nominal, measurement, arrival):
    """At each frame, consume arrivals in source order, then freeze a forecast.

    This function has no access to innovations or latent plant states. The only
    sensor values it can use are selected by equality to the current arrival frame.
    """
    device = measurement.device
    base = torch.zeros_like(measurement[0])
    latest = torch.full_like(arrival[0], -FRAMES)
    residual = base.clone()
    cross, power = base.clone(), base.clone()
    local, adaptive, change, weight = [torch.empty_like(measurement) for _ in range(4)]
    masks = torch.empty_like(arrival)
    ids = torch.arange(CELLS, device=device)
    different = ids[:, None] != ids[None, :]
    bit = 1 << ids
    for t in range(FRAMES):
        for s in range(max(0, t-LAG), t):
            arrived = arrival[s] == t
            reading = measurement[s]
            # Fit trust against the two forecasts frozen at issuance of this source packet.
            d = change[s]
            cross = torch.where(arrived, .97*cross + d*(reading-local[s]), cross)
            power = torch.where(arrived, .97*power + d*d, power)
            fresh = arrived & (s > latest)
            # Update a locally smoothed residual only for monotonically newer source times.
            old = residual * (.964 ** (s-latest).clamp(min=0, max=FRAMES))
            filtered = .65*(reading-nominal[s]) + .35*old
            residual = torch.where(fresh, filtered, residual)
            latest = torch.where(fresh, s, latest)
        age = t-latest
        faded = residual * (.964 ** age)
        local[t] = nominal[t] + faded
        usable = (age < PEER_WINDOW)[:, None, :] & different
        masks[t] = (usable*bit).sum(-1)
        freshness = usable * (.90 ** age)[:, None, :]
        total = freshness.sum(-1)
        peer = (freshness * faded[:, None, :]).sum(-1) / total.clamp(min=1e-15)
        change[t] = torch.where(total > 0, peer-faded, 0.)
        weight[t] = torch.where(total > 0, (cross/(power+.0008)).clamp(0., 1.), 0.)
        adaptive[t] = local[t] + weight[t]*change[t]
    return local, adaptive, weight, masks


def score(observed, local, adaptive, valid):
    # Accumulate from the same receipt mask and the same target for both forecasts.
    n = valid.sum((0, 2))
    errors = [torch.where(valid, (observed-pred)**2, 0.).sum((0, 2)) for pred in (local, adaptive)]
    def item(count, lsum, asum):
        return {"matched": int(count), "localRmse": math.sqrt(float(lsum)/int(count)),
                "adaptiveRmse": math.sqrt(float(asum)/int(count))}
    per = [dict(seed=s, **item(n[i], errors[0][i], errors[1][i])) for i,s in enumerate(SEEDS)]
    return per, item(n.sum(), errors[0].sum(), errors[1].sum())


def trace(data, active, nominal, arrival, measured, local, adaptive, weight, masks):
    # Copy only the predetermined first seed into the public playback record.
    act = active.cpu().numpy()
    nom = nominal.cpu().numpy()
    arr, obs, lp, ap, w, bits = [x[:, 0].cpu().numpy() for x in (arrival, measured, local, adaptive, weight, masks)]
    cells = []
    for c, cell in enumerate(data["cells"]):
        rows = []
        for t in range(FRAMES):
            if not act[t, c]:
                continue
            a, mask = int(arr[t,c]), int(bits[t,c])
            donors = [j+1 for j in range(CELLS) if mask & (1<<j)]
            rows.append({"frame": t, "nominal": round(float(nom[t,c]), 9), "arrival": a if a >= 0 else None,
                         "observed": round(float(obs[t,c]),9) if a >= 0 else None,
                         "local": round(float(lp[t,c]),9), "adaptive": round(float(ap[t,c]),9),
                         "peerWeight": round(float(w[t,c]),9), "donorCount": len(donors), "donorIds": donors})
        cells.append({"id": cell["id"], "rows": rows})
    return cells


def contrast(values):
    m = statistics.mean(values)
    # Student t(31), two-sided 95%, over one paired contrast per seed.
    half = 2.0395134464 * statistics.stdev(values) / math.sqrt(len(values))
    return {"mean": m, "ci95": [m-half, m+half]}


def run(data, device, audit_path):
    import numpy as np
    ranks = torch.arange(FRAMES, device=device)[:,None,None]
    active, force = forcing(data, device)
    u = draws(device)
    delay = 1 + (LAG*u[:,:,:,3]).long()
    arrival = torch.where(active[:,None,:] & (u[:,:,:,4] >= .085), ranks+delay, -1)
    valid = arrival >= 0
    conditions, improvements = [], []
    audit = {}
    if audit_path:
        audit = {"active": active.cpu().numpy(), "force": force.cpu().numpy(), "arrival": arrival.cpu().numpy()}
    for mode in ("shared", "independent"):
        nominal, measured = plant(data, force, u, mode == "shared")
        loc, ada, weight, masks = issue(nominal, measured, arrival)
        per, pooled = score(measured, loc, ada, valid)
        improvements.append([r["localRmse"]-r["adaptiveRmse"] for r in per])
        conditions.append({"id": mode, "scores": pooled, "perSeed": per,
                           "pairedImprovement": contrast(improvements[-1]),
                           "cells": trace(data, active, nominal, arrival, measured, loc, ada, weight, masks)})
        if audit_path:
            for key,x in dict(nominal=nominal, observed=measured, local=loc, adaptive=ada, weight=weight, mask=masks).items():
                audit[mode+"_"+key] = x.cpu().numpy()
    if audit_path:
        np.savez_compressed(audit_path, **audit)
    provenance = {"backend": "PyTorch", "deviceType": device, "python": platform.python_version(),
                  "torch": str(torch.__version__), "numpy": np.__version__, "precision": "float64",
                  "scriptSha256": digest(Path(__file__).read_bytes()), "inputSha256": digest(encode(data)),
                  "inputSchema": data["schema"], "sourceCommit": COMMIT, "sources": SOURCES}
    if device == "cuda":
        provenance.update(deviceName=torch.cuda.get_device_name(), cuda=str(torch.version.cuda),
                          driver=subprocess.check_output(["nvidia-smi", "--query-gpu=driver_version",
                          "--format=csv,noheader"], text=True).splitlines()[0].strip())
    return {
        "schema": "sage-paired-factory/v1", "evidenceClass": "SIMULATED", "fps": FPS, "frameCount": FRAMES,
        "seedCount": len(SEEDS), "exampleSeed": SEEDS[0], "unit": "g RMS",
        "observedSampleCount": 0, "physicalAuthority": "NONE",
        "cells": data["cells"], "conditions": conditions, "provenance": provenance,
        "pairedEffect": {**contrast([a-b for a,b in zip(*improvements)]),
                         "definition": "Per-seed (local RMSE minus adaptive RMSE) for shared minus independent drift.",
                         "interval": "Two-sided Student t interval across 32 paired seeds; unit g RMS."},
        "method": [
            "Fresh six-cell teaching experiment. The film supplies cell timing and nominal cutting force inputs. All sensor values and network events are synthetic.",
            "Cell 2 uses 216 published force magnitudes. Side cells traverse the same envelope during their 5.8-second windows. Each cell has its own first-order structural and vibration state.",
            "Seeds 41001 through 41032, in order. The first seed supplies both playback traces. No historical forecast or measurement enters the experiment.",
            "Paired conditions share initial states, forcing, sensor noise, local vibration, delays and drops. In shared mode all six use cell 1’s drift innovations. Independent mode uses one innovation stream per cell.",
            "Each cut-frame packet has 1–12 frames of delay and 8.5% drop probability. Score every delivered packet after draining the transport tail. Playback stops at frame 575.",
            "At issuance, local estimation uses the nominal response and a filtered, age-decayed residual from its own delivered readings. Adaptive adds a weighted other-cell residual difference. Peers expire after 24 frames of source age.",
            "The peer coefficient starts at zero and fits past local forecast errors against frozen peer contrasts on delivery. Dropped packets never update the filter or enter either score. Every donor ID names a different cell.",
        ],
        "protocol": {"maxLagFrames": LAG, "peerWindowFramesExclusive": PEER_WINDOW,
                     "driftDecay": .964, "donorFreshnessDecay": .90, "localReadingGain": .65,
                     "trustDiscountPerReceipt": .97, "trustRidge": .0008, "dropProbability": .085,
                     "receiveBeforeIssue": True, "ties": "oldest source frame first"},
        "replay": "python scripts/run-paired-factory.py --device cuda --output paired.json",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare", type=Path)
    parser.add_argument("--inputs", type=Path)
    parser.add_argument("--device", choices=["cpu", "cuda"], default="cuda")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--audit", type=Path)
    args = parser.parse_args()
    inputs = json.loads(args.inputs.read_bytes()) if args.inputs else prepare()
    if digest(encode(inputs)) != INPUT_SHA256:
        raise ValueError("This release requires the pinned public input projection.")
    if args.prepare:
        args.prepare.write_bytes(encode(inputs))
    else:
        if not args.output:
            parser.error("Provide --output or --prepare.")
        import torch
        torch.set_default_dtype(torch.float64)
        torch.set_num_threads(1)
        with torch.inference_mode():
            result = run(inputs, args.device, args.audit)
        args.output.write_bytes(encode(result))
        print("Completed", len(SEEDS), "paired seeds on", result["provenance"].get("deviceName", args.device))
