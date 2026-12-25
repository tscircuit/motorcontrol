import { boardInfo, motorVoltage, type BoardInfo } from "./boards";
import { defaultCurrent, maxPeakMa, validCurrent, type CurrentLevels } from "./motor-current";
import { validKeys, type KeyScheme } from "./keys";
import { isCh32Port, type Ack, type Capabilities, type PortLike, type Telemetry } from "./protocol";

export type ControlMode = "jog" | "step" | "spin";

export interface MotorSettings {
  displayName?: string;
  mode: ControlMode;
  rpm: number;
  /** Distance of one Step press, in full motor steps. */
  stepAmount: number;
  hold: boolean;
  reverse: boolean;
  /** null = the board's default motor voltage. */
  voltage: number | null;
  /** Keyboard keys that move this motor. null = on-screen arrows only. */
  keys: KeyScheme | null;
  /** The keys were handed out when the motor was added, not chosen by the
   *  user, so they are swapped if another motor in the list already has them. */
  keysAuto: boolean;
  /** Seconds the motor takes to reach the chosen speed. */
  rampSeconds: number;
  /** A key of capabilities.resolutions; null = the default (half steps). */
  resolution: string | null;
  showCurrents: boolean;
}

export const defaultSettings: MotorSettings = {
  mode: "jog", rpm: 30, stepAmount: 50, hold: false, reverse: false, voltage: null,
  keys: null, keysAuto: true, rampSeconds: 0.4, resolution: null, showCurrents: false,
};

export const rampPresets = [
  { seconds: 0.2, label: "Quick" },
  { seconds: 0.4, label: "Standard" },
  { seconds: 1, label: "Gentle" },
  { seconds: 2, label: "Slow" },
  { seconds: 4, label: "Very slow" },
];

/** Coil current samples, in amps. `b` is null on boards that report one total. */
export interface CurrentPoint { t: number; a: number; b: number | null }

export type Notify = (kind: "error" | "success" | "info", message: string, key?: string) => void;

export interface DeviceHost {
  notify: Notify;
  changed(): void;
  now(): number;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
}

export interface UpdateState {
  step: "preparing" | "manual-boot" | "drive" | "writing" | "restarting" | "done" | "error";
  target: string;
  message?: string;
}

/** Telemetry arrives every 250 ms; three missed frames means the link is down. */
export const LIVE_MS = 1500;
const TEMPERATURE_WINDOW_MS = 180_000;
export const CURRENT_WINDOW_MS = 30_000;

// Stop reasons that are the expected end of something this page asked for.
const expectedStops = new Set(["", "Step move complete", "Jog release complete", "Stopped by user", "Motor power off"]);
const stopText: Record<string, string> = {
  "Browser heartbeat lost": "Stopped because this tab stopped responding.",
  "Thermal shutdown": "Stopped: the motor got too hot.",
  "TMP102 hardware thermal alert": "Stopped: the motor got too hot.",
  "Driver fault": "Stopped by a driver fault. Check the motor wiring and power.",
  "Stall auto-stop timeout": "Stopped: the motor stalled.",
  "Motor supply unavailable while holding": "Motor power dropped while holding.",
  "Hardware power/temperature interlock active": "Stopped by the power/temperature interlock.",
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
type Nema8Command = "forward" | "reverse" | "stop";
let nextKey = 1;

export class MotorDevice {
  key = `motor-${nextKey++}`;
  port: PortLike | null = null;
  last: Telemetry | null = null;
  seen = 0;
  kind: "stepper" | "bldc" | "nema8" | null = null;
  nema8Status: "idle" | "moving" | null = null;
  /** The port went away (unplugged or restarting). The card stays in the list. */
  lost = false;
  /** Made by the "Simulated Motor" button; there is no hardware behind it. */
  simulated = false;
  /** Set while a rename or firmware update restarts the board on purpose. */
  restartingUntil = 0;
  update: UpdateState | null = null;
  /** Message from the last action that failed; cleared by the next success. */
  error: string | null = null;
  powering = false;
  settingCurrent = false;
  settings: MotorSettings = { ...defaultSettings };
  temperatures: { t: number; v: number }[] = [];
  currents: CurrentPoint[] = [];

  private desired = 0;
  private sent: string | null = null;
  private pumping = false;
  private moveActive = false;
  private motionGeneration = 0;
  private pending = new Map<number, { resolve(ack: Ack): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private nextId = 1;
  private chain: Promise<void> = Promise.resolve();
  private pollingNema8 = false;
  private nema8Action: { command: Nema8Command; finish(error?: string): void } | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private reading: Promise<void> | null = null;
  private closing = false;
  private firstFrame: (() => void)[] = [];
  private settingsLoaded = false;
  // Only the current live contract may be used. Never replay an override from storage.
  private confirmedVoltage: number | null = null;
  private askedForIdentity = false;

  constructor(private host: DeviceHost) {}

  // ── identity and state ────────────────────────────────────────────────

  get id(): string | null { return this.last?.device_id ?? null; }
  get board(): BoardInfo { return boardInfo(this.last); }
  get name(): string { return this.kind === "nema8" ? "NEMA8" : this.settings.displayName || this.last?.device_name || this.board.label; }
  get isCh32(): boolean { return this.kind === "nema8" || this.last?.firmware === "native-c-ch32"; }
  get caps(): Capabilities {
    const caps = this.last?.capabilities ?? {};
    const fixed = this.board.fixedVoltage;
    if (!fixed) return caps;
    return { ...caps, pd_voltages: caps.pd_voltages?.filter(v => v === fixed) ?? [] };
  }
  get guardedPower(): boolean {
    return this.last?.board_id === "ch32x035_ss8812t_nema17" && this.caps.pd_override_above_v === 9;
  }
  get persistentModeSupported(): boolean {
    return this.guardedPower && this.caps.persistent_unsafe_mode_supported === true &&
      typeof this.last?.unsafe_mode === "boolean";
  }
  get unsafeMode(): boolean {
    if (!this.guardedPower || !this.live || this.lost || this.closing) return false;
    // A saved permission never supplies a voltage or confirms a live contract for motion.
    if (this.persistentModeSupported) return this.last?.unsafe_mode === true;
    return this.last?.motor_power_ready === true && this.confirmedVoltage !== null &&
      this.confirmedVoltage > 9 && this.last.pd_voltage_requested === this.confirmedVoltage;
  }
  get selectedVoltage(): number | null {
    if (this.guardedPower) return this.last?.motor_power_ready ? this.last.pd_voltage_requested ?? null : 9;
    return motorVoltage(this.caps.pd_voltages, this.settings.voltage, this.board.defaultVoltage);
  }
  get canChangePower(): boolean {
    return this.live && !this.closing && !this.lost && !this.powering && !this.settingCurrent && !this.pumping &&
      !this.desired && !this.moveActive && !this.last?.motor_enabled && !this.last?.motor_holding &&
      this.last?.motion_mode === "stopped";
  }
  get currentLevels(): CurrentLevels | null {
    if (!this.guardedPower || !this.id || !this.live || this.lost || this.closing ||
        this.caps.current_control_supported !== true || this.caps.max_peak_ma !== maxPeakMa) return null;
    const levels = { run: this.last?.run_current_percent ?? 0, hold: this.last?.hold_current_percent ?? 0 };
    return validCurrent(levels) ? levels : null;
  }
  get live(): boolean { return !!this.port && this.seen > 0 && this.host.now() - this.seen < LIVE_MS; }
  get nema8Pending(): Nema8Command | null { return this.nema8Action?.command ?? null; }
  get canJogNema8(): boolean {
    return this.kind === "nema8" && this.live && !this.lost && !this.closing && !this.nema8Action && this.nema8Status === "idle";
  }
  get resting(): boolean { return !this.last?.motor_enabled || !!this.last.motor_holding; }
  /** Direction the user is currently asking for (jog held or spin running). */
  get driving(): number { return this.desired; }
  get stepping(): boolean { return this.moveActive; }

  /** Step sizes the board offers: name → increments per full step. */
  get resolutions(): Record<string, number> { return this.caps.resolutions ?? { full: 1, half: 2 }; }
  get resolution(): string {
    const offered = this.resolutions, chosen = this.settings.resolution;
    if (chosen && chosen in offered) return chosen;
    return "half" in offered ? "half" : Object.keys(offered)[0] ?? "full";
  }
  private get factor(): number { return this.resolutions[this.resolution] ?? 1; }
  get stepsPerRevolution(): number { return this.caps.full_steps_per_revolution ?? 200; }

  /** Fastest speed the board accepts, in RPM, for the speed control. */
  get maxRpm(): number {
    const limit = this.caps.max_speed_sps;
    const fromBoard = typeof limit === "number" ? (limit * 60) / (this.stepsPerRevolution * this.factor) : Infinity;
    const rpm = this.caps.max_speed_rpm;
    const ceiling = this.last?.board_id === "ch32x035_ss8812t_nema17" && typeof rpm === "number" && Number.isFinite(rpm) && rpm > 0
      ? Math.min(800, rpm) : 240;
    return Math.max(1, Math.floor(Math.min(ceiling, fromBoard)));
  }

  get state(): "connecting" | "unplugged" | "restarting" | "powering" | "moving" | "slowing" | "holding" | "ready" {
    if (this.lost) return this.host.now() < this.restartingUntil ? "restarting" : "unplugged";
    if (!this.last || !this.live) return "connecting";
    if (this.powering) return "powering";
    if (this.last.motion_mode === "braking") return "slowing";
    if (this.last.motor_holding) return "holding";
    if (this.last.motor_enabled) return "moving";
    return "ready";
  }

  /** Why motion cannot start, ignoring motor power (that is requested automatically). */
  blockedReason(): string | null {
    const d = this.last, c = this.caps;
    if (this.lost || !this.port) return "Unplugged. Plug the DATA cable back in.";
    if (!d || !this.live) return "No response from the motor. Check the DATA cable.";
    if (d.protocol !== 3) return "This firmware is too old to control here. Update the firmware.";
    if (d.restarting) return "The motor is restarting.";
    if (d.sensor_error) return "Temperature sensor fault.";
    if (d.driver_fault_asserted && !(c.fault_stop_mode_supported && d.stop_on_detected_fault === false))
      return "Driver fault. Check the motor wiring and power.";
    if (d.thermal_alert || !Number.isFinite(d.temperature_c) || d.temperature_c! >= (c.shutdown_c ?? 75))
      return "Too hot. Wait for the motor to cool down.";
    if (d.homing_active) return "Homing is in progress.";
    if (d.homing_required) return "Saved travel limits need homing first. Use the single stepper page under More.";
    return null;
  }

  /** A motor supply that has failed, as opposed to one that is off or still
   *  settling. Boards report both through `power_error`. */
  get powerFault(): string | null {
    const d = this.last;
    if (!d || d.motor_power_ready) return null;
    if (d.pd_fault_kind !== undefined) {
      if (d.pd_fault_kind === "none") return null;
      if (d.pd_fault_kind === "disconnected") return "No power on the PWR port";
      return d.power_error || "The USB-C supply didn't deliver the motor voltage";
    }
    const text = d.power_error ?? "";
    return !text || /^(waiting|select motor voltage)/i.test(text) ? null : text;
  }

  /** The red line on the motor's card. */
  get issue(): string | null {
    if (this.lost) return this.state === "restarting" ? null : "Unplugged. Plug the DATA cable back in.";
    if (!this.last) return null;
    return this.blockedReason() ?? this.error ?? this.powerFault ?? (this.last.reported_fault || null) ??
      (this.last.stall_suspected ? "Stall suspected." : null);
  }

  // ── connection ────────────────────────────────────────────────────────

  async attach(port: PortLike): Promise<void> {
    await port.open({ baudRate: 115200 });
    this.port = port;
    this.simulated = port.simulated === true;
    this.lost = false;
    try {
      await port.setSignals?.({ dataTerminalReady: true, requestToSend: false });
      this.reader = port.readable!.getReader();
    } catch (error) {
      await this.close();
      throw error;
    }
    this.reading = this.readLoop();
  }

  /** Most controllers send telemetry once DTR is set. NEMA8 bench firmware
   *  replies to a plain-text status request instead. */
  identify(timeoutMs: number): Promise<MotorDevice["kind"]> {
    if (this.kind && (this.id || this.kind === "nema8")) return Promise.resolve(this.kind);
    return new Promise((resolve) => {
      // Very old firmware never reports an identity; it is accepted without one.
      const timer = setTimeout(() => resolve(this.kind), timeoutMs);
      this.firstFrame.push(() => { clearTimeout(timer); resolve(this.kind); });
      if (isCh32Port(this.port)) this.pollNema8();
    });
  }

  /** Take over the card of the same motor after it was unplugged or restarted. */
  inherit(previous: MotorDevice): void {
    this.key = previous.key;
    this.temperatures = previous.temperatures;
    this.currents = previous.currents;
    this.settings = this.guardedPower ? { ...previous.settings, voltage: null } : previous.settings;
    this.settingsLoaded = true;
    this.update = previous.update;
  }

  private async readLoop(): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (this.port && this.reader) {
        const { value, done } = await this.reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let end;
        while ((end = buffer.indexOf("\n")) >= 0) {
          this.receive(buffer.slice(0, end));
          buffer = buffer.slice(end + 1);
        }
        if (buffer.length > 8192) buffer = "";
      }
    } catch { /* The port went away; handled below. */ }
    finally {
      try { this.reader?.releaseLock(); } catch { /* already released */ }
      this.reader = null;
      if (!this.closing) void this.markLost();
    }
  }

  receive(line: string): void {
    if (isCh32Port(this.port) && !line.startsWith("{")) {
      this.receiveNema8(line.trim());
      return;
    }
    let data: Telemetry | Ack;
    try { data = JSON.parse(line); } catch { return; }
    if (!data || typeof data !== "object") return;
    if (data.type === "ack") {
      const waiting = this.pending.get(data.id);
      if (!waiting) return;
      clearTimeout(waiting.timer);
      this.pending.delete(data.id);
      if (data.ok) waiting.resolve(data); else waiting.reject(Error(data.error || "The motor rejected the command."));
      return;
    }
    if (data.type !== "telemetry") return;
    if (data.protocol === "bldc-1") this.kind = "bldc";
    else if ([1, 2, 3].includes(data.protocol as number)) this.kind = "stepper";
    else return;
    const merged: Telemetry = data.compact ? { ...this.last, ...data } : data;
    if (!this.live || !merged.motor_power_ready || merged.pd_voltage_requested !== this.confirmedVoltage ||
        merged.device_id !== this.id) this.confirmedVoltage = null;
    this.last = merged;
    this.seen = this.host.now();
    if (!this.settingsLoaded && merged.device_id) this.loadSettings();
    const t = merged.temperature_c;
    if (typeof t === "number" && Number.isFinite(t)) {
      const points = this.temperatures;
      if (!points.length || this.seen - points[points.length - 1]!.t >= 1000) {
        points.push({ t: this.seen, v: t });
        while (points.length && points[0]!.t < this.seen - TEMPERATURE_WINDOW_MS) points.shift();
      }
    }
    // Compact frames omit what didn't change, so only a frame that carries a
    // reading adds a point.
    const coils = data.winding_current_a, total = data.current_a;
    const amps = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
    if (Array.isArray(coils) && amps(coils[0]) && amps(coils[1])) this.currents.push({ t: this.seen, a: coils[0], b: coils[1] });
    else if (!("winding_current_a" in data) && amps(total) && data.current_available !== false) this.currents.push({ t: this.seen, a: total, b: null });
    while (this.currents.length && this.currents[0]!.t < this.seen - CURRENT_WINDOW_MS) this.currents.shift();
    this.noticeStop(merged);
    if (!merged.device_id) {
      // Frames sent during a move leave out the identity; ask for a full one.
      if (!this.askedForIdentity) {
        this.askedForIdentity = true;
        void this.send("status", {}, false).catch(() => {});
      }
      return;
    }
    for (const done of this.firstFrame.splice(0)) done();
    this.host.changed();
  }

  /** The board stopped by itself while this page thought it was moving. */
  private noticeStop(d: Telemetry): void {
    if (this.pumping || (!this.sent && !this.moveActive)) return;
    if (d.motor_enabled && !d.motor_holding) return;
    if (this.moveActive && !d.stop_reason) return; // completion frame follows the status reply
    this.sent = null;
    this.desired = 0;
    this.moveActive = false;
    const reason = d.stop_reason ?? "";
    if (!expectedStops.has(reason)) this.fail(stopText[reason] ?? `Stopped: ${reason}.`);
  }

  send(cmd: string, fields: Record<string, unknown> = {}, ack = true): Promise<Ack | void> {
    const target = this.port;
    if (!target?.writable) return Promise.reject(Error("The motor is disconnected."));
    const id = this.nextId++;
    let result: Promise<Ack | void> = Promise.resolve();
    if (ack) {
      result = new Promise<Ack>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(Error("The motor did not answer."));
        }, 1500);
        this.pending.set(id, { resolve, reject, timer });
      });
    }
    const written = this.writeLine(target, JSON.stringify({ cmd, id, ...fields })).catch((error: Error) => {
      const waiting = this.pending.get(id);
      if (!waiting) return;
      clearTimeout(waiting.timer);
      this.pending.delete(id);
      waiting.reject(error);
    });
    return ack ? result : written;
  }

  private writeLine(target: PortLike, line: string, shouldWrite?: () => boolean): Promise<void> {
    this.chain = this.chain.catch(() => {}).then(async () => {
      if (shouldWrite && !shouldWrite()) return;
      const writer = target.writable!.getWriter();
      try { await writer.write(new TextEncoder().encode(line + "\n")); }
      finally { writer.releaseLock(); }
    });
    return this.chain;
  }

  private pollNema8(): void {
    const port = this.port;
    if (!port?.writable || this.closing || this.pollingNema8 || this.nema8Action) return;
    this.pollingNema8 = true;
    void this.writeLine(port, "status", () => !this.nema8Action && !this.closing)
      .catch(() => {}).finally(() => { this.pollingNema8 = false; });
  }

  private receiveNema8(line: string): void {
    if (line === "nema8 idle" || line === "nema8 moving") {
      this.kind = "nema8";
      this.nema8Status = line === "nema8 idle" ? "idle" : "moving";
      this.seen = this.host.now();
      for (const done of this.firstFrame.splice(0)) done();
      this.host.changed();
      return;
    }
    const action = this.nema8Action;
    if (!action) return;
    if (action.command === "stop") {
      if (line !== "stopped") return;
      this.nema8Status = "idle";
    } else if (line === "jog started" || line === "busy") {
      this.nema8Status = "moving";
    } else if (line === "driver unavailable: check motor power and UART") {
      this.nema8Status = "idle";
      this.error = "Driver unavailable. Check the 5 V supply on PWR and the driver connection.";
    } else {
      return;
    }
    this.seen = this.host.now();
    action.finish();
  }

  jogNema8(direction: 1 | -1): Promise<void> {
    if (!this.canJogNema8) return Promise.resolve();
    return this.sendNema8(direction === 1 ? "forward" : "reverse");
  }

  private async sendNema8(command: Nema8Command): Promise<void> {
    const port = this.port;
    if (!port?.writable || this.closing) return;
    if (this.nema8Pending === "stop") {
      await this.chain.catch(() => {});
      return;
    }
    this.nema8Action?.finish();
    this.error = null;
    return new Promise((resolve) => {
      const failure = command === "stop" ? "Stop was not confirmed. The board limits each jog to about 1 second." : "Jog was not confirmed. Waiting for motor status.";
      const timer = setTimeout(() => action.finish(failure), 500);
      const action = {
        command,
        finish: (error?: string) => {
          clearTimeout(timer);
          this.nema8Action = null;
          if (error) {
            this.error = error;
            this.nema8Status = null;
          }
          this.host.changed();
          resolve();
        },
      };
      this.nema8Action = action;
      void this.writeLine(port, command, () => this.nema8Action === action && !this.closing).catch(() => {
        if (this.nema8Action === action) action.finish(failure);
      });
      this.host.changed();
    });
  }

  heartbeat(): void {
    if (this.kind === "nema8") this.pollNema8();
    else if (this.live && !this.closing) void this.send("heartbeat", {}, false).catch(() => {});
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    try {
      this.nema8Action?.finish();
      await this.reader?.cancel().catch(() => {});
      await this.reading;
      await this.chain.catch(() => {});
      await this.port?.close();
    } catch { /* closing a vanished port */ }
    finally {
      this.port = null;
      this.confirmedVoltage = null;
      this.closing = false;
      this.resetMotion();
      for (const waiting of this.pending.values()) {
        clearTimeout(waiting.timer);
        waiting.reject(Error("The motor is disconnected."));
      }
      this.pending.clear();
    }
  }

  async markLost(): Promise<void> {
    if (this.lost) return;
    this.lost = true;
    await this.close();
    this.host.changed();
  }

  private resetMotion(): void {
    this.motionGeneration++;
    this.settingCurrent = false;
    this.desired = 0;
    this.sent = null;
    this.moveActive = false;
    this.powering = false;
  }

  // ── settings ──────────────────────────────────────────────────────────

  private get storageKey(): string { return `motorcontrol:motor:${this.id}`; }

  private loadSettings(): void {
    this.settingsLoaded = true;
    try {
      const saved = JSON.parse(this.host.storage?.getItem(this.storageKey) || "null");
      if (!saved || typeof saved !== "object") return;
      // Keys handed out before the identity arrived survive a save without any.
      const s: MotorSettings = { ...defaultSettings, keys: this.settings.keys, keysAuto: this.settings.keysAuto, ...saved };
      if (!["jog", "step", "spin"].includes(s.mode)) s.mode = defaultSettings.mode;
      if (!(s.rampSeconds > 0)) s.rampSeconds = defaultSettings.rampSeconds;
      s.keys = validKeys(s.keys);
      if (this.guardedPower) s.voltage = null;
      this.settings = s;
    } catch { /* unreadable storage keeps the defaults */ }
  }

  updateSettings(patch: Partial<MotorSettings>): void {
    const previous = this.settings;
    this.settings = { ...previous, ...patch };
    if (this.guardedPower) this.settings.voltage = null;
    try { if (this.id) this.host.storage?.setItem(this.storageKey, JSON.stringify(this.settings)); } catch { /* private mode */ }
    if (patch.mode !== undefined && patch.mode !== previous.mode && this.desired) void this.stop();
    else if (patch.hold === false && this.last?.motor_holding) void this.stop();
    else if (this.desired) void this.pump(); // retarget a running jog or spin
    this.host.changed();
  }

  /** Session only. Never replay a power setting from browser storage or voltage consent. */
  async setMotorCurrent(levels: CurrentLevels, acceptRisk = false): Promise<boolean> {
    if (!this.canChangePower || !this.currentLevels || !validCurrent(levels)) return false;
    const { run, hold } = levels;
    const high = run > defaultCurrent;
    if (high && !acceptRisk) return false;
    const port = this.port, id = this.id, generation = this.motionGeneration;
    const verify = () => {
      if (this.port !== port || this.id !== id || generation !== this.motionGeneration || !this.currentLevels ||
          this.last?.motor_enabled !== false || this.last?.motor_holding !== false || this.last.motion_mode !== "stopped")
        throw Error("Current change interrupted. Check the motor and its settings.");
    };
    this.settingCurrent = true;
    this.host.changed();
    try {
      await this.send("heartbeat", {}, false);
      verify();
      await this.send("set_motor_current", {
        run_percent: run, hold_percent: hold, ...(high ? { accept_risk: true } : {}),
      });
      verify();
      const before = this.last;
      await this.send("status");
      verify();
      if (this.last === before || this.currentLevels?.run !== run || this.currentLevels.hold !== hold)
        throw Error("The board did not confirm the current settings.");
      this.error = null;
      this.host.notify("success", this.name + " · Power settings applied.", this.key + ":current");
      return true;
    } catch (error) {
      if (this.port === port && this.id === id && generation === this.motionGeneration) this.fail((error as Error).message);
      return false;
    } finally {
      if (generation === this.motionGeneration) this.settingCurrent = false;
      this.host.changed();
    }
  }

  /** Called only by the explicit opt-in dialog or the off switch. */
  async setUnsafeMode(enabled: boolean): Promise<boolean> {
    if (!this.canChangePower || !this.persistentModeSupported || !this.id) return false;
    const port = this.port, id = this.id, generation = this.motionGeneration;
    const check = () => {
      if (this.port !== port || this.id !== id || generation !== this.motionGeneration ||
          !this.live || this.closing || this.lost || !this.persistentModeSupported)
        throw Error("Connection changed. Check unsafe mode on the board.");
    };
    this.powering = true;
    this.host.changed();
    try {
      if (enabled) await this.send("heartbeat", {}, false);
      check();
      await this.send("set_unsafe_mode", enabled ? { enabled, accept_risk: true } : { enabled });
      check();
      await this.send("status");
      check();
      if (this.last?.unsafe_mode !== enabled) throw Error("The board did not confirm the unsafe mode setting.");
      if (!enabled) this.confirmedVoltage = null;
      this.error = null;
      this.host.notify("success", enabled ? "Unsafe mode saved on this board." : "Unsafe mode off.", this.key + ":mode");
      return true;
    } catch (error) {
      this.fail((error as Error).message);
      return false;
    } finally {
      this.powering = false;
      this.host.changed();
    }
  }

  async setVoltage(voltage: number, acceptRisk = false): Promise<void> {
    const fixed = this.board.fixedVoltage;
    if (fixed && (voltage !== fixed || !this.caps.pd_voltages?.includes(fixed)))
      return this.fail("NEMA14 JST requires a 9 V profile.");
    if (this.guardedPower) {
      if (!this.canChangePower) return this.fail("Stop the motor before changing voltage.");
      if (!this.caps.pd_voltages?.includes(voltage)) return this.fail("Unsupported voltage.");
      if (this.persistentModeSupported && voltage > 9 && acceptRisk && !this.unsafeMode) {
        if (!await this.setUnsafeMode(true) || !this.canChangePower) return;
        acceptRisk = false; // require the verified saved setting below
      }
      try {
        await this.requestPower(voltage, acceptRisk);
        this.confirmedVoltage = voltage;
        this.error = null;
        this.host.notify("success", `${this.name}: PWR verified at ${voltage} V.`, this.key + ":power");
      } catch (error) { this.fail((error as Error).message); }
      this.host.changed();
      return;
    }
    this.updateSettings({ voltage });
    const d = this.last;
    if (!this.live || !d?.motor_power_ready || d.pd_voltage_requested === voltage) return;
    try {
      if (d.motor_enabled) await this.stop();
      await this.requestPower(voltage);
      this.host.notify("success", `${this.name}: motor power is now ${voltage} V.`, this.key + ":power");
    } catch (error) { this.fail((error as Error).message); }
  }

  // ── motion ────────────────────────────────────────────────────────────

  private speedSps(): number {
    const c = this.caps;
    const wanted = (Math.min(this.settings.rpm, this.maxRpm) / 60) * this.stepsPerRevolution * this.factor;
    const floor = Math.max(c.min_speed_sps ?? 0, 0.01);
    return Math.max(floor, Math.min(wanted, typeof c.max_speed_sps === "number" ? c.max_speed_sps : Infinity));
  }

  /** Boards with the fixed 400 ms profile use it for the standard ramp; any
   *  other ramp time is sent as an acceleration, within the board's limits. */
  private ramp(speed: number, seconds = this.settings.rampSeconds): Record<string, number> {
    const c = this.caps;
    if (c.fixed_ramp_ms === 400 && (seconds === 0.4 || !c.acceleration_supported)) return { ramp_ms: 400 };
    if (!c.acceleration_supported) return {};
    const wanted = speed / seconds;
    return { acceleration_sps2: Math.max(c.min_acceleration_sps2 ?? 10, Math.min(wanted, c.max_acceleration_sps2 ?? 1000)) };
  }

  /** The ramp time can be changed on this board. */
  get rampAdjustable(): boolean { return this.caps.acceleration_supported === true; }

  /** Seconds the board will really take to reach the chosen speed with a ramp
   *  setting; null when this firmware doesn't ramp at all. */
  rampActual(seconds = this.settings.rampSeconds): number | null {
    const speed = this.speedSps(), fields = this.ramp(speed, seconds);
    if (fields.ramp_ms) return fields.ramp_ms / 1000;
    return fields.acceleration_sps2 ? speed / fields.acceleration_sps2 : null;
  }

  private motionFields(direction: number): Record<string, unknown> {
    const speed = this.speedSps();
    return { resolution: this.resolution, direction: direction * (this.settings.reverse ? -1 : 1), speed_sps: speed, ...this.ramp(speed) };
  }

  /** An arrow went down, from a pointer or the keyboard. */
  arrowDown(direction: 1 | -1): void {
    if (this.settingCurrent || (this.guardedPower && this.powering)) return;
    const mode = this.settings.mode;
    if (mode === "jog") this.drive(direction);
    else if (mode === "spin") this.drive(this.desired === direction ? 0 : direction);
    else if (mode === "step") void this.stepMove(direction);
  }

  arrowUp(): void {
    if (this.settings.mode === "jog") this.drive(0);
  }

  private drive(direction: number): void {
    this.desired = direction;
    this.host.changed();
    void this.pump();
  }

  /** Bring the board to the requested continuous motion. Only one runs at a
   *  time; it re-reads the request after every await, because the user may
   *  release the arrow while motor power is still coming up. */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (;;) {
        const want = this.desired;
        const fields = want ? this.motionFields(want) : null;
        const key = fields ? JSON.stringify(fields) : null;
        if (key === this.sent) break;
        if (fields) {
          await this.prepare();
          if (this.desired !== want) continue;
          await this.send("heartbeat", {}, false);
          if (this.desired !== want) continue;
          if (this.caps.jog_update_supported) await this.send("jog", fields);
          else if (this.sent === null) await this.send("start", { mode: "continuous", ...fields });
          this.sent = key;
          this.error = null;
        } else {
          const hold = this.settings.hold && this.caps.hold_position_supported === true;
          if (this.caps.deceleration_supported) await this.send("decelerate", hold ? { hold_position: true } : {});
          else await this.send("stop");
          this.sent = null;
          await this.send("status").catch(() => {});
        }
      }
    } catch (error) {
      this.desired = 0;
      this.sent = null;
      if (this.port) await this.send("stop").catch(() => {});
      this.fail((error as Error).message);
    } finally {
      this.pumping = false;
      this.host.changed();
    }
  }

  private async stepMove(direction: 1 | -1): Promise<void> {
    if (this.pumping || this.moveActive || this.desired) return;
    this.pumping = true;
    const generation = this.motionGeneration;
    try {
      await this.prepare();
      if (generation !== this.motionGeneration || !this.resting) return;
      const steps = Math.round(this.settings.stepAmount * this.factor);
      if (!(steps >= 1) || steps > (this.caps.max_steps ?? 100000)) throw Error("Choose a step distance this motor supports.");
      const hold = this.settings.hold && this.caps.hold_position_supported === true;
      await this.send("heartbeat", {}, false);
      if (generation !== this.motionGeneration) return;
      await this.send("start", { mode: "steps", steps, ...this.motionFields(direction), ...(hold ? { hold_position: true } : {}) });
      this.moveActive = true;
      this.error = null;
      await this.send("status").catch(() => {});
    } catch (error) {
      this.fail((error as Error).message);
    } finally {
      this.pumping = false;
      this.host.changed();
    }
  }

  async stop(): Promise<void> {
    if (this.kind === "nema8") return this.sendNema8("stop");
    this.resetMotion();
    this.host.changed();
    if (!this.port) return;
    try {
      await this.send("stop");
      await this.send("status");
    } catch (error) {
      this.fail("Stop was not acknowledged. The motor stops by itself when the connection drops.");
    }
  }

  /** Check the board can move and bring up motor power if it is off. Throws
   *  with a message meant for the user. */
  private async prepare(): Promise<void> {
    const blocked = this.blockedReason();
    if (blocked) throw Error(blocked);
    const d = this.last!, c = this.caps;
    if (this.resting && d.temperature_c! >= (c.start_below_c ?? 60))
      throw Error("Too warm to start. Let the motor cool down first.");
    const fixed = this.board.fixedVoltage;
    if (fixed && (d.motor_power_ready ? d.pd_voltage_requested !== fixed : this.selectedVoltage !== fixed))
      throw Error("Check the 9 V supply on the NEMA14 JST PWR port.");
    if (d.motor_power_ready) {
      if (this.guardedPower && d.pd_voltage_requested !== 9 && d.pd_voltage_requested !== this.confirmedVoltage)
        throw Error("Confirm the active voltage in Motor voltage or return to 9 V.");
      return;
    }
    const voltage = this.selectedVoltage;
    if (voltage === null) {
      if (d.motor_power_ready === false) throw Error(this.powerFault || d.power_error || "Motor power is not ready. Check the supply on the PWR port.");
      return; // older firmware does not report motor power
    }
    await this.requestPower(voltage);
  }

  /** Ask the USB-C supply for the motor voltage and wait until the board says
   *  the rail is usable. */
  private async requestPower(voltage: number, acceptRisk = false): Promise<void> {
    const guarded = this.guardedPower, high = guarded && voltage > 9;
    if (high && !acceptRisk && !this.unsafeMode) throw Error("Confirm unsafe mode in Motor voltage first.");
    const generation = this.motionGeneration;
    const port = this.port;
    const deviceId = this.id;
    const help = `Couldn't get ${voltage} V for the motor. Plug a USB-C PD charger into the PWR port.`;
    this.powering = true;
    this.host.changed();
    try {
      try {
        if (high) {
          await this.send("heartbeat", {}, false);
          if (generation !== this.motionGeneration || port !== this.port || deviceId !== this.id ||
              !this.live || this.closing || (!acceptRisk && !this.unsafeMode))
            throw Error("Voltage request cancelled.");
          await this.send("OVERRIDE SAFETY CONTROLS", {
            voltage, accept_risk: true, ...(this.persistentModeSupported ? { use_saved_mode: true } : {}),
          });
        } else await this.send("set_pd_voltage", { voltage });
      } catch (error) {
        if (guarded) throw Error(`${voltage} V request failed. ${(error as Error).message}`);
        throw Error(`${help} (${(error as Error).message})`);
      }
      if (guarded) await this.send("status");
      else await this.send("status").catch(() => {});
      const settle = this.caps.pd_settle_ms ?? 2000;
      const deadline = this.host.now() + settle + 6000;
      let armed = false;
      for (;;) {
        const d = this.last!;
        if (!this.port) throw Error("Unplugged while powering up.");
        if (guarded && (generation !== this.motionGeneration || port !== this.port || deviceId !== this.id || !this.live))
          throw Error("Power verification interrupted. Check PWR.");
        if (d.motor_power_ready && d.pd_voltage_requested === voltage) return;
        const fault = this.powerFault;
        if (fault) throw Error(`${help} (${fault})`);
        if (/^(Power fault|Fault latched)/.test(d.power_state ?? "")) throw Error(`${help} (power fault)`);
        // Firmware before the automatic rail needs an explicit second command.
        if (this.caps.power_arm_required && d.power_state === "Ready to arm motor power" && !armed) {
          armed = true;
          await this.send("arm_power").catch(() => {});
        }
        if (this.host.now() > deadline + (d.power_rearm_remaining_ms ?? 0)) throw Error(help);
        await sleep(100);
      }
    } finally {
      if (!guarded || generation === this.motionGeneration) this.powering = false;
      this.host.changed();
    }
  }

  // ── other board actions ───────────────────────────────────────────────

  async signal(command: "identify" | "beep"): Promise<void> {
    try { await this.send(command); }
    catch (error) { this.fail((error as Error).message); }
  }

  /** Saves the name on the board, which then restarts and reconnects. */
  async rename(name: string): Promise<boolean> {
    const trimmed = name.trim();
    if (!/^[\x20-\x7e]{1,32}$/.test(trimmed)) {
      this.host.notify("error", "Use 1 to 32 plain characters for the name.", this.key + ":name");
      return false;
    }
    if (this.isCh32 && !this.last?.usb_name_supported) {
      this.updateSettings({ displayName: trimmed });
      return true;
    }
    try {
      if (this.last?.motor_enabled) await this.stop();
      await this.send("set_device_name", { name: trimmed });
      this.restartingUntil = this.host.now() + 15000;
      this.host.changed();
      return true;
    } catch (error) {
      this.fail((error as Error).message);
      return false;
    }
  }

  fail(message: string): void {
    this.error = message;
    this.host.notify("error", `${this.name}: ${message}`, this.key + ":error");
    this.host.changed();
  }
}
