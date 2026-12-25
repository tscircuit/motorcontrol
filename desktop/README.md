# Motorcontrol Desktop

The packaged Mac app opens a standalone window using AppKit and WebKit. Windows and source builds open your default browser. Both serve the bundled dashboard on a private loopback address. Bench, single stepper, two- and three-axis gantry, BLDC, songs, assets and firmware use the same pages as the website. The native process uses pySerial to open USB serial devices. Keep the dashboard visible while moving. Disconnect before changing dashboards. **Quit desktop** shuts down the companion and releases its serial handles.

[Signed downloads for Apple silicon and Windows x64](https://motorcontrol.tscircuit.com/desktop.html). Open the DMG and copy the app to Applications, or run the Windows executable. On Linux, run the source with Python 3.10+ and pySerial, USB serial permissions and a desktop automounter.

## Mac window

In the signed Mac app, use **⌘1** for Motors, **⌘2** for Bulk flash and **⌘3** for Firmware. The View menu lists all nine views. **⌃⌘S** toggles the sidebar. Motors and Firmware share their USB connections. Disconnect before switching to a different controller view. The window remembers its size and the last dashboard. The batch history stays in memory, so export it before quitting.

The Mac app uses the system Save dialog for CSV and part downloads. External guides open in your browser. Switching away from Motorcontrol cancels a running batch spin test. Wait for programming to finish before quitting or changing views.

## Motor power

Select **Motors → Power** on a stopped SS8812T running v0.6.0 or later. Use **Run** for motion and **Hold** for holding position. Apply the settings and check the confirmed peak current in the panel heading. The default for both is 30% (396 mA). Heartbeat loss or restart restores that default. Read the [current limits](../firmware-c/nema17-ss8812t/README.md#motor-current) before increasing either setting. Bulk flash verification and Spin test require both defaults.

## Bulk flash and spin test

Open **Bulk flash** in Motorcontrol Desktop. The scan runs on this computer, only while the batch page is open. Close other serial dashboards. This station targets the [v0.6.3 NEMA17 with CH32X035G8R6 and SS8812T](../firmware-c/nema17-ss8812t/README.md). It uses a separate programmer from the RP2040 updater.

1. Leave every **PWR** port empty. Hold **BOOT** while connecting each **DATA** cable, then release BOOT. For a running SS8812T, select it and use **Enter BOOT** instead. **Blink LED** helps identify a controller running the application.
2. Check each board model, then choose **Select BOOT** or check individual rows. **Flash selected** starts programming immediately. The bootloader identifies its microcontroller but cannot identify the driver IC or check the PWR socket. Programming erases the previous application and resets position.
3. Up to eight selected devices program in parallel. Each worker checks the expected UID on its own open USB handle before erase, writes the embedded v0.6.0 image, verifies it and requests reset. A dropped board, wrong UID or other error leaves that board unverified. On **Waiting for restart**, wait a few seconds, then reconnect the same DATA cable without holding BOOT if necessary. Keep PWR disconnected. **Verified** requires a matching application UID and firmware, a healthy phase timer, disabled outputs and no active voltage request. A running controller alone earns no flash credit. A warning icon beside the version means the controller has saved unsafe mode. The batch screen reports the setting in the CSV and never enables it.
4. To test motion, secure the motors and clear their shafts. Connect a fixed 9 V USB-PD source to each selected PWR port. Choose **Select testable** or select individual rows, then click **Spin test**. The test starts immediately and commands one forward revolution at up to 60 RPM on each selected motor. The station never requests elevated voltage. It sends a stop after the move. **Stop all tests**, Space and Esc cancel motion. Hiding the dashboard stops the test. Disconnect PWR if stop cannot be confirmed.
5. Check actual shaft motion and mark **Turned** or **Didn’t turn**. The controller only reports electrical steps. Unplug PWR before preparing more boards. Unplugged boards keep their rows. **Export CSV** before **New batch** or quitting the app. The session counts unique IDs and stays in memory until cleared or the companion closes.

The helper uses libusb. Windows requires WinUSB access to the **WCH bootloader** interface. Do not change the running board’s USB serial driver. Linux requires access to both USB interfaces. If a hub or OS exposes only one DATA port after a simultaneous reset, reconnect boards individually without BOOT to finish verification. Several boards can share the USB serial string CH17. Identity comes from the silicon UID.

### Image and USB helper

On **Motors → ⋯ → Motor voltage**, the **Unsafe mode** checkbox saves approval on that board for all users, including after a restart. This requires v0.5.0 or later. Stop and uncheck it there to revoke approval. Choosing 9 V keeps the setting. A restart does not request a higher voltage.

The bundled [SS8812T image](images/ss8812t-0.6.0.bin) was built from [the v0.6.0 sources](../firmware-c/nema17-ss8812t/) with the pinned ch32fun submodule, RISC-V GCC 16.2.0 and newlib headers. Its SHA-256 is `f8dabe0cfadc64a660dd2d4d1db12135e9b3a14c50866370f26e4ce77374a5de`. The package build checks this hash before compiling the image into the USB helper. A firmware update requires refreshing the binary, version, hash and station checks, then rebuilding the helper.

The standalone [motorcontrol-isp helper](isp/) links [wchisp](https://github.com/ch32-rs/wchisp/tree/f51b1ce729d1b3e85e3756ce41c1fb29f1a39dd8). Its [GPLv2 license](isp/LICENSE), Rust source and locked dependencies are included with the build. Use stable Rust with Cargo and the platform C toolchain. Build from the repository root.

```sh
cargo build --release --locked --manifest-path desktop/isp/Cargo.toml
cargo test --release --locked --manifest-path desktop/isp/Cargo.toml
python desktop/motorcontrol.py --batch
```

## RP2040 firmware

Unplug PWR and connect only the target board by DATA. On the **Firmware** page, connect the motor, select **Update**, then **Start update**. The page releases every controller it holds before handing the update to the native process. The updater checks the bundled SHA-256, requires an acknowledged stop, sends the native bootloader command, and writes to the single newly mounted RP2040 drive. Leave other USB devices in place throughout the update. It verifies the original device ID, board profile, firmware version and build fingerprint over serial after restart. Keep PWR disconnected if verification fails. For recovery, use the Firmware page's instructions and the correct UF2 for the physical PCB.

The updater matches the running native NEMA17 firmware profile. It cannot identify a blank board, an incorrectly provisioned board, or a board running unrelated firmware. Use the documented physical PCB target and manual installation in those cases. The BLDC and gantry dashboards remain available for normal operation.

| Reported board profile | Bundled image provenance |
| --- | --- |
| rp2040_drv8825 | PCB 1.0.42, native.yml artifact 14400250000 at b561ae0 |
| rp2040_drv8847 | Older NEMA17, native.yml artifact 14399773851 at b561ae0 |
| rp2040_drv8825_pd | DRV8825 with PD sensing, 1.0.25 UF2 with idle holding from [the firmware source](https://github.com/tscircuit/motorcontrol/commit/67b3717b1e5e2b25ab9a6768f9b75c454d69f589) |

The exact source commits, hashes and expected build IDs are in [images/manifest.json](images/manifest.json). When refreshing an image, update the manifest and run the tests. A newer running version is protected against downgrade. The application icon and wordmark come from [tscircuit/design](https://github.com/tscircuit/design/tree/4ec8d68a5a13c182842fd61ece1686e178d7ad20/ts-logo).

## Development

Install stable Rust and Cargo for the USB helper. The macOS window requires macOS 12 or later and builds with Swift from Xcode Command Line Tools. Use `--browser` to launch the packaged app with the system browser instead. Run these commands from the repository root in a Python virtual environment.

```sh
python -m pip install -r desktop/requirements.txt
python -m unittest discover -s desktop -p 'test_*.py'
python desktop/motorcontrol.py
python desktop/build.py
```

The build writes to `build/desktop/`. Pull requests build and smoke-test development packages without release credentials. To publish customer downloads after merging, run **Release Motorcontrol Desktop** on the default branch in tscircuit/tscircuit-desktop. That workflow builds the current motorcontrol main commit and uses the desktop project's Apple Developer ID, notarization, and Windows Artifact Signing configuration. Motorcontrol releases use their own tag prefix and leave the desktop app's latest release in place.
