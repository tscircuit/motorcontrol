// Drives the Motors app's device layer against the built-in simulator.
// Timing is real (the simulator runs on timers), so each case takes a moment.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boardInfo, motorVoltage } from "../../src/app/boards";
import { MotorDevice } from "../../src/app/device";
import { firmwareState, sha256Hex } from "../../src/app/firmware";
import { keyCaps, keyDirection, keyName, keysLabel, nextKeys, presetKeys, type KeyScheme } from "../../src/app/keys";
import { peakMa, powerStopForKey, powerStops } from "../../src/app/motor-current";
import type { PortLike, SerialLike } from "../../src/app/protocol";
import { SimSerial } from "../../src/app/sim";
import { MotorStore } from "../../src/app/store";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 6000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw Error("Timed out waiting for the simulated motor");
    await sleep(25);
  }
}

function bench(spec: string, remembered: Record<string, string> = {}) {
  const notes: { kind: string; message: string }[] = [];
  const saved = new Map<string, string>(Object.entries(remembered));
  const serial = new SimSerial(spec);
  const image = new Uint8Array([1, 2, 3]).buffer;
  const store = new MotorStore({
    serial,
    notify: (kind, message) => notes.push({ kind, message }),
    storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => void saved.set(key, value) },
    loadImage: async () => image,
    pickDrive: async () => serial.drive(() => "1.0.18"),
  });
  const stopTimers = store.start();
  // Closing every port ends the simulator's timers so the test process can exit.
  const stop = async () => {
    stopTimers();
    for (const device of [...store.devices]) await store.remove(device);
    for (const port of serial.ports) if (port.opened) await port.close();
  };
  const errors = () => notes.filter((note) => note.kind === "error").map((note) => note.message);
  return { store, serial, notes, errors, saved, image, stop };
}

async function connect(spec: string) {
  const b = bench(spec);
  await b.store.add("nema23");
  const device = (): MotorDevice => b.store.devices[0]!;
  await until(() => !!device()?.last?.capabilities);
  return { ...b, device };
}

test("identifies boards and picks the motor voltage", () => {
  assert.equal(boardInfo({ board_id: "rp2040_drv8825" }).family, "nema17");
  assert.equal(boardInfo({ board_id: "rp2040_drv8462_nema23" }).defaultVoltage, 15);
  assert.equal(boardInfo({ board: "Some NEMA 23 prototype" }).family, "nema23");
  assert.equal(boardInfo({}).family, "stepper");
  assert.equal(motorVoltage([5, 9, 12, 15, 20], null, 9), 9);
  assert.equal(motorVoltage([5, 9, 12, 15, 20], 12, 9), 12);
  assert.equal(motorVoltage([5, 12, 20], null, 9), 12, "falls back to the lowest motor voltage");
  assert.equal(motorVoltage([5, 12, 20], 28, 9), 12, "ignores a saved voltage the board no longer offers");
  assert.equal(motorVoltage([], null, 9), null);
  assert.equal(motorVoltage(undefined, null, 9), null);
});

test("Auto Detect finds the NEMA8 and runs bounded bench jogs", async (t) => {
  const commands: string[] = [];
  let granted = false;
  let moving = false;
  let driverReady = true;
  let dropJogReply = false;
  const port: PortLike = {
    readable: null,
    writable: null,
    getInfo: () => ({ usbVendorId: 0x1209, usbProductId: 0xd035 }),
    async open() {
      let input!: ReadableStreamDefaultController<Uint8Array>;
      this.readable = new ReadableStream({ start(controller) { input = controller; } });
      this.writable = new WritableStream({ write(bytes) {
        const command = new TextDecoder().decode(bytes);
        commands.push(command);
        let response: string;
        switch (command) {
          case "status\n": response = moving ? "nema8 moving" : "nema8 idle"; break;
          case "stop\n": moving = false; response = "stopped"; break;
          case "forward\n":
          case "reverse\n":
            if (dropJogReply) return;
            moving = driverReady;
            response = driverReady ? "jog started" : "driver unavailable: check motor power and UART";
            break;
          default: throw Error(`Unexpected command ${command}`);
        }
        input.enqueue(new TextEncoder().encode(response + "\r\n"));
      } });
    },
    async close() { this.readable = this.writable = null; },
  };
  let unrelatedOpened = false;
  const unrelated: PortLike = {
    ...port,
    getInfo: () => ({ usbVendorId: 0x1209, usbProductId: 0x0001 }),
    async open() { unrelatedOpened = true; throw Error("Unexpected device"); },
  };
  const serial: SerialLike = {
    async getPorts() { return granted ? [port, unrelated] : [unrelated]; },
    async requestPort(options) {
      assert.deepEqual(options?.filters, [{ usbVendorId: 0x2e8a }, { usbVendorId: 0x1209, usbProductId: 0xd035 }]);
      granted = true;
      return port;
    },
  };
  const store = new MotorStore({ serial, notify() {} });
  t.after(async () => { for (const device of store.devices) await store.remove(device); });
  await store.autoDetect();
  const device = store.devices[0]!;
  assert.equal(device.name, "NEMA8");
  assert.equal(device.nema8Status, "idle");
  assert.equal(device.last, null, "the bench status must not masquerade as protocol telemetry");
  assert.equal(device.settings.keys, null);

  const forward = device.jogNema8(1);
  assert.equal(device.canJogNema8, false);
  await device.jogNema8(-1); // a second click cannot queue another jog
  await forward;
  assert.equal(device.nema8Status, "moving");
  assert.deepEqual(commands, ["status\n", "forward\n"]);

  moving = false; // the firmware released the bridge when the pulse count ran out
  device.heartbeat();
  await until(() => device.canJogNema8);
  await device.jogNema8(-1);
  assert.equal(device.nema8Status, "moving");
  store.stopAll();
  await until(() => device.canJogNema8);
  assert.equal(commands.at(-1), "stop\n");

  const cancelledJog = device.jogNema8(1);
  await device.stop(); // cancel the queued jog before the write can run
  await cancelledJog;
  assert.equal(commands.filter(command => command === "forward\n").length, 1);

  driverReady = false;
  await device.jogNema8(-1);
  assert.match(device.error ?? "", /Driver unavailable/);
  assert.equal(device.nema8Status, "idle");

  dropJogReply = true;
  await device.jogNema8(1);
  assert.match(device.error ?? "", /Jog was not confirmed/);
  assert.equal(device.canJogNema8, false);
  device.heartbeat();
  await until(() => device.canJogNema8);

  await device.markLost();
  await device.jogNema8(1);
  assert.equal(commands.at(-1), "status\n");
  await store.restore();
  assert.equal(store.devices.length, 1);
  assert.equal(store.devices[0]!.key, device.key);
  assert.equal(store.devices[0]!.live, true);
  assert.deepEqual(commands, ["status\n", "forward\n", "status\n", "reverse\n", "stop\n", "stop\n", "reverse\n", "forward\n", "status\n", "status\n"]);
  assert.equal(unrelatedOpened, false);
});

test("flags outdated and unverifiable firmware", () => {
  const manifest = { rp2040_drv8825: { file: "a.uf2", version: "1.0.17", sha256: "" } };
  const board = { type: "telemetry" as const, protocol: 3, board_id: "rp2040_drv8825", firmware: "native-c-pio" };
  assert.equal(firmwareState({ ...board, firmware_version: "1.0.17" }, manifest).outdated, false);
  assert.equal(firmwareState({ ...board, firmware_version: "1.0.9" }, manifest).outdated, true);
  assert.equal(firmwareState({ ...board, firmware_version: "1.1.0" }, manifest).outdated, false, "never offers a downgrade");
  const python = firmwareState({ type: "telemetry", protocol: 3, board_id: "rp2040_drv8825" }, manifest);
  assert.deepEqual([python.outdated, python.selfReboot, python.current], [true, false, "Unknown"]);
  const unlisted = firmwareState({ type: "telemetry", protocol: 3, board_id: "other", firmware: "native-c-pio", firmware_version: "1.0.16" }, manifest);
  assert.deepEqual([unlisted.outdated, unlisted.image, unlisted.target], [true, null, "1.0.17"]);
});

test("SS8812T updates use the desktop image and never suggest a downgrade or UF2", () => {
  const ch = { type: "telemetry" as const, protocol: 3, board_id: "ch32x035_ss8812t_nema17", firmware: "native-c-ch32" };
  const wrong = { [ch.board_id]: { file: "rp2040.uf2", version: "1.0.25", sha256: "" } };
  for (const [firmware_version, expected] of [["0.1.0", true], ["0.4.1", true], ["0.5.0", true], ["0.6.0", false], ["0.10.0", false]] as const) {
    const status = firmwareState({ ...ch, firmware_version }, wrong);
    assert.deepEqual([status.target, status.outdated, status.image, status.versionKnown], ["0.6.0", expected, null, true]);
  }
  assert.equal(firmwareState(ch, null).versionKnown, false);
});

test("CH32 NEMA17 uses the shared stepper card from either chooser and on reconnect", async (t) => {
  const info = { usbVendorId: 0x1209, usbProductId: 0xd035 };
  const telemetry = {
    type: "telemetry", protocol: 3, board_id: "ch32x035_ss8812t_nema17", device_id: "ch17-test",
    firmware: "native-c-ch32", firmware_version: "0.1.1", temperature_c: 21.5,
    motor_power_ready: true, pd_voltage_requested: 9, usb_name_supported: false,
    capabilities: { buzzer_hz: 4000, identify_led_supported: true, resolutions: { full: 1, half: 2, quarter: 4 }, pd_voltages: [9] },
  };
  for (const path of ["auto", "nema17", "restore"]) {
    const commands: string[] = [];
    const port: PortLike = {
      getInfo: () => info, readable: null, writable: null,
      async open() {
        let input!: ReadableStreamDefaultController<Uint8Array>;
        const emit = (value: unknown) => input.enqueue(new TextEncoder().encode(JSON.stringify(value) + "\n"));
        this.readable = new ReadableStream({ start(controller) { input = controller; emit(telemetry); } });
        this.writable = new WritableStream({ write(bytes) {
          const line = new TextDecoder().decode(bytes).trim();
          if (line === "status") return emit(telemetry);
          const { cmd, id } = JSON.parse(line);
          commands.push(cmd);
          emit({ type: "ack", id, ok: true });
        } });
      },
      async close() { this.readable = this.writable = null; },
    };
    const serial: SerialLike = {
      async getPorts() { return path === "restore" ? [port] : []; },
      async requestPort(options) {
        assert.deepEqual(options?.filters, [{ usbVendorId: 0x2e8a }, info]);
        return port;
      },
    };
    const store = new MotorStore({ serial, notify() {} });
    t.after(async () => { for (const device of store.devices) await store.remove(device); });
    if (path === "restore") await store.restore();
    else if (path === "auto") await store.autoDetect();
    else await store.add("nema17");
    assert.equal(store.devices.length, 1, path);
    const device = store.devices[0]!;
    assert.equal(device.kind, "stepper");
    assert.equal(device.isCh32, true);
    assert.equal(device.board.family, "nema17");
    assert.equal(device.blockedReason(), null);
    assert.equal(device.resolutions.quarter, 4);
    assert.equal(device.caps.buzzer_hz, 4000);
    await device.signal("identify");
    await device.signal("beep");
    assert.deepEqual(commands.filter(c => c !== "status"), ["identify", "beep"]);
    assert.equal(firmwareState(device.last, null).outdated, true);
    assert.equal(firmwareState(device.last, null).image, null);
    assert.equal(firmwareState({ ...device.last!, firmware_version: "0.4.1" }, null).outdated, true);
    assert.equal(firmwareState({ ...device.last!, firmware_version: "0.5.0" }, null).outdated, true);
    assert.equal(firmwareState({ ...device.last!, firmware_version: "0.6.0" }, null).outdated, false);
  }
});

test("NEMA8 protocol 3 uses the common motion and settings model", async (t) => {
  const port: PortLike = {
    getInfo: () => ({ usbVendorId: 0x1209, usbProductId: 0xd035 }),
    readable: null,
    writable: null,
    async open() {
      const telemetry = {
        type: "telemetry", protocol: 3, board_id: "ch32x035_tmc2209_nema8", device_id: "nema8-test",
        firmware: "native-c-ch32", firmware_version: "1.0.18", temperature_c: 24.5,
        motor_power_ready: true, pd_voltage_requested: 9,
        capabilities: { resolutions: { full: 1, half: 2, eighth: 8 }, pd_voltages: [9, 15] },
      };
      let input!: ReadableStreamDefaultController<Uint8Array>;
      const emit = (value: unknown) => input.enqueue(new TextEncoder().encode(JSON.stringify(value) + "\n"));
      this.readable = new ReadableStream({ start(controller) { input = controller; emit(telemetry); } });
      this.writable = new WritableStream({ write(bytes) {
        const line = new TextDecoder().decode(bytes).trim();
        if (line === "status") return emit(telemetry);
        const { id, cmd } = JSON.parse(line);
        if (cmd === "status") emit(telemetry);
        emit({ type: "ack", id, ok: true });
      } });
    },
    async close() { this.readable = this.writable = null; },
  };
  const store = new MotorStore({ serial: { async requestPort() { return port; } }, notify() {} });
  t.after(async () => { for (const device of store.devices) await store.remove(device); });
  await store.autoDetect();
  const device = store.devices[0]!;
  assert.equal(device.kind, "stepper");
  assert.equal(device.board.family, "nema8");
  assert.equal(device.board.defaultVoltage, 9);
  assert.equal(device.blockedReason(), null);
  assert.equal(device.resolutions.eighth, 8);
  assert(device.settings.keys);
  assert.equal(await device.rename("NEMA8 bench"), true);
  assert.equal(device.name, "NEMA8 bench");
  assert.equal(firmwareState(device.last, null).outdated, false);
});

test("the first jog powers the motor by itself, then moves while held", async () => {
  const { device, errors, stop } = await connect("nema23");
  assert.equal(device().last!.motor_power_ready, false);
  assert.equal(device().settings.mode, "jog", "jog is the control a new motor starts with");
  device().arrowDown(1);
  await until(() => device().state === "powering");
  await until(() => device().state === "moving");
  assert.equal(device().last!.pd_voltage_requested, 15, "requests the board's default motor voltage");
  await until(() => device().last!.position_full_steps! > 5);
  device().arrowUp();
  await until(() => device().state === "ready");
  assert.equal(device().driving, 0);
  assert.deepEqual(errors(), []);
  await stop();
});

test("releasing during power-up never starts the motor", async () => {
  const { device, stop } = await connect("nema23");
  device().updateSettings({ mode: "jog" });
  device().arrowDown(-1);
  await until(() => device().state === "powering");
  device().arrowUp();
  await until(() => device().last!.motor_power_ready === true);
  await sleep(400);
  assert.equal(device().last!.motor_enabled, false);
  assert.equal(device().last!.position_full_steps, 0);
  await stop();
});

test("Stop during power-up also cancels a pending Step", async () => {
  const { device, stop } = await connect("nema23");
  try {
    device().updateSettings({ mode: "step" });
    device().arrowDown(1);
    await until(() => device().state === "powering");
    await device().stop();
    await until(() => device().last?.motor_power_ready === true);
    await sleep(400);
    assert.equal(device().last?.motor_enabled, false);
    assert.equal(device().last?.position_full_steps, 0);
  } finally { await stop(); }
});

test("a supply that can't deliver the voltage raises a toast and a card error", async () => {
  const { device, errors, stop } = await connect("nema23:nopd");
  device().updateSettings({ mode: "spin" });
  device().arrowDown(1);
  await until(() => errors().length > 0);
  assert.match(errors()[0]!, /Couldn't get 15 V for the motor/);
  assert.match(device().issue!, /Couldn't get 15 V/);
  assert.equal(device().driving, 0);
  assert.equal(device().last!.motor_enabled, false);
  await stop();
});

test("step mode moves the chosen distance, reversed when asked, and can hold", async () => {
  const { device, errors, stop } = await connect("nema23");
  device().updateSettings({ mode: "step", stepAmount: 20, rpm: 120, reverse: true, hold: true });
  device().arrowDown(1);
  await until(() => device().stepping);
  await until(() => !device().stepping);
  assert.equal(device().last!.position_full_steps, -20);
  assert.equal(device().state, "holding");
  device().updateSettings({ hold: false });
  await until(() => device().state === "ready");
  assert.deepEqual(errors(), []);
  await stop();
});

test("spin keeps running until the same arrow or Stop", async () => {
  const { device, store, stop } = await connect("nema23");
  device().updateSettings({ mode: "spin", rpm: 60 });
  device().arrowDown(1);
  device().arrowUp(); // releasing the arrow does not stop a spin
  await until(() => device().state === "moving");
  await sleep(300);
  assert.equal(device().driving, 1);
  device().arrowDown(1);
  await until(() => device().state === "ready");
  device().arrowDown(-1);
  await until(() => device().state === "moving");
  store.stopAll();
  await until(() => device().state === "ready");
  assert.equal(device().driving, 0);
  await stop();
});

test("a stop the board decides on its own is reported", async () => {
  const { device, errors, stop } = await connect("nema23");
  device().updateSettings({ mode: "spin" });
  device().arrowDown(1);
  await until(() => device().state === "moving");
  const beat = device().heartbeat;
  device().heartbeat = () => {}; // the tab stops sending heartbeats
  await until(() => errors().length > 0);
  assert.match(errors()[0]!, /this tab stopped responding/);
  assert.equal(device().driving, 0);
  device().heartbeat = beat;
  await stop();
});

test("settings are remembered per motor and a renamed motor keeps its card", async () => {
  const { device, saved, store, stop } = await connect("nema23");
  const key = device().key, id = device().id!;
  device().updateSettings({ mode: "step", rpm: 77 });
  assert.equal(JSON.parse(saved.get(`motorcontrol:motor:${id}`)!).rpm, 77);
  assert.equal(await device().rename("X axis"), true);
  await until(() => device().state === "restarting");
  await until(() => device().state === "ready" && device().name === "X axis", 8000);
  assert.equal(store.devices.length, 1);
  assert.equal(device().key, key);
  assert.equal(device().settings.rpm, 77);
  await stop();
});

test("updates firmware through the bootloader drive and verifies the new version", async () => {
  const { device, store, image, errors, stop } = await connect("nema23:old");
  store.manifest = { rp2040_drv8462_nema23: { file: "x.uf2", version: "1.0.18", sha256: await sha256Hex(image) } };
  assert.equal(store.anyOutdated, true);
  await store.startUpdate(device());
  assert.equal(device().update?.step, "drive");
  assert.equal(device().state, "restarting");
  await store.writeUpdate(device());
  assert.equal(device().update?.step, "done");
  assert.equal(device().last!.firmware_version, "1.0.18");
  assert.equal(store.anyOutdated, false);
  assert.deepEqual(errors(), []);
  await stop();
});

test("refuses an image that fails its hash", async () => {
  const { device, store, stop } = await connect("nema23:old");
  store.manifest = { rp2040_drv8462_nema23: { file: "x.uf2", version: "1.0.18", sha256: "00" } };
  await store.startUpdate(device());
  assert.equal(device().update?.step, "error");
  assert.equal(device().lost, false, "the motor is left running its current firmware");
  await stop();
});

test("SS8812T Power Slider snaps from the actual default and fine-tuned Run settings", () => {
  assert.deepEqual(powerStops, [25, 50, 75, 100]);
  assert.deepEqual(powerStops.map(peakMa), [330, 660, 990, 1320]);
  assert.equal(powerStopForKey(30, "ArrowLeft"), 25);
  assert.equal(powerStopForKey(30, "ArrowRight"), 50);
  assert.equal(powerStopForKey(30, "Home"), 25);
  assert.equal(powerStopForKey(95, "End"), 100);
  assert.equal(powerStopForKey(95, "ArrowDown"), 75);
  assert.equal(powerStopForKey(10, "ArrowUp"), 25);
  assert.equal(powerStopForKey(10, "ArrowDown"), 25);
  assert.equal(powerStopForKey(30, "Tab"), null);
  assert.equal(powerStopForKey(50, "ArrowRight"), null, "native stepping handles values on the scale");
});

test("simulated motors appear only from the Simulated Motor button", async () => {
  const notes: string[] = [];
  const hardware = new SimSerial(""); // a computer with no motor plugged in
  const simulator = new SimSerial();
  const store = new MotorStore({ serial: hardware, simulator, notify: (_kind, message) => notes.push(message) });
  const stopTimers = store.start();
  await store.autoDetect();
  await store.add("nema17");
  await store.add("nema23");
  assert.equal(store.devices.length, 0, "Auto Detect and the NEMA buttons never invent a motor");
  assert.equal(simulator.ports.length, 0);

  await store.addSimulated();
  await store.addSimulated();
  assert.deepEqual(store.devices.map((d) => [d.name, d.simulated, d.board.family]),
    [["Simulated NEMA17", true, "nema17"], ["Simulated NEMA23", true, "nema23"]]);
  const first = store.devices[0]!;
  assert.deepEqual(first.currentLevels, { run: 30, hold: 30 });
  assert.equal(store.devices[1]!.currentLevels, null);
  assert.equal(await first.setMotorCurrent({ run: 60, hold: 25 }, true), true);
  assert.deepEqual(first.currentLevels, { run: 60, hold: 25 });
  for (const run of powerStops) {
    assert.equal(await first.setMotorCurrent({ run, hold: 25 }, run > 30), true);
    assert.deepEqual(first.currentLevels, { run, hold: 25 });
    assert.equal(first.last?.peak_setpoint_ma, 0, "applying power leaves the bridge off");
  }
  store.manifest = { rp2040_drv8825: { file: "x.uf2", version: "9.9.9", sha256: "" } };
  assert.equal(store.anyOutdated, false, "a simulated motor never asks for a firmware update");
  await store.startUpdate(first);
  assert.equal(first.update, null);

  first.updateSettings({ mode: "jog" });
  first.arrowDown(1);
  await until(() => first.state === "moving");
  assert.equal(first.last?.peak_setpoint_ma, 1320, "100% Run reaches full scale during motion");
  first.arrowUp();
  await until(() => first.state === "ready");

  await store.remove(first);
  await store.autoDetect();
  assert.equal(store.devices.length, 1, "Auto Detect does not bring a removed simulated motor back");
  await store.addSimulated();
  assert.deepEqual(store.devices.map((d) => d.name).sort(), ["Simulated NEMA17", "Simulated NEMA23"]);

  stopTimers();
  for (const device of [...store.devices]) await store.remove(device);
  for (const port of simulator.ports) if (port.opened) await port.close();
});

test("a PD-sensing board's status lines are not treated as faults", async () => {
  const { device, errors, stop } = await connect("nema17:sense");
  assert.equal(device().last!.power_error, "Select motor voltage");
  assert.equal(device().issue, null, "an idle rail is not an error on the card");
  device().updateSettings({ mode: "jog" });
  device().arrowDown(1);
  await until(() => device().last!.power_error === "Waiting for PD settling");
  assert.equal(device().state, "powering");
  await until(() => device().state === "moving");
  device().arrowUp();
  await until(() => device().state === "ready");
  assert.deepEqual(errors(), []);
  await stop();
});

test("a PD-sensing board that never gets its voltage is reported once it says so", async () => {
  const { device, errors, stop } = await connect("nema17:sense:nopd");
  device().updateSettings({ mode: "jog" });
  device().arrowDown(1);
  await until(() => errors().length > 0);
  device().arrowUp();
  assert.match(errors()[0]!, /Couldn't get 9 V for the motor.*PD POWER_GOOD is low/);
  assert.equal(device().last!.pd_fault_kind, "negotiation");
  assert.ok(device().issue);
  assert.equal(device().last!.motor_enabled, false);
  await stop();
});

const labels = (devices: MotorDevice[]) => devices.map((d) => (d.settings.keys ? keysLabel(d.settings.keys) : null));
const custom = (back: string, forward: string): KeyScheme => ({ back: "Key" + back, forward: "Key" + forward, shift: false, names: [back, forward] });

test("key schemes: labels, matching and what can be a custom key", () => {
  const [leftRight, upDown, shiftLeftRight, , ws] = presetKeys.map((preset) => preset.scheme);
  assert.equal(keyDirection(leftRight!, { code: "ArrowRight", shiftKey: false }), 1);
  assert.equal(keyDirection(leftRight!, { code: "ArrowRight", shiftKey: true }), 0, "Shift+arrow belongs to another motor");
  assert.equal(keyDirection(shiftLeftRight!, { code: "ArrowLeft", shiftKey: true }), -1);
  assert.equal(keyDirection(upDown!, { code: "ArrowDown", shiftKey: false }), -1);
  assert.equal(keyDirection(ws!, { code: "KeyW", shiftKey: false }), 1);
  assert.equal(keyDirection(ws!, { code: "KeyA", shiftKey: false }), 0);
  assert.deepEqual(keyCaps(shiftLeftRight!), ["⇧ ←", "⇧ →"]);
  assert.deepEqual(keyCaps(ws!), ["S", "W"]);
  assert.deepEqual([keysLabel(custom("Q", "R")), keyCaps(custom("Q", "R"))], ["Q R Keys", ["Q", "R"]]);
  assert.equal(keyName("KeyQ", "q"), "Q");
  assert.equal(keyName("Digit1", "!"), "1");
  assert.equal(keyName("ArrowUp", "ArrowUp"), "Up");
  assert.equal(keyName("F5", "F5"), "F5");
  assert.equal(keyName("Space", " "), null, "Space stops every motor");
  assert.equal(keyName("ShiftLeft", "Shift"), null);
  assert.equal(keysLabel(nextKeys(presetKeys.map((preset) => preset.scheme), [custom("Q", "R")])!), "Q R Keys");
});

test("each new motor takes the next key scheme, and custom pairs are remembered", async () => {
  const { store, saved, stop } = bench("nema17,nema23,nema17,nema23,nema17,nema23,nema17");
  for (let i = 0; i < 7; i++) await store.add("nema17");
  assert.deepEqual(labels(store.devices), ["Left/Right Arrow", "Up/Down Arrow", "Shift Left/Right Arrow", "Shift Up/Down Arrow",
    "W S Keys", "A D Keys", null]);
  const first = store.devices[0]!, second = store.devices[1]!, seventh = store.devices[6]!;

  for (const [back, forward] of [["Q", "R"], ["Z", "X"], ["J", "L"], ["U", "O"]]) store.setKeys(seventh, custom(back!, forward!));
  assert.equal(keysLabel(seventh.settings.keys!), "U O Keys");
  assert.deepEqual(store.savedKeys.map(keysLabel), ["U O Keys", "J L Keys", "Z X Keys"], "the last three, newest first");
  store.setKeys(first, store.savedKeys[2]!);
  assert.deepEqual(store.savedKeys.map(keysLabel), ["Z X Keys", "U O Keys", "J L Keys"]);
  assert.equal(JSON.parse(saved.get("motorcontrol:custom-keys")!).length, 3);
  store.setKeys(first, presetKeys[1]!.scheme);
  assert.deepEqual(store.sharingKeys(first, first.settings.keys!), [second], "two motors may share keys when the user says so");
  assert.equal(store.savedKeys.length, 3, "a built-in scheme is not saved as a custom one");

  // The second motor's Up/Down was only handed out, and the first motor has
  // since taken it by choice: on its return it gets the first free scheme.
  const id = second.id;
  await store.remove(second);
  await store.add("nema23");
  const back = store.devices.find((d) => d.id === id)!;
  assert.equal(keysLabel(back.settings.keys!), "Left/Right Arrow");
  await stop();
});

test("keys handed out earlier give way to a clash, keys the user chose do not", async () => {
  const leftRight = presetKeys[0]!.scheme;
  const id = (n: number) => "motorcontrol:motor:51m" + String(n).padStart(13, "0");
  const { store, stop } = bench("nema17,nema23,nema17", {
    [id(2)]: JSON.stringify({ keys: leftRight, keysAuto: true }),
    [id(3)]: JSON.stringify({ keys: leftRight, keysAuto: false, mode: null }),
    "motorcontrol:custom-keys": JSON.stringify([custom("Q", "R"), { back: "Space", forward: "KeyR" }, "junk"]),
  });
  for (let i = 0; i < 3; i++) await store.add("nema17");
  assert.deepEqual(labels(store.devices), ["Left/Right Arrow", "Up/Down Arrow", "Left/Right Arrow"]);
  assert.equal(store.devices[2]!.settings.mode, "jog", "a motor saved before jog was the default still starts in jog");
  assert.deepEqual(store.savedKeys.map(keysLabel), ["Q R Keys"], "unusable saved schemes are dropped");
  await stop();
});

test("ramp, microstepping, coil currents and the status light follow the motor", async () => {
  const { device, errors, stop } = await connect("nema23");
  assert.equal(device().rampActual(), 0.4);
  device().arrowDown(1);
  await until(() => device().state === "moving");
  assert.equal(device().last!.step_resolution, "half");
  assert.equal(device().last!.acceleration_sps2, 500, "standard ramp: 200 half steps/s reached in 0.4 s");
  assert.equal(device().last!.led_color, "blue");
  device().updateSettings({ rampSeconds: 2, resolution: "sixteenth" });
  await until(() => device().last!.step_resolution === "sixteenth");
  assert.equal(device().last!.acceleration_sps2, 800, "1600 sixteenth steps/s reached in 2 s");
  await until(() => device().currents.length >= 3);
  const sample = device().currents.at(-1)!;
  assert.ok(sample.b !== null && Math.abs(Math.hypot(sample.a, sample.b) - 2) < 0.01, "both coils of a 2 A drive");
  device().arrowUp();
  await until(() => device().state === "ready");
  assert.equal(device().last!.led_color, "green");
  device().updateSettings({ rpm: 240, resolution: "half" });
  assert.equal(device().rampActual(0.2), 1.6, "the board's acceleration ceiling stretches a quick ramp at high speed");
  assert.equal(device().rampActual(4), 4);
  assert.deepEqual(errors(), []);
  await stop();
});

test("SS8812T uses the advertised 800 RPM across resolutions and preserves older limits", async t => {
  const commands: { cmd: string; speed_sps?: number; resolution?: string; acceleration_sps2?: number }[] = [];
  const old = {
    type: "telemetry", protocol: 3, board_id: "ch32x035_ss8812t_nema17", device_id: "ch17-test",
    firmware: "native-c-ch32", firmware_version: "0.3.0", temperature_c: 21.5, motion_mode: "stopped",
    motor_power_ready: true, pd_voltage_requested: 9, motor_enabled: false,
    capabilities: { resolutions: { full: 1, half: 2, quarter: 4 }, full_steps_per_revolution: 200,
      max_speed_sps: 200, jog_update_supported: true, acceleration_supported: true, max_acceleration_sps2: 4000 },
  };
  const port: PortLike = {
    getInfo: () => ({ usbVendorId: 0x1209, usbProductId: 0xd035 }), readable: null, writable: null,
    async open() {
      let input!: ReadableStreamDefaultController<Uint8Array>;
      const emit = (d: unknown) => input.enqueue(new TextEncoder().encode(JSON.stringify(d) + "\n"));
      this.readable = new ReadableStream({ start(controller) { input = controller; emit(old); } });
      this.writable = new WritableStream({ write(bytes) {
        const line = new TextDecoder().decode(bytes).trim();
        if (line === "status") return emit(old);
        const c = JSON.parse(line);
        commands.push(c);
        if (c.cmd !== "heartbeat") emit({ type: "ack", id: c.id, ok: true });
      } });
    },
    async close() { this.readable = this.writable = null; },
  };
  const store = new MotorStore({ serial: { async requestPort() { return port; } }, notify() {} });
  t.after(async () => { for (const d of store.devices) await store.remove(d); });
  await store.add("nema17");
  const device = store.devices[0]!;
  for (const [resolution, factor] of Object.entries(old.capabilities.resolutions)) {
    device.updateSettings({ resolution, rpm: 60 });
    assert.equal(device.maxRpm, 60 / factor);
  }
  const fast = { ...old, firmware_version: "0.4.0", capabilities: { ...old.capabilities,
    max_speed_rpm: 800, max_speed_sps: 10666.667 } };
  device.receive(JSON.stringify(fast));
  assert.equal(device.settings.rpm, 60);
  for (const [resolution, factor] of Object.entries(old.capabilities.resolutions)) {
    commands.length = 0;
    device.updateSettings({ resolution, rpm: 800 });
    assert.equal(device.maxRpm, 800);
    assert.ok(!commands.some(c => c.cmd === "jog"));
    device.arrowDown(1);
    await until(() => commands.some(c => c.cmd === "jog"));
    const jog = commands.find(c => c.cmd === "jog")!;
    assert.equal(jog.resolution, resolution);
    assert.ok(Math.abs(jog.speed_sps! * 60 / (200 * factor) - 800) < 0.0001);
    assert.equal(jog.acceleration_sps2, 4000);
    await device.stop();
  }
  device.receive(JSON.stringify({ ...fast, board_id: "rp2040_drv8825" }));
  assert.equal(device.maxRpm, 240);
  device.receive(JSON.stringify({ ...fast, capabilities: { ...fast.capabilities, max_speed_sps: 200 } }));
  assert.equal(device.maxRpm, 15);
});

test("SS8812T confirms once per live unsafe session and never restores a high voltage", async t => {
  const saved = new Map([["motorcontrol:motor:ch17-test", JSON.stringify({voltage: 20})]]);
  const commands: { cmd: string; voltage?: number; accept_risk?: boolean }[] = [];
  const telemetry = {
    type: "telemetry", protocol: 3, board_id: "ch32x035_ss8812t_nema17", device_id: "ch17-test",
    firmware: "native-c-ch32", firmware_version: "0.3.0", temperature_c: 21.5,
    motor_power_ready: false, pd_voltage_requested: 0, motor_enabled: false, motion_mode: "stopped",
    capabilities: { pd_voltages: [9, 12, 15, 20], pd_override_above_v: 9 },
  };
  let input!: ReadableStreamDefaultController<Uint8Array>;
  const emit = (value: unknown) => input.enqueue(new TextEncoder().encode(JSON.stringify(value) + "\n"));
  let reject = false;
  let now = 100_000;
  const port: PortLike = {
    getInfo: () => ({ usbVendorId: 0x1209, usbProductId: 0xd035 }), readable: null, writable: null,
    async open() {
      this.readable = new ReadableStream({ start(controller) { input = controller; emit(telemetry); } });
      this.writable = new WritableStream({ write(bytes) {
        const line = new TextDecoder().decode(bytes).trim();
        if (line === "status") return emit(telemetry);
        const c = JSON.parse(line);
        commands.push(c);
        if (c.cmd === "heartbeat") return;
        if (c.cmd === "status") emit(telemetry);
        if (c.cmd === "OVERRIDE SAFETY CONTROLS" || c.cmd === "set_pd_voltage") {
          if (reject) return emit({ type: "ack", id: c.id, ok: false, error: "No fixed profile" });
          telemetry.pd_voltage_requested = c.voltage;
          telemetry.motor_power_ready = true;
        }
        emit({ type: "ack", id: c.id, ok: true });
      } });
    },
    async close() { this.readable = this.writable = null; },
  };
  const store = new MotorStore({
    serial: { async requestPort() { return port; } }, notify() {},
    now: () => now,
    storage: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v) },
  });
  t.after(async () => { for (const d of store.devices) await store.remove(d); });
  await store.add("nema17");
  const device = store.devices[0]!;
  await until(() => commands.length > 0);
  assert.equal(device.guardedPower, true);
  assert.equal(device.unsafeMode, false);
  assert.equal(device.selectedVoltage, 9);
  assert.equal(device.settings.voltage, null);
  await device.setVoltage(20);
  assert.match(device.error!, /Confirm unsafe mode/);
  assert.deepEqual(commands.map(c => c.cmd), ["status"]);
  reject = true;
  await device.setVoltage(12, true);
  assert.equal(device.unsafeMode, false);
  reject = false;
  for (const v of [12, 15, 20, 20]) {
    commands.length = 0;
    await device.setVoltage(v, v === 12);
    assert.deepEqual(commands.map(c => c.cmd), ["heartbeat", "OVERRIDE SAFETY CONTROLS", "status"]);
    assert.equal(commands[1]?.voltage, v);
    assert.equal(commands[1]?.accept_risk, true);
    assert.equal(device.selectedVoltage, v);
    assert.equal(device.unsafeMode, true);
    assert.equal(device.error, null);
    device.updateSettings({ rpm: 32 });
    assert.equal(JSON.parse(saved.get("motorcontrol:motor:ch17-test")!).voltage, null);
  }
  commands.length = 0;
  await device.setVoltage(28, true);
  assert.equal(commands.length, 0);
  reject = true;
  await device.setVoltage(12);
  assert.match(device.error!, /No fixed profile/);
  assert.equal(device.selectedVoltage, 20);
  assert.equal(device.unsafeMode, true);
  reject = false;
  await device.setVoltage(9);
  assert.equal(device.selectedVoltage, 9);
  assert.equal(device.unsafeMode, false);
  assert.deepEqual(commands.slice(-2).map(c => c.cmd), ["set_pd_voltage", "status"]);
  commands.length = 0;
  await device.setVoltage(12);
  assert.equal(commands.length, 0);
  // Even identical telemetry after a gap, power loss or device swap must not restore consent.
  for (const interrupt of [
    () => { now += 2000; },
    () => device.receive(JSON.stringify({ ...telemetry, motor_power_ready: false })),
    () => device.receive(JSON.stringify({ ...telemetry, device_id: "other" })),
  ]) {
    await device.setVoltage(15, true);
    assert.equal(device.unsafeMode, true);
    interrupt();
    device.receive(JSON.stringify(telemetry));
    assert.equal(device.unsafeMode, false);
    commands.length = 0;
    await device.setVoltage(20);
    assert.equal(commands.length, 0);
  }
  await device.setVoltage(9);
  for (const motion_mode of ["tracking", "continuous", "braking", "steps"]) {
    device.receive(JSON.stringify({...telemetry, motion_mode}));
    commands.length = 0;
    await device.setVoltage(12, true);
    assert.equal(commands.length, 0);
  }
  device.receive(JSON.stringify({...telemetry, motor_holding: true}));
  await device.setVoltage(15, true);
  assert.equal(commands.length, 0);
  // A board reappearing with an active high contract cannot move on an old preference.
  device.receive(JSON.stringify({...telemetry, pd_voltage_requested: 20}));
  device.arrowDown(1);
  await until(() => !!device.error?.includes("Confirm the active voltage"));
  assert.deepEqual(commands.map(c => c.cmd), ["stop"]);
  device.receive(JSON.stringify({...telemetry, motor_power_ready: false, pd_voltage_requested: 20}));
  device.updateSettings({ voltage: 20 });
  assert.equal(device.selectedVoltage, 9);
  commands.length = 0;
  device.arrowDown(1);
  await until(() => commands.some(c => c.cmd === "set_pd_voltage"));
  assert.equal(commands[0]?.voltage, 9);
  assert.ok(!commands.some(c => c.cmd === "OVERRIDE SAFETY CONTROLS"));
  await device.stop();
});

test("SS8812T reads persistent approval from each board and never restores power", async () => {
  let now = 100000, ignoreWrite = false;
  const commands: { cmd: string; enabled?: boolean; use_saved_mode?: boolean; voltage?: number; accept_risk?: boolean }[] = [];
  const device = new MotorDevice({ now: () => now, changed() {}, notify() {} });
  const state = {
    type: "telemetry", protocol: 3, board_id: "ch32x035_ss8812t_nema17", device_id: "A",
    firmware: "native-c-ch32", firmware_version: "0.5.0", temperature_c: 22,
    motor_power_ready: false, pd_voltage_requested: 0, motor_enabled: false, motion_mode: "stopped",
    unsafe_mode: false, capabilities: { pd_voltages: [9, 12, 15, 20], pd_override_above_v: 9,
      persistent_unsafe_mode_supported: true },
  };
  const report = () => device.receive(JSON.stringify(state));
  device.port = {
    open: async () => {}, close: async () => {}, readable: null,
    writable: new WritableStream({ write(bytes) {
      const c = JSON.parse(new TextDecoder().decode(bytes));
      commands.push(c);
      if (c.cmd === "heartbeat") return;
      if (c.cmd === "set_unsafe_mode" && !ignoreWrite) state.unsafe_mode = c.enabled;
      if (c.cmd === "set_pd_voltage" || c.cmd === "OVERRIDE SAFETY CONTROLS") {
        state.pd_voltage_requested = c.voltage;
        state.motor_power_ready = true;
      }
      if (c.cmd === "status") report();
      device.receive(JSON.stringify({ type: "ack", ok: true, id: c.id }));
    } }),
  };
  report();
  assert.equal(device.unsafeMode, false);
  await device.setVoltage(15);
  assert.equal(commands.length, 0);
  ignoreWrite = true;
  await device.setVoltage(15, true);
  assert.match(device.error!, /did not confirm/);
  assert.deepEqual(commands.map(c => c.cmd), ["heartbeat", "set_unsafe_mode", "status"]);
  ignoreWrite = false;
  commands.length = 0;
  await device.setVoltage(12, true);
  assert.equal(device.error, null);
  assert.equal(commands[1]?.accept_risk, true);
  assert.equal(commands[4]?.use_saved_mode, true);
  assert.equal(device.unsafeMode, true);
  await device.setVoltage(9);
  assert.equal(device.unsafeMode, true);
  commands.length = 0;
  now += 5000;
  assert.equal(device.unsafeMode, false);
  Object.assign(state, { motor_power_ready: false, pd_voltage_requested: 0 });
  report();
  assert.equal(device.unsafeMode, true);
  assert.equal(device.selectedVoltage, 9);
  assert.equal(commands.length, 0);
  await device.setVoltage(20);
  assert.deepEqual(commands.map(c => c.cmd), ["heartbeat", "OVERRIDE SAFETY CONTROLS", "status"]);
  assert.equal(commands[1]?.use_saved_mode, true);
  assert.equal(commands[1]?.accept_risk, true);
  await device.setVoltage(9);
  state.device_id = "B";
  state.unsafe_mode = false;
  report();
  commands.length = 0;
  await device.setVoltage(20);
  assert.equal(commands.length, 0);
  assert.equal(await device.setUnsafeMode(true), true);
  assert.equal(device.unsafeMode, true);
  assert.equal(await device.setUnsafeMode(false), true);
  assert.equal(device.unsafeMode, false);
  assert.deepEqual(commands.map(c => c.cmd), ["heartbeat", "set_unsafe_mode", "status", "set_unsafe_mode", "status"]);
  assert.equal(commands[3]?.enabled, false);
  assert.equal(commands[3]?.accept_risk, undefined);
  await device.close();
});

test("SS8812T current requires idle, explicit higher power, the same live board and a fresh readback", async () => {
  let now = 5000;
  const device = new MotorDevice({ now: () => now, changed() {}, notify() {} });
  const state = {
    type: "telemetry", protocol: 3, board_id: "ch32x035_ss8812t_nema17", device_id: "A",
    firmware: "native-c-ch32", firmware_version: "0.6.0", temperature_c: 23,
    motor_enabled: false, motor_holding: false, motion_mode: "stopped", unsafe_mode: true,
    run_current_percent: 30, hold_current_percent: 30, peak_setpoint_ma: 0,
    capabilities: { pd_override_above_v: 9, persistent_unsafe_mode_supported: true,
      current_control_supported: true, max_peak_ma: 1320, current_measurement_supported: false },
  };
  const report = () => device.receive(JSON.stringify(state));
  const commands: {cmd: string; run_percent?: number; hold_percent?: number; accept_risk?: boolean}[] = [];
  let ignore = false, silent = false, swap = false, reject = false;
  device.port = {
    open: async () => {}, close: async () => {}, readable: null,
    writable: new WritableStream({ write(bytes) {
      const c = JSON.parse(new TextDecoder().decode(bytes));
      commands.push(c);
      if (c.cmd === "heartbeat") {
        if (swap) { state.device_id = "B"; report(); }
        return;
      }
      if (c.cmd === "set_motor_current" && !ignore && !reject) {
        state.run_current_percent = c.run_percent;
        state.hold_current_percent = c.hold_percent;
      }
      if (c.cmd === "status" && !silent) report();
      device.receive(JSON.stringify({ type: "ack", id: c.id, ok: !reject, error: "Driver refused change" }));
    } }),
  };
  const higher = { run: 60, hold: 25 };
  report();
  assert.equal(device.unsafeMode, true);
  assert.equal(await device.setMotorCurrent(higher), false, "voltage approval cannot raise current");
  for (const levels of [{run: 5, hold: 5}, {run: 105, hold: 30}, {run: 50, hold: 55}, {run: 31, hold: 30}])
    assert.equal(await device.setMotorCurrent(levels, true), false);
  for (const blocked of [
    { motor_enabled: true }, { motor_holding: true }, { motion_mode: "tracking" }, { motion_mode: "braking" },
    { board_id: "rp2040_drv8825" }, { capabilities: { pd_override_above_v: 9 } },
    { capabilities: { ...state.capabilities, max_peak_ma: 1500 } }, { run_current_percent: null },
  ]) {
    device.receive(JSON.stringify({ ...state, ...blocked }));
    assert.equal(await device.setMotorCurrent(higher, true), false);
  }
  report();
  now += 5000;
  assert.equal(await device.setMotorCurrent(higher, true), false);
  assert.equal(commands.length, 0);
  report();
  const change = device.setMotorCurrent(higher, true);
  device.arrowDown(1);
  assert.equal(device.settingCurrent, true);
  assert.equal(await device.setMotorCurrent(higher, true), false);
  assert.equal(await change, true);
  assert.deepEqual(commands.map(c => c.cmd), ["heartbeat", "set_motor_current", "status"]);
  assert.equal(commands[1]?.accept_risk, true);
  assert.deepEqual(device.currentLevels, higher);
  assert.equal(device.currents.length, 0);
  assert.equal(device.settingCurrent, false);
  const defaults = { run: 30, hold: 30 };
  ignore = true;
  assert.equal(await device.setMotorCurrent(defaults), false);
  assert.match(device.error!, /did not confirm/);
  assert.equal(commands.at(-2)?.accept_risk, undefined);
  silent = true;
  assert.equal(await device.setMotorCurrent(higher, true), false);
  assert.match(device.error!, /did not confirm/);
  silent = ignore = false;
  reject = true;
  assert.equal(await device.setMotorCurrent(defaults), false);
  assert.match(device.error!, /Driver refused/);
  reject = false;
  assert.equal(await device.setMotorCurrent(defaults), true);
  assert.equal(device.error, null);
  commands.length = 0;
  swap = true;
  assert.equal(await device.setMotorCurrent(higher, true), false);
  assert.deepEqual(commands.map(c => c.cmd), ["heartbeat"]);
  assert.equal(device.settingCurrent, false);
  await device.close();
});
