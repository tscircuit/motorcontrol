# NEMA17 CH32X035G8R6 and SS8812T

Version 0.5.0 targets the CH32X035G8R6 and SS8812T on the [v0.6.3 NEMA17 PCB](https://tscircuit.com/seveibar/nema17-usb-stepper?version=0.6.3#pcb). It adds an opt-in unsafe mode setting stored on each controller. It retains the v0.4.1 motion supervision fix, 800 RPM commands, tracking and all four USB-PD voltage modes. It uses the WCH bootloader. The RP2040 updater images are unchanged.

## Speed

Motorcontrol offers 1–800 RPM for Jog, Spin and Step at full, half and quarter resolution. TIM2 schedules electrical phase changes independently of USB and ADC work. Each startup checks the phase timer at the maximum command rate with the bridge disabled. Check `phase_clock_ok` in `driver_status` before running. The speed setting is a command. The motor has no shaft feedback, and it may miss steps or stall under load. A finite move may finish before reaching its speed setting. See [speed limits and ramp times](../../docs/protocol.md#ch32-nema17-speed). The position tracking API retains its original limits.

The firmware prepares the fixed portions of status messages at startup. Periodic reports and client polls can then run during motion within the same 5 ms supervision deadline. Use the [timing diagnostics](../../docs/protocol.md#ch32-nema17-speed) in `driver_status` to check reporting overhead and the intervals between motion checks.

## Power and installation

**Dangerous. Operating above 9 V is unsafe.**

1. Stop the motor and disconnect PWR. Keep DATA connected. Use the serial command `{"cmd":"bootloader","id":1}` to enter the WCH loader, then close the port. For recovery with all power disconnected, hold BOOT while connecting DATA and release it.
2. With only the intended WCH target present, check the chip and UID with `wchisp info`. For the correct CH32X035G8R6, run `wchisp flash nema17.bin` and check for `Verify OK`. The step counter resets on reboot.
3. Check `status` on the DATA port at 115200 baud. Look for board ID `ch32x035_ss8812t_nema17`, firmware `0.5.0`, disabled outputs, no active voltage request, and the expected temperature.
4. In Motorcontrol Desktop or [Motorcontrol](https://motorcontrol.tscircuit.com/), open the motor’s **⋯ → Motor voltage** menu. A voltage selection requests power immediately. The first move defaults to 9 V.
5. To remember approval for higher voltages, check **Unsafe mode** and confirm the warning. You can also confirm when choosing 12, 15 or 20 V. The board remembers this for everyone using it, across resets, unplugging and switching computers. The warning icon stays visible even at 9 V. To revoke approval, stop the motor and uncheck **Unsafe mode**. Verify that the icon clears and check measured PWR.
6. A reset leaves outputs off and makes no voltage request. Faults and loss of heartbeat can still stop motor power. Stop releases the bridge. Disconnect PWR to remove input power.

Blank or invalid settings default to off. A full flash erase can remove the setting. Check the reported setting before handing a board to another user. See the [voltage protocol](../../docs/protocol.md#ch32-nema17-usb-pd).

## Build

Use GNU Make, the RISC-V bare-metal GCC toolchain and newlib headers. On macOS use `gmake` and pass `NEWLIB=/path/to/include` if needed. The existing NEMA8 submodule supplies the pinned ch32fun dependency.

```sh
git submodule update --init firmware-c/nema8/vendor/ch32fun
make -C firmware-c/nema17-ss8812t
scripts/test_native.sh
```

The result is `nema17.bin`. Native tests simulate time, GPIO and USB. Physical motion, tuning and the power path need board testing. The tests do not certify the board for any supply voltage.

## Track a potentiometer

Check `capabilities.tracking_supported` first. The [tracking protocol](../../docs/protocol.md#position-tracking) specifies the power and heartbeat prerequisites and the accepted ranges. Start at the current reported position. Save that value as `origin` and the current knob byte as `zero`. The faster reversed demo maps an increasing ADC code to increasing steps.

```c
// Input values are 0..255. One turn of the knob spans 300 mechanical degrees.
// Use the origin in signed quarter steps. Round once, without accumulating deltas.
int numerator = (raw - zero) * 8000;
int target_quarters = origin_quarters +
    (numerator + (numerator >= 0 ? 1530 : -1530)) / 3060;
```

Send `target_quarters / 4.0` as `target_full_steps`. Apply the knob noise filter before converting. Keep at most one update awaiting acknowledgement, replacing any pending sample with the newest value. Acknowledge receipt independently of arrival at the goal. On stale input, a fault or a rejected update, stop and end the heartbeat. With a healthy heartbeat the controller can finish the last accepted move even if no more setpoints arrive.

Update any client that checks for an exact older firmware version before using it with this build. The board is open loop at the shaft. If it slips or is moved while the coils are released, re-establish the reference.
