#!/usr/bin/env python3
"""Local CPU equal-material, quasistatic load-transfer experiment (public data only)."""

import argparse
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import time
import numpy as np
import scipy
from scipy import sparse, ndimage
from scipy.sparse.linalg import splu


ROOT = Path(__file__).resolve().parents[1]
CORNERS = np.array(
    [
        (0, 0, 0),
        (1, 0, 0),
        (1, 1, 0),
        (0, 1, 0),
        (0, 0, 1),
        (1, 0, 1),
        (1, 1, 1),
        (0, 1, 1),
    ]
)


def read(path):
    raw = path.read_bytes()
    return json.loads(raw), hashlib.sha256(raw).hexdigest()


def stiffness(h, young, nu):
    lam, mu = young * nu / ((1 + nu) * (1 - 2 * nu)), young / (2 * (1 + nu))
    d = np.zeros((6, 6))
    d[:3, :3] = lam
    d[range(3), range(3)] += 2 * mu
    d[range(3, 6), range(3, 6)] = mu
    ke = np.zeros((24, 24))
    for x in (-1 / math.sqrt(3), 1 / math.sqrt(3)):
        for y in (-1 / math.sqrt(3), 1 / math.sqrt(3)):
            for z in (-1 / math.sqrt(3), 1 / math.sqrt(3)):
                b = np.zeros((6, 24))
                for n, (sx, sy, sz) in enumerate(2 * CORNERS - 1):
                    dx = sx * (1 + sy * y) * (1 + sz * z) / (4 * h)
                    dy = sy * (1 + sx * x) * (1 + sz * z) / (4 * h)
                    dz = sz * (1 + sx * x) * (1 + sy * y) / (4 * h)
                    b[0, 3 * n] = dx
                    b[1, 3 * n + 1] = dy
                    b[2, 3 * n + 2] = dz
                    b[3, 3 * n] = dy
                    b[3, 3 * n + 1] = dx
                    b[4, 3 * n + 1] = dz
                    b[4, 3 * n + 2] = dy
                    b[5, 3 * n] = dz
                    b[5, 3 * n + 2] = dx
                ke += b.T @ d @ b * (h / 2) ** 3
    eigen = np.linalg.eigvalsh(ke)
    if sum(eigen > eigen.max() * 1e-10) != 18:
        raise RuntimeError("Hex8 rank/rigid-mode check failed")
    return ke


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--iterations", type=int, default=12)
    parser.add_argument(
        "--output",
        type=Path,
        default=ROOT / "public/data/sage-public-arm-load-transfer-v1.json",
    )
    args = parser.parse_args()
    if args.iterations < 4:
        raise ValueError("at least four updates required")
    started = time.perf_counter()
    archived, topology_hash = read(
        ROOT / "public/data/sage-public-whole-arm-topology-v1.json"
    )
    geometry, geometry_hash = read(
        ROOT / "public/data/sage-public-arm-geometry-study-v1.json"
    )
    loads, loads_hash = read(ROOT / "public/data/sage-public-arm-cutting-loads-v1.json")
    if any(d.get("evidence_class") != "SIMULATED" for d in (archived, geometry, loads)):
        raise ValueError("only public SIMULATED sources accepted")
    grid = archived["grid"]
    origin = np.array(grid["origin_mm"])
    step = grid["step_mm"]
    shape = tuple(grid["shape"])
    cells = np.array(archived["element_cells"], dtype=int)
    ne = len(cells)
    protected_set = set(map(tuple, archived["protected_voxels"]))
    protected = np.array([tuple(c) in protected_set for c in cells])
    lookup = {}
    nodes = []
    connection = []
    for cell in cells:
        ids = []
        for corner in CORNERS:
            key = tuple(cell + corner)
            if key not in lookup:
                lookup[key] = len(nodes)
                nodes.append(origin + step * np.array(key))
            ids.append(lookup[key])
        connection.append(ids)
    xyz = np.array(nodes)
    nn = len(nodes)
    nd = 3 * nn
    edof = (3 * np.array(connection)[:, :, None] + np.arange(3)).reshape(ne, 24)
    rows = np.repeat(edof, 24, axis=1).ravel()
    cols = np.tile(edof, (1, 24)).ravel()
    solver = archived["solver"]
    ke = stiffness(step / 1000, solver["youngs_modulus_pa"], solver["poisson_ratio"])
    p = {k: np.array(v) for k, v in geometry["hardpoints_mm"].items()}
    shaft = geometry["candidates"][0]["geometry"]["shoulder"]["shaft_mm"]
    fixed_nodes = np.where(
        np.linalg.norm(xyz[:, :2] - p["shoulder"][:2], axis=1) <= max(step, shaft / 2)
    )[0]
    fixed = (3 * fixed_nodes[:, None] + np.arange(3)).ravel()
    free = np.setdiff1d(np.arange(nd), fixed)
    flange_cell = np.floor((p["flange"] - origin) / step).astype(int)
    frac = (p["flange"] - origin) / step - flange_cell
    flange_nodes = np.array([lookup[tuple(flange_cell + c)] for c in CORNERS])
    weights = np.prod(np.where(CORNERS, frac, 1 - frac), axis=1)
    basis = np.zeros((nd, 3))
    for n, w in zip(flange_nodes, weights):
        basis[3 * n : 3 * n + 3] = np.eye(3) * w
    if np.any(basis[fixed]):
        raise RuntimeError("load patch overlaps clamp")
    max_residual = 0.0
    max_balance = 0.0
    max_reciprocity = 0.0

    def solve(rho):
        nonlocal max_residual, max_balance, max_reciprocity
        factor = 1e-5 + (1 - 1e-5) * rho**3
        matrix = sparse.coo_matrix(
            ((factor[:, None, None] * ke).ravel(), (rows, cols)), shape=(nd, nd)
        ).tocsc()
        reduced = matrix[free, :][:, free]
        lu = splu(
            reduced,
            permc_spec="MMD_AT_PLUS_A",
            diag_pivot_thresh=0.0,
            options={"SymmetricMode": True},
        )
        u = np.zeros_like(basis)
        u[free] = lu.solve(basis[free])
        residual = np.linalg.norm(
            reduced @ u[free] - basis[free], axis=0
        ) / np.linalg.norm(basis[free], axis=0)
        max_residual = max(max_residual, float(residual.max()))
        s = basis.T @ u
        reciprocity = float(np.linalg.norm(s - s.T) / np.linalg.norm(s))
        max_reciprocity = max(max_reciprocity, reciprocity)
        ue = u[edof]
        energy_basis = np.einsum("eia,ij,ejb->eab", ue, ke, ue, optimize=True)
        assembled_energy = np.einsum("e,eab->ab", factor, energy_basis)
        energy_error = float(np.linalg.norm(assembled_energy - s) / np.linalg.norm(s))
        reaction = (matrix @ u - basis).reshape(nn, 3, 3)
        force_error = np.linalg.norm(reaction.sum(0) + np.eye(3))
        moments = np.stack(
            [
                np.cross(xyz / 1000, reaction[:, :, j]).sum(0)
                + np.cross(p["flange"] / 1000, np.eye(3)[:, j])
                for j in range(3)
            ]
        )
        balance = max(float(force_error), float(np.linalg.norm(moments)))
        max_balance = max(max_balance, balance)
        if (
            residual.max() > 1e-7
            or energy_error > 1e-7
            or balance > 1e-7
            or reciprocity > 1e-7
            or np.linalg.eigvalsh(s).min() <= 0
        ):
            raise RuntimeError("CPU equilibrium/energy/reciprocity check failed")
        return (
            u,
            s,
            energy_basis,
            factor,
            {
                "max_relative_residual": float(residual.max()),
                "relative_energy_error": energy_error,
                "equilibrium_error_n_nm_per_unit_load": balance,
            },
        )

    # Independent cross-backend check of the archived final density, not reoptimization.
    archived_final = next(s for s in archived["stages"] if s["name"] == "final")
    _, sc, _, _, validation = solve(np.array(archived_final["element_densities"]))
    six = np.array([c["force_n"] for c in archived["force_cases"]])
    cpu_c = np.einsum("ni,ij,nj->n", six, sc, six) * 1000
    cuda_c = np.array(archived_final["metrics"]["compliance_n_mm_by_case"])
    discrepancy = np.abs(cpu_c - cuda_c) / cuda_c
    if discrepancy.max() > 1e-4:
        raise RuntimeError("archived CUDA compliance cross-check failed")
    print(
        f"CUDA cross-check max relative difference={discrepancy.max():.3e}", flush=True
    )
    operations = [
        {"id": o["parameters"]["id"], "forces_n": o["samples_n"]}
        for o in loads["operations"]
    ]
    if any(np.array(o["forces_n"]).shape != (72, 3) for o in operations):
        raise ValueError("expected 72 three-axis samples per operation")
    kernel = np.array(
        [
            [
                [max(0.0, 1.5 - math.sqrt(x * x + y * y + z * z)) for z in (-1, 0, 1)]
                for y in (-1, 0, 1)
            ]
            for x in (-1, 0, 1)
        ]
    )

    def filtered(x):
        field = np.zeros(shape)
        field[tuple(cells.T)] = x
        return ndimage.convolve(field, kernel, mode="constant", cval=0)[tuple(cells.T)]

    filter_sum = filtered(np.ones(ne))
    spec = importlib.util.spec_from_file_location(
        "topology_extract", ROOT / "scripts/whole-arm-topology-gpu.py"
    )
    extractor = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(extractor)
    designs = []
    for design_id in ("slot-only", "all-operations"):
        selected = [
            o
            for o in operations
            if design_id == "all-operations" or o["id"] == "slot-clearing"
        ]
        training = np.concatenate([np.array(o["forces_n"]) for o in selected])
        covariance = training.T @ training / len(training)
        rho = np.ones(ne)
        history = []
        for iteration in range(args.iterations + 1):
            u, s, energy_basis, factor, checks = solve(rho)
            objective = float(np.sum(s * covariance.T)) * 1000
            history.append(
                {
                    "iteration": iteration,
                    "volume_fraction": float(rho.mean()),
                    "mean_training_compliance_n_mm": objective,
                    **checks,
                }
            )
            print(
                f"{design_id} iteration={iteration} volume={rho.mean():.6f} objective={objective:.6f} elapsed={time.perf_counter() - started:.1f}s",
                flush=True,
            )
            if iteration == args.iterations:
                break
            sensitivity = (
                -3
                * (1 - 1e-5)
                * rho**2
                * np.einsum("eab,ba->e", energy_basis, covariance)
            )
            sensitivity = filtered(rho * sensitivity) / (
                filter_sum * np.maximum(rho, 0.05)
            )
            lo, hi = 0.0, max(float((-sensitivity).max()) * 1e5, 1.0)
            for _ in range(65):
                mid = (lo + hi) / 2
                trial = np.clip(
                    rho * np.sqrt(np.maximum(-sensitivity / mid, 0)), 0.03, 1
                )
                trial = np.maximum(rho - 0.18, np.minimum(rho + 0.18, trial))
                trial[protected] = 1
                if trial.mean() > 0.5:
                    lo = mid
                else:
                    hi = mid
            rho = trial
        if abs(rho.mean() - 0.5) > 1e-10 or not np.all(rho[protected] == 1):
            raise RuntimeError("equal-material/protected constraint failed")
        results = []
        for operation in operations:
            forces = np.array(operation["forces_n"])
            compliance = np.einsum("ni,ij,nj->n", forces, s, forces) * 1000
            displacement = forces @ s.T * 1000
            nodal = np.einsum("nij,tj->nit", u.reshape(nn, 3, 3), forces) * 1000
            maximum = np.linalg.norm(nodal, axis=1).max(axis=0)
            element_energy = (
                0.5
                * factor[:, None]
                * np.einsum("eij,ti,tj->et", energy_basis, forces, forces)
            )
            if not np.allclose(
                element_energy.sum(0) * 2000, compliance, rtol=1e-7, atol=1e-10
            ):
                raise RuntimeError("sample energy balance failed")
            peak = int(np.argmax(compliance))
            results.append(
                {
                    "operation": operation["id"],
                    "compliance_n_mm": compliance.tolist(),
                    "flange_displacement_mm": displacement.tolist(),
                    "max_nodal_displacement_mm": maximum.tolist(),
                    "strain_energy_j": (compliance / 2000).tolist(),
                    "peak_compliance_sample": peak,
                    "peak_compliance_element_strain_energy_j": element_energy[
                        :, peak
                    ].tolist(),
                }
            )
        voxels = [c.tolist() for c, r in zip(cells, rho) if r >= 0.5]
        _, _, components = extractor.surface(voxels, origin.tolist(), step)
        extracted = extractor.extract_isosurfaces(
            {
                "schema": archived["schema"],
                "grid": grid,
                "element_cells": cells.tolist(),
                "caveats": [],
                "stages": [{"element_densities": rho.tolist(), "metrics": {}}],
            }
        )["stages"][0]
        designs.append(
            {
                "id": design_id,
                "volume_fraction": float(rho.mean()),
                "vertices_mm": extracted["vertices_mm"],
                "faces": extracted["faces"],
                "element_densities": rho.tolist(),
                "results": results,
                "optimization_history": history,
                "surface_extractor": extracted["surface_extractor"],
                "threshold_voxel_component_sizes": components,
                "material_volume_mm3": float(rho.sum() * step**3),
                "training_covariance_n2": covariance.tolist(),
                "flange_compliance_mm_per_n": (s * 1000).tolist(),
            }
        )
    result = {
        "schema": "sage-public-arm-load-transfer/v1",
        "evidence_class": "SIMULATED",
        "physical_authority": "non-actuating",
        "hardpoints_mm": geometry["hardpoints_mm"],
        "operations": operations,
        "designs": designs,
        "grid": grid,
        "element_cells": cells.tolist(),
        "protected_voxels": archived["protected_voxels"],
        "source_sha256": {
            "topology": topology_hash,
            "geometry": geometry_hash,
            "loads": loads_hash,
            "comparator_script": hashlib.sha256(
                Path(__file__).read_bytes()
            ).hexdigest(),
            "surface_extractor_script": hashlib.sha256(
                (ROOT / "scripts/whole-arm-topology-gpu.py").read_bytes()
            ).hexdigest(),
        },
        "solver_validation": {
            "cuda_receipt_crosscheck": {
                "case_ids": [c["id"] for c in archived["force_cases"]],
                "cpu_compliance_n_mm": cpu_c.tolist(),
                "cuda_compliance_n_mm": cuda_c.tolist(),
                "relative_errors": discrepancy.tolist(),
                "max_relative_error": float(discrepancy.max()),
                "threshold": 1e-4,
            },
            "max_relative_residual": max_residual,
            "max_equilibrium_error_n_nm_per_unit_load": max_balance,
            "max_relative_reciprocity_error": max_reciprocity,
            "equal_material_volume_fraction_error": abs(
                designs[0]["volume_fraction"] - designs[1]["volume_fraction"]
            ),
            "passed": True,
        },
        "solver": {
            "backend": "SciPy CPU sparse SuperLU",
            "scipy_version": scipy.__version__,
            "dtype": "float64",
            "iterations_per_design": args.iterations,
            "element_count": ne,
            "node_count": nn,
            "unit_force_basis_count": 3,
            "initial_density": 1.0,
            "volume_target": 0.5,
            "youngs_modulus_pa": solver["youngs_modulus_pa"],
            "poisson_ratio": solver["poisson_ratio"],
            "simp_penalty": 3,
            "minimum_density": 0.03,
            "void_stiffness_ratio": 1e-5,
            "elapsed_seconds": time.perf_counter() - started,
            "objective": "Mean quasistatic compliance over all 72 raw-force samples per selected operation; equal sample weights, no force normalization.",
            "method": "Identical 20mm Hex8 grid, protected regions, shoulder clamp, trilinear flange point loads, filter and OC update for both candidates; three unit force solves and exact linear superposition.",
        },
        "caveats": [
            "Synthetic tooth-force histories, not measured forces or customer operations.",
            "Small-displacement quasistatic density FEM; no chatter, inertia, joint bearing/contact compliance, yield, fatigue or hardware certification.",
            "Equal material means integral of density on identical grid, not threshold-surface volume or measured mass. Density-to-mass conversion unspecified.",
            "Finite-budget nonconvex optimization, not proof of optimality. First updates reduce full-solid starting volume to the shared target.",
            "Displayed marching-cubes surface interpolates density at 0.5; this solid surface was not separately re-solved. Stored element energy belongs to solved density field.",
            "No improvement sign is assumed. All operation samples, including zero-force samples, are retained. Signed reversal preserves compliance in linear elasticity.",
        ],
    }
    args.output.write_text(
        json.dumps(result, separators=(",", ":"), allow_nan=False) + "\n"
    )
    print(
        json.dumps(
            {
                "output": str(args.output),
                "validation": result["solver_validation"],
                "elapsed_seconds": result["solver"]["elapsed_seconds"],
            }
        ),
        flush=True,
    )


if __name__ == "__main__":
    main()
