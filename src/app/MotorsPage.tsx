import { useEffect, type MouseEvent } from "react";
import type { MotorDevice } from "./device";
import { MotorCard } from "./MotorCard";
import { MotorPreview } from "./MotorPreview";
import type { MotorStore } from "./store";

const arrowKeys: Record<string, 1 | -1> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };

const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  if (!element?.tagName) return false;
  return element.tagName === "SELECT" || element.tagName === "TEXTAREA" ||
    (element.tagName === "INPUT" && (element as HTMLInputElement).type !== "checkbox") || element.isContentEditable;
};

/** Arrow keys drive the selected motor. Anything that could leave a jog
 *  running without a finger on the key stops it instead. */
function useKeyboard(store: MotorStore) {
  useEffect(() => {
    const held = new Map<string, MotorDevice>();
    const down = (event: KeyboardEvent) => {
      if (event.key === "Escape" || (event.code === "Space" && !isTyping(event.target))) {
        if (!store.devices.length) return;
        event.preventDefault();
        store.stopAll();
        return;
      }
      const direction = arrowKeys[event.key];
      if (!direction || isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      const device = store.active;
      if (!device?.settings.mode || !device.live) return;
      event.preventDefault();
      if (event.repeat || held.has(event.key)) return;
      held.set(event.key, device);
      device.arrowDown(direction);
    };
    const up = (event: KeyboardEvent) => {
      const device = held.get(event.key);
      held.delete(event.key);
      if (device && ![...held.values()].includes(device)) device.arrowUp();
    };
    const release = () => {
      held.clear();
      for (const device of store.devices) device.arrowUp();
    };
    const hidden = () => { if (document.hidden) { held.clear(); store.stopAll(); } };
    const leaving = () => store.stopAll();
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leaving);
    return () => {
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leaving);
    };
  }, [store]);
}

function AddButtons({ store, large }: { store: MotorStore; large: boolean }) {
  const off = !store.supported || store.busy;
  return (
    <div className={large ? "addMotor isLarge" : "addMotor"}>
      <button type="button" className="addButton isPrimary" disabled={off} onClick={() => void store.autoDetect()}>
        {large ? (
          <svg className="addIcon" viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="21" cy="21" r="12" /><path d="m30 30 10 10M21 15v12M15 21h12" />
          </svg>
        ) : null}
        <strong>Auto Detect</strong>
        {large ? <span>Finds the motor you plugged in</span> : null}
      </button>
      <button type="button" className="addButton" disabled={off} onClick={() => void store.add("nema17")}>
        {large ? <MotorPreview family="nema17" /> : null}
        <strong>NEMA17 Motor</strong>
        {large ? <span>42 mm frame</span> : null}
      </button>
      <button type="button" className="addButton" disabled={off} onClick={() => void store.add("nema23")}>
        {large ? <MotorPreview family="nema23" /> : null}
        <strong>NEMA23 Motor</strong>
        {large ? <span>57 mm frame</span> : null}
      </button>
      {!large && store.canSimulate ? (
        <button type="button" className="addButton isSimulated" disabled={store.busy} onClick={() => void store.addSimulated()}>
          Simulated Motor
        </button>
      ) : null}
    </div>
  );
}

export function MotorsPage({ store, onNavigate }: { store: MotorStore; onNavigate(event: MouseEvent<HTMLAnchorElement>, href: string): void }) {
  useKeyboard(store);
  const devices = store.devices;
  if (!devices.length) {
    return (
      <main className="page isEmpty">
        <h1>Connect your motor</h1>
        <p className="lede">Plug a USB-C cable from this computer into the port marked <strong>DATA</strong>, then choose your motor.</p>
        <AddButtons store={store} large />
        {store.canSimulate ? (
          <button type="button" className="simulate" disabled={store.busy} onClick={() => void store.addSimulated()}>
            <strong>Simulated Motor</strong> · no hardware, try the controls
          </button>
        ) : null}
        {store.supported ? (
          <p className="footnote">
            Motor power goes into the <strong>PWR</strong> port. It switches on by itself the first time you move the motor.
          </p>
        ) : (
          <p className="unsupported" role="alert">
            This browser can't talk to USB devices. Open this page in Chrome or Edge on a computer, or use{" "}
            <a href="https://github.com/tscircuit/tscircuit-desktop/releases?q=motorcontrol">Motorcontrol Desktop</a>.
          </p>
        )}
      </main>
    );
  }
  const active = store.active;
  return (
    <main className="page">
      <div className="listHead">
        <h1>Motors</h1>
        <AddButtons store={store} large={false} />
      </div>
      <ul className="motors">
        {devices.map((device) => (
          <MotorCard key={device.key} device={device} store={store} active={device === active} showActive={devices.length > 1}
            onFirmware={(event) => onNavigate(event, "firmware.html")} />
        ))}
      </ul>
      <p className="footnote">
        Arrow keys move {devices.length > 1 ? "the outlined motor" : "the motor"}. Space or Esc stops everything.
      </p>
    </main>
  );
}
