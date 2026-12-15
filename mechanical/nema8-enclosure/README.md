# NEMA8 flat enclosure · R8

For the [20 × 20 mm dual-USB-C board v1.0.62](https://tscircuit.com/ShiboSoftwareDev/nema8-20mm-dual-usbc-stepper-controller?version=1.0.62#3d) and the modeled StepperOnline 8HS15-0604S rear housing. This is a fit prototype. No physical fit or thermal test has been performed.

![Shorter motor-side carrier compared with R7](../../docs/nema8-enclosure/comparison.png)

[STL, STEP and print plates](../../dist/assets/nema8-enclosure/) · [Exploded view](../../docs/nema8-enclosure/exploded.png) · [Two USB plugs connected](../../docs/nema8-enclosure/plug-test.png)

The lid and unloaded carrier measure 23 × 23 mm. The lower part is 8.0 mm tall, from 4.0 mm below the motor rear face to the 4.0 mm PCB seat. Its horizontal grip bands are anchored at both ends, with a 14 mm span and centered 6 mm pads. This reduces the visible lower band from 8.85 to 5.55 mm. The lid has one flat face and four openings for the two USB-C ports, motor connector and BOOT probe. The RGB LED stays fitted beneath a solid roof. An opaque print hides it. The PCB underside sits 4 mm above the rear motor face and the encoder stays centered over the shaft.

## Choose the carrier and lid

Measure the rear motor housing across the two flats parallel to the USB sides, at the grip pads, 2.7 mm below the rear face. Leave all factory motor screws in place. The motor rear must have recessed screw heads and fit inside the 4.0 mm skirt. The 15.4 mm pattern is for the four PCB fasteners. This carrier grips the motor sides and does not bolt into its shaft-face threads.

| Measured motor width | Free gap between grip pads | Print plate |
| --- | --- | --- |
| 20.00 mm | 19.76 mm | [20.00 mm carrier and flush cover](../../dist/assets/nema8-enclosure/nema8-print-plate-20.00mm-r8.3mf) |
| 20.15 mm | 19.91 mm | [20.15 mm carrier and flush cover](../../dist/assets/nema8-enclosure/nema8-print-plate-20.15mm-r8.3mf) |
| 20.30 mm | 20.06 mm | [20.30 mm carrier and flush cover](../../dist/assets/nema8-enclosure/nema8-print-plate-r8.3mf) |

Each grip pad has 0.12 mm nominal interference. Try the empty carrier first and check it holds without binding or cracking. Choose the looser size first if the motor falls between sizes, or set MOTOR_WIDTH in case.py to the measured width and rebuild. Do not scale the whole case.

| Lid | Top above motor rear face | Socket mouths |
| --- | --- | --- |
| [Flush](../../dist/assets/nema8-enclosure/nema8-cover-r8.stl) | 13.06 mm | Level with the nominal lid face |
| [Lower](../../dist/assets/nema8-enclosure/nema8-cover-clearance-r8.stl) | 12.40 mm | Project 0.66 mm above the face |

The flush face has zero extra axial allowance at the nominal USB mouth height. Before printing, use the [fit gauge](../../dist/assets/nema8-enclosure/nema8-fit-coupon-r8.stl) on the unpowered PCB. Compare both actual plugs' seating with and without the gauge, without forcing it. If the gauge stops a grip, replace the cover in the print plate with the lower lid. Flip that lid with its broad outside face down and place it on the bed. Check the actual fit again after printing.

## Print and assemble

The shortened grip geometry needs a fresh retention test. Use a material that stays stiff at the measured motor temperature and tolerates flexing at the grip tabs. Check the 1.18 mm tab walls, 0.70 mm horizontal slots and small insert pilots in the slicer. The plates orient the cover face and carrier skirt on the bed. Provide removable supports where needed, especially beneath carrier bridges. These plates have not been sliced or printed in a printer-specific profile.

Use four M1.4 × 5 mm machine screws and four M1.4 brass inserts, 2.5 mm outside diameter × 2.5 mm long. This is the fastener size selected from the lab kit for this design. Confirm the actual parts fit before heating inserts. The gauge's notched foot has a 2.02 mm pilot, the next foot across the bars has 2.12 mm, the opposite end of the notched bar has 2.22 mm, and the diagonal foot has a blind 1.85 mm screw pilot. The lid uses 2.12 mm insert pilots.

1. Install inserts from the inside of the detached cover. Seat them 0.1 mm inside the plastic seats and cool completely.
2. Put the PCB on its four carrier seats. Lower the unplugged cover straight down over the two USB shells.
3. Fasten with the four M1.4 × 5 mm screws from the motor side. Nominal insert engagement is 2.1 mm. Check the board is flat and no screw head interferes with the motor seat.
4. Align the lead exit with the open channel and slide the assembly onto the motor. Confirm the rear face seats evenly and check magnet and encoder alignment.
5. Connect the JST by its housing before connecting USB. For removal, unplug both USB cables and use fine smooth tips on the JST housing. The housing is recessed about 1.16 mm below the flush face. Avoid pulling on the wires.

Confirm the carrier withstands plugging, unplugging and off-axis cable loads on a dummy fixture, then repeat when warm and after vibration. The reference harness has four 0.8 mm wires and 3 mm bend radii. The actual lead exit, wire length and housing profile must be checked before trimming. Check motor, driver and enclosure temperatures in the real assembly.

## Comparison with the other enclosures

The NEMA17 single-shell design uses a 3.4 mm spacer and long screws into its motor. The NEMA14 WAGO bottom piece is 5.8 mm tall with a pocket for through-hole tails. Here the bottom-side parts and encoder keep the PCB 4.0 mm above the motor rear face. R8 removes skirt height around the motor while retaining that gap and the lab M1.4 screw stack. The cover and all carrier geometry at or above the motor rear face match R7.

The shorter grip bands flex across their 14 mm width and remain attached at both ends. The two centered contact pads are 6 mm wide. The original 0.12 mm interference per side is retained. Actual holding force, insertion force and behavior when warm have not been measured. Recheck retention on a new prototype before installing the electronics.

[Measured R7/R8 CAD differences](profile-comparison.json)

## CAD checks and provenance

The builder checks 50 placed component envelopes, both USB profiles at the board stops, connector and probe paths, screw access, wire routing and the two intended spring-pad contacts. The closest nominal component gap is 0.299 mm. Both lids have one planar face, four openings and solid material over the RGB LED. The lower lid passes the modeled deeper USB-grip envelopes. The flush lid overlaps those extra-depth envelopes by 0.50–0.60 mm, so actual plug seating is a required fit check.

mechanical-input.json records the pinned v1.0.62 circuit SHA-256. The component geometry was extracted from v1.0.55 and remained identical through the enclosure-only releases. usb-shell-profile.json preserves the convex hull of the actual socket mesh above Z=8.75 mm, including facets crossing that plane, with its source mesh hash. The convex profile checks use the same socket clearance calculation as the published R8 design. The display mesh for the RGB LED was misplaced, so its physical 2.1 × 2.1 × 1.0 mm envelope is used.

Individual STL and STEP files retain assembly coordinates in millimeters, with Z=0 on the rear motor face. They contain printed solids only. All three 3MF files contain two separate parts on the bed. The motor, cable and screw illustrations are reference shapes.

## Rebuild

Use Python 3.12 from this directory.

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python build-cad.py
```

The builder writes models/ and updates fit-results.json and export-verification.json. Copy the intended STEP, STL and 3MF exports into dist/assets/nema8-enclosure, update their hashes in src/enclosure-catalog.tsx, then run npm run build:assets. No firmware or PCB modification is needed for this enclosure.
