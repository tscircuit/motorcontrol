# NEMA23 WAGO Rev N · DRV8462

This image targets the RP2040 board marked **REV N / PROTOTYPE** and **SPRING / 2.54mm**. It has two USB-C receptacles and a four-position KF208RA-2.54-4P motor terminal. The published PCB is version 1.4.27 and the driver is a TI DRV8462DDWR. [Board design](https://tscircuit.com/imrishabh18/nema-23-stepper-controller#files) · [Pinned circuit JSON](https://registry-api.tscircuit.com/package_files/get?package_release_id=8cff026e-34ab-465d-a41c-977395c7cd01&file_path=dist%2Findex%2Fcircuit.json)

## Flash and identify

1. Disconnect **PWR+DATA**. Hold the button marked **BOOT** (BOOTSEL) while plugging a USB data cable into **DATA**, then release the button. The RP2040 appears as **RPI-RP2**.
2. Copy [motorcontrol-nema23-wago-drv8462.uf2](../../../dist/firmware/motorcontrol-nema23-wago-drv8462.uf2) to that drive. The board restarts automatically.
3. Connect in the motor bench, or send `{"cmd":"status"}` followed by a newline over USB serial. Check for `board_id="rp2040_drv8462_nema23"`, `driver="DRV8462"`, a plausible `temperature_c`, and both `motor_enabled` and `power_armed` false. On DATA alone with the reservoir discharged, `protected_rail_voltage_v` should be close to zero. A `null` reading means the monitor could not supply a valid sample.

## First powered check

With both cables unplugged, identify each motor winding and follow the terminal numbers printed on the PCB.

| Terminal | Winding lead |
| --- | --- |
| 1 | A− |
| 2 | A+ |
| 3 | B− |
| 4 | B+ |

Connect the Mac or PC to **DATA** and a USB-PD supply to **PWR+DATA**. With the components facing you and the USB sockets along the top edge, DATA is on the left. The Mac can see the controller through either socket when it is the only cable. With both sockets powered, the USB data mux selects DATA. If attaching the charger makes the controller disappear, check which socket holds each cable.

Either socket can light the red **PWR** LED. It runs from the board’s 3.3 V logic supply. The charger feeds that supply through a separate regulator upstream of the motor eFuse. The CH224A hardware can request 28 V before the RP2040 runs. The eFuse keeps the motor rail off at boot. Check `power_armed` and `protected_rail_voltage_v` over USB to confirm motor power.

Set a peak current within the motor rating while stopped. The default winding limit is **1 A peak** after each boot. For a supply advertising 15 V, send the following commands one at a time and check each reply.

```jsonl
{"cmd":"set_pd_voltage","voltage":15}
{"cmd":"status"}
```

`Ready to arm motor power` confirms that the firmware wrote the voltage setting to the CH224A. On the first powered test, check that `pd_power_good` is true and that a USB-C meter on PWR+DATA reads close to 15 V. If the meter stays at 5 V, leave the motor disarmed and check the charger port and cables. Once the input has settled and the temperature is below 55 °C, send `{"cmd":"arm_power"}`. A successful arm checks the protected-rail interlock and reads back the driver registers with the bridge disabled. The driver then sleeps until a motion command. Check for `power_armed=true`, `motor_enabled=false` and a VM reading consistent with the measured input and diode drop. The single-stepper dashboard supplies the heartbeat for a short jog. Use **Disconnect motor power** or `{"cmd":"disarm_power"}` to finish.

## Firmware and board signals

| Function | Rev N wiring |
| --- | --- |
| Motor power | GP0 eFuse enable, GP1 active-low PD good, GP2 active-low eFuse fault, GP8 PD bus enable, I²C0 on GP4/5 |
| Motion and interlock | GP20 STEP, GP21 DIR, GP6 wake, GP22 arm, GP23 active-low driver fault, GP24 shared eFuse PGOOD/TMP102 ALERT. External logic gates the bridge enable with GP22 and GP24. |
| Driver SPI | SPI0 GP16 MISO, GP17 chip select, GP18 clock, GP19 MOSI. Mode 1, 1 MHz. |
| Temperature and protected VM | I²C1 on GP26/27. TMP102 at 0x48, INA226 at 0x40. INA226 register 0x02 reads 1.25 mV/count at its input. The 20 kΩ / 10 kΩ divider gives a nominal **3.75 mV/count** at the motor rail. |
| Winding currents | GP28/29, INA240A1 gain 20 and 10 mΩ shunts give 0.2 V/A about mid-supply. |
| Indicators | Red/green/blue on GP25/10/11, buzzer on GP3. |

The driver uses its 1/16-step indexer and external VREF. The 2.61 kΩ / 10 kΩ divider and nominal 0.66 V/A DDW gain give about 3.965 A peak at full scale. The 1 A setting programs CTRL11 to 0x3F. Rev N firmware verifies the fixed-current configuration with auto-torque, custom microstepping and silent step disabled. The optional AS5600 encoder is marked do-not-place. [TI DRV8462 datasheet](https://www.ti.com/lit/ds/symlink/drv8462.pdf) · [TI INA226 datasheet](https://www.ti.com/lit/ds/symlink/ina226.pdf)

## Build

From the repository root with Pico SDK 2.3.1, its TinyUSB submodule and an Arm GCC toolchain installed, run

```sh
cmake -S firmware-c -B build/nema23-wago -G Ninja \
  -DPICO_BOARD=pico -DMOTOR_BOARD=nema23_drv8462 -DPICO_SDK_PATH="$PICO_SDK_PATH"
cmake --build build/nema23-wago
```

The output is `build/nema23-wago/motorcontrol.uf2`. GitHub Actions publishes the same target as `motorcontrol-rp2040-nema23_drv8462`. Host tests cover the power and motion protocol, the DRV8462 register settings, and valid, missing and recovered voltage readings.

## Bench check · December 3, 2026

One controller arrived with all 2 MiB of flash erased. After a verified BOOTSEL flash, it enumerated on macOS as **NEMA23 WAGO** over USB CDC. Three status reports identified firmware **1.0.17**, build `ce425f8ee4d4d911`, and board `rp2040_drv8462_nema23`. The TMP102 reported 19.625 °C. The INA226 reported 0.165–0.176 V at VM with the motor rail off. The winding limit was 1 A peak, both motor enable and power arm were false, and the firmware had issued no PD request.

With the Mac on DATA and a charger on PWR+DATA, USB stayed connected. The CH224A accepted a 15 V request, asserted power-good and reported 3 A available. The motor remained disabled during the arm attempt. The eFuse fault input asserted and the protected-rail interlock stayed low. The four INA226 samples during the one-second startup window were 0.169–0.173 V. The firmware reported `eFuse fault remains asserted after enable` and isolated the rail. The controller reported zero STEP pulses and 20.625 °C. The actual charger voltage during that direct-cable attempt is unknown.

During a charger-only check with the FNB58 OUT socket empty, the YMX source offered 9 V and 15 V on the meter’s PD Trigger screen. An initial 5.03 V capture had an unconfirmed connection from OUT to PWR+DATA. With the full path subsequently confirmed (YMX to IN, OUT to PWR+DATA, Mac to DATA) and PD COM off, turning over the plug at the meter’s IN socket brought the measured supply from near zero to 20.07 V. The firmware had issued no new voltage or motion command during that transition.

After a RUN restart, the controller’s own 15 V request brought the FNB58 from 20.07 V to 15.07 V. The CH224A reported PD active and 3 A available, and its power-good output was asserted. With the input settled, the arm check passed at 14.66 V on the protected rail. The winding limit was 1 A peak, with stop-on-fault and the PD power-good check enabled for the test.

The controller completed four full steps forward and four reverse at 10 full steps/s, issuing 64 STEP pulses in each direction. Its position counter went from 0 to 4 and back to 0 with zero pulse underruns. All six samples taken with the bridge enabled had verified DRV8462 register readback, 14.52–14.55 V on the protected rail, and clear driver and eFuse fault signals. The FNB58 measured 14.99–15.08 V from arming through the moves. The operator heard the enclosed motor. The shaft was out of view, so its physical travel remains unconfirmed.

The test finished stopped and disarmed. After a 5 V request, the FNB58 measured 5.03 V at the input and the INA226 read 0.176 V on the isolated motor rail. Winding-current calibration remains open.
