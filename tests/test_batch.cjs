// Exercise the real batch controls without opening a serial or USB device.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {setImmediate: tick} = require("node:timers/promises");

function element() {
  const children = new Map();
  return {
    append() {}, setAttribute() {}, querySelectorAll: () => [],
    querySelector(key) {
      if (!children.has(key)) children.set(key, element());
      return children.get(key);
    }
  };
}

const controls = element();
const $ = id => controls.querySelector(id);
$("status").parentElement = {classList: {toggle() {}}};
$("boardTemplate").content = {firstElementChild: {cloneNode: element}};
$("confirm").showModal = () => assert.fail("Unexpected confirmation");
const boards = ["flash", "spin", "flash"].map((action, index) => ({
  uid: String(index).padStart(16, "0"), actions: [action],
  mode: action === "flash" ? "boot" : "app"
}));
const calls = [];
let keydown, finishSpin;
async function batch(op, data) {
  if (op === "state") return {boards, limit: 8};
  calls.push({op, ...data});
  if (data.action === "spin") return new Promise(resolve => { finishSpin = resolve; });
}
vm.runInNewContext(fs.readFileSync("desktop/ui/batch.js", "utf8"), {
  window: {motorcontrolDesktop: {batch}},
  document: {getElementById: $, querySelector: () => null, addEventListener() {}},
  addEventListener(name, handler) { if (name === "keydown") keydown = handler; },
  performance, setInterval() {}
});

async function test() {
  await tick();
  $("selectFlash").onclick();
  assert.equal($("spin").disabled, true);
  assert.equal(calls.length, 0);
  $("flash").onclick();
  $("flash").onclick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, "run");
  assert.equal(calls[0].action, "flash");
  assert.equal(calls[0].confirmed, true);
  assert.deepEqual([...calls[0].uids], [boards[0].uid, boards[2].uid]);
  await tick();
  assert.equal($("selected").textContent, "0 selected");

  $("selectSpin").onclick();
  assert.equal($("flash").disabled, true);
  assert.equal(calls.length, 1);
  $("spin").onclick();
  $("spin").onclick();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].action, "spin");
  assert.equal(calls[1].confirmed, true);
  assert.deepEqual([...calls[1].uids], [boards[1].uid]);
  assert.equal($("stop").disabled, false);
  keydown({key: "Escape", preventDefault() {}});
  assert.equal(calls[2].op, "stop");
  finishSpin({lease: "late"});
  await tick();
  assert.equal(calls[3].op, "stop");
  assert.equal($("selected").textContent, "0 selected");
}

test().catch(error => { console.error(error); process.exitCode = 1; });
