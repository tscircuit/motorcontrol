"""Build the three-piece PETG enclosure from the released r1 tray and r2 cover."""

import argparse
import json
import math
from pathlib import Path
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import cadquery as cq


ROOT = Path(__file__).resolve().parent
ASSETS = ROOT.parents[1] / "dist/assets/nema17-flat-top-enclosure"
OUT = ROOT / "models/split-face"
PREFIX = "tscircuit-nema17-split-face-r4"
TRAY = "tscircuit-nema17-flat-top-spacer-r1"
LAYER = 0.08
FACE = 4 * LAYER
WHITE = 5 * LAYER
BORDER = 1.20
CUP_R = 4.10
RADIAL_PLAY = 0.25
SEAT_FLOOR = 0.80


def cylinder(x, y, radius, bottom, top):
    return cq.Solid.makeCylinder(radius, top - bottom, cq.Vector(x, y, bottom))


def partition(cover, report):
    top_face, = cq.Workplane(obj=cover).faces(">Z").vals()
    top = top_face.Center().z
    split = top - FACE
    screws = report["screws"]
    foot = screws["head_seat_z_mm"] - SEAT_FLOOR
    half_pitch = screws["pattern_mm"] / 2
    bolts = [(x, y) for x in (-half_pitch, half_pitch) for y in (-half_pitch, half_pitch)]
    # A flat cut alone would leave four holes larger than the bolt heads.
    # Each cup belongs to the face, including the floor that the head bears on.
    upper = cq.Solid.makeBox(60, 60, 2, cq.Vector(-30, -30, split))
    cups = [cylinder(x, y, CUP_R, foot, top + 1) for x, y in bolts]
    sockets = [cylinder(x, y, CUP_R + RADIAL_PLAY, foot, top + 1) for x, y in bolts]
    face = cover.intersect(upper.fuse(*cups)).clean()
    carrier = cover.cut(upper, *sockets).clean()

    # Offset the *finished flat face* inside its edge chamfer. Keep solid black
    # bezels around the spacer sockets and the two unobstructed LED sight lines.
    outline, = top_face.outerWire().offset2D(-BORDER)
    white = cq.Solid.extrudeLinear(outline, [], (0, 0, -WHITE)).translate((0, 0, -FACE))
    keepouts = [(x, y, CUP_R + RADIAL_PLAY) for x, y in bolts]
    keepouts += [(led["x_mm"], led["y_mm"], led["diameter_mm"] / 2) for led in report["led_holes"]]
    white = white.cut(*(cylinder(x, y, r + BORDER, split - WHITE - 1, top + 1)
                        for x, y, r in keepouts)).clean()
    black = carrier.cut(white).clean()

    for name, part in (("face", face), ("black spacer body", black), ("white inlay", white)):
        assert part.isValid() and len(part.Solids()) == 1, name
    assert white.cut(carrier).Volume() < 1e-6
    assert abs(black.Volume() + white.Volume() - carrier.Volume()) < 1e-5
    assembled = carrier.fuse(face).clean()
    assert assembled.isValid() and len(assembled.Solids()) == 1
    # The closed assembly fits inside the released cover, so its PCB, port
    # and LED clearances carry over. Every path to white crosses black first.
    for part in (face, carrier):
        assert part.cut(cover).Volume() < 1e-6
    assert face.intersect(carrier).Volume() < 1e-6
    assert abs(assembled.Volume() - face.Volume() - carrier.Volume()) < 1e-5
    clearance = min(s.distance(w) for s in assembled.Shells() for w in white.Shells())
    assert math.isclose(clearance, FACE, abs_tol=1e-6), clearance
    # Check full annuli, not just the screw centreline: the face owns the
    # bearing surface, and the spacer post supports its floor across the head.
    for x, y in bolts:
        def bearing_ring(z):
            return cylinder(x, y, 2.75, z, z + 0.1).cut(cylinder(x, y, 1.81, z - 1, z + 1))
        assert bearing_ring(screws["head_seat_z_mm"] - 0.11).cut(face).Volume() < 1e-6
        assert bearing_ring(foot - 0.11).cut(black).Volume() < 1e-6
    return face, black, white, top


def read_preset(profiles, kind, name):
    preset = json.loads((profiles / kind / (name + ".json")).read_text())
    parent = preset.pop("inherits", None)
    settings = read_preset(profiles, kind, parent) if parent else {}
    for included in preset.pop("include", []):
        settings.update(read_preset(profiles, kind, included))
    return settings | preset


def export_stl(shape, path):
    cq.exporters.export(shape, str(path), tolerance=0.02, angularTolerance=0.1)


def name_print_objects(project, temporary_copy):
    # Bambu's assemble-list exporter names the objects assemble_1, assemble_2…
    # Preserve its meshes, transforms and filament assignments on reimport.
    object_names = {
        "Top face.stl": "Top face", TRAY + ".stl": "Spacer tray r1",
        "Top spacer - black.stl": "Top spacer", "Top spacer - white.stl": "Top spacer",
    }
    with ZipFile(project) as source, ZipFile(temporary_copy, "w") as destination:
        for entry in source.infolist():
            data = source.read(entry)
            if entry.filename == "Metadata/model_settings.config":
                config = ET.fromstring(data)
                for obj in config.findall("object"):
                    parts = obj.findall("part")
                    filenames = [p.find("metadata[@key='source_file']").get("value") for p in parts]
                    name, = {object_names[f] for f in filenames}
                    obj.find("metadata[@key='name']").set("value", name)
                    for part, filename in zip(parts, filenames):
                        part.find("metadata[@key='name']").set("value", Path(filename).stem)
                data = ET.tostring(config, encoding="utf-8", xml_declaration=True)
            destination.writestr(entry, data)


def print_project(bambu, profiles, face, black, white, top):
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        machine = read_preset(profiles, "machine", "Bambu Lab P2S 0.4 nozzle")
        process = read_preset(profiles, "process", "0.08mm High Quality @BBL P2S")
        petg = read_preset(profiles, "filament", "Generic PETG @BBL P2S")
        process.update(
            initial_layer_print_height=str(LAYER), layer_height=str(LAYER),
            bottom_shell_layers="18", bottom_shell_thickness="1.4",
            enable_support="1", support_on_build_plate_only="1",
            support_filament="1", support_interface_filament="1",
            flush_into_infill="0", flush_into_objects="0", flush_into_support="0",
        )
        for name, settings in (("machine", machine), ("process", process), ("petg", petg)):
            (tmp / (name + ".json")).write_text(json.dumps(settings))

        # Only the two spacer materials share an assembly index. They must use
        # the same transform, so the white surface and its black border are flush.
        objects = []
        for shape, z, name, index, slot in (
            (face, top, "Top face", 1, 1),
            (black, top - FACE, "Top spacer - black", 2, 1),
            (white, top - FACE, "Top spacer - white", 2, 2),
        ):
            path = tmp / (name + ".stl")
            export_stl(shape.rotate((0, 0, 0), (1, 0, 0), 180).translate((0, 0, z)), path)
            objects.append({"path": str(path), "count": 1, "assemble_index": [index], "filaments": [slot]})
        objects.append({"path": str(ASSETS / (TRAY + ".stl")), "count": 1,
                        "assemble_index": [3], "filaments": [1]})
        (tmp / "plate.json").write_text(json.dumps({"plates": [{
            "plate_name": "NEMA17 split face PETG", "need_arrange": True, "objects": objects,
        }]}))
        subprocess.run([
            bambu, "--load-settings", "machine.json;process.json", "--load-filaments", "petg.json;petg.json",
            "--filament-colour", "#000000;#FFFFFF", "--curr-bed-type", "High Temp Plate",
            "--load-assemble-list", "plate.json", "--orient", "0", "--arrange", "1",
            "--export-3mf", PREFIX + ".3mf", "--outputdir", str(OUT),
        ], cwd=tmp, check=True)
        project = OUT / (PREFIX + ".3mf")
        named = OUT / (PREFIX + ".tmp")
        name_print_objects(project, named)
        named.replace(project)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bambu", help="Bambu Studio executable")
    parser.add_argument("--profiles", type=Path, help="Bambu Studio resources/profiles/BBL directory")
    args = parser.parse_args()
    if bool(args.bambu) != bool(args.profiles):
        parser.error("supply --bambu and --profiles together")

    OUT.mkdir(parents=True, exist_ok=True)
    report = json.loads((ROOT / "reports/design-report.json").read_text())
    tray = cq.importers.importStep(str(ASSETS / (TRAY + ".step"))).val()
    cover = cq.importers.importStep(str(ASSETS / "tscircuit-nema17-flat-top-cover-r2.step")).val()
    face, black, white, top = partition(cover, report)
    dark = cq.Color(0.10, 0.10, 0.10)
    spacer = cq.Assembly(name="Top spacer")
    spacer.add(black, name="Black PETG body", color=dark)
    spacer.add(white, name="White PETG inlay", color=cq.Color(1, 1, 1))
    kit = cq.Assembly(name="NEMA17 split face r4")
    kit.add(tray, name="Spacer tray r1", color=dark)
    kit.add(spacer)
    kit.add(face, name="Top face - black PETG", color=dark)
    kit.export(str(OUT / (PREFIX + ".step")))
    for shape, suffix in ((face, "top-face"), (black, "top-spacer-black"), (white, "top-spacer-white")):
        export_stl(shape, OUT / (PREFIX + "-" + suffix + ".stl"))
    if args.bambu:
        print_project(args.bambu, args.profiles.resolve(), face, black, white, top)
    print(f"White surface {white.Volume() / WHITE:.1f} mm². CAD and meshes in {OUT}")


if __name__ == "__main__":
    main()
