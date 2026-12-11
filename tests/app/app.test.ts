// Drives the Motors app's device layer against the built-in simulator.
// Timing is real (the simulator runs on timers), so each case takes a moment.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boardInfo, motorVoltage } from "../../src/app/boards";
import type { MotorDevice } from "../../src/app/device";
import { firmwareState, sha256Hex } from "../../src/app/firmware";
import { keyCaps, keyDirection, keyName, keysLabel, nextKeys, presetKeys, type KeyScheme } from "../../src/app/keys";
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
  store.manifest = { rp2040_drv8825: { file: "x.uf2", version: "9.9.9", sha256: "" } };
  assert.equal(store.anyOutdated, false, "a simulated motor never asks for a firmware update");
  await store.startUpdate(first);
  assert.equal(first.update, null);

  first.updateSettings({ mode: "jog" });
  first.arrowDown(1);
  await until(() => first.state === "moving");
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
