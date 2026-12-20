"""Spacer tray + flat-top cover for imrishabh18/rp2040-motor-controller v1.0.58.

All dimensions mm. Assembly frame: PCB origin at the motor axis, Z=0 on the
motor's rear plane, +Z away from the motor. USB-C ports face +Y, the JST PH
motor connector faces +X.

    python mechanical/nema17-flat-top-enclosure/build-cad.py

Writes validated STEP and STL exports to the ignored models/ folder.
"""
import argparse
import json
import math
import pathlib

import cadquery as cq

ROOT = pathlib.Path(__file__).resolve().parent
OUT = ROOT / "models"
OUT.mkdir(exist_ok=True)

# ---- stack (matches the v4 NEMA17 enclosure, so the same bolts fit) ----------
BASE_HEIGHT = 3.4        # motor rear plane -> PCB underside
FLOOR = 1.0              # insulating floor between motor end cap and PCB
PCB_T = 1.6
PCB_BOTTOM = BASE_HEIGHT
PCB_TOP = PCB_BOTTOM + PCB_T
ROOF = 1.4
ROOF_GAP = 0.4           # over the tallest part (J1, 5.5 mm)
SEAT_Z = 8.6             # screw head seat above the motor rear plane (same as v4)

# ---- shell -------------------------------------------------------------------
EDGE_GAP = 0.3           # PCB edge -> inner wall
WALL = 1.2
TOP_CHAMFER = 0.5

# ---- fasteners (M3 socket cap, 31 mm pattern) --------------------------------
PITCH = 31.0
BORE_D = 3.6
HEAD_POCKET_D = 6.6
HEAD_ENTRY_CHAMFER = 0.8  # 45 degree lead-in at the outside face
POWER_LED_CORNER_CHAMFER = 0.3  # preserve the R5 mounting pockets
POST_D = 8.4
POST_FOOT_D = 6.4        # the board keeps a 6.5 mm circle clear around each bolt
POST_FOOT_H = 1.8        # foot height, clears every small part near the bolts
ROTOR_CLEARANCE_D = 22.6

# ---- board outline: 42.30 x 42.32 octagon, R3 at every vertex -----------------
HALF_X = 21.15
HALF_Y = 21.16
CHAMFER_C = 36.81        # corner flats lie on |x| + |y| = CHAMFER_C
OUTLINE_R = 3.0

# ---- connectors ---------------------------------------------------------------
CLEAR = 0.3              # around component envelopes
# The published 3D model of J1 sits 2.5 mm outboard of its own solder pads.
# The pads decide where the real part lands, so shift the envelope back.
J1_MODEL_DX = -2.5

VENTS = False            # True adds v4-style slots on the -X and -Y walls

# ---- one open pilot over D_STATUS, all other LED locations solid ------------
LEDS = ("D_PWR", "D_STATUS")   # green power LED, RGB status LED
OLD_POWER_HOLE_D = 1.5  # used only to check closure
M2_LENGTH = 6.0  # under the head
HEAD_D, HEAD_HEIGHT = 4.0, 1.6  # maximum intended clear M2 pan head
RECESS_D, RECESS_DEPTH = 4.6, 1.9
PIPE_D, PIPE_LENGTH = 2.0, 8.0  # Bivar PLPC2-8MM
SINK_DEPTH = 0.2  # 60 degree included angle
WINDOW_D, WINDOW_DEPTH = 3.4, 0.30  # one H2S first layer, 0.8 mm overlap per side
M2_PILOT_D = 1.8  # straight, unthreaded through the roof

# The cover lowers offset toward USB, slides rearward, then seats on the PCB.
SINGLE_SHELL_SEAT_RISE = 2.0  # shorten 45 mm bolt projection into the motor
SHELL_BOTTOM = 0.15         # stand clear of the motor so the screw posts seat first
SIDE_LED_D = 3.0
SIDE_LED_Z = PCB_TOP + SIDE_LED_D / 2

D_IN = EDGE_GAP
D_OUT = EDGE_GAP + WALL
HOLES = [(sx * PITCH / 2, sy * PITCH / 2) for sx in (-1, 1) for sy in (-1, 1)]


def load_envelopes():
    env = json.loads((ROOT / "component-envelopes-v1.0.58.json").read_text())
    for e in env:
        # GLB frame has the PCB mid-plane at z=0; move to the assembly frame.
        dz = PCB_BOTTOM + PCB_T / 2
        dx = J1_MODEL_DX if e["name"] == "J1" else 0.0
        e["min"] = [e["min"][0] + dx, e["min"][1], e["min"][2] + dz]
        e["max"] = [e["max"][0] + dx, e["max"][1], e["max"][2] + dz]
        # Shell stakes sit inside the board thickness (0.85 mm deep). The part
        # of each shell that overhangs the board edge starts at the PCB top.
        if e["name"] in ("J_USB", "J_MOTOR_USB"):
            e["min"][2] = PCB_TOP
    return {e["name"]: e for e in env}


ENV = load_envelopes()
TALLEST = max(e["max"][2] for e in ENV.values())
CEILING = TALLEST + ROOF_GAP
TOP = CEILING + ROOF


def box(x0, x1, y0, y1, z0, z1):
    return cq.Workplane("XY").box(x1 - x0, y1 - y0, z1 - z0, centered=False).translate((x0, y0, z0)).val()


def cyl(d, z0, z1, x=0.0, y=0.0):
    return cq.Solid.makeCylinder(d / 2, z1 - z0, cq.Vector(x, y, z0))


def outline(d, z0, z1):
    """Board outline grown by d, extruded z0..z1."""
    hx, hy, c = HALF_X + d, HALF_Y + d, CHAMFER_C + d * math.sqrt(2)
    pts = [(c - hy, hy), (hx, c - hx), (hx, -(c - hx)), (c - hy, -hy),
           (-(c - hy), -hy), (-hx, -(c - hx)), (-hx, c - hx), (-(c - hy), hy)]
    return (cq.Workplane("XY").polyline(pts).close().extrude(z1 - z0)
            .edges("|Z").fillet(OUTLINE_R + d).translate((0, 0, z0)))


def corner_boss(x, y, z0, z1):
    """Round boss around a bolt, extended into the corner so no sliver gap is
    left between it and the wall."""
    s = 1 / math.sqrt(2)
    ux, uy = math.copysign(s, x), math.copysign(s, y)
    boss = cyl(POST_D, z0, z1, x, y).fuse(cyl(POST_D, z0, z1, x + 0.9 * ux, y + 0.9 * uy))
    return boss.intersect(outline(D_IN + 0.3, z0, z1).val())


def env_box(name, clearance):
    lo, hi = ENV[name]["min"], ENV[name]["max"]
    return box(lo[0] - clearance, hi[0] + clearance, lo[1] - clearance, hi[1] + clearance,
               lo[2] - clearance, hi[2] + clearance)


USB_NAMES = ("J_USB", "J_MOTOR_USB")
USB = [ENV[name] for name in USB_NAMES]
USB_MOUTH_Y = max(e["max"][1] for e in USB)
WALL_IN_Y = HALF_Y + D_IN


# TYPE-C-31-M-12 front section from C165948, in the PCB v1.0.58 model.
USB_NOSE_W, USB_NOSE_H, USB_NOSE_R = 8.94, 3.202, 1.0
USB_CENTER_Z = PCB_TOP + 1.65
USB_FACE_Y = WALL_IN_Y + 1.0
ASSEMBLY_SLIDE = 1.0
SLIDE_ABOVE_SEAT = 0.15
FIT = 0.25
JST_PLUG_W, JST_PLUG_H = 9.8, 4.5  # JST PHR-4 housing
JST_CENTER_Y = (ENV["J1"]["min"][1] + ENV["J1"]["max"][1]) / 2
JST_CENTER_Z = PCB_TOP + 2.75


def usb_profile(port, gap, y0, y1):
    cx = (port["min"][0] + port["max"][0]) / 2
    w, h = USB_NOSE_W + 2*gap, USB_NOSE_H + 2*gap
    return (cq.Workplane("XZ").center(cx, USB_CENTER_Z).rect(w, h)
            .extrude(-(y1-y0)).edges("|Y").fillet(USB_NOSE_R + gap)
            .translate((0, y0, 0)).val())


def usb_body_box(port, gap, bottom):
    # End the body box behind the face reinforcement, where the measured nose begins.
    return box(port["min"][0]-gap, port["max"][0]+gap, port["min"][1]-gap,
               HALF_Y-0.40, bottom, port["max"][2]+gap)


def jst_plug_path(gap):
    return box(HALF_X - 1, 30, JST_CENTER_Y - JST_PLUG_W/2 - gap,
               JST_CENTER_Y + JST_PLUG_W/2 + gap, JST_CENTER_Z - JST_PLUG_H/2 - gap,
               JST_CENTER_Z + JST_PLUG_H/2 + gap)


def led_axes():
    """(name, x, y, top of the LED body) for each indicator LED."""
    for name in LEDS:
        lo, hi = ENV[name]["min"], ENV[name]["max"]
        yield name, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]


def build_inset_tray():
    tray = outline(0, 0, FLOOR).val()
    for x, y in HOLES:
        foot = corner_boss(x, y, 0, BASE_HEIGHT).intersect(outline(0, 0, BASE_HEIGHT).val())
        tray = tray.fuse(foot).cut(cyl(BORE_D, -1, BASE_HEIGHT+1, x, y))
    tray = tray.cut(cyl(ROTOR_CLEARANCE_D, -1, FLOOR+1))
    for name, e in ENV.items():
        if e["min"][2] < PCB_BOTTOM:
            tray = tray.cut(env_box(name, CLEAR))
    return tray.clean()


def side_led_bore(y, diameter, x0, x1):
    return cq.Solid.makeCylinder(diameter / 2, x1 - x0,
                                 cq.Vector(x0, y, SIDE_LED_Z), cq.Vector(1, 0, 0))


def status_cut(part, x, y, top, kind):
    """Cut from outside the roof. The window sits over an open light path."""
    diameter = PIPE_D if kind == "press-fit" else M2_PILOT_D
    part = part.cut(cyl(diameter, top - 4, top + 1, x, y))
    if kind == "press-fit":
        radius = diameter / 2
        sink = cq.Solid.makeCone(radius, radius + SINK_DEPTH * math.tan(math.radians(30)),
                                 SINK_DEPTH, cq.Vector(x, y, top - SINK_DEPTH))
        return part.cut(sink)
    if kind == "window":
        return part.cut(cyl(WINDOW_D, top - WINDOW_DEPTH, top + 1, x, y))
    assert kind == "bolt"
    return part.cut(cyl(RECESS_D, top - RECESS_DEPTH, top + 1, x, y))


def build_enclosure():
    top, seat_z = TOP + SINGLE_SHELL_SEAT_RISE, SEAT_Z + SINGLE_SHELL_SEAT_RISE
    bottom = SHELL_BOTTOM
    outer = outline(D_OUT, bottom, top).faces(">Z").edges().chamfer(TOP_CHAMFER).val()
    # Extend the wall opposite USB through both rear corners for the slide.
    rear = outer.translate((0, -ASSEMBLY_SLIDE, 0)).cut(outer.translate((0, 0.20, 0)))
    shell = outer.fuse(rear.intersect(box(-30, 30, -30, 0, -1, top + 1)))
    shell = shell.cut(outline(D_IN, bottom - 1, CEILING).val())
    # A single flat cable landing avoids the shared external pocket. Reinforce
    # the upper lip behind the receptacles, above the PCB insertion envelope.
    shell = shell.cut(box(-13.5, 14.5, USB_FACE_Y, 30, -1, top+1))
    shell = shell.fuse(box(-13, 14, HALF_Y-0.35, USB_FACE_Y, USB_CENTER_Z, CEILING+0.1))
    step = PCB_TOP + POST_FOOT_H
    flare = (POST_D - POST_FOOT_D) / 2
    for x, y in HOLES:
        shell = shell.fuse(corner_boss(x, y, step, CEILING + 0.2))
        shell = shell.fuse(cyl(POST_FOOT_D, PCB_TOP, step + 0.1, x, y))
        # 45 degree flare from the foot up to the full post
        shell = shell.fuse(cq.Solid.makeCone(POST_FOOT_D / 2, POST_D / 2, flare, cq.Vector(x, y, step - flare)))
    for x, y in HOLES:
        shell = shell.cut(cyl(BORE_D, PCB_TOP - 1, top + 1, x, y))
        shell = shell.cut(cyl(HEAD_POCKET_D, seat_z, top + 1, x, y))
        pocket_radius = HEAD_POCKET_D / 2
        chamfer = POWER_LED_CORNER_CHAMFER if x < 0 < y else HEAD_ENTRY_CHAMFER
        shell = shell.cut(cq.Solid.makeCone(
            pocket_radius, pocket_radius + chamfer, chamfer,
            cq.Vector(x, y, top - chamfer),
        ))
    for port in USB:
        shell = shell.cut(usb_body_box(port, CLEAR, bottom-1))
        shell = shell.cut(usb_profile(port, FIT, HALF_Y-1, 30))
    shell = shell.cut(jst_plug_path(CLEAR))
    if VENTS:
        for t in (-10, -5, 0, 5, 10):
            shell = shell.cut(box(-30, -HALF_X + 1, t - 0.6, t + 0.6, PCB_TOP + 1.6, PCB_TOP + 5.0))
            shell = shell.cut(box(t - 0.6, t + 0.6, -30, -HALF_Y + 1, PCB_TOP + 1.6, PCB_TOP + 5.0))
    # Local reliefs so posts and walls stay CLEAR away from every part.
    for name, e in ENV.items():
        if name in USB_NAMES or e["max"][2] <= PCB_TOP + 1e-6:
            continue
        tool = env_box(name, CLEAR)
        vol = shell.intersect(tool).Volume()
        if vol > 1e-6:
            shell = shell.cut(tool)
    for _, path in assembly_paths(FIT):
        if shell.intersect(path).Volume() > 1e-7:
            shell = shell.cut(path)
    return shell.clean()


# ================================== checks ====================================
def check(spacer, enclosure, kind):
    top, seat_z = TOP + SINGLE_SHELL_SEAT_RISE, SEAT_Z + SINGLE_SHELL_SEAT_RISE
    pcb = outline(0, PCB_BOTTOM, PCB_TOP).val()
    problems = []
    for label, solid in (("spacer", spacer), ("enclosure", enclosure)):
        assert solid.isValid(), label
        assert len(solid.Solids()) == 1, (label, "pieces", len(solid.Solids()))
        if solid.intersect(pcb).Volume() > 1e-4:
            problems.append((label, "PCB", round(solid.intersect(pcb).Volume(), 4)))
        for name in ENV:
            if name in USB_NAMES:
                # The nose enters the wall with its measured rounded profile.
                # Keep the conservative box for the inboard body.
                e = ENV[name]
                back = usb_body_box(e, FIT, e["min"][2]-FIT)
                tool = back.fuse(usb_profile(e, FIT-0.01, HALF_Y-0.40, USB_MOUTH_Y+FIT))
            else:
                tool = env_box(name, CLEAR - 0.05)
            v = solid.intersect(tool).Volume()
            if v > 1e-4:
                problems.append((label, name, round(v, 4)))
        for x, y in HOLES:
            assert solid.intersect(cyl(BORE_D - 0.02, -5, 30, x, y)).Volume() < 1e-6, (label, "bore", x, y)
    assert spacer.intersect(enclosure).Volume() < 1e-6, "parts overlap"
    for x, y in HOLES:
        head = cyl(HEAD_POCKET_D - 0.02, seat_z + 0.01, top + 1, x, y)
        assert enclosure.intersect(head).Volume() < 1e-6, ("head pocket", x, y)
        # the seat ring under the head must be solid plastic
        for a in range(0, 360, 30):
            px, py = x + 2.4 * math.cos(math.radians(a)), y + 2.4 * math.sin(math.radians(a))
            probe = cyl(0.1, seat_z - 0.25, seat_z - 0.05, px, py)
            assert abs(enclosure.intersect(probe).Volume() - probe.Volume()) < 1e-7, ("seat", x, y, a)
    assert spacer.intersect(cyl(ROTOR_CLEARANCE_D - 0.02, -1, 30)).Volume() < 1e-6
    outer, inner = -(HALF_X + D_OUT) + 0.01, -(HALF_X + D_IN) - 0.01
    for name, x, y, z in led_axes():
        wall = side_led_bore(y, SIDE_LED_D, outer, inner)
        assert wall.cut(enclosure).Volume() < 1e-6, ("closed side", name)
        if name == "D_PWR":
            cap = cyl(OLD_POWER_HOLE_D, CEILING, top, x, y)
            assert cap.cut(enclosure).Volume() < 1e-6, "closed power indicator"
            continue
        if kind == "bolt":
            seat = top - RECESS_DEPTH
            assert RECESS_DEPTH - HEAD_HEIGHT >= 0.29 and RECESS_D - HEAD_D >= 0.59
            assert seat - CEILING >= 1.49
            pocket_d, shaft_d, tip_z = RECESS_D, M2_PILOT_D, seat - M2_LENGTH
        elif kind == "window":
            seat = top - WINDOW_DEPTH
            pocket_d, shaft_d, tip_z = WINDOW_D, M2_PILOT_D, CEILING
        else:
            seat = top - SINK_DEPTH
            pocket_d, shaft_d, tip_z = PIPE_D, PIPE_D, top - PIPE_LENGTH
        assert cyl(pocket_d, seat, top + 1, x, y).intersect(enclosure).Volume() < 1e-6
        pilot = cyl(shaft_d, z, top + 1, x, y)
        assert pilot.intersect(enclosure).Volume() < 1e-6, "blocked pilot"
        land = cyl(pocket_d + 0.4, CEILING, seat, x, y).cut(pilot)
        assert land.cut(enclosure).Volume() < 1e-6, "seat and pilot wall"
        if kind == "window":
            continue
        assert tip_z - z >= 0.9, "LED clearance"
        shaft = cyl(2, tip_z, CEILING, x, y)
        assert shaft.intersect(enclosure).Volume() < 1e-6, ("light pipe", kind)
        for ref in ENV:
            assert shaft.intersect(env_box(ref, CLEAR)).Volume() < 1e-6, (kind, ref)
    assert not problems, problems
    # the top face is one flat plane apart from the four pockets and pilot
    top_faces = [f for f in enclosure.Faces() if abs(f.Center().z - top) < 1e-6 and f.geomType() == "PLANE"]
    assert len(top_faces) == 1, len(top_faces)
    return top_faces[0].Area()


def assembly_paths(gap):
    """Swept clearance in the cover frame during lowering, sliding and seating."""
    below = SHELL_BOTTOM - 1
    slide = ASSEMBLY_SLIDE
    lift = SLIDE_ABOVE_SEAT
    pcb = outline(gap, below, PCB_TOP).val()
    center = box(-HALF_X - gap, HALF_X + gap, -slide, 0, below, PCB_TOP)
    yield "board and spacer", pcb.fuse(pcb.translate((0, -slide, 0)), center)

    for name, part in ENV.items():
        lo, hi = part["min"], part["max"]
        x0, x1 = lo[0] - gap, hi[0] + gap
        y0, y1 = lo[1] - gap - slide, hi[1] + gap
        if name in USB_NAMES:
            # The lower rim passes in front of the metal nose on the drop.
            # It then slides over the rounded section before the feet seat.
            back = HALF_Y - 0.40
            yield name, box(x0, x1, y0, back, below, hi[2] + gap)
            yield name, box(x0, x1, back - slide, y1 - slide, below, hi[2] + gap)
            nose = usb_profile(part, gap, back - slide, y1)
            yield name, nose.translate((0, 0, -lift))
            yield name, nose
        else:
            yield name, box(x0, x1, y0, y1 - slide, below, hi[2] + gap - lift)
            yield name, box(x0, x1, y0, y1, lo[2] - gap - lift, hi[2] + gap)


def export_single_shell():
    tray = build_inset_tray()
    blank = build_enclosure()
    top = TOP + SINGLE_SHELL_SEAT_RISE
    (x, y), = [(x, y) for name, x, y, _ in led_axes() if name == "D_STATUS"]
    shells = {}
    for kind in ("bolt", "press-fit", "window"):
        shell = status_cut(blank, x, y, top, kind).clean()
        check(tray, shell, kind)
        shells[kind] = shell

    # The uncut blank is the worst case for cable and assembly clearance.
    shell = blank

    for name, path in assembly_paths(FIT - 0.015):
        assert shell.intersect(path).Volume() < 1e-6, ("assembly path", name)
    assert tray.BoundingBox().zmax < BASE_HEIGHT + 1e-4, "spacer height"
    for port in USB:
        cx = (port["min"][0] + port["max"][0]) / 2
        overmold = box(cx-6.35, cx+6.35, USB_FACE_Y+0.01, 32,
                       USB_CENTER_Z-3.9, USB_CENTER_Z+3.9)
        for part in (shell, tray):
            assert part.intersect(overmold).Volume() < 1e-6, "USB plug shoulder"
    for part in (shell, tray):
        assert part.intersect(jst_plug_path(CLEAR-0.01)).Volume() < 1e-6, "JST plug path"

    def roof_down(solid):
        return solid.rotate((0, 0, 0), (1, 0, 0), 180).translate((0, 0, top))

    assembly = cq.Assembly(name="NEMA17 single-shell enclosure")
    for name, revision, solid, color in (("cover", "r5", shells["bolt"], (0.19, 0.23, 0.28)),
                                         ("tray", "r3", tray, (0.25, 0.29, 0.33))):
        stem = str(OUT / f"tscircuit-nema17-single-shell-{name}-{revision}")
        cq.exporters.export(solid, stem + ".step")
        printable = roof_down(solid) if name == "cover" else solid
        cq.exporters.export(printable, stem + ".stl", tolerance=0.02,
                            angularTolerance=0.05 if name == "cover" else 0.1)
        assembly.add(solid, name=name, color=cq.Color(*color))
    assembly.export(str(OUT / "tscircuit-nema17-single-shell-assembly-r5.step"))

    press = shells["press-fit"]
    cq.exporters.export(press, str(OUT / "r5-press-fit.step"))
    window = cyl(WINDOW_D, top - WINDOW_DEPTH, top, x, y)
    assert shells["window"].intersect(window).Volume() < 1e-6
    assert len(shells["window"].fuse(window).Solids()) == 1
    for name, solid in (("press-fit", press), ("shell", shells["window"]), ("window", window)):
        cq.exporters.export(roof_down(solid), str(OUT / f"r5-{name}.stl"),
                            tolerance=0.02, angularTolerance=0.05)

    coupon = box(-10, 10, -5, 5, CEILING, top)
    for cx, kind in ((-5, "bolt"), (5, "press-fit")):
        coupon = status_cut(coupon, cx, 0, top, kind)
    cq.exporters.export(roof_down(coupon), str(OUT / "r5-fit-test.stl"), angularTolerance=0.05)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--single-shell", action="store_true", help="build the full-height shell and inset tray")
    parser.parse_args()
    export_single_shell()


if __name__ == "__main__":
    main()
