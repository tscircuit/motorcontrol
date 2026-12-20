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
(Ø8.2 mm at the outside face). The pocket beside the power LED retains its
0.3 mm × 45° chamfer (Ø7.2 mm). Check the bolt seats clamp the stack before the tips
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

## Choose one status indicator

All R5 covers have a single indicator above D_STATUS at X −14.90, Y −7.90 mm
with USB facing +Y. The power LED and both side openings are covered.
Print the cover flat face down and the R3 spacer motor face down.
[Download the parts](../../dist/assets/nema17-single-shell/).

* **Recessed clear bolt** (standard STL, STEP and assembly). Use an M2 × 6 mm
  pan head, 0.4 mm pitch, up to Ø4.0 × 1.6 mm. The Ø4.6 × 1.9 mm recess
  puts the head at least 0.30 mm below the face in CAD. The Ø1.8 mm pilot
  has 1.50 mm of engagement. A 6 mm shank stops 1.04 mm above the LED.
  **Do not use an 8 mm screw.** Check the length under the head. Example
  [clear polycarbonate screw](https://www.nbk1560.com/en/products/specialscrew/nedzicom/lightweight/SPC-P/SPC-M2-P/SPC-M2-6-P/).
  If the clear screw binds, prepare the threads off the PCB with a matching
  steel screw or tap. Clear any debris before fitting the cover.
* **Smooth press-fit lens** (r5-press-fit). Use the
  [Bivar PLPC2-8MM](https://www.bivar.com/parts_content/Datasheets/PLPC2-XXX.pdf).
  The Ø2 mm bore has a 60° countersink 0.20 mm deep. Check the printed size
  on the coupon and finish the hole to the drawing if needed. Press the lens
  flush with the face off the board. Nominal tip clearance is 0.94 mm.
* **Two-color window** (3MF). The Ø3.4 × 0.30 mm clear disk spans a Ø1.8 mm
  light path. The 0.8 mm rim bonds to the next layer. No insert is needed.
  The H2S 0.8 mm nozzle project uses transparent PLA in slot 2 first, then
  black PLA in slot 1. The 0.30 mm first layer contains the only color change.
  The remaining layers are 0.20 mm. Check the small clear disk stays on the bed.

The fit coupon has the M2 recess on the larger opening and the press fit on
the smaller one. Check flatness, retention and LED visibility on a real print.
The assembly STEP contains the recessed cover and R3 spacer only.

## Rebuild CAD

Use an isolated Python 3.11/3.12 environment:

```sh
python3 -m venv .venv-enclosure
.venv-enclosure/bin/pip install -r mechanical/nema17-flat-top-enclosure/requirements.txt
.venv-enclosure/bin/python mechanical/nema17-flat-top-enclosure/build-cad.py --single-shell
```

Exports go to `models/`. For the two-color project import `r5-shell.stl` and
`r5-window.stl` together as parts of one object, keeping their relative positions.
Assign shell to 1 and window to 2, with first-layer sequence 2 then 1. Keep the
supplied project's H2S settings and verify the tool changes after slicing.

`component-envelopes-v1.0.58.json` holds one bounding box per placed
component. To regenerate it for a new board revision, download the release's
`dist/index/circuit.json` as `board.circuit.json`, then:

```sh
tsci export board.circuit.json -f glb
.venv-enclosure/bin/python mechanical/nema17-flat-top-enclosure/extract-envelopes.py board.glb \
  > mechanical/nema17-flat-top-enclosure/component-envelopes-v1.0.58.json
```
