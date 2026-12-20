# NEMA17 CH32X035G8R6 and SS8812T

This native firmware adds protocol 3 tracking to the [0.1.2 bench controller](https://github.com/tscircuit/usb-pd-motherboard/tree/b74339aae5357cf71732b8d2f64d60efeb970220/examples/knob/controller) for the [v0.6.3 PCB](https://tscircuit.com/seveibar/nema17-usb-stepper?version=0.6.3#pcb). Version 0.2.0 is a development build. It targets this CH32 and driver only. The RP2040 builds and their updater images are unchanged.

## Build

Use GNU Make, the RISC-V bare-metal GCC toolchain and newlib headers. On macOS use `gmake` and pass `NEWLIB=/path/to/include` if needed. The existing NEMA8 submodule supplies the pinned ch32fun dependency.

```sh
git submodule update --init firmware-c/nema8/vendor/ch32fun
make -C firmware-c/nema17-ss8812t
scripts/test_native.sh
```

The result is `nema17.bin`. Native tests simulate time, GPIO and USB. Physical motion, tuning and the power path need board testing. The bench controller has a replacement power socket. Check the fitted power path before any 9 V trial. Do not assume other assemblies match it.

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

The motherboard's current 0.1.2 client checks the exact firmware version and sends finite moves. It needs a matching client update before hardware use. The board is open loop at the shaft. If it slips or is moved while the coils are released, re-establish the reference.
