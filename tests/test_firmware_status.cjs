const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {classify} = require("../dist/firmware-status.js");
const manifest = require("../dist/firmware/manifest.json");

const rp = { type: "telemetry", firmware: "native-c-pio" };
for (const version of [...Array.from({length: 17}, (_, n) => "1.0." + n), undefined, "bad", "1.0.17-dev"])
  assert.equal(classify({...rp, firmware_version: version}).upgrade, true);
for (const version of ["1.0.17", "1.0.18", "1.0.130", "2.0.0"])
  assert.equal(classify({...rp, firmware_version: version}).upgrade, false);
assert.equal(classify({firmware_version: "1.0.17", firmware: "micropython"}).upgrade, true);
for (const [board_id, {version}] of Object.entries(manifest)) {
  assert.equal(classify({...rp, board_id, firmware_version: version}).upgrade, false);
  assert.equal(classify({...rp, board_id, firmware_version: "1.0.0"}).target, version);
}

const nodes = {}, created = [];
const window = {document: {
  getElementById: id => nodes[id],
  createElement: () => ({
    style: {}, setAttribute() {}, prepend(icon) { this.icon = icon; },
    set textContent(value) { this.label = value; this.icon = null; },
    get textContent() { return this.label; }
  }),
}};
for (const axis of ["X", "Y"]) nodes["connect" + axis] = {parentNode: {append: e => created.push(e)}};
window.window = window;
vm.runInNewContext(fs.readFileSync("dist/firmware-status.js", "utf8"), window);
const api = window.FirmwareStatus;
api.receive("X", {...rp, firmware_version: "1.0.0"});
api.receive("Y", {...rp, firmware_version: "1.0.17"});
assert.match(created[0].textContent, /⚠.*Update to v1.0.17/);
assert.doesNotMatch(created[1].textContent, /⚠/);
api.receive("Y", {type: "telemetry", compact: true, temperature_c: 25});
assert.match(created[1].textContent, /1.0.17/);
api.disconnect("X");
assert.match(created[0].textContent, /disconnected/);

const ch17 = {type: "telemetry", board_id: "ch32x035_ss8812t_nema17", firmware: "native-c-ch32",
  firmware_version: "0.4.1", capabilities: {pd_override_above_v: 9}, pd_voltage_requested: 15, motor_power_ready: true};
const link = created[0];
assert.ok(fs.existsSync("desktop/images/ss8812t-" + classify(ch17).target + ".bin"));
api.receive("X", ch17);
assert.match(link.textContent, /⚠.*SS8812T · Firmware 0.4.1 · Update to v0.6.0/);
assert.equal(link.href, "firmware.html#ss8812t");
assert.equal(link.style.color, "#2257c5");
assert.equal(link.icon.style.color, "#c0271d");
assert.match(link.icon.title, /Unsafe mode/);
api.receive("X", {type: "telemetry", compact: true, pd_voltage_requested: 9});
assert.match(link.textContent, /Update to v0.6.0/);
assert.equal(link.icon, null);
api.disconnect("X");
assert.equal(link.href, "firmware.html");
assert.equal(link.style.color, "inherit");

api.receive("X", {...ch17, firmware_version: "0.6.0",
  capabilities: {...ch17.capabilities, persistent_unsafe_mode_supported: true},
  motor_power_ready: false, pd_voltage_requested: 0, unsafe_mode: true});
assert.match(link.icon.title, /saved on this board/);
assert.equal(link.textContent, "SS8812T · Firmware 0.6.0");
assert.equal(link.style.color, "inherit");
api.receive("X", {type: "telemetry", compact: true, unsafe_mode: false});
assert.doesNotMatch(link.textContent, /⚠/);
assert.equal(link.icon, null);
assert.equal(classify({...ch17, firmware_version: "0.10.0"}).upgrade, false);
console.log("PASS per-device firmware targets, compact frames, disconnect, blue update and red power indicators");
