# NEMA17 DRV8825 with PD sensing

Build with `-DMOTOR_BOARD=drv8825_pd`. Firmware 1.0.26 targets PCB 1.0.48
(and 1.0.47 with the same populated sensing circuits). Board ID is
`rp2040_drv8825_pd`. The existing `drv8825` target supports PCB 1.0.42.

The single-motor and gantry dashboards can hold the final coil phase after a jog
or saved-position move. Stop, loss of heartbeat, or loss of qualified PD power
releases the coils.

GPIO7 reads active-high POWER_GOOD with internal pulls disabled. INA226 at
I²C1 address 0x40 measures raw PWR USB VBUS. GPIO26/27 also serve TMP102.
INA226 register 0x02 uses 1.25 mV per count. Its configuration is 0x4526,
continuous bus-voltage-only conversion with 16 averages and 1.1 ms conversion
time. Winding ADC capture continues on GPIO28/29.

Telemetry includes `pd_power_good`, `pd_voltage_measured` (null on sensor
failure), and `pd_voltage_valid`. The dashboard, single-motor and gantry pages
show POWER_GOOD and measured voltage. Firmware and board capabilities identify
the revision and sensing source.

Voltage changes reset qualification. After the existing two-second settling
interval, motion requires three consecutive 100 ms samples within ±5% of the
requested voltage, POWER_GOOD high, and fresh sensor data. Missing or invalid
measurements and out-of-range voltage reset qualification. POWER_GOOD loss is
checked each protection loop; voltage loss is checked each 100 ms sample.
Motion stops and requires an explicit new motion command after recovery.
Startup requests 5 V and holds the motor disabled.

If a request of 9 V or higher is still unready 500 ms after the settling
interval, the buzzer plays an error pattern twice, two seconds apart.
A valid measurement below 1 V with POWER_GOOD low selects the three-note
“buh buh duh” disconnected pattern (220 / 220 / 330 Hz). Other power faults
select the descending “ehh arr” negotiation pattern (440 / 294 Hz).
Both use a four-second notification window, then stay quiet while the same
fault persists. A recovered supply rearms the notification, so another unplug
plays the disconnected pattern again. A change between disconnected input
and negotiation failure also starts a fresh notification. Changing the requested
voltage rearms it; reissuing the same voltage while the same fault persists
keeps it quiet. Recovery silences any active tone.
Temperature alarms have priority. `pd_alarm_active` reports the notification
window and `pd_fault_kind` reports `none`, `disconnected`, or `negotiation`.
At the default 5 V setting the PD alarms remain silent.

## Silent mode

Open the motor card’s settings and select **Silent mode** while the motor is stopped and its coils are released. The setting applies to this power session. The serial equivalent is `{"cmd":"set_silent_mode","enabled":true}`. Send `false` to return to normal timing.

The RP2040 shifts individual microsteps up to 7/16 of a nominal interval on either side of their planned time. Each group closes on its original deadline. This spreads the sound of periodic STEP edges while preserving the number of pulses, average speed, acceleration profile and selected motor supply. The existing 1/16 indexer, bridge enable and current-reference wiring are used in both modes.

The timing applies to motion requested at 3,200–16,000 hardware pulses/s, or 60–300 RPM with a 200-step motor. The ordinary pulse schedule handles other speeds, pulse diagnostics and the calibrated low-speed stall-homing range. Holding uses the usual final coil phase. Telemetry reports the session setting in `silent_mode` and its use on the current move in `silent_mode_active`.

### Choosing a supply voltage

Select **Motor voltage** separately in the motor card settings. On the bench motor, changing from 15 V to 12 V with Silent mode enabled reduced 4–16 kHz microphone energy by another 0.9 dB at 90 RPM and 4.6 dB at 225 RPM. At 225 RPM the measured winding-current vector was 0.85 A RMS at 15 V, 0.82 A at 12 V and 0.59 A at 9 V. Testing covered one forward and one reverse pass per setting. Available torque under load still needs measurement. [Spectrum](../../../docs/drv8825-pd/silent-mode-spectrum.png) · [Measured levels](../../../docs/drv8825-pd/silent-mode-levels.csv)

Circuit references:
- https://imrishabh18--rp2040-motor-controller-v1-0-48.tscircuit.app/engineering/pd-power-good.md
- https://imrishabh18--rp2040-motor-controller-v1-0-48.tscircuit.app/engineering/pd-voltage-monitor.md
