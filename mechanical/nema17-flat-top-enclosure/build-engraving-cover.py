"""Build the r3 two-material cover from the released r2 fit geometry, in mm."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import cadquery as cq


ROOT = Path(__file__).resolve().parent
ASSETS = ROOT.parents[1] / "dist/assets/nema17-flat-top-enclosure"
STEM = "tscircuit-nema17-engraving-cover-r3"
LAYER = 0.08
SKIN = 2 * LAYER
WHITE = 5 * LAYER
RIM = 1.20  # measured in XY from the boundary of the flat face, after chamfering


def partition(cover, face):
    # Wires inherit the face orientation. A negative offset shrinks the
    # outside and grows every hole. Cut holes individually since the expanded
    # power LED and screw-pocket circles meet.
    def inset_slab(wire):
        (inset,) = wire.offset2D(-RIM)
        return cq.Solid.extrudeLinear(inset, [], (0, 0, -WHITE)).translate((0, 0, -SKIN))

    white = inset_slab(face.outerWire()).cut(*(inset_slab(w) for w in face.innerWires())).clean()
    black = cover.cut(white).clean()
    for part in (black, white):
        assert part.isValid() and len(part.Solids()) == 1
    assert white.cut(cover).Volume() < 1e-6
    assert black.intersect(white).Volume() < 1e-6
    assert abs(black.Volume() + white.Volume() - cover.Volume()) < 1e-5
    # Distance between boundary shells includes the cavity, connector windows,
    # bolt pockets and LED bores as well as the outside of the cover.
    clearance = min(w.distance(s) for w in white.Shells() for s in cover.Shells())
    assert abs(clearance - SKIN) < 1e-6, clearance
    return black, white


def read_preset(profiles, kind, name):
    """Bambu's CLI takes fully resolved presets, including machine G-code."""
    preset = json.loads((profiles / kind / (name + ".json")).read_text())
    parent = preset.pop("inherits", None)
    settings = read_preset(profiles, kind, parent) if parent else {}
    for included in preset.pop("include", []):
        settings.update(read_preset(profiles, kind, included))
    return settings | preset


def print_project(bambu, profiles, out, paths):
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        machine = read_preset(profiles, "machine", "Bambu Lab P2S 0.4 nozzle")
        process = read_preset(profiles, "process", "0.08mm High Quality @BBL P2S")
        filament = read_preset(profiles, "filament", "Generic PLA @BBL P2S")
        process.update(
            layer_height=str(LAYER), initial_layer_print_height=str(LAYER),
            bottom_shell_layers="18", bottom_shell_thickness="1.4",
            flush_into_infill="0", flush_into_objects="0", flush_into_support="0",
        )
        for name, settings in (("machine", machine), ("process", process), ("pla", filament)):
            (tmp / f"{name}.json").write_text(json.dumps(settings))
        objects = [
            {"path": str(path), "count": 1, "assemble_index": [1], "filaments": [slot]}
            for slot, path in enumerate(paths, start=1)
        ]
        (tmp / "plate.json").write_text(json.dumps({"plates": [{
            "plate_name": "NEMA17 engraving cover", "need_arrange": True, "objects": objects,
        }]}))
        subprocess.run([
            bambu, "--load-settings", "machine.json;process.json", "--load-filaments", "pla.json;pla.json",
            "--filament-colour", "#000000;#FFFFFF", "--curr-bed-type", "High Temp Plate",
            "--load-assemble-list", "plate.json", "--orient", "0", "--arrange", "1",
            "--export-3mf", STEM + ".3mf", "--outputdir", str(out),
        ], cwd=tmp, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bambu", help="Bambu Studio executable for exporting the print project")
    parser.add_argument("--profiles", type=Path, help="Bambu Studio's resources/profiles/BBL directory")
    args = parser.parse_args()
    if bool(args.bambu) != bool(args.profiles):
        parser.error("supply --bambu and --profiles together")

    out = ROOT / "models"
    out.mkdir(exist_ok=True)
    cover = cq.importers.importStep(str(ASSETS / "tscircuit-nema17-flat-top-cover-r2.step"))
    (face,) = cover.faces(">Z").vals()
    top_z = face.Center().z
    black, white = partition(cover.val(), face)
    assembly = cq.Assembly(name="NEMA17 engraving cover r3")
    paths = []
    for part, name, color in ((black, "Black housing", cq.Color(0.07, 0.07, 0.07)),
                              (white, "White engraving layer", cq.Color(1, 1, 1))):
        assembly.add(part, name=name, color=color)
        # Both STLs share a bed coordinate system. Only the assembled cover
        # rests on Z=0. The bottom of the white mesh must stay at Z=0.16.
        on_bed = part.rotate((0, 0, 0), (1, 0, 0), 180).translate((0, 0, top_z))
        path = out / (name + ".stl")
        cq.exporters.export(on_bed, str(path), tolerance=0.02, angularTolerance=0.1)
        paths.append(path)
    assembly.export(str(out / (STEM + ".step")))
    if args.bambu:
        print_project(args.bambu, args.profiles.resolve(), out, paths)
    print(f"White engraving area {white.Volume() / WHITE:.1f} mm². Outputs in {out}")


if __name__ == "__main__":
    main()
