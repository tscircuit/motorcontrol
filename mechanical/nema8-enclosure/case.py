"""NEMA 8 R8, millimetres. Rear face z=0, shaft points down.
A7903 and GCT USB4145 references. See README for assumptions and physical checks.
"""
from pathlib import Path
import hashlib, json, math
import numpy as np
import cadquery as cq
import trimesh
from matplotlib.font_manager import FontProperties,findfont
ROOT=Path(__file__).resolve().parent
OUT=ROOT/'models'
OUT.mkdir(exist_ok=True)
BOARD=json.loads((ROOT/'mechanical-input.json').read_text())
PARTS={c['name']:c for c in BOARD['components']}
HOLES=[(x,y) for x in (-7.7,7.7) for y in (-7.7,7.7)]
PORTS=[(.1524952,-7.199873),(-.1524952,7.199873)]
USB=(9.60,3.82,1.38)

JST=(-7.64,0.)
BOOT=(8.68,3.3)
PCB_LOW, PCB_HIGH=4.,5.6
USB_MOUTH=PCB_HIGH+7.46
TOP=USB_MOUTH
LOW_TOP=12.40
CEILING=9.25
INSIDE=20.6
WIDTH=DEPTH=23.0
SHOULDER=2.8
PILOT=2.12
INSERT=2.5
BORE=1.85
# The fit is selected from the measured width across the two spring faces.
MOTOR_WIDTH=20.30
PRELOAD=.12
FREE=MOTOR_WIDTH/2-PRELOAD
SEAT=10.32
SKIRT=4.0
SLOT=.70
SPRING_WIDTH=14.0
PAD_WIDTH=6.0
PAD_BOTTOM=-3.15
PAD_TOP=-2.25
SLOT_CENTER=-.70
CORNER=1.65
def outline(w,d,c,z0,z1):
    return cq.Workplane("XY",origin=(0,0,z0)).rect(w,d).extrude(z1-z0).edges("|Z").chamfer(c).val()
def box(x0,y0,z0,x1,y1,z1):
    return cq.Solid.makeBox(x1-x0,y1-y0,z1-z0,cq.Vector(x0,y0,z0))
def cyl(x,y,z0,z1,d):
    return cq.Solid.makeCylinder(d/2,z1-z0,cq.Vector(x,y,z0))
def rr(w,d,r,z0,z1,x=0,y=0):
    return cq.Workplane("XY",origin=(x,y,z0)).rect(w,d).extrude(z1-z0).edges("|Z").fillet(r).val()
def engrave(shape,labels):
    font=findfont(FontProperties(family='DejaVu Sans',weight='bold'))
    for word,pos,xdir,n,size in labels:
        plane=cq.Plane(origin=pos,xDir=xdir,normal=n)
        cut=cq.Workplane(plane).text(word,size,-.20,combine=False,fontPath=font,kind='bold').val()
        shape=shape.cut(cut)
    return shape
def carrier(width=MOTOR_WIDTH):
    # Each side band flexes between its two anchored ends below a horizontal slot.
    if not 20.0<=width<=20.30: raise ValueError('Measure the rear housing, expected 20.00 to 20.30 mm')
    free=width/2-PRELOAD
    skirt=outline(WIDTH,WIDTH,CORNER,-SKIRT,1.35)
    skirt=skirt.cut(rr(2*SEAT,2*SEAT,.14,-SKIRT-.1,0))
    skirt=skirt.cut(box(-13,-7.1,-SKIRT-.1,-9.7,7.1,0))
    # A horizontal opening separates each grip band from the upper flange.
    # The band stays attached at both ends, retaining a 14 mm flexing span
    # within a 4 mm skirt. Centered pads avoid interference near the anchors.
    half=SPRING_WIDTH/2
    slit=box(-half,10,SLOT_CENTER-SLOT/2,half,12,SLOT_CENTER+SLOT/2)
    for x in (-half,half):
        slit=slit.fuse(cq.Solid.makeCylinder(SLOT/2,2,cq.Vector(x,10,SLOT_CENTER),cq.Vector(0,1,0)))
    for angle in (0,180):
        skirt=skirt.cut(slit.rotate((0,0,0),(0,0,1),angle))
    pad=(cq.Workplane('YZ',origin=(-PAD_WIDTH/2,0,0))
         .polyline([(SEAT+.06,-SKIRT+.10),(SEAT,-SKIRT+.10),(free,PAD_BOTTOM),
                    (free,PAD_TOP),(SEAT,-1.50),(SEAT+.06,-1.50)])
         .close().extrude(PAD_WIDTH).val())
    for angle in (0,180):
        skirt=skirt.fuse(pad.rotate((0,0,0),(0,0,1),angle))
    skirt=skirt.cut(rr(16.6,16.6,.5,-.1,2.5))
    # Four bases, original motor fasteners below z=0, lid screws face down.
    for x,y in HOLES:
        post=cyl(x,y,0,2.55,5.5)
        post=post.fuse(cq.Solid.makeCone(2.75,2.1,.8,cq.Vector(x,y,2.55)))
        post=post.fuse(cyl(x,y,3.35,PCB_LOW,4.2))
        skirt=skirt.fuse(post)
        skirt=skirt.cut(cyl(x,y,-.1,SHOULDER,3.75))
        skirt=skirt.cut(cyl(x,y,SHOULDER-.1,4.1,BORE))
    # The shallow ledge registers the housing. Relief above tall capacitors.
    ring=rr(20.15,20.15,.65,1.28,1.87).cut(rr(17.9,17.9,.45,1.1,2.1))
    for x,y in HOLES:ring=ring.cut(cyl(x,y,1.1,2.1,3.75))
    return skirt.fuse(ring).clean()
def port_cut(x,y):
    # Actual upper metal hood only. The lower shell stakes stay in the cavity.
    throat=rr(*USB,CEILING-.2,TOP+.02,x,y)
    # Flared internal lead-in to guide both receptacles without clamping them.
    entry=rr(USB[0]+.8,USB[1]+.8,USB[2]+.4,CEILING-.4,CEILING+.40,x,y)
    entry=cq.Workplane(obj=entry).faces('>Z').edges().chamfer(.40).val()
    return throat.fuse(entry)
def cover():
    # The entire top ends at the nominal USB mouth plane.
    outer=outline(WIDTH,DEPTH,CORNER,1.55,TOP)
    inner=rr(INSIDE,INSIDE,.22,1.4,CEILING)
    outer=outer.cut(inner)
    # The PCB is the lateral datum. Lead the edges onto small local lands
    # instead of using the connectors or the four oversized PCB holes to locate it.
    land=(cq.Workplane("XZ",origin=(0,1.0,0)).polyline([(10.34,3.68),
        (10.34,5.9),(10.16,5.72),(10.16,4.14),(10.34,3.68)]).close().extrude(2.).val())
    for angle in (0,90,180,270):
        for v in (-4.0,4.0):
            tab=land.translate((0,v,0)).rotate((0,0,0),(0,0,1),angle)
            outer=outer.fuse(tab)
    for x,y in HOLES:
        outer=outer.cut(cyl(x,y,1.4,3.1,5.97))
        # Captive heat-set bushings end 0.1 mm inside the insulating seat.
        leg=cyl(x,y,PCB_HIGH,CEILING+.08,4.2)
        leg=leg.fuse(cq.Solid.makeCone(2.10,2.55,.55,cq.Vector(x,y,8.70)))
        outer=outer.fuse(leg)
        outer=outer.cut(cyl(x,y,5.4,8.64,PILOT))
        outer=outer.cut(cyl(x,y,5.4,5.8,2.55))
    for x,y in PORTS:outer=outer.cut(port_cut(x,y))
    # A direct path for the plug and straight fine-tip tweezers.
    outer=outer.cut(rr(4.55,8.58,.52,CEILING-.15,TOP+.2,-7.475,0))
    guide=cyl(*BOOT,6.90,CEILING+.1,3.35)
    outer=outer.fuse(guide).cut(cyl(*BOOT,6.8,TOP+.1,1.85))
    outer=engrave(outer,[
        ('PWR',(0,-11.51,7.0),(1,0,0),(0,-1,0),1.9),
        ('DATA',(0,11.51,7.0),(-1,0,0),(0,1,0),1.9)])
    return outer.clean()
def solid_write(s,name):
    assert s.isValid() and len(s.Solids())==1, (name,len(s.Solids()),s.isValid())
    path=OUT/f'nema8-{name}-r8'
    cq.exporters.export(s,str(path)+'.step')
    cq.exporters.export(s,str(path)+'.stl',tolerance=.018,angularTolerance=.09)
    m=trimesh.load(str(path)+'.stl',force='mesh')
    print(name, s.Volume(),m.is_watertight,len(m.split(only_watertight=False)),m.bounds,flush=True)
    assert m.is_watertight and m.is_winding_consistent and m.volume>0 and len(m.split(only_watertight=False))==1
    m.export(str(path)+'.obj')
def load(name):
    return cq.importers.importStep(str(OUT/f'nema8-{name}-r8.step')).val()
if __name__=='__main__':
    import sys
    for name in (sys.argv[1:] or ['carrier','cover']):
        part=globals()[name]()
        solid_write(part,name)
        if name=='cover':
            # Keep the same flat layout for grips requiring extra axial travel.
            low=part.cut(box(-15,-15,LOW_TOP,15,15,TOP+1)).clean()
            solid_write(low,'cover-clearance')
        if name=='carrier':
            for width in (20.,20.15):
                solid_write(carrier(width),f'carrier-{width:.2f}mm')
