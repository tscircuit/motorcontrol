import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { motorVoltage } from "./boards";
import type { ControlMode, MotorDevice } from "./device";
import { firmwareState } from "./firmware";
import { MotorPreview } from "./MotorPreview";
import type { MotorStore } from "./store";
import { TemperatureChart } from "./TemperatureChart";

const modes: { id: ControlMode; title: string; hint: string }[] = [
  { id: "jog", title: "Jog", hint: "Hold an arrow to move" },
  { id: "step", title: "Step", hint: "A set distance per press" },
  { id: "spin", title: "Spin", hint: "Runs until you stop it" },
];

const stateText: Record<MotorDevice["state"], string> = {
  connecting: "Connecting…", unplugged: "Unplugged", restarting: "Restarting…", powering: "Powering up…",
  moving: "Moving", slowing: "Slowing", holding: "Holding", ready: "Ready",
};

function Arrow({ direction }: { direction: 1 | -1 }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" style={direction < 0 ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M8 24h30M26 11l13 13-13 13" />
    </svg>
  );
}

function ArrowButton({ device, direction, disabled, onUse }: { device: MotorDevice; direction: 1 | -1; disabled: boolean; onUse(): void }) {
  const engaged = device.driving === direction;
  const label = `${direction > 0 ? "Forward" : "Backward"}: ${device.name}`;
  const down = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    onUse();
    device.arrowDown(direction);
    // Capture keeps the release event coming even if the pointer slides off.
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
  };
  return (
    <button type="button" className={"arrow" + (engaged ? " isEngaged" : "")} aria-label={label} aria-pressed={engaged}
      disabled={disabled} onPointerDown={down} onPointerUp={() => device.arrowUp()} onPointerCancel={() => device.arrowUp()}
      onLostPointerCapture={() => device.arrowUp()} onContextMenu={(event) => event.preventDefault()}>
      <Arrow direction={direction} />
    </button>
  );
}

function Settings({ device, store }: { device: MotorDevice; store: MotorStore }) {
  const [name, setName] = useState(device.name);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => setName(device.name), [device.name]);
  useEffect(() => {
    const close = (event: Event) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  const offered = (device.caps.pd_voltages ?? []).filter((v) => v > 5);
  const voltage = motorVoltage(device.caps.pd_voltages, device.settings.voltage, device.board.defaultVoltage);
  const usable = device.live;
  return (
    <details className="motorMenu" ref={menu}>
      <summary aria-label={`Settings for ${device.name}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
      </summary>
      <div className="motorMenuPanel">
        {device.last?.usb_name_supported ? (
          <form onSubmit={(event) => { event.preventDefault(); void device.rename(name); }}>
            <label htmlFor={device.key + "-name"}>Name</label>
            <div className="menuRow">
              <input id={device.key + "-name"} value={name} maxLength={32} onChange={(event) => setName(event.target.value)} disabled={!usable} />
              <button type="submit" disabled={!usable || name.trim() === device.name}>Save</button>
            </div>
            <p className="menuHint">Saved on the motor. It restarts to apply the name.</p>
          </form>
        ) : null}
        {offered.length ? (
          <>
            <label htmlFor={device.key + "-voltage"}>Motor voltage</label>
            <select id={device.key + "-voltage"} value={voltage ?? ""} disabled={!usable}
              onChange={(event) => void device.setVoltage(Number(event.target.value))}>
              {offered.map((v) => <option key={v} value={v}>{v} V</option>)}
            </select>
            <p className="menuHint">Requested from the USB-C supply when you first move the motor.</p>
          </>
        ) : null}
        {device.caps.silent_mode_supported && (
          <>
            <label className="menuCheck">
              <input type="checkbox" checked={device.last?.silent_mode === true}
                disabled={!usable || device.powering || device.last?.motion_mode !== "stopped" || device.last?.motor_enabled}
                onChange={(event) => void device.setSilentMode(event.target.checked)} />
              Silent mode
            </label>
            <p className="menuHint">
              Reduces tonal whine from {Math.round((device.caps.silent_mode_min_pulse_hz ?? 3200) * 60 / (16 * device.stepsPerRevolution))}–{Math.round((device.caps.silent_mode_max_pulse_hz ?? 16000) * 60 / (16 * device.stepsPerRevolution))} RPM. Resets on restart.
            </p>
          </>
        )}
        <label className="menuCheck">
          <input type="checkbox" checked={device.settings.reverse} onChange={(event) => device.updateSettings({ reverse: event.target.checked })} />
          Reverse direction
        </label>
        <button type="button" disabled={!usable} onClick={() => void device.beep()}>Beep to find it</button>
        <button type="button" className="isDanger" onClick={() => void store.remove(device)}>Remove from list</button>
      </div>
    </details>
  );
}

const distances = [
  { steps: 1, label: "1 step" },
  { steps: 10, label: "10 steps" },
  { steps: 50, label: "¼ turn" },
  { steps: 200, label: "1 turn" },
];

export function MotorCard({ device, store, active, showActive, onFirmware }: {
  device: MotorDevice; store: MotorStore; active: boolean; showActive: boolean;
  onFirmware(event: React.MouseEvent<HTMLAnchorElement>): void;
}) {
  const d = device.last, s = device.settings, state = device.state;
  const firmware = firmwareState(d, store.manifest);
  const usable = device.live && !device.lost;
  const canHold = device.caps.hold_position_supported === true;
  const issue = device.issue;
  const use = () => store.setActive(device);
  const quarter = device.stepsPerRevolution / 4;
  return (
    <li className={"motor" + (active && showActive ? " isActive" : "") + (device.lost ? " isLost" : "")} onPointerDown={use}>
      <MotorPreview family={device.board.family} position={d?.position_full_steps ?? null}
        stepsPerRevolution={device.stepsPerRevolution} dimmed={!usable} />

      <div className="motorMain">
        <div className="motorHead">
          <div>
            <h2>{device.name}{device.simulated ? <span className="simTag">Simulated</span> : null}</h2>
            <p className="motorMeta">
              {device.board.label}
              <span aria-hidden="true"> · </span>
              {device.simulated ? "No hardware connected" : `Firmware ${firmware.current}`}
              {firmware.outdated && !device.simulated ? (
                <a className="firmwareAlert" href="firmware.html" onClick={onFirmware} title={firmware.reason}
                  aria-label={`${firmware.reason} Open the firmware page.`}>!</a>
              ) : null}
            </p>
          </div>
          <span className={"pill is-" + state}>{stateText[state]}</span>
          <Settings device={device} store={store} />
        </div>

        {issue ? <p className="motorIssue" role="alert">{issue}</p> : null}

        {s.mode === null ? (
          <div className="modePicker" role="group" aria-label={`How to control ${device.name}`}>
            <p>How do you want to control it?</p>
            <div>
              {modes.map((mode) => (
                <button key={mode.id} type="button" onClick={() => device.updateSettings({ mode: mode.id })}>
                  <strong>{mode.title}</strong>
                  <span>{mode.hint}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="modeTabs" role="group" aria-label={`Control for ${device.name}`}>
              {modes.map((mode) => (
                <button key={mode.id} type="button" aria-pressed={s.mode === mode.id} title={mode.hint}
                  onClick={() => device.updateSettings({ mode: mode.id })}>{mode.title}</button>
              ))}
              <span className="modeHint">{modes.find((mode) => mode.id === s.mode)!.hint}</span>
            </div>

            <div className="arrows">
              <ArrowButton device={device} direction={-1} disabled={!usable || (s.mode === "step" && device.stepping)} onUse={use} />
              <button type="button" className="stop" disabled={!usable} onClick={() => void device.stop()}>Stop</button>
              <ArrowButton device={device} direction={1} disabled={!usable || (s.mode === "step" && device.stepping)} onUse={use} />
            </div>

            <div className="motorOptions">
              {s.mode === "step" ? (
                <div className="option">
                  <span className="optionLabel">Distance</span>
                  <div className="chips">
                    {distances.map((choice) => {
                      const steps = choice.steps === 50 ? quarter : choice.steps === 200 ? quarter * 4 : choice.steps;
                      return (
                        <button key={choice.label} type="button" aria-pressed={s.stepAmount === steps}
                          onClick={() => device.updateSettings({ stepAmount: steps })}>{choice.label}</button>
                      );
                    })}
                    <label className="chipInput">
                      <input type="number" min={1} max={device.caps.max_steps ?? 100000} step={1} value={s.stepAmount}
                        aria-label="Distance in full steps"
                        onChange={(event) => {
                          const value = Math.round(Number(event.target.value));
                          if (value >= 1) device.updateSettings({ stepAmount: value });
                        }} />
                      steps
                    </label>
                  </div>
                </div>
              ) : null}
              <label className="option">
                <span className="optionLabel">Speed</span>
                <input type="range" min={1} max={device.maxRpm} step={1} value={Math.min(s.rpm, device.maxRpm)}
                  onChange={(event) => device.updateSettings({ rpm: Number(event.target.value) })}
                  onPointerUp={(event) => event.currentTarget.blur()} />
                <output>{Math.min(s.rpm, device.maxRpm)} RPM</output>
              </label>
              <label className={"hold" + (canHold ? "" : " isOff")} title={canHold ? undefined : "Update the firmware to hold position."}>
                <input type="checkbox" checked={s.hold && canHold} disabled={!canHold}
                  onChange={(event) => device.updateSettings({ hold: event.target.checked })} />
                Hold position when stopped
              </label>
            </div>
          </>
        )}
      </div>

      <TemperatureChart points={device.temperatures} now={device.seen || Date.now()}
        startBelow={device.caps.start_below_c ?? 60} shutdown={device.caps.shutdown_c ?? 75} />
    </li>
  );
}
