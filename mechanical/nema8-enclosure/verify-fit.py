"""Check reimported STEP, not an idealised assembly rendering."""
from case import *
def check(a,b,label):
    v=a.intersect(b).Volume()
    assert v<.00001,(label,v)
def expanded(rec,margin=0):
    return box(*(np.array(rec["min"])-margin),*(np.array(rec["max"])+margin))
def usb_sweep():
    profiles=json.loads((ROOT/'usb-shell-profile.json').read_text())['ports']
    results={}
    for name,(cx,cy) in zip(('J_USB_PD','J_USB_DATA'),PORTS):
        upper=np.array(profiles[name])
        w,h,r=USB
        corner=np.maximum(abs(upper)-np.array([w/2-r,h/2-r]),0)
        clearance=r-np.linalg.norm(corner,axis=1).max()
        # Include diagonal travel to any two perpendicular PCB stops.
        at_stops=np.maximum(abs(upper)+.16-np.array([w/2-r,h/2-r]),0)
        shifted_gap=r-np.linalg.norm(at_stops,axis=1).max()
        assert shifted_gap>0
        print(name,'guide radial gap',clearance,'at stops',shifted_gap)
        assert clearance>=.30
        results[name]=dict(profile_gap_mm=float(clearance),diagonal_stop_gap_mm=float(shifted_gap),upper_body_mm=np.ptp(upper,axis=0).tolist(),origin=[cx,cy])
    return results
def run():
    results={'usb':usb_sweep()}
    base,lid=[load(i) for i in ('carrier','cover')]
    check(base,lid,'shell and carrier')
    low=load('cover-clearance')
    results['flat_faces']={}
    for name,part,z in [('cover',lid,TOP),('cover-clearance',low,LOW_TOP)]:
        faces=[f for f in part.Faces() if f.BoundingBox().zmin>z-1e-5]
        assert len(faces)==1 and faces[0].geomType()=='PLANE'
        assert len(faces[0].innerWires())==4
        assert abs(faces[0].normalAt().z-1)<1e-6
        assert abs(faces[0].BoundingBox().xlen-WIDTH)<1e-5 and abs(faces[0].BoundingBox().ylen-DEPTH)<1e-5
        assert abs(part.BoundingBox().zmax-z)<1e-5
        # Check the full former LED bore and countersink are solid at every height.
        led=PARTS['D_STATUS']
        xc,yc,_=(np.array(led['min'])+np.array(led['max']))/2
        patch=cyl(xc,yc,CEILING,z,4.10)
        assert patch.cut(part).Volume()<1e-6
        check(part,expanded(led,.2),'clearance for RGB LED')
        check(part,cyl(*BOOT,6.2,30,1.40),'BOOT access')
        face_area=faces[0].Area()
        assert abs(part.intersect(box(-15,-15,z-.20,15,15,z+.10)).Volume()-.2*face_area)<1e-5
        results['flat_faces'][name]=dict(top_mm=z,planar_faces=1,openings=4,solid_roof_above_LED_mm=round(z-CEILING,3),area_mm2=round(face_area,3))
    # The alternative only removes material above the lower plane.
    assert low.cut(lid).Volume()<1e-5
    assert lid.cut(low).intersect(box(-15,-15,0,15,15,LOW_TOP-.001)).Volume()<1e-5
    print('One planar top, four openings per lid',results['flat_faces'],flush=True)
    for index,part in enumerate((base,lid)):
        bd=part.BoundingBox()
        assert abs(bd.xlen-WIDTH)<1e-5 and abs(bd.ylen-WIDTH)<1e-5
        assert part.cut(outline(WIDTH,WIDTH,CORNER,-9,15)).Volume()<1e-6
        check(part,box(-10.1,-10.1,4,10.1,10.1,5.6),'PCB worst lateral size')
    # Entire shaft-side stack and removal paths. USB guide spans solid upper
    # shell only. Model its section precisely and keep the larger rectangular
    # envelope for the tabs and anchors below it.
    for x,y in PORTS:
        check(lid,rr(*USB,9.24,24,x,y),'guide shape')
        # Nominal shoulder is level with the mouth. Re-run R5's deeper
        # tolerance envelopes on each lid and report any lost axial travel.
        check(lid,rr(13.2,8.60,.80,USB_MOUTH,33,x,y),'USB grip, nominal')
        check(lid,rr(13.6+.32,8.8+.32,.92,USB_MOUTH,33,x,y),'wide grip against stops, nominal')
        info=results['usb'][dict(zip(PORTS,['J_USB_PD','J_USB_DATA']))[(x,y)]]
        info['nominal_shoulder_gap_mm']=round(USB_MOUTH-TOP,3)
        info['deep_grip_tests']=[]
        for w,h,r,z in [(13.2,8.60,.80,12.56),(13.6,8.8,.92,12.46),(13.6+.32,8.8+.32,.92,12.46)]:
            grip=rr(w,h,r,z,33,x,y)
            clash=lid.intersect(grip)
            check(low,grip,'lower lid, full axial clearance')
            info['deep_grip_tests'].append(dict(shoulder_z_mm=z,swept_width_mm=w,
                flush_lid_interference_mm=round(clash.BoundingBox().zlen,3) if clash.Volume()>1e-6 else 0,
                low_lid_gap_mm=round(z-LOW_TOP,3)))
        print('USB extra-depth tests',info['deep_grip_tests'],flush=True)
        check(lid,box(x-4.85,y-2.2,4.6,x+4.85,y+2.2,8.91),'USB foot clearance')
    # Vertical extraction. A tabbed housing and jaw tips are tested with USB out.
    check(lid,rr(3.35,8.20,.26,6.9,35,*JST),'housing and tips')
    check(lid,cyl(*BOOT,6.2,30,1.40),'boot probe')
    plain=box(-9.04,-2.5,6.9,-6.24,2.5,11.90)
    for x,y in PORTS:check(plain,rr(13.2,8.6,.8,12.56,34,x,y),'plug coexistence')
    check(lid,plain,'JST connected')
    # Check every insertion depth. The only intended interference is in the
    # two spring pads on the Y faces. This check does not predict retention.
    motor=box(-MOTOR_WIDTH/2,-MOTOR_WIDTH/2,-40,MOTOR_WIDTH/2,MOTOR_WIDTH/2,0)
    pads=base.intersect(motor)
    assert len(pads.Solids())==2
    for pad in pads.Solids():
        bb=pad.BoundingBox()
        assert abs(bb.ylen-PRELOAD)<1e-5 and bb.zmax < -1.50 and bb.zmin > -SKIRT+.10
        assert abs(bb.xlen-PAD_WIDTH)<.00001
    # Slots run only above the grip pads. The two end anchors and a bridge
    # below each slot keep every grip band connected to the flange.
    for angle in (0,180):
        slot=box(-6.9,10.31,SLOT_CENTER-.34,6.9,11.6,SLOT_CENTER+.34)
        check(base,slot.rotate((0,0,0),(0,0,1),angle),'grip slot')
        for x in (-7.6,7.6):
            anchor=box(x-.10,10.55,-SKIRT+.1,x+.10,11.3,.1)
            assert anchor.rotate((0,0,0),(0,0,1),angle).cut(base).Volume()<1e-6
        bridge=box(-7.5,10.55,-SKIRT+.1,7.5,11.3,SLOT_CENTER-SLOT/2-.1)
        assert bridge.rotate((0,0,0),(0,0,1),angle).cut(base).Volume()<1e-6
    check(base,box(-16,-6.6,-40,-10.15,6.6,0),'lead exit')
    check(lid,box(-14.24,-2.1,-10,-13.04,2.1,18),'wire rise')
    check(base,box(-14.24,-2.1,-10,-13.04,2.1,18),'wire rise')
    for x,y in PORTS:
        grip=rr(13.6,8.8,.92,12.46,32,x,y)
        check(grip,cyl(*BOOT,6.21,24,1.4),'BOOT with grips')
        check(grip,box(-17,-1.95,11.9,-7.15,1.95,20),'wire bend')
    wires=json.loads((ROOT/'wire-route-reference.json').read_text())['points']
    # Sweep a bounding rectangle per chord, inflated for jacket, small
    # handling clearance and the sagitta of the nominal 3 mm bend.
    assert len(wires)==4
    for lead in wires:
        for start,end in zip(lead,lead[1:]):
            segment=box(*(np.minimum(start,end)-.54),*(np.maximum(start,end)+.54))
            if min(start[2],end[2])<0:check(base,segment,'cable vs base')
            if max(start[2],end[2])>1:check(lid,segment,'cable vs top')
    results['reference_wire_outer_height_mm']=round(max(p[2] for w in wires for p in w)+.4,2)
    results['housing_mm']=[WIDTH,DEPTH,TOP]
    results['supplementary_carriers']={}
    for w in [20.,20.15]:
        alt=load(f'carrier-{w:.2f}mm')
        check(alt,lid,'alternate carrier')
        # Above the motor seat all three carriers must be exactly alike.
        block=box(-16,-16,0.,16,16,6)
        upper_ref=base.intersect(block)
        upper_alt=alt.intersect(block)
        assert upper_ref.cut(upper_alt).Volume()<1e-5
        assert upper_alt.cut(upper_ref).Volume()<1e-5
        contact=alt.intersect(box(-w/2,-w/2,-40,w/2,w/2,0))
        assert len(contact.Solids())==2
        for c in contact.Solids():
            bb=c.BoundingBox()
            assert abs(bb.ylen-PRELOAD)<1e-5 and bb.zmax < -1.50 and bb.zmin > -SKIRT+.10
        results['supplementary_carriers'][str(w)]={'pads':2,'free_gap_mm':round(w-2*PRELOAD,3),'overlap_per_pad_mm':PRELOAD}
    results.update(spring_fit=dict(measured_target_width_mm=MOTOR_WIDTH,free_gap_mm=2*FREE,
        contact_interference_per_side_mm=PRELOAD,contact_regions=len(pads.Solids()),skirt_depth_mm=SKIRT,band_span_mm=SPRING_WIDTH,pad_width_mm=PAD_WIDTH,
        preload_and_retention_verified=False))
    for x,y in HOLES:
        check(base,cyl(x,y,-16,2.8,3.40),'screwdriver and head path')
        check(base,cyl(x,y,-16,4.2,1.4),'screw shaft')
        check(lid,cyl(x,y,4.,7.80,1.4),'screw to insert')
        check(lid,cyl(x,y,-6,5.6,4.0),'heat-set tip approach')
        check(lid,cyl(x,y,5.6,8.6,PILOT-.01),'insert pilot')
    print('Ports, PCB, mounting hardware access, service paths and motor checked',flush=True)
    # A calibrated edge stop absorbs relative board displacement. At the
    # full nominal shift the metal should still have clearance on both axes.
    for x,y in PORTS:
        check(lid,rr(8.94+.32,3.16+.32,1.24,9.25,13.06,x,y),'board at stops')
    assert lid.isInside((0,0,TOP-.01)) and not lid.isInside((0,0,TOP+.01))
    for y in [-11.44,11.44]:
        check(lid,box(-7.39,y-.1,TOP+.01,7.39,y+.1,TOP+.1),'open ends')

    assert lid.isInside((11.3,0,TOP-.01)) and not lid.isInside((11.3,0,TOP+.01))
    results['gaps_mm']={}
    for n,r in PARTS.items():
        a,b=np.array(r['min']),np.array(r['max'])
        # With the cover raised or PCB descending, a collision can occur at any z.
        check(base,box(*(a-.2),*(b+[.2,.2,24])),n+' lowering PCB')
        if n.startswith('J_USB'):
            results['gaps_mm'][n]=results['usb'][n]['profile_gap_mm']
            continue
        check(lid,box(*(a-[.2,.2,24]),*(b+.2)),n+' lowering cover')
        results['gaps_mm'][n]=min(base.distance(expanded(r)),lid.distance(expanded(r)))
        if r['layer']=='bottom' and n!='U_ENC':check(expanded(r,.2),cyl(0,0,0,2.94,3.),n+' shaft ref')
    check(base,cyl(0,0,0,2.94,3.),'axis')
    assert len(results['gaps_mm'])==50
    results.update(dict(PCB_electrical_input=BOARD['circuit_sha256'],components=50,minimum_gap_mm=min(results['gaps_mm'].values()),
        upper_usb_recess_nominal_mm=round(TOP-13.06,3),grip_reference_mm=[13.2,8.6],max_grip_checked_mm=[13.6,8.8],rear_interface='4 mm skirt with opposed horizontal grip bands, fit and pull tests pending',
        screw_thread_overlap_mm=2.1,case_approach_checked=True,PCB_approach_checked=True))
    (ROOT/'fit-results.json').write_text(json.dumps(results,indent=2))
    print('All 50 passed',results['minimum_gap_mm'])
if __name__=='__main__':run()
