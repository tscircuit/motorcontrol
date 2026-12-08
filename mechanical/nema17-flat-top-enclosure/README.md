# NEMA17 single-shell enclosure

For RP2040 motor-controller PCB v1.0.58.

## Single-shell enclosure (r5 cover, r3 spacer)

The cover forms the entire rim around each USB-C socket. The 1 mm spacer
floor and its four 3.4 mm bolt sleeves sit below the PCB. The rear wall
opposite USB extends 1 mm to accommodate assembly. The envelope measures
45.3 × 46.32 × 14.3 mm.

Seat the unplugged PCB on the spacer. Start with the cover offset 1 mm
toward the USB sockets and lower it until the sockets line up with the
openings. Slide the cover 1 mm away from USB so the rims pass around the
sockets, then seat the posts and install the bolts. The modeled slide runs
0.15 mm above the final seat. Check the motion on the first print.

The four M3 head seats are 10.6 mm above the rear motor face, up from 8.6 mm
on r1. A 45 mm bolt measured under the head projects 34.4 mm beyond that face
when seated, down from 36.4 mm. The roof rises with the seats to keep the
3.7 mm head pockets. Three Ø6.6 mm pockets have a 0.8 mm × 45° chamfer
(Ø8.2 mm at the outside face). The pocket beside the power LED has a
0.3 mm × 45° chamfer (Ø7.2 mm), leaving a 0.37 mm web at the LED opening. Check the bolt seats clamp the stack before the tips
bottom out on the actual motor.

The two USB-C mouths are on 13 mm centers. Their modeled 8.94 × 3.20 mm
rounded shells have 1.00 mm corner radii. Each rounded opening is 9.44 mm wide. Its 3.70 mm seated clearance profile
extends another 0.15 mm downward for the assembly slide. The cover carries
the 3.56 mm web between the sockets. The flat cable landing sits 0.41 mm ahead of the socket mouths.
Check full seating of both cable overmolds on the first print.
[Board connector model](https://modelcdn.tscircuit.com/easyeda_models/assets/C165948.obj?uuid=617b05f9bba7410b96c001093d8189e4)

The JST opening is 10.40 × 5.10 mm, centered 2.75 mm above the PCB top.
This gives the nominal 9.80 × 4.50 mm PHR-4 mating housing 0.30 mm clearance
per side. The PCB header stays inside the enclosure. Check insertion and removal
with the wired plug since the printed fit and header placement can vary.
[JST PH housing drawing](https://www.jst-mfg.com/product/pdf/eng/ePH.pdf)

Each LED has a Ø3.0 mm circular through-hole in the −X wall and a Ø1.5 mm
top hole. The side holes are centered 1.5 mm above the PCB top and aligned in
Y with the LEDs. Print the shell flat top down and the tray motor face down.
Check the printed side holes, slide clearance and indicator visibility on a
first fit with the v1.0.58 board.

![Previous enclosure, full USB surround, and exploded cover and spacer](../../dist/assets/nema17-single-shell/full-usb-surround.png)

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
