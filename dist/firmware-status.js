(function(root){
'use strict';
const required='1.0.17';
function classify(d){
 const version=d?.firmware_version,match=/^(\d+)\.(\d+)\.(\d+)$/.exec(version||'');
 const ch17=d?.firmware==='native-c-ch32'&&d?.board_id==='ch32x035_ss8812t_nema17';
 const target=ch17?'0.1.0':required;
 if(!match||(!ch17&&d.firmware!=='native-c-pio'))return {upgrade:true,label:version||'Unknown',reason:'Firmware version cannot be verified; install current firmware.'};
 const parts=match.slice(1).map(Number),minimum=target.split('.').map(Number);
 let comparison=0;for(let i=0;i<3&&!comparison;i++)comparison=Math.sign(parts[i]-minimum[i]);
 return {upgrade:comparison<0,label:version,reason:comparison<0?'Firmware '+target+' or newer is required.':'Firmware is up to date.'};
}
const devices=new Map();
function receive(axis,d){
 if(d.type!=='telemetry')return;
 let a=devices.get(axis);
 if(!a){const parent=root.document.getElementById(axis==='motor'?'connect':'connect'+axis)?.parentNode;if(!parent)return;const e=root.document.createElement('a');e.href='firmware.html';e.style.cssText='display:block;font-size:13px;margin:8px 0';parent.append(e);a={e,last:null};devices.set(axis,a);}
 a.last=d.compact?{...a.last,...d}:d;const s=classify(a.last);
 const ch17=a.last.board_id==='ch32x035_ss8812t_nema17';
 const saved=ch17&&a.last.capabilities?.persistent_unsafe_mode_supported===true&&a.last.unsafe_mode===true;
 const unsafe=ch17&&a.last.capabilities?.pd_override_above_v===9&&
   (saved||(a.last.motor_power_ready&&a.last.pd_voltage_requested>9)||a.last.pwr_vbus_v>9.5);
 const label=`${s.upgrade?'⚠ ':''}${ch17?'NEMA17 · ':''}Firmware ${s.label}${a.last.firmware_build?' · '+a.last.firmware_build.slice(0,8):''}${s.upgrade?' · Upgrade needed':''}`;
 if(a.label!==label||a.unsafe!==unsafe||a.saved!==saved){
  a.e.textContent=label;
  if(unsafe){
   const icon=root.document.createElement('span');
   icon.textContent='⚠︎ ';icon.style.color='#c0271d';icon.title=saved?'Unsafe mode saved on this board. Turn it off in Motors → Motor voltage.':'Unsafe mode. Select 9 V to exit.';
   a.e.prepend(icon);
  }
  a.label=label;a.unsafe=unsafe;a.saved=saved;
 }
 a.e.title=s.reason;a.e.setAttribute('aria-label',(unsafe?'Unsafe mode. ':'')+label+'. '+s.reason);a.e.style.color=s.upgrade?'#b45309':'inherit';
}
function disconnect(axis){const a=devices.get(axis);if(a){a.e.textContent='Firmware — disconnected';a.e.title='Connect to read firmware version';a.e.setAttribute('aria-label',a.e.textContent);a.e.style.color='inherit';a.last=null;a.label=null;}}
const api={classify,receive,disconnect,required};if(typeof module!=='undefined')module.exports=api;if(root.document)root.FirmwareStatus=api;
})(typeof window==='undefined'?globalThis:window);
