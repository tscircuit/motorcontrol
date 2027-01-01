import { useState } from "react";
import type { MotorDevice } from "./device";
import { defaultCurrent, peakMa, powerStopForKey, powerStops, type CurrentLevels } from "./motor-current";

function PowerSlider({ run, disabled, onChange }: { run: number; disabled: boolean; onChange(next: number): void }) {
  // The board starts at 30%, and fine tuning also permits values between stops.
  // Show the real setting until the user chooses a preset.
  const custom = !powerStops.includes(run);
  const progress = Math.max(0, (run - 25) / 75);
  return (
    <div className="powerPresets">
      <div className="powerHeading">
        <strong>Power Slider</strong>
        <output>Run {run}% <span>· {peakMa(run)} mA peak</span></output>
      </div>
      <div className="powerRail">
        <div className="powerFill" style={{ width: progress * 100 + "%" }} />
        <input type="range" min={25} max={100} step={25} value={run} disabled={disabled}
          aria-label="Power Slider" aria-valuetext={run + "% run current, " + peakMa(run) + " mA peak"}
          onChange={event => onChange(Number(event.currentTarget.value))}
          onPointerUp={event => {
            // A tap on the nearest stop can leave the native value unchanged
            // without firing either a change or a click on touchscreens.
            if (custom && !disabled && event.button === 0) onChange(Number(event.currentTarget.value));
          }}
          onKeyDown={event => {
            const next = powerStopForKey(run, event.key);
            if (next === null) return;
            event.preventDefault();
            onChange(next);
          }} />
      </div>
      <div className="powerStops">
        {powerStops.map(percent => (
          <button type="button" key={percent} disabled={disabled} aria-pressed={percent === run}
            className={percent <= run ? "isFilled" : undefined}
            onClick={() => onChange(percent)}>{percent}%</button>
        ))}
      </div>
    </div>
  );
}

function PowerEditor({ device, applied }: { device: MotorDevice; applied: CurrentLevels }) {
  const [run, setRun] = useState(applied.run);
  const [holdSetting, setHold] = useState(applied.hold);
  const hold = Math.min(run, holdSetting);
  const changed = run !== applied.run || hold !== applied.hold;
  const atDefault = run === defaultCurrent && hold === defaultCurrent;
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
      <PowerSlider run={run} disabled={disabled} onChange={setRun} />
      <details className="powerFine">
        <summary>
          <strong>Fine-tune current</strong>
          <span>Hold {hold}% · {peakMa(hold)} mA peak</span>
          <svg aria-hidden="true" viewBox="0 0 16 16"><path d="m3 6 5 5 5-5" /></svg>
        </summary>
        {slider("Run", run, setRun)}
        {slider("Hold", hold, next => setHold(Math.min(run, next)))}
        <p>Run sets the nominal peak current per winding during motion. Hold applies when holding position and cannot exceed Run. Both reset to 30% on restart or heartbeat loss.</p>
      </details>
      {changed ? <p>Applied · Run {applied.run}% · Hold {applied.hold}%</p> : null}
      {high ? <p className="powerHeat">Higher current increases heat. Check motor and driver temperature.
        {run > 60 ? " Above 60% requires a 9 W or stronger USB-PD profile." : ""}</p> : null}
      {weak ? <p role="alert">The current power supply profile is below 9 W.</p> : null}
      {disabled && !device.settingCurrent ? <p role="status">Stop the motor and release hold before changing power.</p> : null}
      {changed || !atDefault ? (
        <div className="powerActions">
          <button type="button" disabled={disabled || atDefault}
            onClick={() => { setRun(defaultCurrent); setHold(defaultCurrent); }}>Defaults</button>
          {changed ? <button type="button" className="isPrimary" disabled={disabled || weak}
            onClick={() => void device.setMotorCurrent({ run, hold }, high)}>
            {device.settingCurrent ? "Applying…" : high ? "Apply higher current" : "Apply"}
          </button> : null}
        </div>
      ) : null}
    </div>
  );
}

export function MotorPower({ device }: { device: MotorDevice }) {
  const applied = device.currentLevels;
  if (!applied) return null;
  return (
    <div className="motorPower" role="group" aria-label={`Power for ${device.name}`}>
      <PowerEditor key={[device.id, applied.run, applied.hold].join("-")} device={device} applied={applied} />
    </div>
  );
}
