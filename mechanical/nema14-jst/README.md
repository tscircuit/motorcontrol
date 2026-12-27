# NEMA14 JST closed lids

These are thermal comparison parts. Use the matching existing base, PCB and fasteners. Each download is the lid only, with the case origin and orientation preserved. The STL coordinates are millimetres. In the slicer, check 35 × 35 mm, put the flat outside face on the bed and drop to bed. Do not scale. Use the same black plastic and process for both samples.

| Controller | Download | Reference |
| --- | --- | --- |
| RP2040 / A4988 | [STL](NEMA14-RP2040-closed.stl) · [GLB](NEMA14-RP2040-closed.glb) | [0.1.31](https://tscircuit.com/AnasSarkiz/nema14-jst?version=0.1.31) |
| CH32X035 / SS8812T | [STL](NEMA14-CH32X035-closed.stl) · [GLB](NEMA14-CH32X035-closed.glb) | [0.9.8](https://tscircuit.com/AnasSarkiz/nema14-ch32x035?version=0.9.8) |

Both use the full original 1.4 mm roof thickness over the five former vent slots. The RP2040 lid retains two screw recesses and a shared USB opening. The CH32 lid retains four recesses and separate USB openings. Each has one status aperture. The case still has cable openings and is not sealed.

## Rebuild and verify

Run from this directory in a Python environment with trimesh 5.2.6, shapely 2.2.0, numpy and manifold3d 4.0.0. The script checks input digests and reimports both output formats to verify the closed volumes and roof contours.

```sh
curl -fLsS 'https://registry-api.tscircuit.com/package_files/download?package_file_id=d09fb92a-31e2-40c8-82a0-27b20ea2b649' -o /tmp/rp14.glb
curl -fLsS 'https://registry-api.tscircuit.com/package_files/download?package_file_id=68508b74-a9a3-4fb2-86ab-1adb4aeffe48' -o /tmp/ch14.glb
python build.py /tmp/rp14.glb /tmp/ch14.glb
```

## Before release

Check connector fit with both plugs, cable clearance, LED visibility and screw seating. Compare the vented and closed covers on the same assembly at matched ambient, orientation, current, voltage and load. Record ambient, driver, motor and case temperatures through both continuous motion and holding until stable. Stop on fault or approaching component or material limits. Review operating margin for each board separately before batch printing.
