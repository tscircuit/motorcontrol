(function(root){
'use strict';
function controlState(d,seen,now=Date.now()){
 const supported=!!(d?.capabilities?.current_limit_supported||d?.capabilities?.power_arm_required);
 const live=!!seen&&now-seen<1000&&!d?.restarting;
 const stopped=!d?.motor_enabled&&['stopped',undefined].includes(d?.motion_mode);
 return {supported,live,canSet:live&&stopped};
}
function powerText(d){
 if(d.power_error)return d.power_error;
 if(d.capabilities?.power_arm_required){
  if(d.power_state==='Ready to arm motor power'){
   if(d.sensor_error||!Number.isFinite(d.temperature_c))return 'Waiting for a valid motor temperature';
   if(d.temperature_c>=55)return 'Waiting for the motor to cool below 55 °C';
   if(d.pd_power_good===false&&!d.pd_power_good_override)return 'Waiting for USB-C power-good';
   return 'Preparing motor power';
  }
  if(d.power_state==='Motor power armed')return 'Motor power ready';
  if(/^Fault latched/.test(d.power_state||''))return 'Power fault. Correct the fault and request the voltage again.';
 }
 if(d.power_state==='Motor rail off'||d.pd_voltage_requested===5)return 'Motor power off. Select a motor voltage and choose Request voltage.';
 return d.power_state||'Waiting for motor power';
}
function stallText(d){
 if(d.hardware_motion_inhibited)return 'Stall status unknown · hardware power/temperature interlock active. Commanded steps do not prove shaft movement.';
 if(!d.stall_detection_valid)return 'Stall status unknown · collecting torque data during motion.';
 return `${d.stall_suspected?'Stall suspected':'No stall indication'} · Torque count: ${d.stall_torque_count} · Threshold: ${d.stall_threshold} · Sensorless estimate, uncalibrated`;
}
const devices=new Map();
function element(tag,text){const e=root.document.createElement(tag);if(text)e.textContent=text;return e;}
function mount(axis){
 const parent=root.document.getElementById(axis==='motor'?'hardwarePanel':'hardware'+axis);
 if(!parent)return null;
 const panel=element('section');panel.className='nema23Controls';panel.hidden=true;
 panel.append(element('h3','Motor power and phase current'));
 const label=element('label','Peak winding current (A) '),input=element('input');input.type='number';input.min='.1';input.max='3.965';input.step='.01';input.value='1';label.append(input);panel.append(label);
 const apply=element('button','Apply current limit'),off=element('button','Disconnect motor power');
 for(const b of [apply,off]){b.type='button';panel.append(b);}
 const pgLabel=element('label','Ignore PD power-good '),pg=element('input');pg.type='checkbox';pgLabel.append(pg);panel.append(pgLabel);
 const fuseLabel=element('label','Ignore fuse power fault '),fuse=element('input');fuse.type='checkbox';fuseLabel.append(fuse);panel.append(fuseLabel);
 const ocpLabel=element('label','Ignore overcurrent fault shutdown '),ocp=element('input');ocp.type='checkbox';ocpLabel.append(ocp);panel.append(ocpLabel);
 const windingLabel=element('label','Disable peak winding-current limit '),winding=element('input');winding.type='checkbox';windingLabel.append(winding);panel.append(windingLabel);
 const stopLabel=element('label','Stop on detected stall / electrical fault '),stopFault=element('input');stopFault.type='checkbox';stopLabel.append(stopFault);panel.append(stopLabel);
 const stallLabel=element('label','Stall torque threshold '),stallThreshold=element('input');stallThreshold.type='number';stallThreshold.min='1';stallThreshold.max='4095';stallThreshold.step='1';stallLabel.append(stallThreshold);panel.append(stallLabel);
 const applyStall=element('button','Apply stall threshold');applyStall.type='button';panel.append(applyStall);
 const stallSummary=element('p');stallSummary.setAttribute('role','status');panel.append(stallSummary);
 const status=element('p'),note=element('p');status.setAttribute('role','status');status.className='powerStatus';note.className='hint';panel.append(status,note);parent.append(panel);
 const device={panel,input,apply,off,status,note,last:null,seen:0,attempted:false,retryAt:0,session:0,voltageRequest:0,expectedVoltage:null,voltagePending:false,dirty:false,busy:false,error:null,send:null,parent,pg,pgLabel,fuse,fuseLabel,ocp,ocpLabel,winding,windingLabel,stopLabel,stopFault,stallLabel,stallThreshold,applyStall,stallSummary};
 input.addEventListener('input',()=>{device.dirty=true;});
 async function request(cmd,fields={}){
  const session=device.session;
  device.error=null;device.busy=true;render(device);
  try{
   await device.send(cmd,fields);
   if(device.session===session){await device.send('status');device.dirty=false;}
  }catch(e){if(device.session===session)device.error=e.message;}
  finally{if(device.session===session){device.busy=false;render(device);}}
 }
 apply.addEventListener('click',()=>{const value=Number(input.value);if(!Number.isFinite(value)||value<.1||value>device.last.capabilities.current_limit_max_a){status.textContent='Choose a peak current within the board’s supported range.';return;}void request('set_current_limit',{peak_a:value});});
 stopFault.addEventListener('change',()=>{void request('set_stop_on_detected_fault',{enabled:stopFault.checked});});
 applyStall.addEventListener('click',()=>{const threshold=Number(stallThreshold.value);if(!Number.isInteger(threshold)||threshold<1||threshold>4095){status.textContent='Choose a stall threshold from 1 to 4095.';return;}void request('set_stall_threshold',{threshold});});
 ocp.addEventListener('change',()=>{void request('set_overcurrent_shutdown_override',{enabled:ocp.checked});});
 winding.addEventListener('change',()=>{void request('set_winding_current_limit_override',{enabled:winding.checked});});
 fuse.addEventListener('change',()=>{void request('set_fuse_power_fault_override',{enabled:fuse.checked});});
 pg.addEventListener('change',()=>{void request('set_pd_power_good_override',{enabled:pg.checked});});
 off.addEventListener('click',()=>{device.attempted=true;void request('disarm_power');});
 return device;
}
// Older NEMA23 firmware needs a second command after the PD write. Only finish
// an existing motor-voltage request. An off or faulted rail stays off.
async function finishLegacyRequest(a){
 const d=a.last;
 if(!d?.capabilities?.power_arm_required||d.power_state!=='Ready to arm motor power'||
    !d.pd_request_sent||!(d.pd_voltage_requested>=9)||d.motor_power_ready||d.power_error||
    !controlState(d,a.seen).canSet||d.sensor_error||!Number.isFinite(d.temperature_c)||
    d.temperature_c>=55||(d.pd_power_good===false&&!d.pd_power_good_override))return;
 if(a.expectedVoltage!==null&&d.pd_voltage_requested!==a.expectedVoltage)return;
 if(a.attempted||a.busy||a.voltagePending||a.retryAt>Date.now()||d.power_rearm_remaining_ms>0)return;
 const session=a.session,voltageRequest=a.voltageRequest;
 a.attempted=true;
 try{
  await a.send('arm_power');
 }catch(e){
  if(a.session!==session||a.voltageRequest!==voltageRequest||a.last?.power_state!==d.power_state||a.last.pd_voltage_requested!==d.pd_voltage_requested)return;
  if(e.message.includes('Wait for motor rail discharge before rearming')){
   a.retryAt=Date.now()+(Number.isFinite(d.power_rearm_remaining_ms)?250:12000);
   a.attempted=false;
  }else a.error=e.message;
 }
}
function dangerousVoltage(d,voltage){
 return d?.board_id==='ch32x035_ss8812t_nema17'&&d?.capabilities?.pd_override_above_v===9&&voltage>9;
}
// Older firmware confirms for a live session. New boards report their own setting.
const unsafeSessions=new Map();
function trackVoltage(axis,d){
 const session=unsafeSessions.get(axis);
 if(!session)return;
 const now=Date.now();
 if(!session.acknowledged&&d.device_id===session.id&&!d.restarting)return;
 if(now-session.seen>=1500||d.restarting||!session.id||d.device_id!==session.id||
    d.pd_voltage_requested!==session.voltage||(!d.motor_power_ready&&session.verified)||
    (d.pd_fault_kind&&d.pd_fault_kind!=='none')){
  unsafeSessions.delete(axis);
  return;
 }
 session.seen=now;
 session.verified=!!d.motor_power_ready;
}
async function requestVoltage(axis,voltage,send,d,heartbeat){
 if(dangerousVoltage(d,voltage)){
  if(![12,15,20].includes(voltage)||!d.capabilities.pd_voltages?.includes(voltage))throw Error('Unsupported voltage.');
  if(d.motor_enabled||d.motor_holding||d.motion_mode!=='stopped')throw Error('Stop the motor before changing voltage.');
  const current=unsafeSessions.get(axis);
  const persistent=d.capabilities.persistent_unsafe_mode_supported===true&&typeof d.unsafe_mode==='boolean';
  const active=persistent?d.unsafe_mode:current?.verified&&current.id===d.device_id&&current.voltage===d.pd_voltage_requested&&
    d.motor_power_ready&&Date.now()-current.seen<1500;
  const scope=persistent?'This board will remember your choice across resets. Anyone can select higher voltages without another warning. Turn unsafe mode off in Motors → Motor voltage.':'You can switch between 12, 15 and 20 V without another warning. Select 9 V to exit unsafe mode.';
  if(!active&&!root.confirm(`Dangerous · ${voltage} V unsafe mode on ${d.device_name||'NEMA17'} (${axis})\n\nOperating above 9 V is unsafe. ${scope}\n\nChoose OK to accept the risks and request ${voltage} V now.`))return false;
  // A disconnect while the command is in flight must invalidate its acknowledgement.
  const pending={id:d.device_id,voltage,acknowledged:false,verified:false,seen:Date.now()};
  unsafeSessions.set(axis,pending);
  try{
   heartbeat();
   if(persistent&&!active){
    await send('set_unsafe_mode',{enabled:true,accept_risk:true});
    if(unsafeSessions.get(axis)!==pending)return false;
   }
   await send('OVERRIDE SAFETY CONTROLS',{voltage,accept_risk:true,...(persistent?{use_saved_mode:true}:{})});
  }catch(error){
   if(unsafeSessions.get(axis)===pending){
    if(active)unsafeSessions.set(axis,current);else unsafeSessions.delete(axis);
   }
   throw error;
  }
  if(unsafeSessions.get(axis)!==pending)return false;
  pending.acknowledged=true;
  await send('status');
  return true;
 }
 const a=devices.get(axis),request=a?++a.voltageRequest:0;
 if(a){a.voltagePending=true;a.expectedVoltage=voltage;a.error=null;}
 try{
  await send('set_pd_voltage',{voltage});
  unsafeSessions.delete(axis);
  if(a&&a.voltageRequest!==request)return;
  if(a){a.attempted=false;a.retryAt=0;a.voltagePending=false;}
  await send('status');
 }finally{if(a&&a.voltageRequest===request)a.voltagePending=false;}
}
function render(a){
 const d=a.last||{},s=controlState(d,a.seen);a.panel.hidden=!s.supported;
 for(const e of a.parent.querySelectorAll('[data-default-power-note]'))e.hidden=s.supported;
 if(!s.supported)return;
 a.off.disabled=!s.live||a.busy;
 a.pgLabel.hidden=!d.capabilities.pd_power_good_override_supported;a.pg.disabled=!s.live||!s.canSet||a.busy;a.pg.checked=!!d.pd_power_good_override;
 a.fuseLabel.hidden=!d.capabilities.fuse_power_fault_override_supported;a.fuse.disabled=!s.live||!s.canSet||a.busy;a.fuse.checked=!!d.fuse_power_fault_override;
 a.ocpLabel.hidden=!d.capabilities.overcurrent_shutdown_override_supported;a.ocp.disabled=!s.live||!s.canSet||a.busy;a.ocp.checked=!!d.overcurrent_shutdown_override;
 a.windingLabel.hidden=!d.capabilities.winding_current_limit_override_supported;a.winding.disabled=!s.live||!s.canSet||a.busy;a.winding.checked=!!d.winding_current_limit_override;
 a.apply.disabled=a.input.disabled=!s.canSet||a.busy||!!d.winding_current_limit_override;
 a.stopLabel.hidden=!d.capabilities.fault_stop_mode_supported;a.stopFault.disabled=!s.canSet||a.busy;a.stopFault.checked=!!d.stop_on_detected_fault;
 a.stallLabel.hidden=a.applyStall.hidden=a.stallSummary.hidden=!d.capabilities.stall_detection_supported;
 a.stallThreshold.disabled=a.applyStall.disabled=!s.canSet||a.busy;
 if(root.document.activeElement!==a.stallThreshold&&Number.isFinite(d.stall_threshold))a.stallThreshold.value=String(d.stall_threshold);
 a.stallSummary.textContent=s.live?stallText(d):'Stall status unknown · waiting for live board status.';
 a.input.max=String(d.capabilities.current_limit_max_a);if(!a.dirty&&Number.isFinite(d.current_limit_peak_a))a.input.value=String(d.current_limit_peak_a);
 a.note.textContent='Current resets to 1 A on reboot. Ignoring fuse power fault resets on reboot; changing overrides disconnects motor power. Peak-limit bypass uses full scale (about 3.965 A peak). Overcurrent override uses auto-retry; the hardware trip remains active. Both current overrides reset on reboot. Stall/fault reporting is on by default; stopping on detections defaults off. Hardware interlocks can still inhibit motion. The overcurrent override applies when stopping on detection is selected. Thermal, sensor, communication and SPI configuration protection remain active.';
 if(!s.live){a.status.textContent='Waiting for live board status.';return;}
 a.status.textContent=`${a.error?a.error+' · ':''}${powerText(d)}${d.reported_fault?' · Warning: '+d.reported_fault:''}${d.capabilities.fault_stop_mode_supported?' · Fault mode: '+(d.stop_on_detected_fault?'stop on detection':'report only'):''} · PD power-good: ${d.pd_power_good?'yes':'no'}${d.pd_power_good_override?' (ignored)':''} · Fuse fault: ${d.power_fault_asserted?'asserted':'clear'}${d.fuse_power_fault_override?' (ignored)':''} · PD reported current: ${Number(d.pd_contract_current_a||0).toFixed(2)} A (informational)${d.overcurrent_shutdown_override?' · Overcurrent: auto-retry (software shutdown ignored)':''}${d.winding_current_limit_override?' · Peak limit bypassed: '+Number(d.effective_current_peak_a??d.capabilities.current_limit_max_a).toFixed(3)+' A':''}${d.current_foldback_active?' · current reduced for temperature':''}`;
 if(d.capabilities.protected_rail_voltage_supported){
  const volts=d.protected_rail_voltage_v;
  a.status.textContent+=' · Motor rail (VM) '+(Number.isFinite(volts)?volts.toFixed(2)+' V':'unavailable');
 }
}
function disconnect(axis){
 unsafeSessions.delete(axis);
 const a=devices.get(axis);if(!a)return;
 a.session++;a.voltageRequest++;a.expectedVoltage=null;a.last=null;a.seen=0;a.attempted=false;a.voltagePending=false;a.retryAt=0;a.error=null;a.busy=false;
 render(a);
}
function receive(axis,d,send){
 if(d.type!=='telemetry')return;
 trackVoltage(axis,d);
 let a=devices.get(axis);
 if(!a){
  if(!controlState(d,0).supported)return;
  a=mount(axis);if(!a)return;devices.set(axis,a);
 }
 const prev=a.last;
 a.last=d.compact?{...prev,...d}:d;
 if(a.last.power_state!==prev?.power_state||a.last.pd_voltage_requested!==prev?.pd_voltage_requested){
  a.attempted=false;a.error=null;a.retryAt=0;
 }
 a.seen=Date.now();a.send=send;
 void finishLegacyRequest(a);
 render(a);
}
const api={dangerousVoltage,controlState,stallText,powerText,requestVoltage,disconnect,receive};
if(typeof module!=='undefined')module.exports=api;
if(root.document){root.BoardControls=api;root.setInterval(()=>{for(const a of devices.values())render(a);},200);}
})(typeof window==='undefined'?globalThis:window);
