# NEMA14 JST first-article diagnostics

Bench builds only. Both keep the bridge asleep, blink the blue LED and sample raw ADC channels every 500 ms. Neither accepts motion commands or selects a PD profile. Keep them out of Desktop, the firmware manifest and production flashing.

| Board reference | Identity reserved for motion firmware | Readout |
| --- | --- | --- |
| [RP2040 + A4988 0.1.31](https://tscircuit.com/AnasSarkiz/nema14-jst?version=0.1.31) | rp2040_a4988_nema14_jst | USB serial |
| [CH32X035G8U6 + SS8812T 0.9.8](https://tscircuit.com/AnasSarkiz/nema14-ch32x035?version=0.9.8) | ch32x035_ss8812t_nema14_jst | WCH-Link debugger |

## Preflight and build

Compare the lot's actual BOM, assembly drawings and netlist with the reference. Save the matching index.circuit.json files locally. Run from the repository root with Python 3, Make, RISC-V embedded GCC, newlib, ARM embedded GCC, Ninja and Pico SDK 2.3.1 with TinyUSB. Export PICO_SDK_PATH.

```sh
python3 firmware-c/nema14-jst/check_pins.py rp2040 /path/to/rp2040/index.circuit.json
python3 firmware-c/nema14-jst/check_pins.py ch32 /path/to/ch32/index.circuit.json
git submodule update --init firmware-c/nema8/vendor/ch32fun
make -C firmware-c/nema14-jst/ch32
cmake -S firmware-c/nema14-jst/rp2040 -B build/jst-rp -G Ninja -DPICO_BOARD=pico -DPICO_NO_PICOTOOL=1
cmake --build build/jst-rp
```

The pin check covers the 11 direct source connections used on each board. It cannot verify copper, the fitted BOM or the physical assembly. Use the matching debug probe and the local nema14_probe.elf in the CH32 source directory or build/jst-rp respectively. Do not interchange binaries or use WAGO V2 or NEMA17 production images.

## Record for each sample

1. Record lot, serial, board revision, firmware commit and operator. Leave motor and PWR disconnected. Check unpowered resistance, orientation and continuity before connecting current-limited DATA power. Check 3.3 V and reset behavior.
2. Scope the driver pins during reset and after boot. RP2040 GPIO9 and STEP must stay low after initialization, GPIO8 high. CH32 PB10, PB8, PB11 and PB12 must stay low after initialization. Stop on unexpected outputs.
3. RP2040 reports data presence, active-low PG decoded as pg, and raw ADC counts over CDC. On CH32 inspect the volatile probe struct with the debugger. Read a stable, even, nonzero sequence. A negative sample means ADC timeout. Confirm LED toggling, DATA response and plausible sensor changes against independent meters.
4. Before powered motion, check inrush, transients and switched rail against component ratings. Review RP2040 SMF22A clamping versus the 30 V bulk FET. Require measured VM and valid PD together before wake. Characterize both thermistors and sense paths, verify the motor winding pairs and establish per-board current limits. Do not copy NEMA17 duty cycles.
5. A separate motion build needs verified shutdown on supply loss, stale host, sensor failure, overtemperature and driver fault. Validate step angle, direction, repeatability, loaded run and hold temperatures in the closed enclosure before approving a release.
