import { useEffect, type MouseEvent } from "react";
import type { MotorDevice } from "./device";
import { keyDirection } from "./keys";
import { MotorCard } from "./MotorCard";
import { howToVideo } from "../site-header";
import { MotorPreview } from "./MotorPreview";
import type { MotorStore } from "./store";

const isTyping = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  if (!element?.tagName) return false;
  return element.tagName === "SELECT" || element.tagName === "TEXTAREA" ||
    (element.tagName === "INPUT" && (element as HTMLInputElement).type !== "checkbox") || element.isContentEditable;
};

/** Each motor answers to its own keys. Anything that could leave a jog
 *  running without a finger on the key stops it instead. */
function useKeyboard(store: MotorStore) {
  useEffect(() => {
    // Physical key → the motors it is holding down, and whether Shift was part of it.
    const held = new Map<string, { shift: boolean; devices: MotorDevice[] }>();
    const stopBenchJogs = () => {
      for (const device of store.devices) {
        if (device.kind === "nema8" && device.port && (device.nema8Pending || device.nema8Status !== "idle")) void device.stop();
      }
    };
    const letGo = (codes: string[]) => {
      const released = new Set<MotorDevice>();
      for (const code of codes) {
        for (const device of held.get(code)?.devices ?? []) released.add(device);
        held.delete(code);
      }
      const stillHeld = new Set([...held.values()].flatMap((entry) => entry.devices));
      for (const device of released) if (!stillHeld.has(device)) device.arrowUp();
    };
    const down = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return; // the custom keys dialog is reading keys
      if (event.key === "Escape" || (event.code === "Space" && !isTyping(event.target))) {
        if (!store.devices.length) return;
        event.preventDefault();
        store.stopAll();
        return;
      }
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (held.has(event.code)) return event.preventDefault();
      const moves = store.devices.flatMap((device) => {
        const keys = device.settings.keys;
        const direction = keys && device.live && !device.lost ? keyDirection(keys, event) : 0;
        return direction ? [{ device, direction }] : [];
      });
      if (!moves.length) return;
      event.preventDefault();
      if (event.repeat) return;
      held.set(event.code, { shift: event.shiftKey, devices: moves.map((move) => move.device) });
      for (const move of moves) move.device.arrowDown(move.direction);
    };
    const up = (event: KeyboardEvent) => {
      // Letting go of Shift ends a Shift+key jog even while the key stays down.
      if (event.key === "Shift") letGo([...held].filter(([, entry]) => entry.shift).map(([code]) => code));
      else letGo([event.code]);
    };
    const release = () => {
      held.clear();
      for (const device of store.devices) device.arrowUp();
      stopBenchJogs();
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
      stopBenchJogs();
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

/** Shown while no motor is connected: the setup video, one click away. */
function HowToVideo() {
  return (
    <a className="howTo" href={howToVideo} target="_blank" rel="noopener noreferrer">
      <span className="howToThumb">
        <img src="assets/howto-video.jpg" width="960" height="540" alt="" loading="lazy" />
        <span className="howToPlay" aria-hidden="true">
          <svg viewBox="0 0 20 20"><path d="m7 4.5 9 5.5-9 5.5z" /></svg>
        </span>
      </span>
      <span className="howToText">
        <strong>Watch the setup video</strong>
        <span>Plug in, connect, add more motors and set the arrow keys, in under a minute.</span>
        <em>Watch on YouTube</em>
      </span>
    </a>
  );
}

function Nema8Card({ device, store }: { device: MotorDevice; store: MotorStore }) {
  const moving = device.live && device.nema8Status === "moving";
  const ready = device.live && device.nema8Status === "idle";
  const pending = device.nema8Pending;
  let status = "Waiting for status…";
  let statusClass = "";
  if (device.lost) { status = "Unplugged"; statusClass = "is-unplugged"; }
  else if (pending === "stop") { status = "Stopping…"; statusClass = "is-moving"; }
  else if (pending) { status = "Starting jog…"; statusClass = "is-moving"; }
  else if (moving) { status = "Moving"; statusClass = "is-moving"; }
  else if (ready) { status = "Connected · Idle"; statusClass = "is-ready"; }
  return (
    <li className="motor motorBench">
      <div className="motorHead">
        <div>
          <h2>{device.name}</h2>
          <p className="motorMeta">TMC2209 · Bench firmware</p>
        </div>
        <span className={`pill ${statusClass}`} role="status">{status}</span>
        <button type="button" className="linkButton" onClick={() => void store.remove(device)}>{device.lost ? "Remove" : "Disconnect"}</button>
      </div>
      <div className="arrows benchJog" role="group" aria-label="NEMA8 jog controls">
        <button type="button" className="arrow" disabled={!device.canJogNema8} onClick={() => void device.jogNema8(-1)}>Jog reverse</button>
        <button type="button" className="stop" disabled={!device.port || pending === "stop"} onClick={() => void device.stop()}>Stop</button>
        <button type="button" className="arrow" disabled={!device.canJogNema8} onClick={() => void device.jogNema8(1)}>Jog forward</button>
      </div>
      <p className="motorMeta">Each jog runs up to 400 step pulses, about one second.</p>
      {device.error && !device.lost ? <p className="motorIssue" role="alert">{device.error}</p> : null}
    </li>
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
        <HowToVideo />
        {store.supported ? (
          <p className="footnote">
            Motor power goes into the <strong>PWR</strong> port. It switches on by itself the first time you move the motor.
          </p>
        ) : (
          <p className="unsupported" role="alert">
            This browser can't talk to USB devices. Open this page in Chrome or Edge on a computer, or use{" "}
            <a href="desktop.html">Motorcontrol Desktop</a>.
          </p>
        )}
      </main>
    );
  }
  return (
    <main className="page">
      <div className="listHead">
        <h1>Motors</h1>
        <AddButtons store={store} large={false} />
      </div>
      <ul className="motors">
        {devices.map((device) => device.kind === "nema8" ? <Nema8Card key={device.key} device={device} store={store} /> : (
          <MotorCard key={device.key} device={device} store={store} onFirmware={(event) => onNavigate(event, "firmware.html")} />
        ))}
      </ul>
    </main>
  );
}
