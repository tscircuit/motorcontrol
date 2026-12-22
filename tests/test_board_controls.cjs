const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function node(tag) {
  return {
    tag, children: [], value: '',
    append(...children) { this.children.push(...children); },
    addEventListener(name, handler) { this[name] = handler; },
    setAttribute() {},
    querySelectorAll() { return []; }
  };
}
const parent = node('div');
let clock = 100_000;
const sandbox = {
  Date: {now: () => clock},
  window: {document: {createElement: node, getElementById: id => id === 'hardwareX' ? parent : null}, setInterval() {}}
};
vm.runInNewContext(fs.readFileSync('dist/board-controls.js', 'utf8'), sandbox);
const api = sandbox.window.BoardControls;
const caps = {power_arm_required: true, current_limit_supported: true, current_limit_max_a: 3.965};
const contract = {
  type: 'telemetry', motion_mode: 'stopped', motor_enabled: false, motor_power_ready: false,
  pd_request_sent: true, pd_voltage_requested: 15, pd_power_good: true, temperature_c: 25,
  power_state: 'Ready to arm motor power', current_limit_peak_a: 1, capabilities: caps
};
const off = {...contract, power_state: 'Motor rail off', pd_request_sent: false, pd_voltage_requested: 5};
const calls = [];
const send = async (cmd, fields) => { calls.push({cmd, fields}); };
const receive = (fields, writer = send) => api.receive('X', fields, writer);
const flush = () => new Promise(resolve => setImmediate(resolve));
const armCount = () => calls.filter(c => c.cmd === 'arm_power').length;

async function test() {
  assert.equal(api.controlState(contract, clock).canSet, true);
  for (const changes of [{motor_enabled: true}, {restarting: true}])
    assert.equal(api.controlState({...contract, ...changes}, clock).canSet, false);
  assert.equal(api.controlState(contract, clock - 2000).canSet, false);
  receive({...off, capabilities: {}});
  assert.equal(parent.children.length, 0);
  receive(off);
  const panel = parent.children[0];
  const find = text => panel.children.find(e => e.textContent?.startsWith(text));
  const status = panel.children.find(e => e.className === 'powerStatus');
  assert.equal(find('Enable motor power'), undefined);
  assert.equal(calls.length, 0);
  await api.requestVoltage('X', 15, send);
  assert.deepEqual(calls.map(c => c.cmd), ['set_pd_voltage', 'status']);
  for (const changes of [
    {power_state: 'Negotiating PD contract'}, {temperature_c: 55}, {sensor_error: 'TMP102 unavailable'},
    {pd_power_good: false}, {motor_enabled: true}, {power_error: 'eFuse fault'},
    {power_state: 'Fault latched: re-arm required'}, {motor_power_ready: true}, {restarting: true},
    {pd_request_sent: false}, {pd_voltage_requested: 5}, {pd_voltage_requested: 20}
  ]) receive({...contract, ...changes});
  assert.equal(armCount(), 0);
  receive({...contract, power_rearm_remaining_ms: 8000});
  assert.equal(armCount(), 0);
  clock += 8000;
  receive({...contract, pd_power_good: false, pd_power_good_override: true});
  receive({type: 'telemetry', compact: true, temperature_c: 26});
  assert.equal(armCount(), 1);
  assert.doesNotMatch(status.textContent, /\barm/i);
  assert.equal(calls.some(c => c.cmd === 'start' || c.cmd === 'jog'), false);

  const modern = {...contract, power_state: 'Motor power ready', motor_power_ready: true,
    capabilities: {...caps, power_arm_required: false, protected_rail_voltage_supported: true}};
  for (const [volts, label] of [[15, '15.00 V'], [0, '0.00 V'], [null, 'unavailable']]) {
    receive({...modern, protected_rail_voltage_v: volts});
    assert.ok(status.textContent.endsWith('Motor rail (VM) ' + label));
  }
  assert.equal(armCount(), 1);
  assert.equal(panel.hidden, false);
  const input = find('Peak winding current').children[0], apply = find('Apply current limit');
  assert.equal(input.value, '1');
  input.value = '1.5'; input.input(); apply.click(); await flush();
  assert.equal(calls.find(c => c.cmd === 'set_current_limit').fields.peak_a, 1.5);
  receive({...modern, motor_enabled: true});
  assert.equal(apply.disabled, true);
  const controls = [
    ['Ignore PD power-good', 'pd_power_good_override_supported', 'set_pd_power_good_override'],
    ['Ignore fuse power fault', 'fuse_power_fault_override_supported', 'set_fuse_power_fault_override'],
    ['Ignore overcurrent fault', 'overcurrent_shutdown_override_supported', 'set_overcurrent_shutdown_override'],
    ['Disable peak winding', 'winding_current_limit_override_supported', 'set_winding_current_limit_override'],
    ['Stop on detected stall', 'fault_stop_mode_supported', 'set_stop_on_detected_fault']
  ];
  for (const [label, capability, command] of controls) {
    receive(modern);
    const field = find(label), checkbox = field.children[0];
    assert.equal(field.hidden, true);
    const supported = {...modern, capabilities: {...modern.capabilities, [capability]: true}};
    receive(supported);
    assert.equal(field.hidden, false);
    checkbox.checked = true; checkbox.change(); await flush();
    assert.equal(calls.findLast(c => c.cmd === command).fields.enabled, true);
    receive({...supported, motor_enabled: true});
    assert.equal(checkbox.disabled, true);
  }
  receive({...modern, winding_current_limit_override: true, effective_current_peak_a: 3.9651,
    fuse_power_fault_override: true, power_fault_asserted: true});
  assert.equal(input.disabled, true);
  assert.match(status.textContent, /Peak limit bypassed: 3.965 A/);
  assert.match(status.textContent, /Fuse fault: asserted \(ignored\)/);
  receive({...modern, stall_threshold: 3, capabilities: {...modern.capabilities, stall_detection_supported: true}});
  const threshold = find('Stall torque threshold').children[0];
  assert.equal(threshold.value, '3');
  threshold.value = '8'; find('Apply stall threshold').click(); await flush();
  assert.equal(calls.find(c => c.cmd === 'set_stall_threshold').fields.threshold, 8);
  assert.match(api.stallText({hardware_motion_inhibited: true}), /unknown.*interlock/);
  assert.match(api.stallText({stall_detection_valid: true, stall_suspected: true}), /Stall suspected/);
  assert.equal(armCount(), 1);

  // Old builds can report discharge time either in telemetry or only in the command reply.
  let attempts = 0;
  async function olderWriter(cmd) {
    if (cmd === 'arm_power' && ++attempts === 1) throw Error('Wait for motor rail discharge before rearming');
  }
  receive(contract, olderWriter); await flush();
  receive(contract, olderWriter); assert.equal(attempts, 1);
  clock += 12000;
  receive(contract, olderWriter); assert.equal(attempts, 2);
  receive(contract, olderWriter); assert.equal(attempts, 2);
  api.disconnect('X'); receive(off, olderWriter); assert.equal(attempts, 2);

  // An older voltage request finishing late cannot enable an outdated setting or a new device.
  let complete;
  const slow = api.requestVoltage('X', 15, () => new Promise(resolve => { complete = resolve; }));
  await api.requestVoltage('X', 5, send);
  complete(); await slow; receive(contract);
  assert.equal(armCount(), 1);
  const pending = api.requestVoltage('X', 15, () => new Promise(resolve => { complete = resolve; }));
  api.disconnect('X'); receive(off); complete(); await pending;
  assert.equal(armCount(), 1);
  const guarded = {...off, device_id:'ch17-a', board_id:'ch32x035_ss8812t_nema17', capabilities:{pd_override_above_v:9,pd_voltages:[9,12,15,20]}};
  const ask = volts => api.requestVoltage('Y',volts,send,guarded,()=>calls.push({cmd:'heartbeat'}));
  const report = (volts, ready=true) => {
    Object.assign(guarded,{motor_power_ready:ready,pd_voltage_requested:volts});
    api.receive('Y',guarded,send);
  };
  calls.length=0;
  let prompts=0;
  sandbox.window.confirm=text=>{prompts++;assert.match(text,/Dangerous.*20 V/);return false;};
  assert.equal(await ask(20),false);
  assert.equal(calls.length,0);
  sandbox.window.confirm=()=>{prompts++;return true;};
  await ask(12);report(12,false);report(12);
  await ask(15);report(15);
  await ask(20);report(20);
  await ask(9);report(9);
  assert.equal(prompts,2);
  assert.deepEqual(calls.map(c=>c.cmd),[...[12,15,20].flatMap(()=>['heartbeat','OVERRIDE SAFETY CONTROLS','status']),'set_pd_voltage','status']);
  assert.deepEqual(calls.filter(c=>c.fields?.accept_risk).map(c=>c.fields.voltage),[12,15,20]);
  assert.equal(api.dangerousVoltage({...guarded,board_id:'rp2040_drv8825'},20),false);
  assert.equal(api.dangerousVoltage(guarded,9),false);
  await assert.rejects(ask(28),/Unsupported voltage/);
  await ask(12);report(12);
  assert.equal(prompts,3);
  report(12,false);report(12);
  await ask(15);report(15);
  assert.equal(prompts,4);
  api.disconnect('Y');report(15);
  await ask(12);report(12);
  assert.equal(prompts,5);
  clock+=2000;report(12);
  await ask(20);report(20);
  assert.equal(prompts,6);
  guarded.device_id='ch17-b';report(20);
  await ask(12);
  assert.equal(prompts,7);
  const late=api.requestVoltage('Y',15,()=>new Promise(resolve=>{complete=resolve;}),guarded,()=>{});
  api.disconnect('Y');complete();
  assert.equal(await late,false);
  report(15);await ask(12);
  assert.equal(prompts,9);
  guarded.capabilities.persistent_unsafe_mode_supported=true;
  guarded.unsafe_mode=false;
  calls.length=0;
  sandbox.window.confirm=text=>{prompts++;assert.match(text,/across resets/);return true;};
  await ask(15);
  assert.deepEqual(calls.map(c=>c.cmd),['heartbeat','set_unsafe_mode','OVERRIDE SAFETY CONTROLS','status']);
  assert.equal(calls[1].fields.accept_risk,true);
  assert.equal(calls[2].fields.use_saved_mode,true);
  api.disconnect('Y');
  guarded.unsafe_mode=true;
  report(0,false);
  calls.length=0;
  await ask(12);
  assert.equal(prompts,10);
  assert.deepEqual(calls.map(c=>c.cmd),['heartbeat','OVERRIDE SAFETY CONTROLS','status']);
  assert.equal(calls[1].fields.use_saved_mode,true);
  console.log('PASS dangerous-voltage confirmation, cancellation and legacy defaults');
  console.log('PASS automatic motor power, legacy cooldown, cancellation, current and fault controls');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
