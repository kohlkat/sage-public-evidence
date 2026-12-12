#!/usr/bin/env python3
"""CUDA 3D Hex8 SIMP study; simulated cutting forces, no hardware authority.

python whole-arm-topology-gpu.py --loads cutting-loads.json --output topology.json
Requires CUDA PyTorch. No CPU fallback. Surface is a density visualization,
not a separately validated solid or manufacturing-ready component.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import time
from collections import deque


def extract_isosurfaces(result):
    """Interpolate solved cell-center densities; never smooth or alter density."""
    import numpy as np
    import skimage
    from skimage.measure import marching_cubes
    if result.get('schema') != 'sage-public-whole-arm-topology/v1':
        raise ValueError('unexpected solved topology schema')
    grid = result['grid']
    shape = tuple(int(n) for n in grid['shape'])
    step = float(grid['step_mm'])
    origin = np.asarray(grid['origin_mm'],dtype=np.float64)
    cells = np.asarray(result['element_cells'],dtype=np.int64)
    if cells.ndim != 2 or cells.shape[1] != 3 or np.any(cells < 0) or np.any(cells >= np.asarray(shape)):
        raise ValueError('invalid density-grid cell coordinates')
    for stage in result['stages']:
        values = np.asarray(stage['element_densities'],dtype=np.float64)
        if len(values)!=len(cells) or not np.isfinite(values).all() or np.any(values<0) or np.any(values>1):
            raise ValueError('invalid solved element densities')
        field = np.zeros(tuple(n+2 for n in shape),dtype=np.float32)
        field[tuple((cells+1).T)] = values
        if field.max() <= .5:
            raise ValueError('no material above isosurface threshold')
        vertices,faces,_,_ = marching_cubes(field,level=.5,spacing=(step,step,step),
                                           gradient_direction='descent',allow_degenerate=False,
                                           method='lewiner')
        # Padded index 1 is original cell 0 center: origin + step/2.
        vertices = vertices.astype(np.float64)+origin-step/2
        # Zero exterior guarantees closed surfaces. Preserve cavity orientation;
        # flip all faces only if extractor winding has negative enclosed volume.
        centered = vertices-vertices.mean(axis=0)
        volume = np.einsum('ij,ij->i',centered[faces[:,0]],
                          np.cross(centered[faces[:,1]],centered[faces[:,2]])).sum()/6
        if not np.isfinite(volume) or abs(volume)<1e-12:
            raise ValueError('invalid or zero-volume extracted surface')
        if volume < 0:
            faces = faces[:,[0,2,1]]
        stage['vertices_mm'] = vertices.tolist()
        stage['faces'] = faces.tolist()
        stage['surface_extractor'] = {'method':'Lewiner marching cubes',
                                      'library':'scikit-image','version':skimage.__version__,
                                      'level':.5,'field':'solved cell-center SIMP density',
                                      'exterior':'one zero-valued cell halo; absent design cells zero',
                                      'coordinates':'grid origin - 0.5 * step + padded-grid vertex',
                                      'winding':'outward; positive signed material volume',
                                      'smoothing':False}
        stage['metrics']['isosurface_enclosed_volume_mm3'] = abs(float(volume))
    result['surface_mode'] = 'isosurface'
    result['caveats'] = [
        'Stored voxel occupancy uses density >=0.5. Density-field elasticity is solved; extracted surfaces are NOT separately re-solved or certified connected/manufacturable.'
        if text.startswith('Surface occupancy uses density') else
        'Displayed geometry is an interpolated density isosurface, not a stress contour. No beam sections or candidate presets determine its load-driven removals.'
        if text.startswith('Hex8 surface is a voxel boundary') else text
        for text in result['caveats']]
    result['caveats'].append('Displayed surface interpolates the solved cell-center density at 0.5 with a zero exterior; it differs from threshold-voxel occupancy. No smoothing or separate surface FEM solve. Component metrics refer to threshold voxels, not the interpolated surface.')
    return result


def surface(voxels, origin, step):
    occupied = set(map(tuple, voxels))
    vertices, faces, lookup = [], [], {}
    # Outward-oriented quads, triangulated consistently.
    sides = [((-1,0,0),((0,0,0),(0,0,1),(0,1,1),(0,1,0))),
             ((1,0,0),((1,0,0),(1,1,0),(1,1,1),(1,0,1))),
             ((0,-1,0),((0,0,0),(1,0,0),(1,0,1),(0,0,1))),
             ((0,1,0),((0,1,0),(0,1,1),(1,1,1),(1,1,0))),
             ((0,0,-1),((0,0,0),(0,1,0),(1,1,0),(1,0,0))),
             ((0,0,1),((0,0,1),(1,0,1),(1,1,1),(0,1,1)))]
    for cell in sorted(occupied):
        for direction, corners in sides:
            if tuple(cell[i]+direction[i] for i in range(3)) in occupied:
                continue
            ids = []
            for corner in corners:
                key = tuple(cell[i]+corner[i] for i in range(3))
                if key not in lookup:
                    lookup[key] = len(vertices)
                    vertices.append([origin[i]+step*key[i] for i in range(3)])
                ids.append(lookup[key])
            faces.extend([[ids[0],ids[1],ids[2]],[ids[0],ids[2],ids[3]]])
    remaining, components = set(occupied), []
    while remaining:
        seed = min(remaining)
        remaining.remove(seed)
        queue, size = deque([seed]), 0
        while queue:
            cell = queue.popleft(); size += 1
            for direction, _ in sides:
                nxt = tuple(cell[i]+direction[i] for i in range(3))
                if nxt in remaining:
                    remaining.remove(nxt); queue.append(nxt)
        components.append(size)
    return vertices, faces, sorted(components, reverse=True)


def run(args):
    os.environ.setdefault('CUBLAS_WORKSPACE_CONFIG', ':4096:8')
    import torch
    if not torch.cuda.is_available():
        raise RuntimeError('CUDA required; refusing CPU/MPS fallback')
    torch.backends.cuda.matmul.allow_tf32 = False
    # CUDA index_add sums can differ at roundoff; algorithm/design choices deterministic.
    device, dtype = 'cuda:0', torch.float64
    def tensor(x, integer=False):
        return torch.tensor(x, dtype=torch.long if integer else dtype, device=device)
    raw, loadraw = args.input.read_bytes(), args.loads.read_bytes()
    data, load_data = json.loads(raw), json.loads(loadraw)
    if data.get('schema') != 'sage-public-arm-geometry-study/v1':
        raise ValueError('unexpected geometry schema')
    if load_data.get('evidence_class') != 'SIMULATED':
        raise ValueError('load evidence_class must be SIMULATED')
    cases = load_data['cases']
    forces = [c['force_n'] for c in cases]
    if not forces or any(len(f)!=3 or not all(math.isfinite(float(x)) for x in f) or sum(float(x)**2 for x in f)==0 for f in forces):
        raise ValueError('finite, nonzero 3D force cases required')
    points = data['hardpoints_mm']
    p = {k: [float(x) for x in points[k]] for k in ('shoulder','elbow','wrist','flange')}
    if any(len(v)!=3 or not all(math.isfinite(x) for x in v) for v in p.values()):
        raise ValueError('finite 3D points required')
    if any(abs(v[2]) > 1e-9 for v in p.values()):
        raise ValueError('public planar initial pose required')
    geom = data['candidates'][0]['geometry']
    step = args.step_mm
    origin = [math.floor((min(v[i] for v in p.values())-140)/step)*step for i in range(3)]
    shape = [math.ceil((max(v[i] for v in p.values())+140-origin[i])/step) for i in range(3)]
    cells, protected = [], []
    segments = [('shoulder','elbow','upper_arm'),('elbow','wrist','forearm'),('wrist','flange','forearm')]
    for ix in range(shape[0]):
        for iy in range(shape[1]):
            for iz in range(shape[2]):
                q = [origin[i]+step*([ix,iy,iz][i]+.5) for i in range(3)]
                inside = False
                for a,b,name in segments:
                    dx,dy = p[b][0]-p[a][0],p[b][1]-p[a][1]
                    length = math.hypot(dx,dy)
                    along = ((q[0]-p[a][0])*dx+(q[1]-p[a][1])*dy)/length
                    transverse = abs(-(q[0]-p[a][0])*dy+(q[1]-p[a][1])*dx)/length
                    inside |= (-step/2 <= along <= length+step/2 and transverse <= geom[name]['depth_mm']*.75 and abs(q[2])<=geom[name]['width_mm']*.75)
                keep = False
                for name in ('shoulder','elbow','wrist'):
                    radial = math.hypot(q[0]-p[name][0],q[1]-p[name][1])
                    half = geom[name]['housing_length_mm']/2
                    inside |= radial <= geom[name]['diameter_mm']/2+step/2 and abs(q[2])<=half
                    # Protected shaft/mounting core; axes and pose never optimize.
                    keep |= radial <= max(geom[name]['shaft_mm']/2+step/2,step) and abs(q[2])<=half
                flange_distance = math.sqrt(sum((q[i]-p['flange'][i])**2 for i in range(3)))
                inside |= flange_distance <= 1.5*step
                keep |= flange_distance <= 1.5*step
                if inside or keep:
                    cells.append((ix,iy,iz)); protected.append(keep)
    # Hex8 node signs in conventional bottom/top cyclic order.
    corners = [(0,0,0),(1,0,0),(1,1,0),(0,1,0),(0,0,1),(1,0,1),(1,1,1),(0,1,1)]
    node_lookup, nodes, connectivity = {}, [], []
    for cell in cells:
        ids = []
        for corner in corners:
            key = tuple(cell[i]+corner[i] for i in range(3))
            if key not in node_lookup:
                node_lookup[key]=len(nodes)
                nodes.append([origin[i]+step*key[i] for i in range(3)])
            ids.append(node_lookup[key])
        connectivity.append(ids)
    edof = tensor([[3*n+d for n in row for d in range(3)] for row in connectivity],True)
    protected_t = tensor(protected).bool()
    ne, nd, nc = len(cells),3*len(nodes),len(cases)
    if sum(protected)>=args.volume_fraction*ne:
        raise ValueError('volume target below protected-region volume; increase target')
    # Exact 2x2x2 integration of trilinear Hex8 isotropic elasticity in SI units.
    young, nu = 69e9,.33
    lam, mu = young*nu/((1+nu)*(1-2*nu)),young/(2*(1+nu))
    D = torch.zeros((6,6),device=device,dtype=dtype)
    D[:3,:3]=lam
    D[range(3),range(3)]+=2*mu
    D[range(3,6),range(3,6)]=mu
    ke = torch.zeros((24,24),device=device,dtype=dtype)
    h = step/1000
    for xi in (-1/math.sqrt(3),1/math.sqrt(3)):
        for eta in (-1/math.sqrt(3),1/math.sqrt(3)):
            for zeta in (-1/math.sqrt(3),1/math.sqrt(3)):
                B = torch.zeros((6,24),device=device,dtype=dtype)
                for n, corner in enumerate(corners):
                    sx,sy,sz=[2*c-1 for c in corner]
                    dx=sx*(1+sy*eta)*(1+sz*zeta)/(4*h)
                    dy=sy*(1+sx*xi)*(1+sz*zeta)/(4*h)
                    dz=sz*(1+sx*xi)*(1+sy*eta)/(4*h)
                    B[0,3*n]=dx; B[1,3*n+1]=dy; B[2,3*n+2]=dz
                    B[3,3*n]=dy; B[3,3*n+1]=dx
                    B[4,3*n+1]=dz; B[4,3*n+2]=dy
                    B[5,3*n]=dz; B[5,3*n+2]=dx
                ke += B.T@D@B*(h/2)**3
    # Element rigid translation test catches assembly/unit mistakes before solve.
    translation = tensor([1.,0.,0.]*8)
    rigid_error = float(torch.linalg.vector_norm(ke@translation)/torch.linalg.matrix_norm(ke))
    if rigid_error>1e-12:
        raise RuntimeError('Hex8 rigid translation check failed')
    fixed_nodes=[i for i,q in enumerate(nodes) if math.hypot(q[0]-p['shoulder'][0],q[1]-p['shoulder'][1])<=max(step,geom['shoulder']['shaft_mm']/2)]
    flange_cell=[math.floor((p['flange'][i]-origin[i])/step) for i in range(3)]
    fractions=[(p['flange'][i]-origin[i])/step-flange_cell[i] for i in range(3)]
    load_nodes=[node_lookup[tuple(flange_cell[i]+corner[i] for i in range(3))] for corner in corners]
    load_weights=[math.prod(fractions[i] if corner[i] else 1-fractions[i] for i in range(3)) for corner in corners]
    if not fixed_nodes or not load_nodes:
        raise RuntimeError('support or flange load patch empty')
    free = torch.ones(nd,device=device,dtype=dtype)
    free[tensor([3*n+d for n in fixed_nodes for d in range(3)],True)]=0
    F=torch.zeros((nd,nc),device=device,dtype=dtype)
    for n,weight in zip(load_nodes,load_weights):
        F[3*n:3*n+3,:]=tensor(forces).T*weight
    F*=free[:,None]
    fnorm=torch.linalg.vector_norm(F,dim=0)
    density=torch.ones(ne,device=device,dtype=dtype)
    grid_ids=tensor([c[0]*shape[1]*shape[2]+c[1]*shape[2]+c[2] for c in cells],True)
    # Radius 1.5-cell sensitivity filter, weights positive inside spherical radius.
    kernel=tensor([[[max(0.,1.5-math.sqrt(x*x+y*y+z*z)) for z in (-1,0,1)] for y in (-1,0,1)] for x in (-1,0,1)]).reshape(1,1,3,3,3)
    def filtered(values):
        grid=torch.zeros(math.prod(shape),device=device,dtype=dtype)
        grid[grid_ids]=values
        return torch.nn.functional.conv3d(grid.reshape(1,1,*shape),kernel,padding=1).reshape(-1)[grid_ids]
    filter_sum=filtered(torch.ones_like(density))
    def equilibrium(rho):
        factor=1e-5+(1-1e-5)*rho**3
        diag=torch.zeros(nd,device=device,dtype=dtype)
        diag.index_add_(0,edof.reshape(-1),(factor[:,None]*ke.diag()).reshape(-1))
        diag=diag.clamp_min(1.)
        def multiply(v):
            local=v[edof]  # elements x 24 x load cases
            action=(ke@local)*factor[:,None,None]
            assembled=torch.zeros_like(v)
            assembled.index_add_(0,edof.reshape(-1),action.reshape(-1,nc))
            return assembled*free[:,None]
        u=torch.zeros_like(F); r=F.clone(); z=r/diag[:,None]; direction=z.clone(); rz=(r*z).sum(0)
        for it in range(args.cg_iterations):
            action=multiply(direction)
            denom=(direction*action).sum(0)
            active=torch.linalg.vector_norm(r,dim=0)>args.tolerance*fnorm
            if not bool(active.any()): break
            if bool((denom[active]<=0).any()): raise RuntimeError('PCG lost positive definiteness')
            alpha=torch.where(active,rz/denom.clamp_min(1e-300),0.)
            u+=direction*alpha; r-=action*alpha
            z=r/diag[:,None]; nxt=(r*z).sum(0)
            beta=torch.where(active,nxt/rz.clamp_min(1e-300),0.)
            direction=z+direction*beta; rz=nxt
        actual=multiply(u)-F
        residual=torch.linalg.vector_norm(actual,dim=0)/fnorm
        if not bool(torch.isfinite(u).all()) or float(residual.max())>args.tolerance*1.1:
            raise RuntimeError(f'PCG failed: residual {float(residual.max()):.3g}; increase --cg-iterations')
        ue=u[edof]
        energy=(ue*(ke@ue)).sum(1) # unscaled element compliance by case
        compliance=(F*u).sum(0)
        energy_error=float(((factor[:,None]*energy).sum(0)-compliance).abs().div(compliance.abs()).max())
        if energy_error>args.tolerance*10: raise RuntimeError('strain-energy balance failed')
        return u,energy,compliance,residual,it+1,energy_error
    stages, history=[],[]
    started=time.perf_counter()
    for iteration in range(args.iterations+1):
        u,energy,compliance,residual,cgit,energy_error=equilibrium(density)
        metrics={'iteration':iteration,'volume_fraction':float(density.mean()),
                 'max_compliance_n_mm':float(compliance.max())*1000,
                 'compliance_n_mm_by_case':(compliance*1000).cpu().tolist(),
                 'max_relative_residual':float(residual.max()),'pcg_iterations':cgit,
                 'relative_energy_balance_error':energy_error}
        history.append(metrics)
        print(f'iteration={iteration} volume={metrics["volume_fraction"]:.4f} residual={metrics["max_relative_residual"]:.2e}',file=sys.stderr,flush=True)
        if iteration in (0,args.iterations//2,args.iterations):
            name='baseline' if iteration==0 else 'final' if iteration==args.iterations else 'mid'
            densities=density.cpu().tolist()
            voxels=[list(cell) for cell,rho in zip(cells,densities) if rho>=.5]
            vertices,faces,components=surface(voxels,origin,step)
            metrics=dict(metrics,occupied_voxel_count=len(voxels),surface_connected_components=len(components),component_voxel_counts=components)
            stages.append({'name':name,'label':name,'voxels':voxels,'vertices_mm':vertices,'faces':faces,
                           'element_densities':densities,'metrics':metrics,
                           'flange_displacement_mm_by_case':((u.reshape(-1,3,nc)[tensor(load_nodes,True)]*tensor(load_weights)[:,None,None]).sum(0).T*1000).cpu().tolist()})
        if iteration==args.iterations: break
        # Equal case weights. Signed reverse loads give identical strain energies.
        sensitivity=-3*(1-1e-5)*density**2*energy.sum(1)
        sensitivity=filtered(density*sensitivity)/(filter_sum*density.clamp_min(.05))
        lo,hi=0.,max(float((-sensitivity).max())*1e5,1.)
        for _ in range(65):
            mid=(lo+hi)/2
            trial=(density*torch.sqrt((-sensitivity/mid).clamp_min(0.))).clamp(min=.03,max=1.)
            trial=torch.maximum(density-.18,torch.minimum(density+.18,trial))
            trial=torch.where(protected_t,torch.ones_like(trial),trial)
            if float(trial.mean())>args.volume_fraction: lo=mid
            else: hi=mid
        density=trial
    torch.cuda.synchronize()
    if abs(float(density.mean())-args.volume_fraction)>.015:
        raise RuntimeError('final volume target not achieved; increase iterations')
    if stages[0]['voxels']==stages[-1]['voxels']:
        raise RuntimeError('optimization produced no occupancy change')
    return {'schema':'sage-public-whole-arm-topology/v1','evidence_class':'SIMULATED','physical_authority':'non-actuating','surface_mode':'voxel',
            'hardpoints_mm':points,'grid':{'origin_mm':origin,'step_mm':step,'shape':shape},
            'element_cells':[list(c) for c in cells],'protected_voxels':[list(c) for c,k in zip(cells,protected) if k],
            'stages':stages,'history':history,'force_cases':cases,
            'source_sha256':hashlib.sha256(raw).hexdigest(),'loads_sha256':hashlib.sha256(loadraw).hexdigest(),
            'solver':{'backend':'PyTorch CUDA','device':torch.cuda.get_device_name(0),'torch_version':torch.__version__,
                      'cuda_version':torch.version.cuda,'dtype':'float64','method':'3D Hex8 linear elasticity, 2x2x2 Gauss integration, matrix-free Jacobi-PCG, SIMP optimality-criteria updates',
                      'element_count':ne,'node_count':len(nodes),'load_case_count':nc,'fixed_node_count':len(fixed_nodes),
                      'load_patch_node_count':len(load_nodes),'load_application':'Trilinear nodal weights preserve exact flange force and moment resultant.',
                      'elapsed_seconds':time.perf_counter()-started,
                      'youngs_modulus_pa':young,'poisson_ratio':nu,'simp_penalty':3,'minimum_density':.03,'void_stiffness_ratio':1e-5,
                      'target_volume_fraction':args.volume_fraction,'occupancy_threshold':.5,'rigid_translation_error':rigid_error,
                      'repeatability':'No random choices; CUDA scatter summation may differ at floating-point roundoff.'},
            'caveats':['Force cases are supplied simulations, not measured operation forces or a validated machining model.',
                       'Fixed shoulder mount and protected joint shaft cores; no joint articulation, bearings, contacts, motor physics or measured stiffness.',
                       'Initial envelope is an oversized public arm prism/cylinder union, not vendor CAD. Grid resolution is coarse and not mesh-converged.',
                       'SIMP optimizes equal-weight summed compliance at constrained material volume; finite iteration count does not certify convergence or global optimum.',
                       'Surface occupancy uses density >=0.5. Density-field elasticity is solved; thresholded surfaces are NOT separately re-solved or certified connected/manufacturable.',
                       'Hex8 surface is a voxel boundary, not a stress contour. No beam sections or candidate presets determine its load-driven removals.',
                       'Signed opposite forces have identical linear-elastic compliance; distinct force directions supply distinct structural information.',
                       'Generic aluminium, small-displacement linear elasticity; no dynamics, thermal effects, fatigue, buckling, cutting chatter, yield or certification.']}


def topology_arguments(parser, *, geometry_default=None, loads_default=None):
    parser.add_argument('--input',type=Path,default=geometry_default,help='Synthetic fixed-pose geometry record.')
    parser.add_argument('--loads',type=Path,default=loads_default,help='Simulated cutting-force record.')
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--surface',choices=('voxel','isosurface'),default='voxel')
    parser.add_argument('--extract-input',type=Path,help='Re-extract an existing solved topology JSON without loading CUDA or re-solving.')
    parser.add_argument('--step-mm',type=float,default=40.)
    parser.add_argument('--iterations',type=int,default=12)
    parser.add_argument('--volume-fraction',type=float,default=.5)
    parser.add_argument('--cg-iterations',type=int,default=800)
    parser.add_argument('--tolerance',type=float,default=1e-5)
    return parser


def execute_topology(args):
    try:
        if not 20<=args.step_mm<=60 or args.iterations<4 or not .1<args.volume_fraction<.9 or not 0<args.tolerance<=1e-3 or args.cg_iterations<1:
            raise ValueError('invalid resolution, iterations, volume or solver tolerance')
        if args.extract_input:
            if args.surface!='isosurface':
                raise ValueError('--extract-input currently requires --surface isosurface')
            result=json.loads(args.extract_input.read_bytes())
        else:
            if args.input is None or args.loads is None:
                raise ValueError('the 3D solve requires --input and --loads records')
            result=run(args)
        if args.surface=='isosurface':
            result=extract_isosurfaces(result)
        args.output.write_text(json.dumps(result,separators=(',',':'),allow_nan=False)+'\n')
    except (ImportError,RuntimeError,ValueError,KeyError,OSError) as exc:
        print(f'whole-arm-topology-gpu: {exc}',file=sys.stderr)
        return 1
    return 0


def main(argv=None):
    data=Path(__file__).resolve().parents[1]/'public/data'
    parser=topology_arguments(
        argparse.ArgumentParser(description=__doc__),
        geometry_default=data/'sage-public-arm-geometry-study-v1.json',
        loads_default=data/'sage-public-arm-cutting-loads-v1.json',
    )
    return execute_topology(parser.parse_args(argv))


if __name__=='__main__':
    raise SystemExit(main())
