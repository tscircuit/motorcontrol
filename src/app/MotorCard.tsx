import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CurrentChart } from "./CurrentChart";
import { CURRENT_WINDOW_MS, rampPresets, type ControlMode, type MotorDevice } from "./device";
import { FirmwareWarning } from "../site-header";
import { firmwareState, ss8812tBoard } from "./firmware";
import { isPresetKeys, keyCaps, keyName, keysId, keysLabel, presetKeys, type KeyScheme } from "./keys";
import { MotorPreview } from "./MotorPreview";
import { MotorPower } from "./MotorPower";
import type { MotorStore } from "./store";
import { TemperatureChart } from "./TemperatureChart";

const modes: { id: ControlMode; title: string; hint: string }[] = [
  { id: "jog", title: "Jog", hint: "Hold to move" },
  { id: "step", title: "Step", hint: "A set distance per press" },
  { id: "spin", title: "Spin", hint: "Runs until you stop it" },
];

const stateText: Record<MotorDevice["state"], string> = {
  connecting: "Connecting…", unplugged: "Unplugged", restarting: "Restarting…", powering: "Powering up…",
  moving: "Moving", slowing: "Slowing", holding: "Holding", ready: "Ready",
};

const arrowTurns: Record<string, number> = { ArrowRight: 0, ArrowDown: 90, ArrowLeft: 180, ArrowUp: 270 };

function Arrow({ turn }: { turn: number }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" style={turn ? { transform: `rotate(${turn}deg)` } : undefined}>
      <path d="M8 24h30M26 11l13 13-13 13" />
    </svg>
  );
}

/** What a move button shows: the key that does the same thing. Without keys
 *  it falls back to an arrow for the direction. */
function KeyGlyph({ direction, scheme, cap }: { direction: 1 | -1; scheme: KeyScheme | null; cap?: string }) {
  if (!scheme || !cap) return <Arrow turn={direction > 0 ? 0 : 180} />;
  const turn = arrowTurns[direction > 0 ? scheme.forward : scheme.back];
  const name = cap.replace("⇧ ", "");
  return (
    <span className="arrowKey" aria-hidden="true">
      {scheme.shift ? (
        <svg className="arrowShift" viewBox="0 0 48 48"><path d="M24 7 7 25h9v15h16V25h9Z" /></svg>
      ) : null}
      {turn === undefined ? <span className={"arrowLetter" + (name.length > 2 ? " isLong" : "")}>{name}</span> : <Arrow turn={turn} />}
    </span>
  );
}

function ArrowButton({ device, direction, disabled, cap }: { device: MotorDevice; direction: 1 | -1; disabled: boolean; cap?: string }) {
  const engaged = device.driving === direction;
  const scheme = device.settings.keys;
  const key = scheme ? (direction > 0 ? scheme.forward : scheme.back) : "";
  const shortcut = scheme && cap ? (scheme.shift ? "Shift+" : "") + (key in arrowTurns ? key : cap.replace("⇧ ", "")) : undefined;
  const label = `${direction > 0 ? "Forward" : "Backward"}: ${device.name}`;
  const down = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    device.arrowDown(direction);
    // Capture keeps the release event coming even if the pointer slides off.
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
  };
  return (
    <button type="button" className={"arrow" + (engaged ? " isEngaged" : "")} aria-label={label} aria-pressed={engaged}
      aria-keyshortcuts={shortcut}
      disabled={disabled} onPointerDown={down} onPointerUp={() => device.arrowUp()} onPointerCancel={() => device.arrowUp()}
      onLostPointerCapture={() => device.arrowUp()} onContextMenu={(event) => event.preventDefault()}>
      <KeyGlyph direction={direction} scheme={scheme} cap={cap} />
    </button>
  );
}

const seconds = (value: number) => `${Number(value.toFixed(value < 1 ? 2 : 1))} s`;
const stepLabel = (factor: number) => (factor === 1 ? "Full steps" : factor === 2 ? "Half steps" : `1/${factor} steps`);

function MenuLink({ label, value, onOpen }: { label: string; value: string; onOpen(): void }) {
  return (
    <button type="button" className="menuLink" onClick={onOpen}>
      <span>{label}</span>
      <span className="menuValue">{value}</span>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5" /></svg>
    </button>
  );
}

function Submenu({ title, onBack, children }: { title: string; onBack(): void; children: ReactNode }) {
  return (
    <div className="submenu" role="group" aria-label={title}>
      <button type="button" className="menuBack" onClick={onBack} aria-label={`Back from ${title}`}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>
        {title}
      </button>
      {children}
    </div>
  );
}

function Choice({ label, hint, checked, disabled, onPick }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onPick(): void }) {
  return (
    <button type="button" className="menuChoice" aria-pressed={checked} disabled={disabled} onClick={onPick}>
      <svg viewBox="0 0 16 16" aria-hidden="true">{checked ? <path d="m3.5 8.5 3 3 6-7" /> : null}</svg>
      <span>{label}</span>
      {hint ? <small className={hint === "Dangerous" ? "highVoltage" : undefined} title={hint}>{hint}</small> : null}
    </button>
  );
}

/** Asks for the two keys of a custom scheme by having the user press them. */
function KeysDialog({ device, onSave, onClose }: { device: MotorDevice; onSave(keys: KeyScheme): void; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<({ code: string; name: string } | null)[]>([null, null]);
  const [listening, setListening] = useState<number | null>(0);
  const [note, setNote] = useState("");
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useEffect(() => {
    const element = dialog.current;
    if (listening === null || !element) return;
    const capture = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || ["Escape", "Tab", "Enter", "NumpadEnter"].includes(event.code)) return;
      if (/^(Shift|Control|Alt|Meta|OS)/.test(event.code)) return;
      event.preventDefault();
      const name = keyName(event.code, event.key);
      if (!name) return setNote(event.code === "Space" ? "Space stops every motor, so it can't be used here." : "That key can't be used.");
      if (picked[1 - listening]?.code === event.code) return setNote("Choose two different keys.");
      const next = picked.slice();
      next[listening] = { code: event.code, name };
      setPicked(next);
      setNote("");
      setListening(listening === 0 && !next[1] ? 1 : null);
    };
    element.addEventListener("keydown", capture);
    return () => element.removeEventListener("keydown", capture);
  }, [listening, picked]);
  const [back, forward] = picked;
  const save = () => {
    if (!back || !forward) return;
    onSave({ back: back.code, forward: forward.code, shift: false, names: [back.name, forward.name] });
    dialog.current?.close();
  };
  return (
    <dialog ref={dialog} className="keysDialog" aria-labelledby={device.key + "-keys-title"} onClose={onClose}>
      <h2 id={device.key + "-keys-title"}>Custom keys</h2>
      <p>Choose the two keys that move {device.name}.</p>
      <div className="keySlots">
        {[-1, 1].map((direction, index) => (
          <button key={direction} type="button" className={"keySlot" + (listening === index ? " isListening" : "")}
            aria-label={`${direction > 0 ? "Forward" : "Backward"} key: ${picked[index]?.name ?? "not chosen"}`}
            onClick={() => { setListening(index); setNote(""); }}>
            <Arrow turn={direction > 0 ? 0 : 180} />
            <strong>{listening === index ? "Press a key…" : picked[index]?.name ?? "Click to choose"}</strong>
            <span>{direction > 0 ? "Forward" : "Backward"}</span>
          </button>
        ))}
      </div>
      <p className="keysNote" role="status">{note}</p>
      <div className="keysActions">
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="isPrimary" disabled={!back || !forward} onClick={save}>Save</button>
      </div>
    </dialog>
  );
}

function VoltageDialog({ device, voltage, onClose }: { device: MotorDevice; voltage: number | null; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [accepted, setAccepted] = useState(false);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  const apply = () => {
    if (!accepted || !device.canChangePower || !device.guardedPower) return;
    dialog.current?.close();
    if (voltage === null) void device.setUnsafeMode(true);
    else void device.setVoltage(voltage, true);
  };
  return (
    <dialog ref={dialog} className="keysDialog voltageDialog" onClose={onClose}
      aria-labelledby={device.key + "-voltage-title"} aria-describedby={device.key + "-voltage-risk"}>
      <h2 id={device.key + "-voltage-title"}>Dangerous · Unsafe mode</h2>
      <p id={device.key + "-voltage-risk"}>
        Operating {device.name} above 9 V is unsafe. {voltage === null
          ? "Enabling this setting leaves the voltage unchanged."
          : <>Confirming will request <strong>{voltage} V</strong> immediately.</>}
      </p>
      <p>{device.persistentModeSupported
        ? "This board will remember your choice across resets. Anyone using it can select 12, 15 or 20 V without another warning. Turn unsafe mode off in Motor voltage."
        : "You can switch between 12, 15 and 20 V without another warning. Select 9 V to exit unsafe mode."}</p>
      <label>
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        I understand and accept the risks of unsafe mode.
      </label>
      <div className="keysActions">
        <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="isPrimary" disabled={!accepted || !device.canChangePower} onClick={apply}>
          {voltage === null ? "Enable unsafe mode" : device.persistentModeSupported
            ? `Enable and request ${voltage} V` : `Request ${voltage} V`}
        </button>
      </div>
    </dialog>
  );
}

type MenuView = "main" | "keys" | "ramp" | "steps" | "voltage";

function Settings({ device, store }: { device: MotorDevice; store: MotorStore }) {
  const [name, setName] = useState(device.name);
  const [view, setView] = useState<MenuView>("main");
  const [warning, setWarning] = useState<{ id: string | null; port: MotorDevice["port"]; voltage: number | null; persistent: boolean } | null>(null);
  const [custom, setCustom] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => setName(device.name), [device.name]);
  useEffect(() => {
    const close = (event: Event) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  const s = device.settings, usable = device.live;
  const blink = device.caps.identify_led_supported;
  const localName = device.isCh32 && !device.last?.usb_name_supported;
  const offered = (device.caps.pd_voltages ?? []).filter((v) => v > 5);
  const voltage = device.selectedVoltage;
  const guarded = device.guardedPower;
  const warn = (voltage: number | null) => {
    if (menu.current) menu.current.open = false;
    setWarning({ id: device.id, port: device.port, voltage, persistent: device.persistentModeSupported });
  };
  const pickVoltage = (v: number) => {
    if (menu.current) menu.current.open = false;
    if (guarded && v > 9 && !device.unsafeMode) warn(v);
    else void device.setVoltage(v);
  };
  const back = () => setView("main");
  const keys = s.keys, current = keys ? keysId(keys) : "";
  const saved = keys && !isPresetKeys(keys) && !store.savedKeys.some((other) => keysId(other) === current)
    ? [...store.savedKeys, keys] : store.savedKeys;
  const keyChoice = (scheme: KeyScheme) => {
    const others = store.sharingKeys(device, scheme);
    return (
      <Choice key={keysId(scheme)} label={keysLabel(scheme)} checked={keysId(scheme) === current}
        hint={others.length ? others.map((d) => d.name).join(", ") : undefined}
        onPick={() => { store.setKeys(device, scheme); back(); }} />
    );
  };
  const steps = Object.entries(device.resolutions).sort((a, b) => a[1] - b[1]);
  const ramp = rampPresets.find((preset) => preset.seconds === s.rampSeconds);
  const fixedRamp = device.rampActual();
  return (
    <>
      <details className="motorMenu" ref={menu} onToggle={(event) => { if (!event.currentTarget.open) back(); }}>
        <summary aria-label={`Settings for ${device.name}`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
        </summary>
        <div className="motorMenuPanel">
          {view === "main" ? (
            <>
              {device.last?.usb_name_supported || localName ? (
                <form onSubmit={(event) => { event.preventDefault(); void device.rename(name); }}>
                  <label htmlFor={device.key + "-name"}>Name</label>
                  <div className="menuRow">
                    <input id={device.key + "-name"} value={name} maxLength={32} onChange={(event) => setName(event.target.value)} disabled={!usable} />
                    <button type="submit" disabled={!usable || name.trim() === device.name}>Save</button>
                  </div>
                  <p className="menuHint">{localName ? "Saved in this browser for this board." : "Saved on the motor. It restarts to apply the name."}</p>
                </form>
              ) : null}
              <div className="menuLinks">
                <MenuLink label="Keys" value={keys ? keysLabel(keys) : "None"} onOpen={() => setView("keys")} />
                <MenuLink label="Ramp" value={!device.rampAdjustable ? "Fixed" : ramp ? ramp.label : seconds(s.rampSeconds)} onOpen={() => setView("ramp")} />
                <MenuLink label="Microstepping" value={stepLabel(device.resolutions[device.resolution] ?? 1)} onOpen={() => setView("steps")} />
                {offered.length ? <MenuLink label="Motor voltage" value={voltage ? `${voltage} V` : "—"} onOpen={() => setView("voltage")} /> : null}
              </div>
              <label className="menuCheck">
                <input type="checkbox" checked={s.reverse} onChange={(event) => device.updateSettings({ reverse: event.target.checked })} />
                Reverse direction
              </label>
              <label className="menuCheck">
                <input type="checkbox" checked={s.showCurrents && device.caps.current_measurement_supported !== false}
                  disabled={device.caps.current_measurement_supported === false}
                  onChange={(event) => device.updateSettings({ showCurrents: event.target.checked })} />
                Show coil currents
              </label>
              {blink ? (
                <button type="button" disabled={!usable} onClick={() => void device.signal("identify")}>
                  Blink to find it
                </button>
              ) : (
                <button type="button" disabled={!usable} onClick={() => void device.signal("beep")}>
                  Beep to find it
                </button>
              )}
              {blink && (device.caps.buzzer_hz ?? 0) > 0 ? (
                <button type="button" disabled={!usable || device.last?.motor_enabled || device.last?.buzzer_on}
                  title={device.last?.motor_enabled ? "Stop the motor before testing the buzzer" : "Play a short tone on this board"}
                  onClick={() => void device.signal("beep")}>
                  {device.last?.buzzer_on ? "Testing buzzer…" : "Test buzzer"}
                </button>
              ) : null}
              <button type="button" className="isDanger" onClick={() => void store.remove(device)}>Remove from list</button>
            </>
          ) : view === "keys" ? (
            <Submenu title="Keys" onBack={back}>
              {presetKeys.map((preset) => keyChoice(preset.scheme))}
              <Choice label="Custom…" checked={false} onPick={() => { if (menu.current) menu.current.open = false; setCustom(true); }} />
              {saved.length ? <p className="menuGroup">Previously saved</p> : null}
              {saved.map(keyChoice)}
            </Submenu>
          ) : view === "ramp" ? (
            <Submenu title="Ramp" onBack={back}>
              {device.rampAdjustable ? (
                <>
                  {rampPresets.map((preset) => {
                    const actual = device.rampActual(preset.seconds);
                    const limited = actual !== null && Math.abs(actual - preset.seconds) > preset.seconds * 0.05;
                    return (
                      <Choice key={preset.seconds} label={`${preset.label} · ${seconds(preset.seconds)}`} checked={preset.seconds === s.rampSeconds}
                        hint={limited ? `${seconds(actual)} at this speed` : undefined}
                        onPick={() => { device.updateSettings({ rampSeconds: preset.seconds }); back(); }} />
                    );
                  })}
                  <p className="menuHint">Time to reach the chosen speed, and to slow down again.</p>
                </>
              ) : (
                <p className="menuHint">
                  {fixedRamp ? `This motor always ramps over ${seconds(fixedRamp)}.` : "This motor's firmware starts and stops without a ramp."}
                </p>
              )}
            </Submenu>
          ) : view === "steps" ? (
            <Submenu title="Microstepping" onBack={back}>
              {steps.map(([id, factor]) => (
                <Choice key={id} label={stepLabel(factor)} checked={id === device.resolution}
                  onPick={() => { device.updateSettings({ resolution: id }); back(); }} />
              ))}
              <p className="menuHint">Finer steps run smoother. Speed and step distance stay the same.</p>
            </Submenu>
          ) : (
            <Submenu title="Motor voltage" onBack={back}>
              {offered.map((v) => (
                <Choice key={v} label={`${v} V`} checked={v === voltage} disabled={guarded ? !device.canChangePower : !usable}
                  hint={guarded ? v > 9 ? "Dangerous" : "Default" : undefined}
                  onPick={() => pickVoltage(v)} />
              ))}
              {device.persistentModeSupported ? (
                <>
                  <label className="menuCheck">
                    <input type="checkbox" checked={device.unsafeMode} disabled={!device.canChangePower}
                      onChange={(e) => e.target.checked ? warn(null) : void device.setUnsafeMode(false)} />
                    Unsafe mode
                  </label>
                  <p className="menuHint">{!device.canChangePower ? "Stop the motor before changing power."
                    : device.unsafeMode ? "Saved on this board. Stays on at 9 V and after reset. Uncheck to turn off."
                    : "Save approval for higher voltages on this board. Selecting a voltage requests it now."}</p>
                </>
              ) : guarded ? (
                <p className="menuHint">
                  {device.canChangePower ? "Select a voltage to request it now." : "Stop the motor and wait for PWR before changing voltage."}
                </p>
              ) : <p className="menuHint">Requested from the USB-C supply when you first move the motor.</p>}
            </Submenu>
          )}
        </div>
      </details>
      {warning && warning.id === device.id && warning.port === device.port && usable && guarded &&
       warning.persistent === device.persistentModeSupported ? (
        <VoltageDialog device={device} voltage={warning.voltage} onClose={() => setWarning(null)} />
      ) : null}
      {custom ? <KeysDialog device={device} onSave={(scheme) => store.setKeys(device, scheme)} onClose={() => setCustom(false)} /> : null}
    </>
  );
}

const distances = [
  { steps: 1, label: "1 step" },
  { steps: 10, label: "10 steps" },
  { steps: 50, label: "¼ turn" },
  { steps: 200, label: "1 turn" },
];

export function MotorCard({ device, store, onFirmware }: {
  device: MotorDevice; store: MotorStore;
  onFirmware(event: React.MouseEvent<HTMLAnchorElement>): void;
}) {
  const d = device.last, s = device.settings, state = device.state;
  const firmware = firmwareState(d, store.manifest);
  const usable = device.live && !device.lost;
  const canHold = device.caps.hold_position_supported === true;
  const issue = device.issue;
  const quarter = device.stepsPerRevolution / 4;
  const caps = s.keys ? keyCaps(s.keys) : [];
  const pwr = device.guardedPower && usable ? d?.pwr_vbus_v : null;
  const high = device.guardedPower && usable && ((d?.motor_power_ready && (d.pd_voltage_requested ?? 0) > 9) || (pwr ?? 0) > 9.5);
  const arrowsOff = !usable || device.settingCurrent || (device.guardedPower && device.powering) || (s.mode === "step" && device.stepping);
  return (
    <li className={"motor" + (device.lost ? " isLost" : "")}>
      <MotorPreview family={device.board.family} position={d?.position_full_steps ?? null}
        stepsPerRevolution={device.stepsPerRevolution} dimmed={!usable} led={usable ? d?.led_color ?? null : null} />

      <div className="motorMain">
        <div className="motorHead">
          <div>
            <h2>{device.name}{device.simulated ? <span className="simTag">Simulated</span> : null}</h2>
            <p className="motorMeta">
              {high || device.unsafeMode ? (
                <span className="unsafeIndicator">
                  <svg viewBox="0 0 16 16" role="img" aria-label="Unsafe mode" tabIndex={0}
                    aria-describedby={device.key + "-unsafe-tip"}>
                    <path fill="currentColor" d="M6.8 2a1.38 1.38 0 0 1 2.4 0l6.1 10.7a1.38 1.38 0 0 1-1.2 2.05H1.9A1.38 1.38 0 0 1 .7 12.7Z" />
                    <path stroke="white" strokeWidth="1.65" strokeLinecap="round" d="M8 5.7v3.5M8 11.9v.1" />
                  </svg>
                  <span role="tooltip" id={device.key + "-unsafe-tip"}>
                    {device.persistentModeSupported && device.unsafeMode ? "Unsafe mode saved on this board. Turn it off in Motor voltage."
                      : device.unsafeMode ? "Unsafe mode. Select 9 V to exit." : "Check PWR before continuing."}
                  </span>
                </span>
              ) : null}
              {d?.board_id === ss8812tBoard ? "SS8812T" : device.board.label}
              <span aria-hidden="true"> · </span>
              {device.simulated ? "No hardware connected" : `Firmware ${firmware.current}`}
              {typeof pwr === "number" ? <span> · PWR {pwr.toFixed(2)} V</span> : null}
            </p>
            {d && !device.lost && !device.simulated && firmware.outdated ? (
              <a className="firmwareAlert" href={d.board_id === ss8812tBoard ? "firmware.html#ss8812t" : "firmware.html"}
                onClick={onFirmware} title={firmware.reason}>
                <FirmwareWarning />
                {firmware.versionKnown ? `Update to v${firmware.target}` : "Check firmware"}
                {d.board_id === ss8812tBoard && !device.caps.current_control_supported ? " for Power Slider" : null}
              </a>
            ) : null}
          </div>
          <span className={"pill is-" + state}>{stateText[state]}</span>
          <Settings device={device} store={store} />
        </div>

        {issue ? <p className="motorIssue" role="alert">{issue}</p> : null}

        <div className="modeTabs" role="group" aria-label={`Control for ${device.name}`}>
          {modes.map((mode) => (
            <button key={mode.id} type="button" aria-pressed={s.mode === mode.id} title={mode.hint}
              onClick={() => device.updateSettings({ mode: mode.id })}>{mode.title}</button>
          ))}
          <span className="modeHint">{modes.find((mode) => mode.id === s.mode)!.hint}</span>
        </div>

        <div className="arrows">
          <ArrowButton device={device} direction={-1} disabled={arrowsOff} cap={caps[0]} />
          <button type="button" className="stop" disabled={!usable} onClick={() => void device.stop()}>Stop</button>
          <ArrowButton device={device} direction={1} disabled={arrowsOff} cap={caps[1]} />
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
          <MotorPower device={device} />
        </div>
      </div>

      <div className="motorCharts">
        <TemperatureChart points={device.temperatures} now={device.seen || Date.now()}
          startBelow={device.caps.start_below_c ?? 60} shutdown={device.caps.shutdown_c ?? 75} />
        {s.showCurrents ? <CurrentChart points={device.currents} now={device.seen || Date.now()} windowMs={CURRENT_WINDOW_MS} /> : null}
      </div>
    </li>
  );
}
