# Motor driver firmware

For the NEMA23 WAGO board marked **REV N / PROTOTYPE**, use the [DRV8462 firmware and bring-up guide](firmware-c/boards/nema23-drv8462-1.4.27/README.md). The earlier NEMA23 PCB 1.3.2 uses the DRV8452 image. The [native target directory](firmware-c/boards/README.md) lists all stepper boards, build selectors and USB identities. The sections below cover the dashboard and the legacy MicroPython migration reference.

The [NEMA8 dual-USB-C bench firmware](firmware-c/nema8/) runs on the CH32X035F8U6 and controls its TMC2209 over a USB serial terminal.

MicroPython motor-control firmware with a Web Serial dashboard. Motion and safety logic are separated from driver chips, board wiring, and MCU services so additional hardware can reuse the controller and protocol.

[Motors](https://motorcontrol.tscircuit.com) · [Firmware](https://motorcontrol.tscircuit.com/firmware.html) · [Porting guide](docs/architecture.md) · [Serial protocol](docs/protocol.md)

## Website

The home page is the **Motors** app: press Auto Detect (or NEMA17 / NEMA23), and each connected motor gets a card with Jog (the default), Step and Spin controls, a live temperature graph, its commanded step position and the colour of the board's status light. Every motor has its own keyboard keys, shown on its two move buttons: motors take Left/Right, Up/Down, Shift+Left/Right, Shift+Up/Down, W/S and A/D in the order they are added. The ⋯ menu on a card changes the keys (including a custom pair; the last three custom pairs are remembered), the ramp time, the microstepping and the motor voltage, and can show the coil currents under the temperature. Space or Esc stops every motor. While no motor is connected, the connect screen shows a link to the [setup video](https://www.youtube.com/watch?v=YNoK7rbiVIM) with its thumbnail (`dist/assets/howto-video.jpg`), and **Instructions** in the header opens the same video from every page. Motor power is requested from the USB-C supply the first time a motor is moved; failures show as a toast and as red text on that motor's card. **Firmware** is the same app at `firmware.html`: it compares each motor with the images in [`dist/firmware/`](dist/firmware/manifest.json) and installs an update through the board's RPI-RP2 drive, or through the native updater inside Motorcontrol Desktop.

The app lives in [`src/app/`](src/app/) and is bundled into the committed `dist/motors.js` and `dist/motors.css` by `npm run build:app`, which also copies the NEMA17 images from `desktop/images/`. `npm run test:app` runs its device logic against the built-in simulator. To try the page with no hardware, press **Simulated Motor** on the connect screen. That button is the only way a simulated motor appears: Auto Detect and the NEMA buttons only ever look at real USB devices.

The earlier dashboards ([Motor bench](https://motorcontrol.tscircuit.com/motor-bench.html), single stepper jog, the two- and three-axis gantries and BLDC) keep their URLs and are listed under **More → Legacy pages**. Multi-axis moves, homing, saved positions and BLDC control are only there.

[Stall-testing record](stall-testing/README.md): fixture procedure, original recordings, model validation and incomplete mounted-XY homing attempts.

## Single BLDC control

The [Single BLDC page](https://motorcontrol.tscircuit.com/bldc.html) controls the RP2040/MCT8329A D4215 bench setup with a separate native firmware target. It includes verified 5/9/15/20 V requests, explicit Arm/Start, bounded speed and duration, live telemetry and automatic stopping on lost heartbeats. See the [BLDC installation and protocol guide](firmware-c/bldc/README.md). Existing stepper controls are unchanged.

## Supported hardware

Hardware profiles include **RP2040 / DRV8847** and **RP2040 / DRV8825 / RGB**, for the [tscircuit RP2040 motor controller](https://tscircuit.com/imrishabh18/rp2040-motor-controller#files), with a TMP102 temperature sensor and a StepperOnline 17HE15-1504S motor (200 full steps/revolution).

The original firmware was exercised on this board with MicroPython 1.29.0. The DRV8825 profile was exercised on the latest physical board with MicroPython 1.29.0. Host-side regression tests also cover the modular controller and a simulated second driver/platform. Other driver chips and MCUs need an adapter/profile and hardware validation. The host simulator is a test double, not a supported physical driver.

Features include continuous or finite-step motion, direction and speed controls, full and half stepping on the DRV8847, temperature history, persistent buzzer threshold, a test tone, USB device naming, and status LED patterns. The dashboard reads driver resolutions, motor geometry, safety limits, and current availability from telemetry. It can select serial devices with other USB identifiers and retains compatibility with older protocol-3 firmware.

## Repository layout

```text
firmware/
  boot.py                    Safe outputs and optional USB identity
  main.py                    Small application entrypoint
  board_config.py            Selected board composition
  boards/rp2040_drv8847.py    Wiring, limits, sensor/driver/platform assembly
  core/controller.py         Motion, safety, commands, telemetry, LED/alarm policy
  core/runtime.py            Cooperative event loop and watchdog handling
  core/settings.py           Persistent alarm settings
  device_config.py           Persistent device name and validation
  drivers/drv8847.py          Chip-specific bridge sequence and wake/fault behavior
  sensors/tmp102.py          I2C sensor protocol and configuration verification
  platforms/micropython.py    Pins, I2C, PWM, clock, watchdog, serial, reset, unique ID
  platforms/usb_identity.py   Optional MicroPython USB descriptor customization
dist/                        Buildless Web Serial dashboard
scripts/build_firmware.py    Stage a complete firmware tree for one board
tests/                      Host-only controller, driver, USB/settings and UI tests
```

See the [porting guide](docs/architecture.md) for interfaces and the steps to add hardware. The reusable controller imports neither `machine` nor a concrete board/driver. It also runs on CPython with fake adapters.

## Install firmware

Install a suitable MicroPython build on the board first. Disconnect the dashboard and remove motor power for firmware maintenance. Install `mpremote` on your computer, then stage a fresh output directory:

```sh
python3 -m pip install mpremote
python3 scripts/build_firmware.py --board rp2040_drv8847
```

Copy **the entire staged directory contents** to the board filesystem root, keeping the subdirectories. Replace `PORT` with the programming serial port:

```sh
cd build/firmware
mpremote connect PORT fs cp -r core drivers sensors platforms boards assets : + fs cp device_config.py board_config.py main.py boot.py :
```

Press RUN/reset after the copy finishes. Runtime USB naming can cause an `mpremote` soft reset to disconnect the port; reconnect and retry if this happens. Do not resume motor use until all files have uploaded successfully. A running watchdog may interrupt a slow update: use a maintenance MicroPython boot without the application/watchdog before retrying. Never bypass protection in the production profile.

The staging command refuses a nonempty output directory to avoid mixing versions. Use a fresh `--output` directory for subsequent builds. Device files `alarm.json` and `device.json` are not included or overwritten; settings survive an ordinary upload. Legacy top-level `tmp102.py` from earlier versions is unused and may remain on the board. Do not upload only the old four-file layout.

For a new board, add its composition module and select it with `--board`; do not scatter pin changes through the controller. The checked-in `board_config.py` selects the RP2040/DRV8847 profile for source-tree installs.

## Current board wiring and limits

| Signal | RP2040 GPIO |
| --- | --- |
| DRV8847 A1 / A2 / B1 / B2 | 18 / 19 / 20 / 21 |
| Motor enable | 22 |
| Driver nFAULT / TMP102 ALERT | 23 / 24 |
| User LED | 25 |
| I2C1 SDA / SCL | 26 / 27 |
| Buzzer | 16 |

The DRV8847 profile accepts any finite positive selected steps/sec and up to 100,000 steps per move. Full steps are 1.8°; half steps are 0.9°. Quarter steps require controllable intermediate winding currents and are not supported on this PCB. Half stepping alternates one/two energized coils without current normalization, so torque ripple and additional heating are possible. Step counts are commanded, not encoder measurements; alignment and missed steps affect actual position.

There is no MCU measurement path for current or motor supply voltage on this board. The nominal hardware current trip is about 1 A; this is neither a measured current nor a validated continuous thermal rating. The encoder may remain disconnected.

Motion requires an explicit start and a recent browser heartbeat. Coils release after 1.5 seconds without a heartbeat, on driver/thermal faults, on invalid temperature, or at 75°C. Starting requires a valid temperature below 60°C. A 2-second watchdog resets into disabled startup if firmware stalls. No motion resumes after reset, reconnect, stop, or fault. Stop releases holding torque. Use a secured unloaded motor for initial checks.

The alarm defaults to 65°C and accepts 10–74°C, with 2°C hysteresis. It persists in `alarm.json` and runs without the browser. The LED is off when idle, blinks at 1 Hz during motion, and at 4 Hz during a temperature/sensor alarm; the alarm takes priority. Manual test tones alone do not activate the alarm LED.

## USB device naming

In the dashboard, stop the motor, enter a **USB device name**, and choose **Save name & restart**. Reconnect and select the new name. Names accept 1–32 printable ASCII characters; surrounding spaces are removed. The name persists in `device.json` independently of the alarm threshold.

USB naming is a platform capability, not a requirement for motion control. The supplied MicroPython adapter uses [`machine.USBDevice`](https://docs.micropython.org/en/v1.29.0/library/machine.USBDevice.html) when available. It changes product/CDC labels while preserving VID/PID and hardware serial number. It does not change the BOOTSEL bootloader name. Some OS/browser caches require unplugging and reconnecting the programming cable. The dashboard disables renaming if the platform cannot apply it.

## Run and test locally

```sh
python3 -m unittest discover -s tests -v
node --check dist/app.js
node tests/test_dashboard.cjs
python3 -m http.server 8000 --directory dist
```

Open `http://localhost:8000` in desktop Chrome or Edge. Web Serial needs HTTPS or localhost, and only one client can own the port. The site talks directly to the selected board at 115200 baud; it has no remote-control server or telemetry upload. Keep the page visible while running; hiding it sends Stop. Visiting the public site does not start a motor.

CI runs host tests, JavaScript checks, and firmware staging. Host tests exercise forward/reverse coil sequences, finite motion, heartbeat expiry across clock wrap, sensor/thermal/driver failures, malformed commands, saved settings, USB rename/restart, output cleanup, and an unrelated simulated driver that advertises quarter steps. Physical validation is still required for any new adapter or board.


## Dashboard deployment

The [Assets page](https://motorcontrol.tscircuit.com/assets.html) offers printable
backface spacers, enclosure STEP and STL files, and rotatable previews.

The [NEMA17 single-shell enclosure](mechanical/nema17-flat-top-enclosure/) fits
PCB v1.0.58. It has a full-height cover, an inset motor-side tray, round LED
openings and four recessed M3 seats for 45 mm bolts.

The [NEMA14 WAGO enclosure](mechanical/nema14-enclosure/) has a 35.2 × 35.2 mm
motor interface, two USB-C plug collars, an open WAGO service bay, and a bottom
housing with a pin pocket and Ø22.6 mm center opening. Both parts have STEP
and STL downloads and rotatable 3D previews.

The [NEMA23 Rev S enclosure](mechanical/nema23-enclosure/) fits the v1.5.0
board with a 3.5 mm pitch WJ250B spring terminal. Choose a plain or grid-reinforced
2 mm roof and the inset spacer for the 50 × 32 mm rear screw pattern. Connect
the leads before closing the flat top and route them through the side opening. For the
earlier 2.54 mm pitch KF208RA board, use the [Rev N downloads](dist/assets/nema23-enclosure/).

The editable page is `src/assets-page.tsx`, and its typed enclosure catalog is
`src/enclosure-catalog.tsx`. Preview controls remain in `src/enclosure-assets.ts`.
Run `npm ci`, `npm run check:assets`, and `npm run build:assets`. React renders
the TSX to committed static `dist/assets.html`; the catalog JSON and preview
JavaScript are generated too, because deployment serves `dist/` directly.
Do not edit the generated HTML. CI checks all generated outputs for drift.
The STL/STEP files remain CAD exports, with exact native CadQuery Python source;
no equivalent TSX geometry generator is claimed. Fit notes and source reports
are kept outside the public `dist/` tree.

The [Assets viewer](https://motorcontrol.tscircuit.com/assets.html) lists the
printable `backface-spacer-4mm` STLs for NEMA 8, 11, 14, 17, 23, and 34,
plus a `backface-spacer-10mm` STL for NEMA 17. The 10 mm variant uses a
1 mm base and four 9 mm sleeves, a 42 mm face, 31 mm hole pitch,
3.4 mm screw clearance, and 22.6 mm center clearance.
The STL files, parametric OpenSCAD source, and frame dimensions are in
[`dist/assets/`](dist/assets/). The dimensions follow the linked motor
drawings. Check the hole pitch and clearances against your specific motor.

Run `python3 scripts/build_spacer_assets.py` with OpenSCAD on PATH to regenerate
the STLs. Both heights share `backface-spacer-4mm.scad`; set `total_height = 10`
to edit the taller NEMA 17 variant in OpenSCAD. To rebuild the Assets page's Tailwind stylesheet, run
`npx --yes tailwindcss@3.4.19 --content ./dist/assets.html --minify -o ./dist/assets/viewer.css`.

The dashboards share the Assets page’s Tailwind palette. Edit `src/dashboard.css`
and run `npm run build:dashboard-css` to rebuild the committed `dist/style.css`.

The Vercel project `tscircuit/motorcontrol` is connected to this repository. Production deployments from `main` serve only `dist/` at https://motorcontrol.tscircuit.com. `vercel.json` configures a static deployment with no install/build step. `.vercelignore` excludes firmware, tests, scripts, and docs from CLI uploads.

Cloudflare DNS: `motorcontrol` is a DNS-only CNAME to `9009e8f2bfd94482.vercel-dns-016.com`. Vercel manages HTTPS. For a manual production deployment, use `vercel deploy --prod --scope tscircuit` from the linked repository root. Local Vercel state and environment files are ignored by Git.


## Ramped motion and timing diagnostics

Updated firmware accepts an optional `acceleration_sps2` on `start` (default 100, range 10–1000 selected increments/sec²). It energizes the retained phase for 100 ms, starts at at most 10 selected increments/sec, then follows a distance-based trapezoidal profile. Short finite moves use a triangular profile; finite moves decelerate before the last step and hold its phase for one final interval before releasing. Continuous moves ramp to the requested speed. Stop, disconnect, heartbeat loss and faults still release immediately; these are emergency stops, not deceleration requests.

The RP2040 profile has no configured speed ceiling (`max_speed_sps: null`). Actual pulse throughput and motor capability still determine achieved movement. Initial alignment can move the shaft and is not counted as a commanded step.

Scheduling uses microsecond deadlines and a 100 µs active-loop sleep instead of millisecond rounding and a 1 ms sleep. Late steps are never emitted in catch-up bursts. Late motion continues with one overdue step, rebasing the next deadline on actual output time; scheduler lateness does not stop the move. Telemetry reports `profile_speed_sps` (planned, not measured), `late_steps` (over 250 µs late) and `max_step_lateness_us`, reset per move. These counters measure scheduler lateness, not shaft skips.

This remains a cooperative MicroPython scheduler: USB writes, I2C reads and garbage collection can still delay steps, and actual speed can be below the profile. It is not PIO/timer-isolated motion. Host tests cover ramps, deceleration, exact counts, clock wrap and continuation after scheduler delays; physical high-speed timing and skipping remain unverified. Supply dropouts, the hardware current limit and insufficient torque cannot be eliminated by these firmware changes. Faster controls are enabled only when the connected firmware advertises them; upload the complete new firmware tree to use them.

## Play buzzer songs

In the Buzzer panel, choose a built-in song (**Ascending chime**, selected by default, **Two-tone call**, or **Little melody**) and click **Play selected song**, or download the example `.bin` bytes, edit/create your own tune and load it with **Load buzzer song** → **Play loaded song**. **Stop song** cancels playback. The file stays local and is sent only to the selected board. Use updated firmware; older boards disable these controls.

The format is up to 48 four-byte notes (192 bytes, 60 seconds): little-endian `uint16` Hz followed by `uint16` milliseconds. Zero Hz is a rest. Allowed frequencies are 100–10000 Hz and note durations 20–5000 ms. This is monophonic buzzer data, not a recorded-audio format. See [song commands and format](docs/protocol.md#buzzer-byte-songs).

Example generation: `struct.pack('<HH', 440, 250)` produces one 250 ms A4 note. Concatenate these records and write them as binary. Playback does not block safety checks; songs require the motor stopped and alarms take priority.


## Two-board keyboard jogging

Open `/gantry.html`, connect two different controllers as X and Y, then hold arrow keys or on-screen arrows. X and Y inputs run independently; combining horizontal and vertical arrows moves both axes. Opposite arrows on one axis cancel each other. The full/half selector chooses 1.8° or 0.9° increments. Speed accepts any finite positive value with no configured ceiling. Default speed is 150 selected steps/sec. Jogging and GOTO use fixed 400 ms zero-to-full and full-to-zero ramps, with no acceleration setting.

Input dispatch happens immediately on press/release and is reconciled every 16 ms. Each axis has its own in-flight command, so a slow acknowledgement from X never blocks Y. The firmware `jog` command starts without the finite-move alignment dwell, resumes braking without releasing coils, and retargets speed while preserving the current ramp rate. Direction changes restart at the low starting rate immediately. Release decelerates only the released axis; another press need not wait for stopped telemetry. Space/Escape and explicit stops clear held input. Settings use selected increments; GOTO continues using half steps for exact saved coordinates.

On the gantry and single motor pages, enable **Hold position when idle** to keep the coils energized after releasing the arrows or joystick, or after a saved-position GOTO. On a gantry, an axis can hold while the other moves. Stop (Space/Esc), turning off the checkbox, loss of focus or connection, and firmware protection trips release the coils. Holding uses the board's configured drive current and can warm the motor. The checkbox requires updated native firmware on each connected axis.

Controllers must advertise `fixed_ramp_ms: 400`. Upload updated `core/controller.py`, `core/motion.py`, and `boards/rp2040_drv8847.py` in maintenance mode. Existing names and alarm settings are preserved.

There are no travel limits, homing, or coordinated XY trajectories. Watch physical travel. Stop releases holding torque. Half stepping can increase heat because it alternates one and two energized coils. Current and position are not measured by this firmware.

Run `node tests/test_gantry.cjs` and `python3 -m unittest discover -s tests` for controller regression tests. Physical gantry validation remains necessary before use.

Scheduler lateness and slow jog transitions no longer trigger automatic motion shutdowns. Lateness counters remain diagnostic. Commands, connection/heartbeat loss, and board faults retain their existing handling.

## 3 axis gantry

Open `/three-axis-gantry.html` and connect three different controllers as X, Y, and Z. Left/Right jog X and Up/Down jog Y. **Shift + Up** jogs Z positive and **Shift + Down** jogs Z negative. The axis is selected on the initial arrow press and remains selected until that arrow is released, even if Shift is released first. Release and press the arrow again to change axes. Dedicated on-screen Z buttons can be held alongside the X/Y arrows; the joystick continues to control X/Y.

Each axis has an independent target speed (in the selected steps/sec), direction reversal, board controls, live charts, and soft limits. Arrow jogging uses that axis’s target; joystick deflection scales X and Y against their own targets. GOTO scales speeds for a common planned arrival time without exceeding any axis’s target, converting to each board’s finest supported step size. SAVE/GOTO includes all three commanded coordinates, with separate browser storage from the two-board gantry and single-motor pages. All three boards must be connected and healthy to jog or return to a saved position. Release decelerates the selected axis; Stop, Space/Escape, focus loss, or a board fault stops all three. The existing firmware protocol supports each controller independently; no new firmware target is required.

Run `node tests/test_three_axis_gantry.cjs` for keyboard routing, three-axis motion, stop handling, and saved-position regression checks. Physical three-axis gantry motion has not been validated.

## Three saved gantry positions

The gantry page has three SAVE/GOTO rows. SAVE records both boards’ cumulative commanded positions while stopped, and stores the slots in this browser’s local storage. GOTO prepares both boards, then dispatches their starts together. The longer axis uses the selected target speed. It uses fixed 400 ms ramps from zero to full speed and from full speed to zero. Each axis accelerates, cruises if the distance allows, and decelerates independently; short moves use triangular ramps and may not reach the target speed. The shorter axis uses proportionally less speed so both have the same planned arrival time; actual arrival can differ by USB start latency and step timing. Arrow jogging is paused during GOTO; Stop/Space/Escape or focus loss cancels the return and stops both axes.

Coordinates are counted from each controller run, not measured by an encoder. They include finite moves, continuous jogging and deceleration steps, and survive browser disconnects. Each controller run gets a random session ID. Firmware restart, reset or changing boards invalidates old slots; save again in the new session. Manual/back-driven movement, missed steps and initial alignment are not detected.

Upload updated `core/controller.py` and `platforms/micropython.py` for cumulative position telemetry. Run `node tests/test_positions.cjs` to test saved targets, simultaneous returns, cancellation and session invalidation.

## Smooth coordinated GOTO

GOTO sends one prepared finite trajectory per board, then runs both after both preparation acknowledgements. It does not send Stop or repeated status queries during the return. Shorter-axis speed scales by its distance divided by the longer-axis distance; 400 ms ramp scaling gives a common planned duration. Firmware pushes compact telemetry during motion and a full completion frame after stopping.

Pulse deadlines preserve their planned phase through small scheduling delays, and only rebase after a whole missed period. Fixed profiles cache their constants and avoid per-step function allocations; the active loop sleep is 25 microseconds. Start-temperature checks apply before starting; ongoing motion follows the board's run-time thermal/fault checks, and a tone alarm alone does not stop a move.

## Single-motor keyboard jogging

Open `/single-motor.html` and connect one controller. Hold Up/Right to jog forward or Down/Left to jog backward. Release to decelerate; Space/Escape stops immediately. This page uses the gantry controller’s fixed 400 ms ramps, full/half stepping, speed setting, fault and focus-loss stops, and three SAVE/GOTO slots. Its saved positions use separate browser storage from the gantry. Run `node tests/test_single_motor.cjs` for the single-page regression test.


## Latest DRV8825 / RGB board (v1.0.42)

Stage with `python3 scripts/build_firmware.py --board rp2040_drv8825 --output build/drv8825` and upload the entire staged tree. Keep the original profile for DRV8847 boards: the GPIO meanings differ and the profiles are not interchangeable.

The latest board uses STEP 18, DIR 19, nRESET 20, nENBL 21, USB-PD gated nSLEEP 22 and nFAULT 23. Temperature is read on I2C1 GPIO26/27; GPIO24 is unused because TMP102 ALERT is disconnected. Software temperature, communication, watchdog and driver-fault protection remain enabled.

Hardware fixes the driver at 1/16 microstepping, or 3200 STEP pulses/revolution for a 200-step motor. The dashboard and keyboard pages offer full, half, quarter, eighth and sixteenth increments; larger increments group pulses without changing MODE pins. GOTO uses the finest supported increment for saved coordinates. Positions remain commanded coordinates, not measured shaft position; sleep/wake alignment and missed steps can affect physical return accuracy.

All three pages expose motor voltage requests (5/9/12/15/20 V) and LED colors. Startup requests 5 V and disables the motor. Select a supply profile supported by the charger before motion. The tested board/charger combination worked with an explicit 9 V request; a 15 V request produced a measured 9 V rail and no motor movement. Other requested voltages need matching charger support and bench verification. Each transition disables the driver, passes CFG1 through the 5 V code, updates the other selectors, then waits two seconds before allowing wake. GPIO4/5/6 invert CH224K CFG1/2/3. The delay is a conservative software interval, not a measured PD acceptance/rail-discharge time. The board does not expose PG or motor voltage to the MCU. Requested voltage and `motor_power_ready` do not prove the actual rail voltage; check TP_PD / TP_VMOTOR with a meter. Reset returns to 5 V; requests are not saved.

RGB uses transistor sinks on GPIO25/2/3 (red/green/blue), high = on. Automatic status is green idle, blue moving and blinking red on alarm or fault. Manual colors include off, red, green, blue, yellow, cyan, magenta and white; alarms/faults override manual selection. Manual selection is not saved across reset.

GPIO28/29 read the two INA240 winding amplifiers. Telemetry uses the nominal 3.3 V ADC reference, 1.65 V midpoint and 1 V/A transfer. `winding_current_a` contains signed instantaneous A/B samples and `current_a` is their vector magnitude, not supply current or calibrated RMS. Clipped ADC readings are unavailable. Validate/calibrate against a current probe; current readings do not establish stall detection.

On 2026-10-13, board `e66568714f117e21` ran MicroPython 1.29.0 and this profile. All 21 firmware files matched staged SHA-256 hashes. The live dashboard connected and applied RGB commands, and the user confirmed LED operation. After replacing the cable and charger, the user measured 9 V at PD. An explicit 9 V request then produced two 800-microstep moves (90 degrees in each direction), exact commanded counts, approximately 0.87 A peak absolute winding samples, valid temperature telemetry around 28 C and no reported driver/sensor faults. The user confirmed the motor spun at 9 V. The motor was stopped afterward. A 15 V request with that supply produced a measured 9 V input and no motor movement; the exact charger/PG behavior was not measured. Current calibration, VMOTOR margin under load, audible tone output, high-speed motion and physical saved-position accuracy remain unverified. Host tests cover driver pulses, power gating, selector sequencing, sensor handling and alarm priority.


## Single-motor step sizes and board controls

The single-motor jogging page lists only the connected board's supported step sizes, with their angular increments: full, half, quarter, 1/8 and 1/16 for the DRV8825 profile. Target speed and RPM estimates use the selected increment. Saved-position GOTO still uses the finest supported increment to return to exact commanded coordinates, converting its speed from the selected jog unit.

Board controls include USB-PD requests, manual/automatic RGB colors, winding-current samples and separate requested/measured voltage labels. On PCB release 1.0.42, R_PD_VBUS connects the motor USB input to CH224K VBUS, not an RP2040 ADC. GPIO26/27 (ADC0/1) carry TMP102 I2C, and GPIO28/29 (ADC2/3) carry winding current. The page therefore displays measured PD voltage as unavailable on this board. A future board's actual `pd_voltage_measured` telemetry is displayed when supplied; requested voltage is never substituted for measurement.

### Shared temperature and current graphs

The bench, single-motor and gantry pages mount the same reusable sensor widget
from `dist/current-chart.js` and `dist/current-chart.css`. Each board has a
rolling ten-second temperature plot and, when supported, a coil-current plot on
the same time window. The temperature plot includes its saved alarm threshold;
missing sensor readings and communication gaps are not drawn as zero or joined.
Boards without current sensing show temperature with an explicit unavailable
current note. The bench also retains its longer five-minute temperature history.

To reuse the widget, add a card with `data-current-axis="<axis>"`, a heading,
a current canvas and `[data-current-summary]`; the shared mount adds the
temperature plot. Feed frames through `CurrentCharts.receive(axis, frame)` and
call `reset(axis)` / `disconnect(axis)` for connection lifecycle changes.
Temperature is taken from ordinary telemetry even while high-rate current frames
arrive; full and compact snapshots work independently for each board.

Native firmware captures ADC channels 2 and 3 at 100,000 samples/sec per winding
(200,000 total) with round-robin ADC and a DMA ring, independently of PIO motion.
Every 20 ms it sends `current_samples` frames containing 1 ms min/max/sum/count
bins. The browser combines these into 10 ms display buckets, retaining extrema
and weighted averages. Current is signed and uncalibrated; it is winding current,
not supply current. Legacy firmware falls back to its regular telemetry rate.

Frames include device timestamps, cumulative captured samples and skipped samples.
USB backpressure drops whole frames to preserve command acknowledgements and
protection telemetry; the graph reports skips and leaves time gaps. Sampling
continues while disconnected, with a fresh stream cursor on reconnect. ADC rail
clipping or conversion errors are excluded, never displayed as zero current.

Run `node tests/test_current_chart.cjs` and `scripts/test_native.sh` for graph
aggregation and native capture-statistics regression checks.

## NEMA17 motor power

On the [Motors website](https://motorcontrol.tscircuit.com/), press **Stop** to release the coils on an SS8812T running firmware v0.6.0 or later. Drag the **Power Slider** or click **25%**, **50%**, **75%** or **100%**. Choose **Apply** or **Apply higher current** to send the setting. At 100%, the board requests its maximum nominal peak current of 1.32 A per winding during motion. The slider leaves the USB-PD voltage unchanged.

**Fine-tune current** adjusts **Run** and **Hold** in 5% steps. Raising Run leaves Hold unchanged. Lowering Run below Hold also lowers Hold. Both default to 30% (396 mA peak) and reset on restart or heartbeat loss. To try the controls without hardware, choose **Simulated Motor**.

See [current limits and testing](firmware-c/nema17-ss8812t/README.md#motor-current) and the [serial command](docs/protocol.md#ch32-nema17-current).

## Motorcontrol Desktop

[Download for Apple silicon or Windows x64](https://motorcontrol.tscircuit.com/desktop.html). [Bulk flash](desktop/README.md#bulk-flash-and-spin-test) programs up to eight CH32 SS8812T NEMA17 boards in parallel. View connection status, verify startup, run a separate one-turn test and export a CSV. See [native USB dashboards, RP2040 updates and desktop builds](desktop/README.md).

[NEMA17 kit booklet](dist/manual/NEMA17-Kit-Booklet.pdf) · [Duplex print sheet](dist/manual/NEMA17-Kit-Booklet-Duplex-Print.pdf) · [Editable Word file](docs/manual/NEMA17-Kit-Booklet.docx)
