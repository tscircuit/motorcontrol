"""Build a quick gauge, STEP and correctly oriented print plate."""
from case import *
from scipy.spatial import cKDTree
import zipfile
import xml.etree.ElementTree as et
def gauge():
    # Same centres, height and tapered internal profile as the lid. A
    # narrow neck clears the SH header. Four feet rest on PCB keepouts.
    body=rr(5.,16.,.65,CEILING,TOP)
    for cx,cy in PORTS:
        bar=rr(19.35,6.95,.95,CEILING,TOP,0,cy)
        body=body.fuse(bar).cut(port_cut(cx,cy))
    for i,(x,y) in enumerate(HOLES):
        body=body.fuse(cyl(x,y,PCB_HIGH,CEILING+.10,4.20))
        d=[2.02,PILOT,2.22,BORE][i]
        body=body.cut(cyl(x,y,PCB_HIGH-.1,8.64,d))
        if d!=BORE:body=body.cut(cyl(x,y,PCB_HIGH-.1,5.8,2.55))
    # The notch identifies the corner with the smallest pilot (-x,-y).
    body=body.cut(cyl(-9.68,-7.7,10.2,TOP+.1,1.55))
    return body.clean()
g=gauge()
solid_write(g,'fit-coupon')
for n,r in PARTS.items():
    if n.startswith('J_USB'):continue
    a,b=np.array(r['min']),np.array(r['max'])
    assert g.intersect(box(*(a-[.2,.2,24]),*(b+.2))).Volume()<1e-5,n
assembly=cq.Assembly(name='NEMA 8 R8 printed parts')
plate=trimesh.Scene()
A=trimesh.transformations
T=A.translation_matrix
def rot(deg,axis):return A.rotation_matrix(math.radians(deg),axis)
info={}
for name,offset,rotation,color in [('cover',[-16,0,0],rot(180,[1,0,0]),(.31,.33,.36)),('carrier',[14,0,0],np.eye(4),(.31,.33,.36)),('fit-coupon',[0,0,0],rot(180,[1,0,0]),(.55,.72,.75))]:
    solid=load(name)
    fn=OUT/f'nema8-{name}-r8'
    mesh=trimesh.load(str(fn)+'.stl',force='mesh')
    assert mesh.is_watertight and mesh.is_winding_consistent and len(mesh.split(only_watertight=False))==1
    ob=trimesh.load(str(fn)+'.obj',force='mesh')
    assert len(ob.faces)==len(mesh.faces) and cKDTree(ob.vertices).query(mesh.vertices)[0].max()<1e-6
    assert solid.isValid() and len(solid.Solids())==1
    assert abs(mesh.volume-solid.Volume())/solid.Volume()<.002
    mesh.apply_transform(rotation)
    shift=np.array(offset)-[mesh.bounds[:,0].mean(),mesh.bounds[:,1].mean(),mesh.bounds[0,2]]
    mesh.apply_translation(shift)
    info[name]=dict(STEP_volume=solid.Volume(),STL_volume=mesh.volume,STL_watertight=True,transform=(T(shift)@rotation).tolist(),on_bed_bounds=mesh.bounds.tolist())
    if name=='fit-coupon':
        mesh.export(OUT/'nema8-fit-coupon-print-r8.stl')
    else:
        plate.add_geometry(mesh,node_name=name,geom_name=name)
        assembly.add(solid,name=name,color=cq.Color(*color))
assembly.save(str(OUT/'nema8-enclosure-assembly-r8.step'))
step=load('enclosure-assembly')
assert step.isValid() and len(step.Solids())==2
path=OUT/'nema8-print-plate-r8.3mf'
plate.export(path)
with zipfile.ZipFile(path) as z:assert et.fromstring(z.read('3D/3dmodel.model')).attrib['unit']=='millimeter'
review=trimesh.load(path,force='scene')
assert len(review.graph.nodes_geometry)==2
last=-100
for name in ('cover','carrier'):
    t,g=review.graph[name]
    actual=review.geometry[g].copy()
    actual.apply_transform(t)
    assert actual.is_watertight and actual.volume>0 and abs(actual.bounds[0,2])<1e-6
    assert actual.bounds[0,0]-last>3.
    last=actual.bounds[1,0]
    actual.apply_transform(np.linalg.inv(info[name]['transform']))
    original=trimesh.load(OUT/f'nema8-{name}-r8.stl',force='mesh')
    err=max(cKDTree(actual.vertices).query(original.vertices)[0].max(),cKDTree(original.vertices).query(actual.vertices)[0].max())
    assert len(actual.faces)==len(original.faces) and err<3e-6,(name,err)
    info[name]['3mf_error_mm']=float(err)
# Supply a matching two-piece plate for each measured housing width.
for w in (20.00,20.15):
    key=f'carrier-{w:.2f}mm'
    alternate=trimesh.load(OUT/f'nema8-{key}-r8.stl',force='mesh')
    assert alternate.is_watertight and alternate.is_winding_consistent
    assert abs(alternate.volume-load(key).Volume())/alternate.volume<.002
    alternate.apply_transform(info['carrier']['transform'])
    plate=trimesh.Scene()
    plate.add_geometry(review.geometry['cover'].copy(),geom_name='cover',node_name='cover')
    plate.add_geometry(alternate,geom_name=key,node_name=key)
    path=OUT/f'nema8-print-plate-{w:.2f}mm-r8.3mf'
    plate.export(path)
    test=trimesh.load(path,force='scene')
    assert len(test.graph.nodes_geometry)==2
    for name in ('cover',key):
        expected=review.geometry['cover'] if name=='cover' else alternate
        t,g=test.graph[name]
        actual=test.geometry[g].copy().apply_transform(t)
        assert actual.is_watertight and abs(actual.bounds[0,2])<1e-6
        assert len(actual.faces)==len(expected.faces)
        assert cKDTree(actual.vertices).query(expected.vertices)[0].max()<3e-6
    info[key]=dict(plate=path.name,on_bed_bounds=alternate.bounds.tolist(),round_trip_ok=True)
low=load('cover-clearance')
assert low.isValid() and len(low.Solids())==1
m=trimesh.load(OUT/'nema8-cover-clearance-r8.stl',force='mesh')
assert m.is_watertight and m.is_winding_consistent and abs(m.volume-low.Volume())/low.Volume()<.002
m.apply_transform(rot(180,[1,0,0]))
m.apply_translation([0,0,-m.bounds[0,2]])
path=OUT/'nema8-cover-clearance-print-r8.stl'
m.export(path)
check_low=trimesh.load(path,force='mesh')
assert check_low.is_watertight and abs(check_low.bounds[0,2])<1e-5
info['cover-clearance']=dict(STL_watertight=True,STEP_volume=low.Volume(),on_bed_bounds=m.bounds.tolist())
(ROOT/'export-verification.json').write_text(json.dumps(info,indent=2))
print('STEP, STL, display and reloaded 3MF plate checks passed')
