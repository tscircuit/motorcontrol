const assert=require('node:assert/strict');
const {classify}=require('../dist/firmware-status.js');
for(const version of ['1.0.0','1.0.1','1.0.2','1.0.3','1.0.4','1.0.5','1.0.6','1.0.7','1.0.8','1.0.9','1.0.10','1.0.11','1.0.12','1.0.13','1.0.14','1.0.15','1.0.16',undefined,'bad','1.0.17-dev'])assert.equal(classify({firmware:'native-c-pio',firmware_version:version}).upgrade,true);
for(const version of ['1.0.17','1.0.18','1.0.130','2.0.0'])assert.equal(classify({firmware:'native-c-pio',firmware_version:version}).upgrade,false);
assert.equal(classify({firmware_version:'1.0.17',firmware:'micropython'}).upgrade,true);
const nodes={},created=[];global.window={document:{getElementById:id=>nodes[id],createElement:()=>({style:{},setAttribute(){}})}};delete require.cache[require.resolve('../dist/firmware-status.js')];require('../dist/firmware-status.js');
for(const axis of ['X','Y'])nodes['connect'+axis]={parentNode:{append:e=>created.push(e)}};
const api=window.FirmwareStatus;
api.receive('X',{type:'telemetry',firmware:'native-c-pio',firmware_version:'1.0.0'});api.receive('Y',{type:'telemetry',firmware:'native-c-pio',firmware_version:'1.0.17'});
assert.match(created[0].textContent,/⚠.*Upgrade needed/);assert.doesNotMatch(created[1].textContent,/⚠/);
api.receive('Y',{type:'telemetry',compact:true,temperature_c:25});assert.match(created[1].textContent,/1.0.17/);
api.disconnect('X');assert.match(created[0].textContent,/disconnected/);console.log('PASS firmware version comparison, per-controller indicators, compact frames and disconnect');
const ch17={type:'telemetry',board_id:'ch32x035_ss8812t_nema17',firmware:'native-c-ch32',firmware_version:'0.3.0',
  capabilities:{pd_override_above_v:9},pd_voltage_requested:15,motor_power_ready:true};
const link=created[0];
link.prepend=icon=>{link.icon=icon;link.textContent=icon.textContent+link.textContent;};
api.receive('X',ch17);
assert.match(link.textContent,/^⚠.*NEMA17 · Firmware 0.3.0$/);
assert.match(link.icon.title,/Unsafe mode/);
api.receive('X',{type:'telemetry',compact:true,pd_voltage_requested:9});
assert.equal(link.textContent,'NEMA17 · Firmware 0.3.0');
api.disconnect('X');api.receive('X',ch17);
assert.match(link.textContent,/^⚠/);
console.log('PASS CH32 unsafe mode tooltip and exit');

api.receive('X',{...ch17,capabilities:{...ch17.capabilities,persistent_unsafe_mode_supported:true},
  motor_power_ready:false,pd_voltage_requested:0,unsafe_mode:true});
assert.match(link.icon.title,/saved on this board/);
assert.match(link.textContent,/^⚠/);
api.receive('X',{type:'telemetry',compact:true,unsafe_mode:false});
assert.doesNotMatch(link.textContent,/^⚠/);
