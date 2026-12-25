import { useState } from "react";
import type { MotorDevice } from "./device";
import { defaultCurrent, peakMa, type CurrentLevels } from "./motor-current";

function PowerEditor({ device, applied }: { device: MotorDevice; applied: CurrentLevels }) {
  const [run, setRun] = useState(applied.run);
  const [hold, setHold] = useState(applied.hold);
  const changed = run !== applied.run || hold !== applied.hold;
  const high = run > defaultCurrent;
  const disabled = !device.canChangePower;
  const weak = run > 60 && device.last?.motor_power_ready && (device.last.pd_contract_mw ?? 0) < 9000;
  const slider = (label: string, value: number, change: (next: number) => void) => (
    <label className="powerSlider">
      <span>{label}</span>
      <input type="range" min={10} max={100} step={5} value={value} disabled={disabled}
        aria-label={label + " current"} aria-valuetext={value + "%, " + peakMa(value) + " mA peak"}
        onChange={event => change(Number(event.target.value))} />
      <output>{value}% <span>{peakMa(value)} mA</span></output>
    </label>
  );
  return (
    <div className="powerEditor">
      {slider("Run", run, next => { setRun(next); setHold(Math.min(hold, next)); })}
      {slider("Hold", hold, next => setHold(Math.min(run, next)))}
      <p>Nominal peak per winding. Hold is limited to Run and applies when holding position. Both reset to 30% on restart or heartbeat loss.</p>
      {high ? <p className="powerHeat">Higher current increases heat. Check motor and driver temperature.
        {run > 60 ? " Above 60% requires a 9 W or stronger USB-PD profile." : ""}</p> : null}
      {weak ? <p role="alert">The current power supply profile is below 9 W.</p> : null}
      {disabled && !device.settingCurrent ? <p role="status">Stop the motor and release hold before changing power.</p> : null}
      <div className="powerActions">
        <button type="button" disabled={disabled || (run === defaultCurrent && hold === defaultCurrent)}
          onClick={() => { setRun(defaultCurrent); setHold(defaultCurrent); }}>Defaults</button>
        <button type="button" className="isPrimary" disabled={!changed || disabled || weak}
          onClick={() => void device.setMotorCurrent({ run, hold }, high)}>
          {device.settingCurrent ? "Applying…" : high ? "Apply higher current" : "Apply"}
        </button>
      </div>
    </div>
  );
}

export function MotorPower({ device }: { device: MotorDevice }) {
  const applied = device.currentLevels;
  if (!applied) return null;
  return (
    <details className="motorPower">
      <summary>
        <strong>Power</strong>
        <span>Run {peakMa(applied.run)} · Hold {peakMa(applied.hold)} mA peak</span>
        <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m3 6 5 5 5-5" /></svg>
      </summary>
      <PowerEditor key={[device.id, applied.run, applied.hold].join("-")} device={device} applied={applied} />
    </details>
  );
}
