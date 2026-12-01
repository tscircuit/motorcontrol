"""Check that the public enclosure catalog serves complete, correctly sized CAD."""
import hashlib
from html.parser import HTMLParser
import json
import math
from pathlib import Path
import struct
import unittest
import xml.etree.ElementTree as ET
import zipfile


ROOT = Path(__file__).resolve().parents[1]


class Links(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.urls = set()
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name in ("src", "href") and value:
                self.urls.add(value)


def face_crosses_xy(triangle, x, y):
    edges = zip(triangle, triangle[1:] + triangle[:1])
    cross = [(a[0] - x) * (b[1] - y) - (a[1] - y) * (b[0] - x) for a, b in edges]
    return abs(sum(cross)) > 1e-9 and (min(cross) >= 0 or max(cross) <= 0)


class EnclosureAssetsTest(unittest.TestCase):
    def test_split_face_has_a_black_mask_supported_bolt_floors_and_a_hidden_inlay(self):
        assets = ROOT / "dist/assets/nema17-flat-top-enclosure"
        variant = json.loads((assets / "catalog.json").read_text())["split_face"]
        preview = Links((ROOT / "dist/nema17-split-face.html").read_text()).urls
        for name in variant.values():
            self.assertIn(f"assets/{assets.name}/{name}", preview)
        triangles = {}
        for name in ("face", "body", "inlay"):
            data = (assets / variant[name]).read_bytes()
            triangles[name] = [[v[3:6], v[6:9], v[9:12]] for v in struct.iter_unpack("<12fH", data[84:])]

        def levels(part, x, y):
            return sorted({round(t[0][2], 2) for t in triangles[part]
                           if max(p[2] for p in t) - min(p[2] for p in t) < 1e-5
                           and face_crosses_xy(t, x, y)})

        for x, y in ((0, 0), (8, 5), (-10, -4), (16, 0)):
            self.assertEqual(levels("face", x, y), [11.98, 12.3])
            self.assertEqual(levels("inlay", x, y), [11.58, 11.98])
            self.assertEqual(levels("body", x, y), [10.9, 11.58])
        for x, y in ((21.7, 0), (-21.7, 0), (0, 21.7), (0, -21.7)):
            self.assertEqual(levels("inlay", x, y), [])
            self.assertIn(11.98, levels("body", x, y))
        for x in (-15.5, 15.5):
            for y in (-15.5, 15.5):
                for part in triangles:
                    self.assertEqual(levels(part, x, y), [])
                self.assertEqual(levels("face", x + 2.4, y), [7.8, 8.6])
                self.assertEqual(levels("body", x + 2.4, y)[-1], 7.8)
                self.assertEqual(levels("inlay", x + 5.0, y), [])
        for x, y in ((-18.0, 11.5), (-14.9, -7.9)):
            for part in triangles:
                self.assertEqual(levels(part, x, y), [])
            self.assertEqual(levels("inlay", x + 1.2, y), [])

        # Register the artwork to the loose face, which is narrower than the
        # assembled enclosure because the parting line crosses the edge chamfer.
        art = ET.parse(assets / variant["artwork"]).getroot()
        verts = [p for t in triangles["face"] for p in t]
        for axis, key in enumerate(("width", "height")):
            self.assertAlmostEqual(float(art.get(key).removesuffix("mm")),
                                   max(p[axis] for p in verts) - min(p[axis] for p in verts), places=4)

    def test_split_face_print_project_groups_only_the_two_spacer_materials(self):
        assets = ROOT / "dist/assets/nema17-flat-top-enclosure"
        variant = json.loads((assets / "catalog.json").read_text())["split_face"]
        with zipfile.ZipFile(assets / variant["project"]) as archive:
            config = ET.fromstring(archive.read("Metadata/model_settings.config"))
            settings = json.loads(archive.read("Metadata/project_settings.config"))
            model = ET.fromstring(archive.read("3D/3dmodel.model"))
        self.assertEqual(settings["filament_type"], ["PETG", "PETG"])
        self.assertEqual(settings["filament_colour"], ["#000000", "#FFFFFF"])
        self.assertEqual(float(settings["layer_height"]), 0.08)
        self.assertEqual(float(settings["initial_layer_print_height"]), 0.08)
        groups = {}
        for obj in config.findall("object"):
            name = obj.find("metadata[@key='name']").get("value")
            groups[name] = {
                p.find("metadata[@key='source_file']").get("value"):
                p.find("metadata[@key='extruder']").get("value") for p in obj.findall("part")
            }
        self.assertEqual(groups, {
            "Top face": {"Top face.stl": "1"},
            "Top spacer": {"Top spacer - black.stl": "1", "Top spacer - white.stl": "2"},
            "Spacer tray r1": {"tscircuit-nema17-flat-top-spacer-r1.stl": "1"},
        })
        self.assertEqual(len(config.findall("plate")), 1)
        self.assertEqual(len(model.findall("{*}build/{*}item")), 3)

    def test_nema23_print_plate_has_two_separate_parts_on_the_bed(self):
        assets = ROOT / "dist/assets/nema23-enclosure"
        catalog = json.loads((assets / "catalog.json").read_text())
        with zipfile.ZipFile(assets / catalog["print_plate"]) as archive:
            model = ET.fromstring(archive.read("3D/3dmodel.model"))
        self.assertEqual(model.get("unit"), "millimeter")
        objects = {obj.get("id"): obj for obj in model.findall("{*}resources/{*}object")}
        extents = {}
        for item in model.findall("{*}build/{*}item"):
            obj = objects[item.get("objectid")]
            vertices = obj.findall("{*}mesh/{*}vertices/{*}vertex")
            m = list(map(float, item.get("transform", "1 0 0 0 1 0 0 0 1 0 0 0").split()))
            points = []
            for v in vertices:
                x, y, z = (float(v.get(axis)) for axis in "xyz")
                points.append(tuple(x*m[i] + y*m[i+3] + z*m[i+6] + m[i+9] for i in range(3)))
            xs, _, zs = zip(*points)
            self.assertAlmostEqual(min(zs), 0, places=4)
            extents[obj.get("name")] = (min(xs), max(xs), max(zs))
            # The broad motor face or outer roof must contact the print bed.
            bed_area = 0
            for t in obj.findall("{*}mesh/{*}triangles/{*}triangle"):
                a, b, c = (points[int(t.get(k))] for k in ("v1", "v2", "v3"))
                if max(abs(p[2]) for p in (a, b, c)) < 1e-4:
                    bed_area += abs((b[0]-a[0])*(c[1]-a[1]) - (c[0]-a[0])*(b[1]-a[1])) / 2
            self.assertGreater(bed_area, 2000)
        self.assertEqual(set(extents), {"cover", "tray"})
        self.assertLess(extents["tray"][1], extents["cover"][0])
        self.assertAlmostEqual(extents["tray"][2], 9.5, places=4)
        self.assertAlmostEqual(extents["cover"][2], 17.3, places=4)

    def test_nema23_rear_enclosure_downloads_and_connector_access(self):
        directory = "nema23-enclosure"
        assets = ROOT / "dist/assets" / directory
        catalog = json.loads((assets / "catalog.json").read_text())
        links = Links((ROOT / "dist/assets.html").read_text()).urls
        self.assertEqual(catalog["board_revision"], "1.4.27")
        self.assertEqual(catalog["mounting_pitch_mm"], [50, 32])
        self.assertEqual({p["id"] for p in catalog["parts"]}, {"top", "bottom"})
        filenames = [catalog["print_plate"]]
        for part in catalog["parts"]:
            filenames.extend([part["step"], part["stl"]])
            data = (assets / part["stl"]).read_bytes()
            count = struct.unpack_from("<I", data, 80)[0]
            self.assertEqual(len(data), 84 + 50 * count)
            triangles = [[r[3:6], r[6:9], r[9:12]] for r in struct.iter_unpack("<12fH", data[84:])]
            vertices = [v for t in triangles for v in t]
            for i, expected in enumerate([*catalog["footprint_mm"], part["height_mm"]]):
                self.assertAlmostEqual(max(v[i] for v in vertices) - min(v[i] for v in vertices),
                                       expected, places=4)
            for x in (-25, 25):
                for y in (-16, 16):
                    self.assertFalse(any(face_crosses_xy(t, x, y) for t in triangles))
                    # A point in the annulus measures the head seat above or PCB seat below.
                    px = x - math.copysign(2.5, x)
                    levels = [v[2] for t in triangles if face_crosses_xy(t, px, y)
                              and max(v[2] for v in t) - min(v[2] for v in t) < 1e-4 for v in t]
                    self.assertAlmostEqual(max(levels), 15 if part["id"] == "top" else 8, places=4)
            # Both halves share the +Y USB openings. Probe the swept plug bodies.
            usb_wall = [[(x, z, y) for x, y, z in t] for t in triangles if min(v[1] for v in t) > 27]
            for port_x in (-7.875, 9):
                for dx in (-6, 0, 6):
                    for z in (7.5, 11.2, 15):
                        self.assertFalse(any(face_crosses_xy(t, port_x + dx, z) for t in usb_wall))
            if part["id"] == "top":
                for x in (2.99, 5.53, 8.07, 10.61):
                    self.assertFalse(any(face_crosses_xy(t, x, -22) for t in triangles))
                # Both faces of the 1.8 mm roof cover the five former vent slots.
                for x, y in ((8, -12.8), (8, -9), (8, -5.2), (-22, -5.7), (-22, -1.9)):
                    levels = {round(t[0][2], 2) for t in triangles if face_crosses_xy(t, x, y)
                              and max(v[2] for v in t) - min(v[2] for v in t) < 1e-4}
                    self.assertEqual(levels, {25.1, 26.9}, (x, y))
            else:
                self.assertFalse(any(face_crosses_xy(t, 0, 0) for t in triangles))
        self.assertEqual(set(filenames), set(catalog["sha256"]))
        for name in filenames:
            self.assertIn(f"assets/{directory}/{name}", links)
            self.assertEqual(hashlib.sha256((assets / name).read_bytes()).hexdigest(),
                             catalog["sha256"][name])

    def test_nema14_wago_downloads_and_pin_relief(self):
        assets = ROOT / "dist/assets/nema14-enclosure"
        catalog = json.loads((assets / "catalog.json").read_text())
        page = (ROOT / "dist/assets.html").read_text()
        links = Links(page).urls
        self.assertIn("NEMA14 WAGO controller enclosure", page)
        self.assertEqual(catalog["footprint_mm"], [35.2, 35.2])
        self.assertEqual(catalog["mounting_pitch_mm"], 26)
        self.assertEqual({part["id"] for part in catalog["parts"]}, {"top", "bottom"})
        for part in catalog["parts"]:
            with self.subTest(part=part["id"]):
                for kind in ("stl", "step"):
                    name = part[kind]
                    self.assertIn(f"assets/nema14-enclosure/{name}", links)
                    data = (assets / name).read_bytes()
                    self.assertEqual(hashlib.sha256(data).hexdigest(),
                                     catalog["sha256"][name])
                self.assertTrue((assets / part["step"]).read_bytes().startswith(b"ISO-10303-21;"))
                mesh = (assets / part["stl"]).read_bytes()
                count = struct.unpack_from("<I", mesh, 80)[0]
                self.assertGreater(count, 0)
                self.assertEqual(len(mesh), 84 + count * 50)
                triangles = [
                    [record[3:6], record[6:9], record[9:12]]
                    for record in struct.iter_unpack("<12fH", mesh[84:])
                ]
                vertices = [vertex for triangle in triangles for vertex in triangle]
                footprint = part.get("footprint_mm", catalog["footprint_mm"])
                for axis, expected in enumerate([*footprint, part["height_mm"]]):
                    size = max(v[axis] for v in vertices) - min(v[axis] for v in vertices)
                    self.assertAlmostEqual(size, expected, places=4)
                corners = {}
                for x, y, z in vertices:
                    key = (round(x, 3), round(y, 3))
                    corners[key] = max(corners.get(key, z), z)
                for x in (-17.6, 17.6):
                    for y in (-17.6, 17.6):
                        self.assertIn((x, y), corners)
                if part["id"] == "top":
                    self.assertEqual(footprint, [38.25, 38.25])
                    roof = max(v[2] for v in vertices)
                    for x, y in ((0, 0), (-19.65, 4.5), (0.6, 19.65)):
                        self.assertTrue(any(face_crosses_xy(t, x, y) for t in triangles
                                            if all(abs(v[2] - roof) < 1e-4 for v in t)))
                    for x in (-13, 13):
                        for y in (-13, 13):
                            for radius in (1.6, 3.05):
                                sample_x = x + math.copysign(radius, x)
                                heights = [v[2] for t in triangles
                                           if face_crosses_xy(t, sample_x, y) for v in t]
                                self.assertAlmostEqual(max(heights), roof - 8.10, places=4)
                    for x in (-6.0, -2.0, 2.0, 6.0):
                        for y in (-15.0, -10.0, -5.2):
                            self.assertFalse(any(face_crosses_xy(t, x, y) for t in triangles
                                                 if min(v[2] for v in t) >= 13.92))
                if part["id"] == "bottom":
                    self.assertEqual(part["height_mm"], 5.8)
                    z_levels = {round(v[2], 4) for v in vertices}
                    self.assertEqual(z_levels, {-6.6, -4.3, -0.8})
                    holes = [(0, 0, 11.3)] + [
                        (x, y, 3.1) for x in (-13, 13) for y in (-13, 13)
                    ]
                    for cx, cy, radius in holes:
                        self.assertAlmostEqual(
                            min(math.hypot(x - cx, y - cy) for x, y, _ in vertices),
                            radius,
                            places=3,
                        )
                        self.assertFalse(any(face_crosses_xy(t, cx, cy) for t in triangles))

                    # The two WAGO pin positions outside the center bore need
                    # the recess above the flat motor-facing side.
                    for x in (-1.3, 5.7):
                        for dx in (-0.9, 0, 0.9):
                            for dy in (-0.9, 0, 0.9):
                                hit_levels = {
                                    round(v[2], 4) for t in triangles
                                    if face_crosses_xy(t, x + dx, -12.05 + dy) for v in t
                                }
                                if math.hypot(x + dx, -12.05 + dy) >= 11.3:
                                    self.assertIn(-4.3, hit_levels)
                                self.assertLessEqual(max(hit_levels, default=-6.6), -4.3)

    def test_nema17_flat_top_downloads_flat_face_and_led_holes(self):
        assets = ROOT / "dist/assets/nema17-flat-top-enclosure"
        catalog = json.loads((assets / "catalog.json").read_text())
        page = (ROOT / "dist/assets.html").read_text()
        links = Links(page).urls
        self.assertIn("NEMA17 flat-top controller enclosure", page)
        self.assertEqual(catalog["board_revision"], "1.0.58")
        self.assertEqual(catalog["footprint_mm"], [45.3, 45.32])
        self.assertEqual(catalog["mounting_pitch_mm"], 31)
        self.assertEqual({part["id"] for part in catalog["parts"]}, {"top", "bottom"})
        bolts = [(x, y) for x in (-15.5, 15.5) for y in (-15.5, 15.5)]
        leds = [(-18.0, 11.5), (-14.9, -7.9)]  # D_PWR, D_STATUS on PCB v1.0.58
        for part in catalog["parts"]:
            with self.subTest(part=part["id"]):
                for kind in ("stl", "step"):
                    name = part[kind]
                    self.assertIn(f"assets/nema17-flat-top-enclosure/{name}", links)
                    data = (assets / name).read_bytes()
                    self.assertEqual(hashlib.sha256(data).hexdigest(),
                                     catalog["sha256"][name])
                self.assertTrue((assets / part["step"]).read_bytes().startswith(b"ISO-10303-21;"))
                mesh = (assets / part["stl"]).read_bytes()
                count = struct.unpack_from("<I", mesh, 80)[0]
                self.assertGreater(count, 0)
                self.assertEqual(len(mesh), 84 + count * 50)
                triangles = [
                    [record[3:6], record[6:9], record[9:12]]
                    for record in struct.iter_unpack("<12fH", mesh[84:])
                ]
                vertices = [vertex for triangle in triangles for vertex in triangle]
                for axis, expected in enumerate([*catalog["footprint_mm"], part["height_mm"]]):
                    size = max(v[axis] for v in vertices) - min(v[axis] for v in vertices)
                    self.assertAlmostEqual(size, expected, places=4)

                def levels(x, y):
                    return sorted({round(v[2], 3) for t in triangles
                                   if face_crosses_xy(t, x, y)
                                   and max(v[2] for v in t) - min(v[2] for v in t) < 1e-4
                                   for v in t})

                # Bolt bores run through both parts.
                for x, y in bolts:
                    self.assertFalse(any(face_crosses_xy(t, x, y) for t in triangles))
                if part["id"] == "top":
                    # Assembly coordinates: PCB top at 5.0, flat top at 12.3.
                    self.assertAlmostEqual(min(v[2] for v in vertices), 5.0, places=4)
                    # The roof is one 1.4 mm slab: flat outside, flat inside.
                    for x, y in ((0, 0), (10, 5), (-10, 5), (18, 0), (0, -9), (-18, 0), (0, 18)):
                        self.assertEqual(levels(x, y), [10.9, 12.3])
                    # Nothing stands above the top face.
                    self.assertAlmostEqual(max(v[2] for v in vertices), 12.3, places=4)
                    # A clear line of sight straight up from each LED...
                    for x, y in leds:
                        self.assertFalse(any(face_crosses_xy(t, x, y) for t in triangles))
                        # ...through a Ø1.5 mm hole, with roof all round it.
                        for angle in range(0, 360, 45):
                            dx, dy = math.cos(math.radians(angle)), math.sin(math.radians(angle))
                            self.assertEqual(levels(x + 0.6 * dx, y + 0.6 * dy), [])
                            self.assertEqual(levels(x + 0.9 * dx, y + 0.9 * dy)[-1], 12.3)
                    # Each LED also has a notch in the -X wall, open at the
                    # cover's bottom edge and 2.4 mm tall; the wall is solid
                    # from the bottom edge up between and beside the notches.
                    wall_x = -22.05
                    for _, y in leds:
                        self.assertEqual(levels(wall_x, y), [7.4, 12.3])
                        self.assertEqual(levels(wall_x, y + 0.9), [7.4, 12.3])
                        self.assertEqual(levels(wall_x, y - 0.9), [7.4, 12.3])
                    for y in (-14.0, -11.0, -4.0, 0.0, 8.0, 14.5):
                        self.assertEqual(levels(wall_x, y), [5.1, 12.3])
                    # Screw heads seat 3.7 mm below the top face.
                    for x, y in bolts:
                        self.assertEqual(levels(x + 2.5, y)[-1], 8.6)
                if part["id"] == "bottom":
                    self.assertAlmostEqual(min(v[2] for v in vertices), 0.0, places=4)
                    # Ø22.6 mm rotor opening, 1 mm insulating floor around it.
                    self.assertFalse(any(face_crosses_xy(t, 0, 0) for t in triangles))
                    self.assertAlmostEqual(
                        min(math.hypot(x, y) for x, y, _ in vertices), 11.3, places=2)
                    for x, y in ((0, 14), (14, 0), (0, -14), (-14, 0)):
                        self.assertEqual(levels(x, y), [0.0, 1.0])
                    # The PCB rests on the four bolt sleeves, 3.4 mm up.
                    for x, y in bolts:
                        self.assertEqual(levels(x - math.copysign(2.6, x), y), [0.0, 3.4])

    def test_legacy_nema17_enclosure_is_not_published(self):
        page = (ROOT / "dist/assets.html").read_text()
        self.assertNotIn('id="enclosure-heading"', page)
        self.assertNotIn("assets/nema17-enclosure/", page)
        self.assertFalse((ROOT / "dist/assets/nema17-enclosure").exists())
        self.assertTrue((ROOT / "mechanical/nema17-enclosure/build-cad.py").is_file())
        self.assertTrue((ROOT / "mechanical/nema17-enclosure/fit-notes.txt").is_file())

    def test_generated_assets_page_has_text_only_catalog_cards(self):
        page = (ROOT / "dist/assets.html").read_text()
        self.assertNotIn("<img", page.split("</header>", 1)[1])
        self.assertIn("Generated from src/assets-page.tsx", page)
        self.assertTrue((ROOT / "src/assets-page.tsx").is_file())
        self.assertTrue((ROOT / "src/enclosure-catalog.tsx").is_file())

    def test_local_asset_links_and_label_provenance(self):
        links = Links((ROOT / "dist/assets.html").read_text()).urls
        for url in links:
            if url.startswith("assets/"):
                self.assertTrue((ROOT / "dist" / url).is_file(), url)
        source = json.loads((ROOT / "mechanical/nema17-enclosure/label-source-v6.json").read_text())
        self.assertEqual(source["repository"], "tscircuit/product-packaging")
        self.assertEqual([r["text"] for r in source["layout"]["rows"]][:2],
                         ["NEMA17 USB-PD", "Stepper driver & controller"])
        for name, original in (
            ("tscircuit-nema17-sticker-v6.pdf", "label.pdf"),
            ("tscircuit-nema17-sticker-sheet-v6.pdf", "sheet-OL1067.pdf"),
        ):
            url = f"assets/nema17-label/{name}"
            self.assertIn(url, links)
            self.assertEqual(
                hashlib.sha256((ROOT / "dist" / url).read_bytes()).hexdigest(),
                source["sha256"][original],
            )
