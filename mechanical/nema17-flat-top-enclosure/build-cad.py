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
POWER_LED_CORNER_CHAMFER = 0.3  # retain the roof web next to D_PWR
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

# ---- indicator LEDs: through-holes in the roof and the −X wall ---------------
LEDS = ("D_PWR", "D_STATUS")   # green power LED, RGB status LED
LED_HOLE_D = 1.5

# Optional r5 cover for a clear M2 x 8 round-head status indicator.
# Drill and tap the printed pilot. The 8 mm is measured below the flat seat.
STATUS_PILOT_D = 1.6
STATUS_SCREW_D = 2.0
STATUS_SCREW_LENGTH = 8.0
STATUS_HEAD_D = 3.6
STATUS_HEAD_H = 1.6
STATUS_POCKET_D = STATUS_HEAD_D + 2 * 0.3
STATUS_POCKET_DEPTH = STATUS_HEAD_H + 0.2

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
    """(x, y, top of the LED body) for each indicator LED."""
    out = []
    for name in LEDS:
        lo, hi = ENV[name]["min"], ENV[name]["max"]
        out.append(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]))
    return out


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


def cover_top(status_screw):
    # Keep the indicator bearing face at the r5 roof plane so the screw
    # cannot reach the LED. The four M3 seats stay at their original Z.
    return TOP + SINGLE_SHELL_SEAT_RISE + (STATUS_POCKET_DEPTH if status_screw else 0)


def build_enclosure(status_screw=False):
    top, seat_z = cover_top(status_screw), SEAT_Z + SINGLE_SHELL_SEAT_RISE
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
    for name, (x, y, z) in zip(LEDS, led_axes()):
        if status_screw and name == "D_STATUS":
            shell = shell.cut(cyl(STATUS_PILOT_D, z, top + 1, x, y))
            shell = shell.cut(cyl(STATUS_POCKET_D, top - STATUS_POCKET_DEPTH, top + 1, x, y))
        else:
            shell = shell.cut(cyl(LED_HOLE_D, z, top + 1, x, y))
        shell = shell.cut(side_led_bore(y, SIDE_LED_D, -30, -HALF_X + 1))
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
def check_status_screw(enclosure, x, y, z, top):
    seat = top - STATUS_POCKET_DEPTH
    tip = seat - STATUS_SCREW_LENGTH
    assert tip - z >= 0.5, "status screw too close to LED"
    assert seat + STATUS_HEAD_H < top, "status screw above roof"
    pocket = cyl(STATUS_POCKET_D - 0.01, seat, top + 1, x, y)
    assert enclosure.intersect(pocket).Volume() < 1e-6, "status counterbore"
    # Check a full annulus beneath the head, including the stock for tapping.
    stock = cyl(STATUS_POCKET_D, CEILING, seat, x, y).cut(
        cyl(STATUS_PILOT_D + 0.01, CEILING - 1, seat + 1, x, y))
    assert stock.cut(enclosure).Volume() < 1e-6, "status screw seat"
    # Use the major diameter for clearance throughout the drop and slide.
    shaft = cyl(STATUS_SCREW_D, tip, seat, x, y)
    for name, path in assembly_paths(FIT):
        assert shaft.intersect(path).Volume() < 1e-6, ("status screw sweep", name)


def check(spacer, enclosure, status_screw=False):
    top, seat_z = cover_top(status_screw), SEAT_Z + SINGLE_SHELL_SEAT_RISE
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
    for name, (x, y, z) in zip(LEDS, led_axes()):
        pilot_d = rim_d = LED_HOLE_D
        if status_screw and name == "D_STATUS":
            pilot_d, rim_d = STATUS_PILOT_D, STATUS_POCKET_D
            check_status_screw(enclosure, x, y, z, top)
        # clear line of sight from the LED body straight up through the roof
        assert enclosure.intersect(cyl(pilot_d - 0.02, z, top + 1, x, y)).Volume() < 1e-6, ("led", x, y)
        # and plastic all the way round the hole where it leaves the top face
        for a in range(0, 360, 15):
            r = rim_d / 2 + 0.2
            probe = cyl(0.1, top - 0.3, top - 0.1, x + r * math.cos(math.radians(a)), y + r * math.sin(math.radians(a)))
            assert abs(enclosure.intersect(probe).Volume() - probe.Volume()) < 1e-7, ("led rim", x, y, a)
        # A clear bore through the wall with an unbroken annulus on both sides.
        outer, inner = -(HALF_X + D_OUT) + 0.01, -(HALF_X + D_IN) - 0.01
        bore = side_led_bore(y, SIDE_LED_D - 0.02, outer - 1, inner + 0.02)
        assert enclosure.intersect(bore).Volume() < 1e-6, ("side LED bore", x, y)
        sight = side_led_bore(y, 0.5, outer - 1, x)
        assert enclosure.intersect(sight).Volume() < 1e-6, ("side LED", x, y)
        rim = side_led_bore(y, SIDE_LED_D + 0.4, outer, inner).cut(
            side_led_bore(y, SIDE_LED_D + 0.02, outer, inner))
        assert rim.cut(enclosure).Volume() < 1e-6, ("side LED rim", x, y)
    assert not problems, problems
    # the top face is one flat plane apart from the four pockets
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


def export_single_shell(status_screw=False):
    tray = build_inset_tray()
    shell = build_enclosure(status_screw)
    check(tray, shell, status_screw)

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
    revision = "r5-m2" if status_screw else "r5"
    assembly = cq.Assembly(name="NEMA17 single-shell enclosure")
    for name, rev, solid, color in (("cover", revision, shell, (0.19, 0.23, 0.28)),
                                         ("tray", "r3", tray, (0.25, 0.29, 0.33))):
        stem = str(OUT / f"tscircuit-nema17-single-shell-{name}-{rev}")
        cq.exporters.export(solid, stem + ".step")
        cq.exporters.export(solid, stem + ".stl", tolerance=0.02, angularTolerance=0.1)
        assembly.add(solid, name=name, color=cq.Color(*color))
    assembly.export(str(OUT / f"tscircuit-nema17-single-shell-assembly-{revision}.step"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--single-shell", action="store_true", help="build the full-height shell and inset tray")
    parser.add_argument("--status-screw", action="store_true",
                        help="recess a clear M2 x 8 round head above the status LED")
    args = parser.parse_args()
    export_single_shell(args.status_screw)


if __name__ == "__main__":
    main()
