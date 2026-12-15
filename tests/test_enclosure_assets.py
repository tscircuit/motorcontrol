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
    def test_nema8_downloads_and_solid_led_roof(self):
        assets = ROOT / "dist/assets/nema8-enclosure"
        catalog = json.loads((assets / "catalog.json").read_text())
        page = (ROOT / "dist/assets.html").read_text()
        links = Links(page).urls
        self.assertEqual(catalog["board_revision"], "1.0.62")
        self.assertEqual(catalog["footprint_mm"], [23, 23])
        self.assertEqual(catalog["mounting_pitch_mm"], 15.4)
        self.assertEqual({p["id"] for p in catalog["parts"]},
                         {"top", "top-clearance", "bottom", "bottom-20mm", "bottom-20.15mm", "gauge"})
        filenames = [catalog["assembly_step"], catalog["print_plate"]]
        filenames += [p["file"] for p in catalog["additional_print_plates"]]
        for part in catalog["parts"]:
            filenames.extend([part["stl"], part["step"]])
            data = (assets / part["stl"]).read_bytes()
            count = struct.unpack_from("<I", data, 80)[0]
            self.assertEqual(len(data), 84 + 50 * count)
            triangles = [[r[3:6], r[6:9], r[9:12]] for r in struct.iter_unpack("<12fH", data[84:])]
            points = [v for t in triangles for v in t]
            for axis, size in enumerate([*part.get("footprint_mm", catalog["footprint_mm"]), part["height_mm"]]):
                self.assertAlmostEqual(max(v[axis] for v in points) - min(v[axis] for v in points), size, places=4)
            if part["id"] in ("top", "top-clearance"):
                top = 13.06 if part["id"] == "top" else 12.40
                # The removed LED aperture must be solid through the entire roof.
                roof = {round(t[0][2], 2) for t in triangles if face_crosses_xy(t, 5.5, -0.65)
                        and max(v[2] for v in t) - min(v[2] for v in t) < 1e-4}
                self.assertEqual(roof, {9.25, top})
                # Preserve BOOT, both USB guides, and the motor plug access.
                for x, y in [(8.68, 3.3), (0.1524952, -7.199873), (-0.1524952, 7.199873), (-7.64, 0)]:
                    self.assertFalse(any(face_crosses_xy(t, x, y) for t in triangles), (part["id"], x, y))
                levels = {round(t[0][2], 2) for t in triangles
                          if max(v[2] for v in t) - min(v[2] for v in t) < 1e-4
                          and min(v[2] for v in t) > top - 0.1}
                self.assertEqual(levels, {top})
            if part["id"].startswith("bottom"):
                self.assertAlmostEqual(min(v[2] for v in points), -4.0, places=4)
                self.assertAlmostEqual(max(v[2] for v in points), 4.0, places=4)
                side_faces = [[(x, z, y) for x, y, z in t] for t in triangles]
                self.assertFalse(any(face_crosses_xy(t, 0, -0.7) for t in side_faces))
                for x in (-7.6, 7.6):
                    self.assertTrue(any(face_crosses_xy(t, x, -0.7) for t in side_faces))
            self.assertTrue((assets / part["step"]).read_bytes().startswith(b"ISO-10303-21;"))
        self.assertEqual(set(filenames), set(catalog["sha256"]))
        for name in filenames:
            self.assertIn(f"assets/nema8-enclosure/{name}", links)
            self.assertEqual(hashlib.sha256((assets / name).read_bytes()).hexdigest(), catalog["sha256"][name])
        self.assertIn("no extra seating", page)
        self.assertIn("physical check", page)

    def test_nema8_print_plates_match_the_published_parts(self):
        assets = ROOT / "dist/assets/nema8-enclosure"
        plates = [("nema8-print-plate-r8.3mf", "carrier"),
                  ("nema8-print-plate-20.00mm-r8.3mf", "carrier-20.00mm"),
                  ("nema8-print-plate-20.15mm-r8.3mf", "carrier-20.15mm")]
        for filename, carrier in plates:
            with self.subTest(plate=filename), zipfile.ZipFile(assets / filename) as archive:
                model = ET.fromstring(archive.read("3D/3dmodel.model"))
                self.assertEqual(model.get("unit"), "millimeter")
                objects = {o.get("id"): o for o in model.findall("{*}resources/{*}object")}
                names = set()
                bounds = {}
                for item in model.findall("{*}build/{*}item"):
                    obj = objects[item.get("objectid")]
                    name = obj.get("name")
                    names.add(name)
                    matrix = [float(v) for v in item.get("transform", "1 0 0 0 1 0 0 0 1 0 0 0").split()]
                    points = []
                    for v in obj.findall("{*}mesh/{*}vertices/{*}vertex"):
                        x, y, z = (float(v.get(k)) for k in ("x", "y", "z"))
                        points.append(tuple(x*matrix[i] + y*matrix[i+3] + z*matrix[i+6] + matrix[i+9] for i in range(3)))
                    self.assertAlmostEqual(min(v[2] for v in points), 0, places=4)
                    bounds[name] = (min(v[0] for v in points), max(v[0] for v in points))
                    data = (assets / f"nema8-{name}-r8.stl").read_bytes()
                    stl = [v for rec in struct.iter_unpack("<12fH", data[84:]) for v in (rec[3:6], rec[6:9], rec[9:12])]
                    top_z = max(v[2] for v in stl)
                    bottom_z = min(v[2] for v in stl)
                    expected = [(x-16, -y, top_z-z) if name == "cover" else (x+14, y, z-bottom_z) for x, y, z in stl]
                    rounded = lambda vs: {tuple(round(v, 4) for v in xyz) for xyz in vs}
                    self.assertEqual(rounded(points), rounded(expected))
                    self.assertEqual(len(obj.findall("{*}mesh/{*}triangles/{*}triangle")), len(stl)//3)
                self.assertEqual(names, {"cover", carrier})
                self.assertLess(bounds["cover"][1], bounds[carrier][0])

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

    def test_seamed_nema17_enclosure_is_retired(self):
        self.assertFalse((ROOT / "dist/assets/nema17-flat-top-enclosure").exists())
        page = (ROOT / "dist/assets.html").read_text()
        self.assertNotIn("nema17-flat-top-enclosure-heading", page)
        self.assertIn("nema17-single-shell-heading", page)

    def test_nema17_single_shell_bolt_seats_and_round_side_ports(self):
        assets = ROOT / "dist/assets/nema17-single-shell"
        catalog = json.loads((assets / "catalog.json").read_text())
        cover = next(p for p in catalog["parts"] if p["id"] == "top")
        mesh = (assets / cover["stl"]).read_bytes()
        triangles = [(r[3:6], r[6:9], r[9:12]) for r in struct.iter_unpack("<12fH", mesh[84:])]
        self.assertAlmostEqual(max(v[2] for tri in triangles for v in tri), 14.3, places=4)
        # Probe the flat annulus beneath each screw head, in assembly coordinates.
        for x in (-15.5, 15.5):
            for y in (-15.5, 15.5):
                seats = [tri[0][2] for tri in triangles
                         if max(v[2] for v in tri) - min(v[2] for v in tri) < 1e-4
                         and face_crosses_xy(tri, x + 2.4, y)]
                self.assertAlmostEqual(max(seats), 10.6, places=4)
                # Measure both ends of the 45° chamfer in the exported cover.
                chamfer = 0.3 if x < 0 < y else 0.8
                for z, radius in ((14.3 - chamfer, 3.3), (14.3, 3.3 + chamfer)):
                    ring = [math.hypot(vx - x, vy - y) for tri in triangles
                            for vx, vy, vz in tri if abs(vz - z) < 1e-4]
                    self.assertAlmostEqual(min(ring), radius, places=4)
        # Project both faces of the LED wall into YZ. A circular loop of plastic
        # must surround each empty aperture, including below it on the skirt.
        for wall_x in (-22.65, -21.45):
            wall = [[(y, z) for _, y, z in tri] for tri in triangles
                    if all(abs(x - wall_x) < 1e-4 for x, _, _ in tri)]
            for led_y in (11.5, -7.9):
                for degrees in range(0, 360, 10):
                    angle = math.radians(degrees)
                    for radius, material in ((1.45, False), (1.55, True)):
                        y = led_y + radius * math.cos(angle)
                        z = 6.5 + radius * math.sin(angle)
                        self.assertEqual(any(face_crosses_xy(t, y, z) for t in wall), material,
                                         (wall_x, led_y, degrees, radius))

    def test_single_shell_export_fits_the_three_port_profiles(self):
        assets = ROOT / "dist/assets/nema17-single-shell"
        catalog = json.loads((assets / "catalog.json").read_text())
        meshes = {}
        for part in catalog["parts"]:
            mesh = (assets / part["stl"]).read_bytes()
            meshes[part["id"]] = [[t[3:6], t[6:9], t[9:12]] for t in struct.iter_unpack("<12fH", mesh[84:])]
        self.assertAlmostEqual(max(v[2] for tri in meshes["bottom"] for v in tri), 3.4, places=4)
        faces = meshes["top"]
        self.assertAlmostEqual(min(v[1] for tri in faces for v in tri), -23.66, places=4)
        usb = [[(x, z) for x, y, z in tri] for tri in faces
               if all(abs(y - 22.46) < 1e-4 for x, y, z in tri)]
        jst = [[(y, z) for x, y, z in tri] for tri in faces
               if all(abs(x - 22.65) < 1e-4 for x, y, z in tri)]

        def material_at(tris, x, z):
            return any(face_crosses_xy(t, x, z) for t in tris)

        for center in (-6, 7):
            for sign in (-1, 1):
                # Check the straight edges and the filled corners of each rounded aperture.
                self.assertFalse(material_at(usb, center + sign * 4.64, 7.0))
                self.assertTrue(material_at(usb, center + sign * 4.80, 7.0))
                self.assertFalse(material_at(usb, center, 6.65 + sign * 1.78))
                lower_relief = 0.15 if sign < 0 else 0
                self.assertTrue(material_at(usb, center, 6.65 + sign * (1.92 + lower_relief)))
                for z in (5.15, 8.15):
                    self.assertTrue(material_at(usb, center + sign * 4.6, z))
        self.assertTrue(material_at(usb, 0.5, 6.65))
        for sign in (-1, 1):
            self.assertFalse(material_at(jst, -4.2 + sign * 5.14, 7.75))
            self.assertTrue(material_at(jst, -4.2 + sign * 5.26, 7.75))
            self.assertFalse(material_at(jst, -4.2, 7.75 + sign * 2.49))
            self.assertTrue(material_at(jst, -4.2, 7.75 + sign * 2.61))

    def test_nema17_thin_roof_downloads(self):
        directory = "assets/nema17-thin-roof/"
        catalog = json.loads((ROOT / "dist" / directory / "catalog.json").read_text())
        links = Links((ROOT / "dist/assets.html").read_text()).urls
        # Thickness at a cell center and on a diagonal, including any rib.
        thicknesses = {
            "plain": (0.54, 0.54),
            "grid": (0.54, 2.70),
            "plain-2mm": (2.00, 2.00),
            "grid-2mm": (2.00, 2.70),
        }
        self.assertCountEqual([p["id"] for p in catalog["parts"]], thicknesses.keys())
        self.assertEqual({url for url in links if url.startswith(directory)},
                         {directory + p["stl"] for p in catalog["parts"]})
        for part in catalog["parts"]:
            data = (ROOT / "dist" / directory / part["stl"]).read_bytes()
            self.assertEqual(hashlib.sha256(data).hexdigest(), catalog["sha256"][part["stl"]])
            # Sample a cell center and the center of one diagonal rib.
            heights = {0: set(), 4.3 * math.sqrt(2): set()}
            for facet in struct.iter_unpack("<12fH", data[84:]):
                a, b, c = facet[3:6], facet[6:9], facet[9:12]
                if max(a[2], b[2], c[2]) - min(a[2], b[2], c[2]) < 1e-5:
                    for x, hits in heights.items():
                        if face_crosses_xy([a, b, c], x, 0):
                            hits.add(round(a[2], 2))
            roof, diagonal = thicknesses[part["id"]]
            self.assertIn(f"{roof:g} mm roof", part["title"])
            self.assertEqual(heights[0], {0, roof})
            self.assertEqual(heights[4.3 * math.sqrt(2)], {0, diagonal})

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
