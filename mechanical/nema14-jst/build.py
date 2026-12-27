"""Generate two no-vent alternatives from the exact registry lid meshes."""
import hashlib
from pathlib import Path
import sys

import numpy as np
import shapely as sh
import trimesh as tm

ROOT = Path(__file__).parent
# MCU, source digest, slot bank centre, pitch, width, length, screw pockets
BOARDS = [
    ("RP2040", "94957205d78fde7b67de7c191532276e0d9c18403aab5935948a6050b32b3d10",
     -4.615, -10.73, 1.8, .8, 6., 2),
    ("CH32X035", "abd2b77e5882d0cfb2d03601e7913558bc936ef454705be7d86d62d532faa44c",
     5.8, -4.5, 1.6, .6, 6.6, 4),
]


def roof(mesh):
    triangles = mesh.triangles
    top = triangles[np.all(np.isclose(triangles[:, :, 2], 14), axis=1)]
    return sh.union_all([sh.Polygon(t[:, :2]) for t in top])


def build(path, board):
    chip, digest, x, y, pitch, width, length, pockets = board
    assert hashlib.sha256(path.read_bytes()).hexdigest() == digest
    original = tm.load(path, force="mesh")
    original.merge_vertices(merge_tex=True, merge_norm=True)
    assert original.is_volume
    before = roof(original)
    # Overlap the surrounding solid by 0.05 mm in XY. The 1.4 mm slab
    # is exactly flush with both existing roof planes, in case coordinates.
    fills = []
    for index in range(-2, 3):
        plug = tm.creation.box([width + .1, length + .1, 1.4])
        plug.apply_translation([x + index * pitch, y, 13.3])
        fills.append(plug)
    result = tm.boolean.union([original, *fills], engine="manifold")
    assert result.is_volume and result.body_count == 1
    after = roof(result)
    slots = [sh.Polygon(h) for h in before.interiors
             if 3 < sh.Polygon(h).area < 5]
    assert len(slots) == 5 and len(after.interiors) == pockets + 1
    assert after.symmetric_difference(sh.union_all([before, *slots])).area < 1e-5
    expected = sum(slot.area for slot in slots) * 1.4
    delta = result.volume - original.volume
    assert abs(delta - expected) < 1e-4, (delta, expected)
    assert np.allclose(result.bounds, original.bounds)
    # Give both GLBs the same black preview finish. STL units are mm.
    result.visual = tm.visual.TextureVisuals(material=tm.visual.material.PBRMaterial(
        baseColorFactor=[36, 38, 41, 255], metallicFactor=0., roughnessFactor=.7))
    for ext in ("stl", "glb"):
        target = ROOT / f"NEMA14-{chip}-closed.{ext}"
        result.export(target)
        check = tm.load(target, force="mesh")
        check.merge_vertices(merge_tex=True, merge_norm=True)
        assert check.is_volume and check.body_count == 1
        assert abs(check.volume - result.volume) < 1e-4
        assert roof(check).symmetric_difference(after).area < 1e-5
    print(chip, "added mm³", round(delta, 3), "remaining openings", len(after.interiors))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Usage: python build.py rp2040.glb ch32.glb")
    for source, config in zip(sys.argv[1:], BOARDS):
        build(Path(source), config)
