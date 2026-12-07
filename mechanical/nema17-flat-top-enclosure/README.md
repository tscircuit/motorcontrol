# NEMA17 single-shell enclosure

For RP2040 motor-controller PCB v1.0.58.

## Single-shell enclosure (r2 cover, r1 tray)

The outer shell covers the top and all four sides. The inset tray seats the PCB
3.4 mm above the motor. Each USB-C socket passes through a short slot as the
shell lowers over the board. Matching tabs on the tray close those slots, leaving
0.28 mm per side. The skirt ends 0.15 mm above the motor face so the four M3
posts can seat on the board. The assembled envelope is 45.3 × 45.32 × 14.3 mm.

The four M3 head seats are 10.6 mm above the rear motor face, up from 8.6 mm
on r1. A 45 mm bolt measured under the head projects 34.4 mm beyond that face
when seated, down from 36.4 mm. The roof rises with the seats to keep the
3.7 mm head pockets. Check the bolt seats clamp the stack before the tips
bottom out on the actual motor.

Each LED has a Ø3.0 mm circular through-hole in the −X wall and a Ø1.5 mm
top hole. The side holes are centered 1.5 mm above the PCB top and aligned in
Y with the LEDs. Print the shell flat top down and the tray motor face down.
Check the printed side holes, USB tab clearance and indicator visibility on a
first fit with the v1.0.58 board.

![Motor-side tray, assembled enclosure and round side LED holes](../../docs/nema17-flat-top-enclosure/single-shell-r2.png)

Run the builder with `--single-shell` to check the geometry and export the two
parts as STEP and STL and the assembly as STEP. The builder checks the screw
seats, both LED bores and their rims, and clearance as the shell passes over
the PCB, its components and the tray. Downloads are in
[`dist/assets/nema17-single-shell/`](../../dist/assets/nema17-single-shell/).

The former enclosure with the seam at PCB height was retired. Its CAD is
available in [the r2 design history](https://github.com/tscircuit/motorcontrol/tree/31cf9f4dedb0492f26a359a099b19cc8f46deccd/mechanical/nema17-flat-top-enclosure).

## Rebuild CAD

Use an isolated Python 3.11/3.12 environment:

```sh
python3 -m venv .venv-enclosure
.venv-enclosure/bin/pip install -r mechanical/nema17-flat-top-enclosure/requirements.txt
.venv-enclosure/bin/python mechanical/nema17-flat-top-enclosure/build-cad.py --single-shell
```

`component-envelopes-v1.0.58.json` holds one bounding box per placed
component. To regenerate it for a new board revision, download the release's
`dist/index/circuit.json` as `board.circuit.json`, then:

```sh
tsci export board.circuit.json -f glb
.venv-enclosure/bin/python mechanical/nema17-flat-top-enclosure/extract-envelopes.py board.glb \
  > mechanical/nema17-flat-top-enclosure/component-envelopes-v1.0.58.json
```
