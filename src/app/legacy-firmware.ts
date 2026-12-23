// The bench, gantry and single-motor pages use classic scripts. Bundle the same
// per-board version check as Motors, including the published RP2040 manifest.
import manifest from "../../dist/firmware/manifest.json";
import { firmwareState, requiredVersion, ss8812tBoard } from "./firmware";
import type { Telemetry } from "./protocol";

export const required = requiredVersion;

export function classify(data: Telemetry) {
  const state = firmwareState(data, manifest);
  return { upgrade: state.outdated, label: state.current, reason: state.reason, target: state.target, known: state.versionKnown };
}

interface DeviceLink {
  link: HTMLAnchorElement;
  last?: Telemetry;
  label?: string;
  unsafe?: boolean;
  saved?: boolean;
}
const devices = new Map<string, DeviceLink>();

export function receive(axis: string, data: Telemetry) {
  if (data.type !== "telemetry") return;
  let device = devices.get(axis);
  if (!device) {
    const parent = window.document.getElementById(axis === "motor" ? "connect" : "connect" + axis)?.parentNode;
    if (!parent) return;
    const link = window.document.createElement("a");
    link.style.cssText = "display:block;font-size:13px;margin:8px 0";
    parent.append(link);
    device = { link };
    devices.set(axis, device);
  }
  const d = data.compact ? { ...device.last, ...data } : data;
  device.last = d;
  const state = classify(d);
  const ss8812t = d.board_id === ss8812tBoard;
  const saved = ss8812t && d.capabilities?.persistent_unsafe_mode_supported === true && d.unsafe_mode === true;
  const unsafe = ss8812t && d.capabilities?.pd_override_above_v === 9 &&
    (saved || (d.motor_power_ready && (d.pd_voltage_requested ?? 0) > 9) || (d.pwr_vbus_v ?? 0) > 9.5);
  const build = d.firmware_build ? " · " + d.firmware_build.slice(0, 8) : "";
  const update = state.known ? "Update to v" + state.target : "Check firmware";
  const label = (state.upgrade ? "⚠︎ " : "") + (ss8812t ? "SS8812T · " : "") + "Firmware " +
    state.label + build + (state.upgrade ? " · " + update : "");
  if (label === device.label && unsafe === device.unsafe && saved === device.saved) return;
  const { link } = device;
  link.href = ss8812t && state.upgrade ? "firmware.html#ss8812t" : "firmware.html";
  link.textContent = label;
  if (unsafe) {
    const icon = window.document.createElement("span");
    icon.textContent = "⚠︎ ";
    icon.style.color = "#c0271d";
    icon.title = saved ? "Unsafe mode saved on this board. Turn it off in Motors → Motor voltage." : "Unsafe mode. Select 9 V to exit.";
    link.prepend(icon);
  }
  link.title = state.reason;
  link.setAttribute("aria-label", (unsafe ? "Unsafe mode. " : "") + label + ". " + state.reason);
  link.style.color = state.upgrade ? "#2257c5" : "inherit";
  Object.assign(device, { label, unsafe, saved });
}

export function disconnect(axis: string) {
  const device = devices.get(axis);
  if (!device) return;
  const { link } = device;
  link.textContent = "Firmware — disconnected";
  link.href = "firmware.html";
  link.title = "Connect to read firmware version";
  link.setAttribute("aria-label", link.textContent);
  link.style.color = "inherit";
  devices.set(axis, { link });
}
