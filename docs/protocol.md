# Serial protocol

Newline-delimited JSON at 115200 baud. Protocol version remains **3**; the new capability fields are additive. The transport drops whole lines longer than 512 characters and reads at most 128 characters per loop iteration.

| Command | Fields | Behavior |
| --- | --- | --- |
| `heartbeat` | none | Renew motion lease; no acknowledgement |
| `status` | `id` | Emit telemetry, then acknowledgement |
| `stop` | `id` | Release motor coils |
| `start` | `id`, `mode`, `resolution`, `direction`, `speed_sps`, optional `steps` | Start explicit motion after safety checks |
| `set_threshold` | `id`, `threshold_c` | Persist alarm threshold while stopped |
| `beep` | `id` | Play a 600 ms test tone on the board buzzer |
| `identify` | `id` | Blink the status LED when `capabilities.identify_led_supported` is true |
| `set_device_name` | `id`, `name` | Persist USB name while stopped; acknowledge before reset after 750 ms |

`mode` is `steps` or `continuous`; `direction` is `1` or `-1`. Counts and speed use the selected resolution. A supported resolution is a key in `capabilities.resolutions`; its value is the number of increments per full motor step. For example `quarter: 4` means four increments per full step, only when supported by the connected driver.

```json
{"id":1,"cmd":"start","mode":"steps","resolution":"half","direction":1,"speed_sps":40,"steps":200}
```

An acknowledgement has `type: "ack"`, the supplied `id`, and `ok`. Failed commands include `error`; successful commands include the current `threshold_c`, `device_name`, and `restarting` state. Clients must wait for acknowledgement before displaying a setting as saved. A heartbeat does not start or resume motion.

Telemetry runs every 250 ms and retains existing protocol-3 fields (temperature/alarm, fault state, motion counts/state, current availability, USB naming, device ID, LED state). New identity fields are `board_id`, `mcu`, and `driver`.

`capabilities` contains:

- `resolutions`, `full_steps_per_revolution`.
- `min_speed_sps`, `max_speed_sps`, `max_steps`.
- `start_below_c`, `shutdown_c`, `threshold_min_c`, `threshold_max_c`.
- `heartbeat_timeout_ms`, `buzzer_hz`.
- `step_note`, `current_note`.

Boards with both an identification LED and a buzzer advertise `identify_led_supported: true` and a positive `buzzer_hz`. The motor menu then offers separate **Blink to find it** and **Test buzzer** actions. CH32 NEMA17 firmware v0.1.1 accepts `beep` while idle on DATA alone. It reports `buzzer_on` during the tone and cancels it on Stop, motion or USB disconnect.

The dashboard uses these fields to populate options, limits, estimates and hardware labels. Older version-3 firmware without capabilities falls back to the original board values. `current_a: null` / `current_available: false` means no measurement; it is not zero current. `usb_name_supported: false` means the rename control is unavailable, without disabling motion commands.

Device renaming preserves VID/PID and serial number in the provided USB adapter. The connection drops during reset; reconnect after the device re-enumerates. No move is resumed after reconnect.

## Ramped motion additions (protocol 3)

`start` accepts optional `acceleration_sps2` in selected increments/sec². Capabilities add `acceleration_supported`, `min_acceleration_sps2`, `max_acceleration_sps2`, and `default_acceleration_sps2`. Telemetry adds `acceleration_sps2`, `profile_speed_sps`, `late_steps`, and `max_step_lateness_us`. Profile speed is not a measured shaft speed. See README for alignment, final-phase dwell, immediate safety stops, and scheduler limitations.

## Buzzer byte songs

`{"cmd":"play_song","id":1,"hex":"b80164000000140070036400"}` plays A4 (440 Hz) for 100 ms, a 20 ms rest, then A5 (880 Hz) for 100 ms. `{"cmd":"stop_song","id":2}` cancels playback/test tone without silencing temperature protection. Successful commands use the normal acknowledgement format.

Binary `.bin` files contain repeated four-byte records: unsigned 16-bit frequency in Hz, then unsigned 16-bit duration in milliseconds, both little-endian. Frequency is 0 (rest) or 100–10000 Hz; duration is 20–5000 ms. Maximum 192 bytes / 48 records / 60 seconds. The dashboard validates the file locally and sends its hex encoding in one command, below the 512-character framing limit. MP3/WAV/MIDI decoding is not provided. Tunes are held in RAM and not saved to flash.

Playback is nonblocking, requires the motor stopped, and is rejected during alarms or pending resets. Starting a motor, stopping/disconnecting, a test tone or a temperature/sensor alarm cancels the tune. A tune does not resume after an alarm. An abrupt cable removal allows the bounded tune to finish if the board stays powered. The default variable-pitch adapter uses PWM; other boards can omit `buzzer.play(hz)` to report unsupported.

Capabilities: `song_supported`, `song_format: "u16le-hz-u16le-ms"`, `song_max_bytes`. Telemetry: `song_playing`, `song_note` (1-based, 0 idle), `buzzer_frequency_hz`. `buzzer_on` is false during rests. Download `dist/example-song.bin` for an original ascending example tune.


## Smooth jog release

Updated firmware advertises `deceleration_supported: true`. Start a half-step jog with `start`, `mode: "continuous"`, `resolution: "half"`, `speed_sps` and `acceleration_sps2`. `{"cmd":"decelerate","id":3}` turns that jog into a bounded deceleration tail using the same acceleration magnitude. Telemetry reports `motion_mode: "braking"`, remaining steps and planned speed, then `stop_reason: "Jog release complete"`. Repeated deceleration commands do not extend the tail; issuing one while stopped does not start motion. It rejects a finite-step move.

The tail ends at the profile’s low starting rate before releasing coils. It is speed ramping, not current control. Keep sending heartbeats through deceleration. `stop`, faults and heartbeat expiry still disable outputs immediately. `decelerate` does not bypass any thermal, sensor or driver protection.

### Idle holding

Native stepper firmware advertises `hold_position_supported: true`. Send `{"cmd":"decelerate","hold_position":true}` to retain the last coil phase after the braking tail, or add `"hold_position":true` to a finite `start` to hold at its target. Omit the field for the existing behavior. Decelerating a stopped motor never energizes it.

During a hold, telemetry reports `motion_mode: "stopped"`, `motor_enabled: true`, and `motor_holding: true`. The controller emits no steps. Keep sending heartbeats. An explicit stop, lost USB or heartbeat, or a protection trip releases the coils. A heartbeat by itself never restores a released hold.

## Commanded position reference

`position_full_steps` accumulates signed commanded increments across all moves, normalized to full steps. Half-step output adds/subtracts 0.5; full-step output adds/subtracts 1. This is not an encoder measurement and does not count initial alignment or external motion. It starts at zero for each controller run.

`position_session` is a fresh random nonce for each controller run on the MicroPython platform. Clients must pair it with `device_id` before reusing saved targets. Unsupported platforms may report null. The gantry page saves three pairs of coordinates in local storage and requires matching device/session identities to execute a return.

## Live jog intent

`jog_update_supported: true` enables `{"cmd":"jog","id":4,"resolution":"full","direction":1,"speed_sps":150,"acceleration_sps2":600}`. From stopped, this starts continuous motion with only driver wake delay. From continuous/braking, it retargets the ramp without waiting for completion. Same-direction updates preserve the current rate; direction/resolution changes restart at the low starting rate. Finite-step moves reject this command. Use `decelerate` on release and keep heartbeats running.

The RP2040 profile reports `min_speed_sps: 0`, `max_speed_sps: null`: speeds must be finite and strictly positive. Null means there is no configured upper bound; actual scheduler throughput remains finite. Other profiles may retain numerical bounds.

## Fixed gantry ramps

`fixed_ramp_ms: 400` advertises support for `ramp_ms: 400` on `jog` and `start`. The gantry sends this fixed value and does not expose acceleration customization. Acceleration is derived as `speed_sps / 0.4`, without the legacy acceleration ceiling. These profiles begin and end at zero speed, omit the alignment/final-phase timing dwells, and support single-step triangular moves. Short moves and release before reaching full speed use the corresponding shorter partial ramp; step quantization and scheduling latency affect physical timing. Other ramp durations are rejected. Explicit Stop remains immediate.

## Prepared coordinated moves

`deferred_start_supported: true` enables `start` with `mode: "steps"`, `defer: true`. It validates and prepares the finite profile, energizes the retained motor phase, and reports `motion_mode: "prepared"` without stepping. `run_move` starts its timing from receipt; Stop or faults cancel preparation. Clients prepare both axes before dispatching both run commands.

Automatic moving telemetry has `compact: true` and omits static capabilities/identity; merge it into the last full snapshot. Full `status` replies and completion frames replace that snapshot. Continuous status polling during motion is unnecessary.


## NEMA23 WAGO motor-rail measurement

The DRV8462 Rev N target advertises `capabilities.protected_rail_voltage_supported`.
Full and compact telemetry include `protected_rail_voltage_v` in volts at the driver,
downstream of the eFuse and reverse-blocking diode. A valid zero represents a
discharged rail. A missing or invalid INA226 sample gives `null`. The upstream
PD voltage request is reported separately in `pd_voltage_requested`.

## CH32 NEMA17 speed

On the CH32X035 and SS8812T, firmware versions from v0.4.0 onward advertise `capabilities.max_speed_rpm` of 800 for jog, spin and finite moves. The `speed_sps` field uses increments of the selected resolution. Apply both the mechanical ceiling and the absolute `max_speed_sps` limit. Convert with `rpm × full_steps_per_revolution × resolution_factor / 60`, rounded to the nearest 0.001. Older firmware reports only its increment limit.

| Resolution | Increments per revolution | Maximum speed (increments/s) | Shortest nominal ramp to 800 RPM |
| --- | ---: | ---: | ---: |
| Full | 200 | 2666.667 | 0.67 s |
| Half | 400 | 5333.333 | 1.33 s |
| Quarter | 800 | 10666.667 | 2.67 s |

Acceleration is still limited to 4000 selected increments/s². Short moves may begin braking before reaching the requested rate. Reversing a jog decelerates before changing direction. `decelerate` ramps down. `stop` releases the bridge immediately. The separate position tracking controller keeps its 200 full steps/s limit.

The driver advances in quarter steps in all three modes. The timer probe at startup runs with the bridge disabled. The `driver_status` reply includes `phase_clock_ok` and `phase_probe_cycles` for 320 intervals, nominally 1,440,000 cycles at 48 MHz. A failed probe blocks jog, spin and finite moves. These values and the step counter cannot confirm shaft speed or missed steps.

Firmware v0.4.1 adds three diagnostic fields to `driver_status`. Reading them does not renew the heartbeat.

| Field | Meaning |
| --- | --- |
| `max_report_us` | Longest time spent building a telemetry frame since boot, in microseconds. Excludes USB transmission. |
| `max_motion_gap_us` | Longest interval observed between foreground checks while the phase timer was running, in microseconds. Resets at the start of a new jog, spin or finite move. |
| `supervision_trips` | Number of times since boot that the timer stopped the bridge due to a foreground delay over 5 ms, a lost USB configuration or an expired heartbeat. |

The timer can stop the bridge before the foreground records the final gap. Check the trip count as well as the reported intervals. Motorcontrol sends a heartbeat every 400 ms while the tab is visible. The firmware timeout is 1.5 seconds. Status requests alone do not keep the motor running.

## CH32 NEMA17 current

Firmware v0.6.0 adds `set_motor_current` for `ch32x035_ss8812t_nema17`. Require fresh telemetry with `capabilities.current_control_supported: true` and `capabilities.max_peak_ma: 1320`. Existing hosts start at the previous 30% reference. Configuration alone cannot start motion, enable holding, negotiate voltage or save voltage approval.

With motion, holding and tracking stopped, send a heartbeat, then set both percentages together. Keep sending heartbeats every 400 ms. The example changes the reference for a session and then restores the default. Wait for each acknowledgement and confirm the settings with fresh telemetry.

```jsonl
{"cmd":"heartbeat"}
{"cmd":"set_motor_current","run_percent":60,"hold_percent":25,"accept_risk":true,"id":14}
{"cmd":"status","id":15}
{"cmd":"set_motor_current","run_percent":30,"hold_percent":30,"id":16}
{"cmd":"status","id":17}
```

- Both percentages must be JSON integers from 10 through 100, in increments of 5. Hold must be at or below Run. Duplicate and extra fields are rejected.
- Above 30% Run, include literal `accept_risk: true` and check the motor and driver ratings. Omit this field otherwise. Saved unsafe voltage approval has no effect here. Raising current requires a healthy driver and valid board temperature below 60 °C. Motion above 30% stops at 65 °C. The existing 75 °C shutdown remains at lower settings.
- Above 60% Run, starting motion or tracking requires a verified profile of at least 9000 mW. `pd_contract_mw` is the capacity of the verified fixed USB-PD profile, zero before verification. Use a supply with enough additional capacity for the load.
- `run_current_percent` and `hold_current_percent` report the configured levels. `peak_setpoint_ma` in telemetry and `driver_status` reports the active full-scale reference before phase scaling, zero with outputs off. The example gives 792 mA while running and 330 mA when holding. Current measurement stays unavailable.
- Finite moves and jog braking use Hold if `hold_position` is enabled. Tracking uses Hold at its target, releases after two seconds and restores Run on retarget. `stop` releases immediately and keeps the settings for the session.
- Restart, USB deconfiguration or a missing heartbeat for over 1.5 seconds resets both to 30%. Loss of motor power, a temperature trip or a driver fault during motion also releases the coils. Check the next telemetry frame before restarting. No current setting is written to flash.

## CH32 NEMA17 USB-PD

The [CH32X035 and SS8812T firmware](../firmware-c/nema17-ss8812t) from v0.3.0 onward advertises `board_id: "ch32x035_ss8812t_nema17"`, `capabilities.pd_voltages: [9,12,15,20]` and `capabilities.pd_override_above_v: 9`. These are firmware choices. The attached supply must offer the selected fixed PDO at 500 mA or more. No PPS or nearby-voltage substitution is used.

**Dangerous. Operating above 9 V is unsafe.** For v0.5.0 and later check `capabilities.persistent_unsafe_mode_supported` and the boolean `unsafe_mode` in fresh telemetry. The saved approval applies to this physical controller for all users and hosts. It defaults to off. It stores no voltage or motion command.

* To enable, show a warning about the persistence and require explicit acceptance. While stopped with a fresh heartbeat, send `{"cmd":"set_unsafe_mode","enabled":true,"accept_risk":true,"id":8}`. Wait for the acknowledgement and confirm `unsafe_mode: true` with `status`. This works with DATA alone. A flash error must stop the operation.
* To disable, stop and send `{"cmd":"set_unsafe_mode","enabled":false,"id":9}`. Verify `unsafe_mode: false` and check PWR. This cancels an elevated request and attempts to return to the default source voltage. Choosing 9 V alone leaves approval unchanged.
* Resets, idle time, disconnects, heartbeat loss and faults preserve approval. On reboot the board reads a versioned record tied to the controller UID in the final 256-byte flash page. Blank, damaged or foreign records default to off. Only explicit changes write flash. A full chip erase can clear it.
* For older firmware keep consent local to a verified live session. Return to 9 V, power loss or disconnect ends that session. Never save consent in the browser or replay an elevated voltage after reconnect.

* Start stopped, with holding and tracking off. The controller boots without a motor-voltage request. For 9 V send `{"cmd":"set_pd_voltage","voltage":9,"id":10}`.
* Above 9 V, include `accept_risk: true` in every request. When using board approval, also include `use_saved_mode: true`. Firmware rejects this if the saved setting is off. Legacy requests with explicit risk acceptance still work once and never change the stored setting. Send `{"cmd":"heartbeat"}` and keep sending it every 400 ms while using this mode. With PWR connected and the initial contract ready, an example request is `{"cmd":"OVERRIDE SAFETY CONTROLS","voltage":12,"accept_risk":true,"id":11}`. Use 12, 15 or 20 as an integer. The command requests that voltage once. The firmware validates each command independently. Temperature must be valid and below 60 °C, with no driver fault.
* Check the matching acknowledgement, then wait for fresh telemetry with both the requested `pd_voltage_requested` and `motor_power_ready: true`. The controller waits for PD completion and checks measured PWR VBUS within −0.30/+0.50 V of the target. `pwr_vbus_v` measures upstream of the fuse and diode. It cannot establish downstream continuity or winding current. If verification fails, inspect `power_error` and measured VBUS. An earlier contract may remain if a new request is rejected.
* A 1.5 s heartbeat timeout, USB deconfiguration, supply loss, sensor fault, driver fault or 75 °C shutdown inhibits motion. On loss of permission for an elevated contract the firmware attempts to request the default 5 V where the PD state permits. The charger can keep VBUS high. Disconnect PWR to remove input power.
* The override leaves bridge current, temperature, voltage, driver fault and motion checks in place. It does not move the motor. Use `{"cmd":"stop","id":12}` to release the coils. Stop alone does not disconnect PWR.

## Position tracking

The [CH32X035 and SS8812T NEMA17](../firmware-c/nema17-ss8812t) advertises `capabilities.tracking_supported`. Check that flag before using this mode. Set gains and limits before starting. Stop before changing gains.

Use a stopped motor with verified motor power and a fresh heartbeat. Keep sending heartbeats throughout tracking, including while idle. The example assumes the current position is zero. Send one JSON object per line and check the matching acknowledgement before sending the next target.

```jsonl
{"cmd":"heartbeat"}
{"cmd":"start","id":21,"mode":"tracking","target_full_steps":0,"kp":16,"ki":0,"kd":0.08,"speed_sps":150,"acceleration_sps2":1200}
{"cmd":"track","id":22,"target_full_steps":12.5}
{"cmd":"track","id":23,"target_full_steps":14.75}
{"cmd":"track","id":24,"target_full_steps":-2.25}
{"cmd":"stop","id":25}
```

| Field | Accepted values | Default |
| --- | --- | --- |
| `target_full_steps` | Absolute step counter from −100000 to 100000, multiples of 0.25 | Required |
| `kp` | 0.1–64 per second | 16 |
| `ki` | 0–64 per second squared | 0 |
| `kd` | 0–1, dimensionless | 0.08 |
| `speed_sps` | 1–200 full steps/s | 150 |
| `acceleration_sps2` | 10–4000 full steps/s², whole numbers | 1200 |

Use plain decimal numbers with at most three fractional digits. The start command sets gains and motion limits for one session. Each `track` replaces the pending target and keeps the velocity ramp. The acknowledgement means the target was accepted. Telemetry reports `motion_mode: "tracking"`, `target_full_steps` and `position_full_steps`. The latter counts commanded quarter steps. There is no encoder feedback or missed-step correction.

The nominal 1 ms loop computes velocity from step error, a bounded integral and a filtered derivative of the generated steps. The integral defaults to zero. Braking and acceleration limits apply through reversals, so the motor may continue briefly in the old direction. Targets are software coordinates and do not establish physical travel limits.

At the goal the driver holds for two seconds, then releases the coils while staying in tracking mode. A different target wakes it. Stop, heartbeat expiry (1.5 s), USB loss, power loss, a driver fault or thermal shutdown ends the session. Subsequent updates cannot restart it. The host must stop on loss of its position source.

## DRV8825 RGB / USB-PD additions (protocol 3)

`capabilities.led_colors` and `capabilities.pd_voltages` advertise controls; absent/empty fields leave older boards unchanged.

- `set_led`: `color` is `auto` or one advertised color. Alarms and driver/sensor faults override manual colors. Telemetry includes `led_selection` and `led_color`.
- `set_pd_voltage`: `voltage` is one advertised value (5, 9, 12, 15, 20). Requires the motor stopped and no pending restart; disables the driver before changing selectors. Telemetry includes `pd_voltage_requested`, `motor_power_ready`, and `pd_voltage_measured: null`. `motor_power_ready` means a non-5 V request and a completed two-second settling timer, not verified voltage or PG. Motion is rejected until that timer completes. Reset restores the 5 V disabled state.
- `winding_current_a`: two signed nominal INA240 samples, or null on clipping/read failure. `current_a` is their vector magnitude in amps. These readings are uncalibrated, instantaneous and not supply current; motion telemetry includes refreshed samples.

The new board supports `full:1`, `half:2`, `quarter:4`, `eighth:8`, `sixteenth:16`. Hardware MODE pins fix 1/16 microsteps; the selected increment groups STEP pulses. Existing counts, speed and commanded full-step coordinates retain their protocol meaning.

## Native C / PIO firmware

All three [native board targets](../firmware-c/boards/README.md) retain protocol 3.
The deprecated DRV8847 NEMA17 target uses the same start/jog/decelerate/prepared
GOTO/settings/buzzer interface, advertising only full/half stepping and fixed
400 ms ramps. Its capabilities omit `pd_voltages` and `led_colors`, set current
stream and pulse-test support false, and report unavailable measurements as null.
`hardware_steps_executed` and `coil_step_rate_hz` describe actual selected bridge
transitions, not STEP pulses or shaft feedback. It rejects unsupported board
controls rather than touching the latest board's PD/RGB/ADC pins. Existing web
pages discover these capabilities without changes. The following STEP/ADC
additions apply to the DRV8825 and both NEMA23 targets.

The DRV8825/RGB native application retains protocol 3 and all dashboard commands. Full telemetry adds `firmware: "native-c-pio"`, `firmware_version`, and `firmware_build` (source/configuration fingerprint). `capabilities.hardware_pulse_timing` is true and `max_step_pulse_hz` is 200000. Speed remains selected increments/sec, but requests are rejected when `speed_sps * 16 / resolution_factor` exceeds that hardware pulse limit. Minimum selected speed is 0.01 increments/sec.

`pulse_rate_hz` measures emitted STEP pulses over approximately 100 ms, not shaft speed. `pulse_queue_underruns` counts unexpected PIO FIFO starvation. Native legacy scheduler lateness fields remain zero; there is no cooperative per-step scheduler. Position counts emitted electrical pulses, including partially executed selected increments. Compact frames include resolution, steps/revolution, target speed, acceleration and direction to keep live units current.

`test_pulses` accepts integer `pulses` from 1 to 100000 and finite `pulse_hz` from 1 to 200000 while stopped. It keeps the motor driver disabled, outputs STEP pulses only, and applies ordinary heartbeat, USB, driver and temperature protections. Completion reports `pulse_test_pulses` and `pulse_test_elapsed_us`. Tests do not advance the commanded motor position.

`bootloader` stops the driver and enters the UF2 bootloader. Setting CDC baud to 1200 also requests BOOTSEL. See [native build/install/safety guide](../firmware-c/README.md).

## Stall response (native firmware 1.0.14+)

Controllers advertising `stall_response_supported` accept
`{"cmd":"set_stall_response","beeping_on":true,"stop_ms":0}` while stopped.
Both fields are required. `stop_ms` is an integer from 0 to 60000; zero
disables auto-stop. Settings persist across restart; defaults are beeping on
and auto-stop off. Existing names and temperature settings are migrated.

Telemetry reports `stall_beeping_on`, `stall_stop_ms`, `stall_active` and
`stall_elapsed_ms`. NEMA17 uses the calibrated firmware estimator's definite
`suspected` state; unknown, uncertain and stale results clear the timer.
NEMA23 uses valid sensorless torque stall detection. Only enabled finite or
continuous motion counts. A continuous detection lasting the configured time
stops with `Stall auto-stop timeout`; it does not restart automatically.

From 1.0.15, beeping follows a fresh valid current score >=65, including
`uncertain` estimates. Confidence gates only auto-stop, not the audible warning.
`stall_beep_active` reports this independent audible warning. Unknown or stale
estimates do not beep.

Stall audio is three 70 ms chirps at 1800 Hz, spaced 70 ms apart, repeating
every 700 ms. Overheat keeps its 2731 Hz alarm and takes priority. These
settings do not change thermal, electrical or communication protection.
The NEMA17 estimator remains experimental; a configured timeout follows
its detections, not independent shaft feedback.

## Sensitivity, stall-based homing and travel bounds (1.0.16)

`set_stall_sensitivity` takes `sensitivity` (integer 0–100), saved on the
controller. The current-pattern score threshold is `100 - sensitivity`;
default 35 preserves the previous score threshold of 65. The graph and warning
use the same threshold. NEMA23 uses its existing stall torque threshold control.

`run_stall_homing` takes `speed_full_sps`, `max_travel_full_steps`, and
`backoff_full_steps`. It seeks the negative stop, backs off, seeks the positive
stop, backs off, and returns to zero. A candidate contact must persist for
100 ms, and current must clear during each backoff. Every leg is a finite move
with a travel ceiling and timeout. Unsupported boards reject it. The calibrated
NEMA17 needs 9 V and 25, 60, or 100 full steps/sec; the default UI uses 60, a
1000-step ceiling, and 100-step backoff. The backoff must be long enough for a
steady-speed current window. Hard stops must tolerate this contact procedure.

The usable maximum excludes the configured backoff and a conservative detector
response allowance. These are inferred, commanded-step bounds, not encoder
measurements. A stall elsewhere, mechanical slip or manually moving the shaft
can invalidate the physical reference; rehome after any of these. The existing
experimental detector has not been qualified as an independent travel-safety
sensor. Hardware end switches are required for independent position protection.

Telemetry includes `homing_active`, `homing_phase`, `homing_message`, `homed`,
`homing_required`, `bounds_saved`, `bounds_min_full_steps`, and
`bounds_max_full_steps`. Phases 1/3 seek, 2/4 back off, 5 returns, 6 failed,
7 completed. Only a complete successful procedure saves a new range. Stop,
USB/heartbeat loss, faults, no contact, no clearance, and timeout abort it.
Homing changes `position_session`, invalidating saved-position bookmarks.

Each controller enforces its own bounds in the STEP-pulse scheduler. Queued
pulses reserve remaining travel, finite moves beyond the range are rejected,
and continuous jog/braking is clipped at the boundary. Direct pulse tests are
unavailable with saved bounds. Reboots preserve the range but invalidate the
position reference; normal motion is blocked until rehomed. Homing may search
outside the old range, but remains limited by its explicit search ceiling.

The single-axis and XY pages offer **Run Stall-based Homing**. XY homes connected
controllers sequentially, aborting the batch on a failed/disconnected axis.
The general single-controller dashboard uses the same runner. No homing is
automatically run by loading the page or installing firmware.

## Shared default model (1.0.17)

All native DRV8825-family controllers initialize the shared current-pattern model;
there is no serial-number allowlist for estimation or homing. The training set
still comes from the original motor and is not evidence of independent validation
on every motor. `current_stall_model_scope` is `shared-default`. Per-controller
sensitivity remains saved locally. The default homing operating points remain
9 V at 25, 60 or 100 full steps/sec. Hardware profiles without this current
estimator do not gain it merely by sharing a USB name.

### Gantry soft limits

C firmware on DRV8825 and both NEMA23 boards advertises
`capabilities.soft_limits_supported`. While stopped, send
`{"cmd":"set_soft_limits","enabled":true,"min_full_steps":-100,"max_full_steps":100}`.
Bounds must be finite, ordered multiples of 1/16 full step, within ±1 billion
full steps, and contain the current commanded position. Homed bounds intersect
this range and cannot be widened or disabled by this command. Disable custom
limits with `{"cmd":"set_soft_limits","enabled":false}`.

Telemetry reports `soft_limits_enabled`, `soft_limit_min_full_steps`, and
`soft_limit_max_full_steps`. The pulse generator enforces the effective bounds
for jogging, braking, and finite moves, including already queued pulses. Finite
moves outside the range are rejected. These session-only limits reset on reboot
or a new homing operation; reconnecting alone does not clear them. DRV8847 and
MicroPython firmware do not support this command. Position remains commanded
steps, not measured shaft position.

The gantry page discovers browser Gamepad API devices before motion is enabled.
Click Detect joystick and press a physical button if the browser has not exposed
the device yet. Select the device, X/Y axes and hold-to-move button; live values
show which inputs are changing. Defaults use axes 0/1 (left stick) and button 0
(A/Cross). Center the stick while holding the button before moving, including
after focus loss, stopping, or reconnection. Browser permission/API errors are
shown separately from a connected device waiting for motion to be enabled.
Release decelerates; Space/Escape or Stop stops immediately.

On the gantry page, Set minimum here / Set maximum here immediately apply the
current axis position. Setting the first end leaves the opposite custom end
open; setting the second end preserves the first. Existing homed bounds still
apply. Stop both axes before capturing either position.
