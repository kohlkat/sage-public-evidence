#!/usr/bin/env python3
"""Public SAGE whole-arm morphology replay, Blender 4.2+ / Cycles NVIDIA GPU.

No network, packages, external assets or private CAD. All design dimensions come
from the supplied public JSON. Fasteners, pedestal, bearing detail and cutaways
are generic illustrative construction, not recovered manufacturing CAD.

Validate without Blender:
  python3 scripts/render-whole-arm-study.py --validate-only
Build and smoke (run from repository root):
  blender -b --python scripts/render-whole-arm-study.py -- --output /tmp/sage \
    --save-blend --render --frames 1,120,145,228,241,324,337,420,480 \
    --width 1280 --height 720 --samples 32
Production / independently distributable ranges:
  blender -b --python scripts/render-whole-arm-study.py -- --output /tmp/sage \
    --render --start 1 --end 480 --samples 96

PNG sequence is lossless; encoding is deliberately outside this script. Frame
numbers are absolute, starting at 1. No render request ever falls back to CPU.
Use --backend CUDA if OptiX is unavailable. --backend AUTO prefers OptiX.
Build-only does not need a GPU, and never renders. A saved blend has baked
shape-key/visibility animation, camera cut markers, and no Python handlers.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_SOURCE = ROOT / "public/data/sage-public-arm-geometry-study-v1.json"
FPS = 24
FRAME_END = 480
JOINTS = ("shoulder", "elbow", "wrist")
LINKS = (("upper_arm", "shoulder", "elbow"), ("forearm", "elbow", "wrist"))
SHOTS = (
    ("01 / WHOLE ARM", 1, 144, "overview"),
    ("02 / SHOULDER + UPPER ARM", 145, 240, "shoulder"),
    ("03 / ELBOW + LINK SECTIONS", 241, 336, "elbow"),
    ("04 / WRIST + FLANGE", 337, 432, "wrist"),
    ("05 / SELECTED GEOMETRY", 433, 480, "overview"),
)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--topology", type=Path, help="Optional actual solver surface JSON; replaces preset geometry")
    parser.add_argument("--output", type=Path, default=ROOT / "artifacts/whole-arm-study")
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--save-blend", action="store_true")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--frames", help="Comma-separated absolute frame numbers; overrides range")
    parser.add_argument("--start", type=int, default=1)
    parser.add_argument("--end", type=int, default=FRAME_END)
    parser.add_argument("--width", type=int, default=1920)
    parser.add_argument("--height", type=int, default=1080)
    parser.add_argument("--samples", type=int, default=96)
    parser.add_argument("--backend", choices=("AUTO", "OPTIX", "CUDA"), default="AUTO")
    parser.add_argument("--no-labels", action="store_true")
    args = parser.parse_args(argv)
    if not (1 <= args.start <= args.end <= FRAME_END):
        parser.error("frame range must be within 1..480")
    if min(args.width, args.height, args.samples) <= 0:
        parser.error("resolution and samples must be positive")
    try:
        args.frame_list = sorted(set(int(f) for f in args.frames.split(","))) if args.frames else list(range(args.start, args.end + 1))
    except ValueError:
        parser.error("--frames requires comma-separated integers")
    if not args.frame_list or any(f < 1 or f > FRAME_END for f in args.frame_list):
        parser.error("--frames values must be within 1..480")
    return args


def xyz(point):
    """Public XY is arm plane; public Z is depth. Millimetres -> metres."""
    return (point[0] / 1000, -point[2] / 1000, point[1] / 1000)


def load_study(path):
    raw = path.read_bytes()
    data = json.loads(raw)
    if data.get("schema") != "sage-public-arm-geometry-study/v1":
        raise ValueError("Expected sage-public-arm-geometry-study/v1")
    if data.get("evidence_class") != "SIMULATED" or data.get("physical_authority") != "non-actuating":
        raise ValueError("Only simulated, non-actuating public study input is permitted")
    best = data["best_index"]
    if not isinstance(best, int) or not 0 < best < len(data["candidates"]):
        raise ValueError("Invalid selected candidate")
    for name in ("base", *JOINTS, "flange"):
        point = data["hardpoints_mm"][name]
        if len(point) != 3 or not all(math.isfinite(v) for v in point):
            raise ValueError(f"Invalid hardpoint: {name}")
    for candidate in data["candidates"]:
        for name, dims in candidate["geometry"].items():
            if not all(isinstance(v, (int, float)) and math.isfinite(v) and v > 0 for v in dims.values()):
                raise ValueError(f"Invalid dimensions: {name}")
            if name in JOINTS:
                if dims["bearing_span_mm"] >= dims["housing_length_mm"]:
                    raise ValueError(f"Bearing span exceeds housing: {name}")
                if dims["shaft_mm"] >= dims["diameter_mm"] - 2 * dims["wall_mm"]:
                    raise ValueError(f"Shaft exceeds housing: {name}")
            elif not isinstance(dims["bulkheads"], int):
                raise ValueError("Bulkheads must be integer")
    return data, hashlib.sha256(raw).hexdigest()


def load_topology(path, study):
    """Read only numeric public surfaces, never executable/imported asset paths."""
    raw = path.read_bytes()
    topology = json.loads(raw)
    if topology.get("schema") != "sage-public-whole-arm-topology/v1":
        raise ValueError("Expected sage-public-whole-arm-topology/v1")
    if topology.get("hardpoints_mm") != study["hardpoints_mm"]:
        raise ValueError("Topology hardpoints differ from the fixed public study")
    stages = topology["stages"]
    if [s["name"] for s in stages] != ["baseline", "mid", "final"]:
        raise ValueError("Topology requires ordered baseline, mid, final stages")
    for stage in stages:
        vertices, faces = stage["vertices_mm"], stage["faces"]
        if not vertices or not faces:
            raise ValueError("Empty solver surface: " + stage["name"])
        for vertex in vertices:
            if len(vertex) != 3 or not all(isinstance(v, (int, float)) and math.isfinite(v) for v in vertex):
                raise ValueError("Invalid solver vertex")
        for face in faces:
            if len(face) not in (3, 4) or any(not isinstance(i, int) or not 0 <= i < len(vertices) for i in face):
                raise ValueError("Invalid solver face")
        for key in ("volume_fraction", "max_compliance_n_mm", "max_relative_residual"):
            value = stage.get("metrics", {}).get(key)
            if value is not None and (not isinstance(value, (int, float)) or not math.isfinite(value)):
                raise ValueError("Invalid topology metric: " + key)
    return topology, hashlib.sha256(raw).hexdigest()


def topology_stage(frame):
    """Discrete solver snapshots; no fabricated intermediate topology."""
    if frame >= 433:
        return 2
    shot = next(s for s in SHOTS if s[1] <= frame <= s[2])
    progress = (frame - shot[1]) / (shot[2] - shot[1])
    return 0 if progress < 0.22 else (1 if progress < 0.55 else 2)


def topology_status(stage):
    fraction = stage.get("metrics", {}).get("volume_fraction")
    suffix = f" / {fraction:.0%} MATERIAL" if fraction is not None else ""
    return stage["name"].upper() + " SOLVER STATE" + suffix


def phase(frame, selected, largest):
    """Comparison resets explicitly at each cut; final overview holds selection."""
    if frame >= 433:
        return float(selected)
    shot = next(s for s in SHOTS if s[1] <= frame <= s[2])
    progress = (frame - shot[1]) / (shot[2] - shot[1])
    if progress < 0.62:
        t = max(0.0, min(1.0, (progress - 0.12) / 0.50))
        return largest * (t * t * (3 - 2 * t))
    if progress < 0.72:
        return float(largest)
    t = max(0.0, min(1.0, (progress - 0.72) / 0.14))
    return largest + (selected - largest) * (t * t * (3 - 2 * t))


def annulus(outer, inner, length, offset=0, segments=64, cut=True):
    """Y-axis ring. Front-right quarter is omitted for a persistent cutaway."""
    begin, sweep = (math.radians(25), math.radians(270)) if cut else (0, math.tau)
    vertices = []
    for y, radius in ((offset - length / 2, outer), (offset + length / 2, outer),
                      (offset - length / 2, inner), (offset + length / 2, inner)):
        for i in range(segments + 1):
            a = begin + sweep * i / segments
            vertices.append((radius * math.cos(a), y, radius * math.sin(a)))
    n = segments + 1
    faces = []
    for i in range(segments):
        faces.extend(((i, i + 1, n + i + 1, n + i),
                      (2 * n + i, 3 * n + i, 3 * n + i + 1, 2 * n + i + 1),
                      (i, 2 * n + i, 2 * n + i + 1, i + 1),
                      (n + i, n + i + 1, 3 * n + i + 1, 3 * n + i)))
    if cut:
        faces.extend(((0, n, 3 * n, 2 * n), (segments, 2 * n + segments, 3 * n + segments, n + segments)))
    # Parameterization advances around XZ, then along +Y: reverse winding so
    # outer surfaces face outward and the hollow bore faces inward.
    return vertices, [tuple(reversed(face)) for face in faces]


def box_mesh(center, size):
    x, y, z = center
    a, b, c = (d / 2 for d in size)
    vertices = [(x + dx * a, y + dy * b, z + dz * c)
                for dx, dy, dz in ((-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
                                   (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1))]
    return vertices, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]


def combine(parts):
    vertices, faces = [], []
    for vs, fs in parts:
        offset = len(vertices)
        vertices.extend(vs)
        faces.extend(tuple(i + offset for i in f) for f in fs)
    return vertices, faces


def link_parts(dims, length, rib_index=None):
    """Local X along link, Y depth, Z transverse. Open front reveals structure."""
    width, depth, wall = (dims[k] / 1000 for k in ("width_mm", "depth_mm", "wall_mm"))
    if rib_index is not None:
        count = dims["bulkheads"]
        # Extra ribs grow from zero thickness; count is discrete at source states.
        active = rib_index < count
        pos = length * ((min(rib_index, count - 1) + 1) / (count + 1) - 0.5)
        t = wall if active else 0.000001
        return combine((box_mesh((pos, 0, (width - wall) / 2), (t, depth, wall)),
                        box_mesh((pos, 0, -(width - wall) / 2), (t, depth, wall)),
                        box_mesh((pos, (depth - wall) / 2, 0), (t, wall, width - 2 * wall)),
                        box_mesh((pos, -(depth - wall) / 2, 0), (t, wall, width - 2 * wall))))
    return combine((box_mesh((0, 0, (width - wall) / 2), (length, depth, wall)),
                    box_mesh((0, 0, -(width - wall) / 2), (length, depth, wall)),
                    box_mesh((0, (depth - wall) / 2, 0), (length, wall, width - 2 * wall))))


def joined_link(candidate, name, start_joint, end_joint, length, rib_index=None):
    """Trim link to joint seats while retaining the fixed joint-center frame.

    Seats are generic overlap joins, not claimed source CAD. Their derived
    dimensions follow the source housing radii; shell rails never cross shafts.
    """
    g = candidate["geometry"]
    start_trim = g[start_joint]["diameter_mm"] / 2000 * 0.82
    end_trim = g[end_joint]["diameter_mm"] / 2000 * 0.82
    usable = length - start_trim - end_trim
    if usable <= 0:
        raise ValueError("Joint envelopes leave no link span")
    vertices, faces = link_parts(g[name], usable, rib_index)
    shift = (start_trim - end_trim) / 2
    return [(x + shift, y, z) for x, y, z in vertices], faces


def validate_geometry(data):
    """Verify topology, real dimension changes, timeline and fixed source frames."""
    best = data["best_index"]
    for name in JOINTS:
        meshes = [annulus(c["geometry"][name]["diameter_mm"] / 2000,
                          c["geometry"][name]["diameter_mm"] / 2000 - c["geometry"][name]["wall_mm"] / 1000,
                          c["geometry"][name]["housing_length_mm"] / 1000) for c in data["candidates"]]
        assert all(len(v) == len(meshes[0][0]) and f == meshes[0][1] for v, f in meshes)
    for name, a, b in LINKS:
        length = math.dist(xyz(data["hardpoints_mm"][a]), xyz(data["hardpoints_mm"][b]))
        meshes = [joined_link(c, name, a, b, length) for c in data["candidates"]]
        assert all(f == meshes[0][1] for _, f in meshes)
    last = len(data["candidates"]) - 1
    assert phase(1, best, last) == 0 and phase(144, best, last) == best
    assert phase(145, best, last) == 0 and phase(480, best, last) == best
    assert phase(96, best, last) == last
    return {"status": "PASS", "frames": FRAME_END, "fps": FPS, "duration_seconds": FRAME_END / FPS,
            "selected_candidate": best + 1, "source_candidates": len(data["candidates"]),
            "rendered_candidates": list(range(1, len(data["candidates"]) + 1)),
            "rejected_candidates": [i + 1 for i, c in enumerate(data["candidates"]) if not c["fits_mass_cap"]],
            "fixed_hardpoints_m": {k: xyz(v) for k, v in data["hardpoints_mm"].items()},
            "claims": "Analytic synthetic study; interpolated geometry replay; not a physics rollout or CAD certification"}


def material(bpy, name, color, metallic=0, roughness=0.35):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return mat


def mesh_object(bpy, name, mesh, mat, location=(0, 0, 0), bevel=0.0008):
    vertices, faces = mesh
    datablock = bpy.data.meshes.new(name)
    datablock.from_pydata(vertices, [], faces)
    datablock.update()
    obj = bpy.data.objects.new(name, datablock)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new("Machined edge highlights", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod.limit_method = "ANGLE"
        mod = obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
        mod.keep_sharp = True
    return obj


def animate_shape(bpy, name, meshes, mat, selected, location=(0, 0, 0), rotation=None, bevel=0.0008):
    obj = mesh_object(bpy, name, meshes[0], mat, location, bevel)
    if rotation is not None:
        obj.rotation_euler = rotation
    obj.shape_key_add(name="Baseline")
    keys = []
    for i, (vertices, faces) in enumerate(meshes[1:], 1):
        if faces != meshes[0][1] or len(vertices) != len(meshes[0][0]):
            raise ValueError(f"Morph topology changed: {name}")
        key = obj.shape_key_add(name=f"Candidate {i + 1:02d}")
        for v, co in zip(key.data, vertices):
            v.co = co
        keys.append(key)
    for frame in range(1, FRAME_END + 1):
        state = phase(frame, selected, len(meshes) - 1)
        for i, key in enumerate(keys, 1):
            key.value = max(0, 1 - abs(state - i))
            key.keyframe_insert(data_path="value", frame=frame)
    return obj


def curve(bpy, name, points, mat, radius=0.0006):
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = radius
    data.bevel_resolution = 2
    spline = data.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for p, co in zip(spline.points, points):
        p.co = (*co, 1)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def solver_section(bpy, source, edge_material):
    """Exact view-only half-space cut; never modifies the original surface.

    Public lateral Z=0 maps to Blender Y=0. Cameras are in negative Y, so
    remove that near half. Leave the intersection open: filling arbitrary
    nested loops could falsely seal actual voids. Edge curves trace only the
    true plane/mesh intersection and introduce no simulated structure.
    """
    import bmesh

    mesh = source.data.copy()
    section = bpy.data.objects.new(source.name + " / OPEN MIDPLANE SECTION", mesh)
    bpy.context.collection.objects.link(section)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.bisect_plane(bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
                          dist=1e-7, plane_co=(0, 0, 0), plane_no=(0, 1, 0),
                          clear_inner=True, clear_outer=False)
    bm.normal_update()
    cut_edges = [(tuple(edge.verts[0].co), tuple(edge.verts[1].co)) for edge in bm.edges
                 if edge.is_boundary and all(abs(v.co.y) < 1e-6 for v in edge.verts)]
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    # A wrong bisect side must fail before GPU time is spent.
    if any(vertex.co.y < -1e-6 for vertex in mesh.vertices):
        raise RuntimeError("Section clipping retained camera-side geometry")
    data = bpy.data.curves.new(source.name + " / EXACT CUT EDGES", "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = 0.00065
    data.bevel_resolution = 2
    for a, b in cut_edges:
        spline = data.splines.new("POLY")
        spline.points.add(1)
        spline.points[0].co, spline.points[1].co = (*a, 1), (*b, 1)
    edge_object = bpy.data.objects.new(data.name, data)
    bpy.context.collection.objects.link(edge_object)
    data.materials.append(edge_material)
    section["view_only_section"] = "Public Z=0 mm; camera-side material hidden; open intersection"
    section["original_vertex_count"] = len(source.data.vertices)
    return section, edge_object


def animate_solver_visibility(obj, index, section):
    for frame in range(1, FRAME_END + 1):
        section_shot = 145 <= frame <= 432
        hidden = topology_stage(frame) != index or section_shot != section
        obj.hide_render = hidden
        obj.hide_viewport = hidden
        obj.keyframe_insert(data_path="hide_render", frame=frame)
        obj.keyframe_insert(data_path="hide_viewport", frame=frame)


def orient(obj, target, Vector):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def add_text(bpy, camera, body, x, y, size, mat, name):
    data = bpy.data.curves.new(name, "FONT")
    data.body = body
    data.size = size
    data.space_character = 1.1
    data.extrude = 0
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.parent = camera
    obj.location = (x, y, -1)
    obj.data.materials.append(mat)
    obj.visible_shadow = False
    return obj


def visible_during(obj, start, end):
    for frame, hidden in ((1, start != 1), (max(1, start - 1), start != 1), (start, False), (end, False), (end + 1, True)):
        obj.hide_render = hidden
        obj.keyframe_insert(data_path="hide_render", frame=frame)


def setup_gpu(bpy, requested):
    preferences = bpy.context.preferences.addons["cycles"].preferences
    errors = []
    for backend in (("OPTIX", "CUDA") if requested == "AUTO" else (requested,)):
        try:
            preferences.compute_device_type = backend
            preferences.get_devices()
            devices = list(preferences.devices)
            gpu = [d for d in devices if d.type == backend]
            for device in devices:
                device.use = device in gpu
            if gpu:
                bpy.context.scene.cycles.device = "GPU"
                return {"backend": backend, "devices": [{"name": d.name, "type": d.type, "id": d.id} for d in gpu], "cpu_enabled": False}
            errors.append(f"{backend}: no devices")
        except (TypeError, RuntimeError) as exc:
            errors.append(f"{backend}: {exc}")
    raise RuntimeError("NVIDIA Cycles GPU required; CPU fallback forbidden. " + "; ".join(errors))


def build_scene(args, study, topology=None):
    import bpy
    from mathutils import Vector

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "GPU"
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.max_bounces = 8
    scene.render.resolution_x, scene.render.resolution_y = args.width, args.height
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 1, FRAME_END
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.film_transparent = False
    scene.render.use_motion_blur = False
    scene.render.use_file_extension = True
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -0.35
    scene.world = bpy.data.worlds.new("Neutral studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.19, 0.21, 0.24, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.16
    scene.unit_settings.system = "METRIC"

    mats = {
        "shell": material(bpy, "Warm ceramic powder coat", (0.46, 0.45, 0.41), 0.22, 0.39),
        "graphite": material(bpy, "Graphite structural alloy", (0.048, 0.065, 0.075), 0.65, 0.31),
        "steel": material(bpy, "Ground steel", (0.48, 0.53, 0.56), 0.9, 0.22),
        "bronze": material(bpy, "Bearing cage bronze", (0.34, 0.21, 0.075), 0.78, 0.28),
        "witness": material(bpy, "Fixed datum witness", (0.07, 0.25, 0.25), 0.25, 0.5),
        "ghost": material(bpy, "Baseline envelope wires", (0.22, 0.29, 0.31), 0.2, 0.6),
        "floor": material(bpy, "Studio charcoal", (0.012, 0.016, 0.021), 0.0, 0.82),
        "text": material(bpy, "Technical type", (0.77, 0.82, 0.84), 0, 1),
        "solver": material(bpy, "Solved surface / brushed blue steel", (0.10, 0.16, 0.20), 0.72, 0.38),
        "section": material(bpy, "Exact section edge / muted amber", (0.50, 0.22, 0.045), 0.55, 0.42),
    }
    # Emission only for readable flat technical typography, never object lighting.
    shader = mats["text"].node_tree.nodes.get("Principled BSDF")
    shader.inputs["Emission Color"].default_value = (0.77, 0.82, 0.84, 1)
    shader.inputs["Emission Strength"].default_value = 0.8
    points = {k: xyz(v) for k, v in study["hardpoints_mm"].items()}
    candidates, best = study["candidates"], study["best_index"]
    fixed_objects = []

    mesh_object(bpy, "Studio floor", box_mesh((0.4, 0, -0.031), (200, 200, 0.04)), mats["floor"], bevel=0)
    mesh_object(bpy, "Fixed mounting plinth", box_mesh((0, 0, 0.008), (0.27, 0.27, 0.038)), mats["graphite"], bevel=0.009)
    pedestal_height = points["shoulder"][2] - 0.035
    mesh_object(bpy, "Fixed pedestal", box_mesh((0, 0.035, 0.035 + pedestal_height / 2), (0.13, 0.13, pedestal_height)), mats["graphite"], bevel=0.012)

    for name in JOINTS:
        center = points[name]
        geometries = [c["geometry"][name] for c in candidates]
        def ring_mesh(g):
            radius = g["diameter_mm"] / 2000
            return annulus(radius, radius - g["wall_mm"] / 1000, g["housing_length_mm"] / 1000)
        housing = animate_shape(bpy, name + " / cutaway housing", [ring_mesh(g) for g in geometries], mats["shell"], best, center)
        housing["source_component"] = name
        for side in (-1, 1):
            race_meshes, cage_meshes = [], []
            for g in geometries:
                r, inner = g["diameter_mm"] / 2000, g["shaft_mm"] / 2000
                span, wall = g["bearing_span_mm"] / 1000, g["wall_mm"] / 1000
                offset, thick = side * span / 2, wall * 1.7
                race_meshes.append(combine((annulus(r - wall * 1.2, r - wall * 2.2, thick, offset, cut=False),
                                            annulus(inner + wall, inner, thick, offset, cut=False))))
                cage_meshes.append(annulus(r - wall * 2.4, inner + wall * 1.2, thick * 0.7, offset, cut=False))
            animate_shape(bpy, f"{name} / bearing races {side}", race_meshes, mats["steel"], best, center)
            animate_shape(bpy, f"{name} / bearing cage {side}", cage_meshes, mats["bronze"], best, center)
            # Eight generic radial bearing rollers co-located with each changing span.
            for roller in range(8):
                angle = roller * math.tau / 8
                meshes = []
                for g in geometries:
                    outer, inner, wall = g["diameter_mm"] / 2000, g["shaft_mm"] / 2000, g["wall_mm"] / 1000
                    radial = (outer - wall * 2.4 + inner + wall * 1.2) / 2
                    radius = max(0.001, (outer - wall * 2.4 - inner - wall * 1.2) * 0.27)
                    vs, fs = annulus(radius, radius * 0.12, wall * 1.9, side * g["bearing_span_mm"] / 2000, 16, False)
                    meshes.append(([(x + radial * math.cos(angle), y, z + radial * math.sin(angle)) for x, y, z in vs], fs))
                animate_shape(bpy, f"{name} / roller {side} {roller}", meshes, mats["steel"], best, center, bevel=0.0003)
        shaft_meshes = [annulus(g["shaft_mm"] / 2000, g["shaft_mm"] / 4000,
                               g["housing_length_mm"] / 1000 + 0.018, segments=64, cut=False) for g in geometries]
        animate_shape(bpy, name + " / hollow shaft", shaft_meshes, mats["steel"], best, center)
        # Fixed center witnesses sit in front of maximum housing extent; no motion.
        witness_y = -max(g["housing_length_mm"] for g in geometries) / 2000 - 0.022
        p = (center[0], witness_y, center[2])
        for axis in (0, 2):
            a, b = list(p), list(p)
            a[axis] -= 0.013
            b[axis] += 0.013
            fixed_objects.append(curve(bpy, name + " / fixed center datum", [a, b], mats["witness"], 0.0009))
        # Baseline envelope remains at the source diameter and source axial length.
        g = geometries[0]
        for side in (-1, 1):
            r, y = g["diameter_mm"] / 2000 + 0.001, side * g["housing_length_mm"] / 2000
            wire = [(center[0] + r * math.cos(i * math.tau / 96), center[1] + y,
                     center[2] + r * math.sin(i * math.tau / 96)) for i in range(97)]
            fixed_objects.append(curve(bpy, name + " / baseline envelope", wire, mats["ghost"], 0.00045))

    for name, a, b in LINKS:
        start, end = Vector(points[a]), Vector(points[b])
        direction = end - start
        # Joint-center distance and local transform never animate. Seat trim
        # follows housing diameter inside the vertex morph, away from shafts.
        length = direction.length
        angle = math.atan2(direction.z, direction.x)
        rotation = (0, -angle, 0)
        center = (start + end) / 2
        geometries = [c["geometry"][name] for c in candidates]
        animate_shape(bpy, name + " / open monocoque", [joined_link(c, name, a, b, length) for c in candidates],
                      mats["shell"], best, center, rotation)
        for rib in range(max(g["bulkheads"] for g in geometries)):
            animate_shape(bpy, f"{name} / bulkhead {rib + 1}", [joined_link(c, name, a, b, length, rib) for c in candidates],
                          mats["graphite"], best, center, rotation, bevel=0.00035)
        # Fixed baseline edges in local coordinates, transformed once into world.
        baseline = geometries[0]
        for sy in (-1, 1):
            for sz in (-1, 1):
                local_y = sy * baseline["depth_mm"] / 2000
                local_z = sz * baseline["width_mm"] / 2000
                wire = [(center.x + x * math.cos(angle) - local_z * math.sin(angle), local_y,
                         center.z + x * math.sin(angle) + local_z * math.cos(angle)) for x in (-length / 2, length / 2)]
                fixed_objects.append(curve(bpy, name + " / baseline rail", wire, mats["ghost"], 0.0004))

    # Fixed wrist-to-flange adapter. Its pose, length and output interface do not morph.
    wrist, flange = Vector(points["wrist"]), Vector(points["flange"])
    adapter = mesh_object(bpy, "Fixed flange adapter", annulus(0.031, 0.014, (flange - wrist).length, cut=False), mats["graphite"], (wrist + flange) / 2)
    adapter.rotation_euler = Vector((0, 1, 0)).rotation_difference(flange - wrist).to_euler()
    output = mesh_object(bpy, "Fixed output flange", annulus(0.043, 0.015, 0.014, cut=False), mats["steel"], flange)
    output.rotation_euler = adapter.rotation_euler
    fixed_objects.extend((adapter, output))
    for name, point in points.items():
        datum = bpy.data.objects.new("FIXED HARDPOINT / " + name, None)
        bpy.context.collection.objects.link(datum)
        datum.location = point
        datum["source_mm"] = study["hardpoints_mm"][name]
        fixed_objects.append(datum)

    if topology is not None:
        # Preset geometry is diagnostic only. Actual solver skins are the only
        # arm bodies visible in this mode; retain fixed pedestal/datum/flange.
        for obj in list(bpy.data.objects):
            if (obj.type == "MESH" and obj.data.shape_keys is not None) or "/ baseline" in obj.name:
                obj.hide_render = True
                obj.hide_viewport = True
        adapter.hide_render = True
        adapter.hide_viewport = True
        for index, stage in enumerate(topology["stages"]):
            surface = ([xyz(vertex) for vertex in stage["vertices_mm"]], stage["faces"])
            obj = mesh_object(bpy, "ACTUAL SOLVER SURFACE / " + stage["name"], surface,
                              mats["solver"], bevel=0)
            obj["source_stage"] = stage["name"]
            obj["surface_policy"] = "Exact solver vertices/faces; smooth triangle normals only; no remesh or vertex displacement"
            # Shading interpolation changes normals only. Vertex positions and
            # silhouette remain the actual solved/extracted surface.
            smooth_normals = all(len(face) == 3 for face in stage["faces"])
            for polygon in obj.data.polygons:
                polygon.use_smooth = smooth_normals
            section, edge = solver_section(bpy, obj, mats["section"])
            animate_solver_visibility(obj, index, section=False)
            animate_solver_visibility(section, index, section=True)
            animate_solver_visibility(edge, index, section=True)

    lights = (("Large warm key", (-0.2, -0.8, 1.5), 145, 1.3, (1, 0.91, 0.79)),
              ("Cool broad fill", (1.4, -0.5, 0.8), 75, 1.1, (0.79, 0.88, 1)),
              ("Long upper rim", (0.4, 0.65, 1.3), 180, 1.0, (1, 0.98, 0.92)))
    for name, position, power, size, color in lights:
        data = bpy.data.lights.new(name, "AREA")
        data.energy, data.shape, data.size, data.color = power, "DISK", size, color
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        obj.location = position
        orient(obj, (0.4, 0, 0.3), Vector)

    # All cameras face the same side of the arm. Orthographic optics prevent size
    # comparison distortion. No camera or aim target receives any keyframes.
    camera_specs = {
        "overview": ((1.15, -2.6, 1.08), (0.40, 0, 0.35), 1.50),
        "shoulder": ((0.54, -1.8, 0.71), (0.04, 0, 0.245), 0.76),
        "elbow": ((0.80, -1.8, 1.02), (0.29, 0, 0.58), 0.65),
        "wrist": ((1.23, -1.8, 0.94), (0.75, 0, 0.46), 0.46),
    }
    cameras = {}
    for name, (position, target, scale) in camera_specs.items():
        data = bpy.data.cameras.new("Locked " + name)
        data.type, data.ortho_scale = "ORTHO", scale
        data.clip_start, data.clip_end = 0.01, 300
        camera = bpy.data.objects.new("Locked camera / " + name, data)
        bpy.context.collection.objects.link(camera)
        camera.location = position
        orient(camera, target, Vector)
        cameras[name] = camera
    for title, start, end, camera_name in SHOTS:
        if topology is not None and start == 433:
            title = "05 / FINAL SOLVER GEOMETRY"
        marker = scene.timeline_markers.new(title, frame=start)
        marker.camera = cameras[camera_name]
        if args.no_labels:
            continue
        camera = cameras[camera_name]
        w, h = camera.data.ortho_scale, camera.data.ortho_scale * args.height / args.width
        size = w * 0.017
        if topology is not None:
            evidence_caption = ("VIEW-ONLY OPEN SECTION / SOURCE Z=0 mm / EXACT SOLVER SURFACE" if 145 <= start <= 337
                                else "COMPLETE SOLVER SURFACE / 3D ELASTICITY / DISCRETE STATES")
        else:
            evidence_caption = "SYNTHETIC STUDY  |  INTERPOLATED GEOMETRY  |  CUTAWAY"
        captions = ((title, -w * 0.46, h * 0.43, size),
                    ("FIXED JOINT CENTERS / FIXED FLANGE / FIXED CAMERA", -w * 0.46, -h * 0.435, size * 0.64),
                    (evidence_caption, -w * 0.46, -h * 0.475, size * 0.59))
        for i, (body, x, y, text_size) in enumerate(captions):
            label = add_text(bpy, camera, body, x, y, text_size, mats["text"], f"{title} caption {i}")
            visible_during(label, start, end)
        if topology is not None:
            if start >= 433:
                stages = ((start, end, topology_status(topology["stages"][2])),)
            else:
                mid_start = start + math.ceil((end - start) * 0.22)
                final_start = start + math.ceil((end - start) * 0.55)
                stages = ((start, mid_start - 1, topology_status(topology["stages"][0])),
                          (mid_start, final_start - 1, topology_status(topology["stages"][1])),
                          (final_start, end, topology_status(topology["stages"][2])))
        elif start < 433:
            reject_start = start + math.ceil((end - start) * 0.62)
            return_start = start + math.ceil((end - start) * 0.72)
            last = len(candidates) - 1
            last_status = "REJECTED" if not candidates[last]["fits_mass_cap"] else "EVALUATED"
            stages = ((start, reject_start - 1, f"BASELINE 01 > CANDIDATE {last + 1:02d}"),
                      (reject_start, return_start - 1, f"{last + 1:02d} {last_status} / {candidates[last]['mass_kg']:.2f} kg / {study['mass_cap_kg']:.0f} kg CAP"),
                      (return_start, end, f"RETURN TO SELECTED {best + 1:02d} / {candidates[best]['mass_kg']:.2f} kg"))
        else:
            stages = ((start, end, f"SELECTED {best + 1:02d} / {candidates[best]['mass_kg']:.2f} kg ANALYTIC MASS"),)
        for index, (first, last, status) in enumerate(stages):
            label = add_text(bpy, camera, status, -w * 0.46, h * 0.365, size * 0.85,
                             mats["text"], f"{title} candidate state {index}")
            visible_during(label, first, last)
    scene.camera = cameras["overview"]
    # Verify hardpoints, camera matrices and flange remain unchanged at every cut
    # and its terminal state. This checks actual Blender evaluation, not just JSON.
    bpy.context.view_layer.update()
    snapshots = {obj.name: obj.matrix_world.copy() for obj in fixed_objects + list(cameras.values())}
    for frame in (1, 144, 145, 240, 241, 336, 337, 432, 433, 480):
        scene.frame_set(frame)
        bpy.context.view_layer.update()
        for name, matrix in snapshots.items():
            if any(abs(a - b) > 1e-9 for row_a, row_b in zip(matrix, bpy.data.objects[name].matrix_world) for a, b in zip(row_a, row_b)):
                raise RuntimeError("Fixed transform changed: " + name)
    scene.frame_set(1)
    return bpy, scene, cameras


def main():
    args = parse_args()
    study, digest = load_study(args.source)
    topology, topology_digest = load_topology(args.topology, study) if args.topology else (None, None)
    report = validate_geometry(study)
    report["source_sha256"] = digest
    if topology is not None:
        for key in ("selected_candidate", "source_candidates", "rendered_candidates", "rejected_candidates"):
            report.pop(key, None)
        report["mode"] = "actual_solver_topology"
        report["claims"] = "3D continuum solver surface replay; discrete snapshots; renderer does not solve physics"
        report["topology"] = {"source_sha256": topology_digest, "source_path": args.topology.name,
                              "stages": [{"name": s["name"], "vertices": len(s["vertices_mm"]),
                                          "faces": len(s["faces"]), "metrics": s.get("metrics", {})} for s in topology["stages"]],
                              "surface_policy": "Complete exact solver surfaces in Whole/Result; triangle normals interpolated without vertex movement; no geometric interpolation",
                              "section_policy": "Shoulder/elbow/wrist: view-only half-space cut at public Z=0 mm; near side removed; open true plane intersections traced amber; source JSON untouched"}
    else:
        report["mode"] = "analytic_preset_diagnostic"
    if args.validate_only:
        print(json.dumps(report, indent=2))
        return
    bpy, scene, cameras = build_scene(args, study, topology)
    args.output.mkdir(parents=True, exist_ok=True)
    report.update({"blender_version": bpy.app.version_string,
                   "resolution": [args.width, args.height], "samples": args.samples,
                   "shots": [{"title": title, "start": start, "end": end, "camera": camera} for title, start, end, camera in SHOTS],
                   "rendered_frames": [], "gpu": None, "fixed_transform_check": "PASS",
                   "source_path": args.source.name,
                   "illustrative_details": ["cutaway shell", "bearing cages and rollers", "pedestal", "flange adapter"],
                   "limitations": ["No dynamics or contact solver", "No FEA", "No manufacturing CAD", "No physical validation", "Interpolated geometry between discrete source candidates"]})
    if topology is not None:
        report["illustrative_details"] = ["pedestal", "fixed flange witness", "lighting and typography"]
        report["limitations"] = ["Offline surface replay, not a live physics rollout", "Synthetic public design domain and load cases",
                                 "No manufacturing CAD or physical validation", "Discrete baseline/mid/final snapshots; no interpolated topology"]
        report["shots"][-1]["title"] = "05 / FINAL SOLVER GEOMETRY"
        report["topology"]["stage_by_frame"] = [topology_stage(f) for f in range(1, FRAME_END + 1)]
    if args.render:
        report["gpu"] = setup_gpu(bpy, args.backend)
    manifest = args.output / "render-manifest.json"
    manifest.write_text(json.dumps(report, indent=2) + "\n")
    if args.save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=str(args.output / "sage-whole-arm-study.blend"))
    if args.render:
        frames_dir = args.output / "frames"
        frames_dir.mkdir(exist_ok=True)
        for frame in args.frame_list:
            scene.frame_set(frame)
            camera_name = next(s[3] for s in SHOTS if s[1] <= frame <= s[2])
            scene.camera = cameras[camera_name]
            scene.render.filepath = str(frames_dir / f"arm-{frame:04d}.png")
            bpy.ops.render.render(write_still=True)
            report["rendered_frames"].append(frame)
            manifest.write_text(json.dumps(report, indent=2) + "\n")
            print(f"SAGE_FRAME_OK {frame:04d} {scene.render.filepath}", flush=True)
    print(json.dumps({"status": "RENDERED" if args.render else "BUILT", "output": str(args.output),
                      "frames_rendered": len(report["rendered_frames"]), "gpu": report["gpu"]}))


if __name__ == "__main__":
    main()
