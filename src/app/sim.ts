// A stand-in for the real boards. The page only ever shows one when the user
// presses "Simulated Motor" (SimSerial.create); it is never found by Auto Detect.
//
// The tests build a whole fake serial bus from a spec such as
// "nema17,nema23:old". Each entry is <frame>[:flag…]. Flags: `old` (outdated
// firmware), `nopd` (the USB-C supply never delivers the motor voltage), `hot`
// (too warm to start), `sense` (reports power the way the PD-sensing boards do).
// It speaks the protocol-3 subset this page uses; it is not a firmware model.
import type { DriveLike } from "./store";
import type { PortLike, SerialLike } from "./protocol";
import { ss8812tBoard, ss8812tVersion } from "./firmware";
import { defaultCurrent, maxPeakMa, peakMa, validCurrent } from "./motor-current";

interface SimOptions {
  frame: "nema17" | "nema23";
  name: string;
  serial: string;
  old: boolean;
  nopd: boolean;
  hot: boolean;
  /** Reports like the PD-sensing boards: `power_error` is a status line and
   *  `pd_fault_kind` says whether the supply has actually failed. */
  sense?: boolean;
}

const current = { nema17: "1.0.17", nema23: "1.0.18" };

export class SimPort implements PortLike {
  readable: ReadableStream<Uint8Array> | null = null;
  writable: WritableStream<Uint8Array> | null = null;
  opened = false;
  /** In the UF2 bootloader: no serial port until an image is "copied". */
  bootloader = false;
  version: string;
  simulated = false;

  private out: ReadableStreamDefaultController<Uint8Array> | null = null;
  private timers: ReturnType<typeof setInterval>[] = [];
  private position = 0; // full steps
  private speed = 0; // signed full steps/sec, current
  private target = 0; // signed full steps/sec, wanted
  private acceleration = 500; // full steps/sec²
  private remaining: number | null = null; // full steps left in a finite move
  private mode: "stopped" | "continuous" | "braking" | "steps" = "stopped";
  private enabled = false;
  private holding = false;
  private holdAfter = false;
  private resolution = "half";
  private stopReason = "";
  private voltage = 5;
  private powerAt = 0;
  private powerFault = "";
  private temperature: number;
  private lastHeartbeat = 0;
  private lastTick = 0;
  private run = defaultCurrent;
  private hold = defaultCurrent;
  // Only the interactive NEMA17 demo uses this profile. The fake serial
  // ports used for testing RP2040 updates retain their original identity.
  private get powerDemo() { return this.simulated && this.options.frame === "nema17"; }

  constructor(readonly options: SimOptions, private host: SimSerial) {
    this.version = options.old ? "1.0.12" : current[options.frame];
    this.temperature = options.hot ? 63 : 27 + Math.random() * 2;
  }

  getInfo() { return { usbVendorId: 0x2e8a, usbProductId: 0x000a }; }
  async setSignals() {}

  async open(): Promise<void> {
    if (this.bootloader) throw Error("The device is in its bootloader.");
    if (this.opened) throw Error("The port is already open.");
    this.opened = true;
    this.readable = new ReadableStream<Uint8Array>({ start: (controller) => { this.out = controller; } });
    let buffer = "";
    const decoder = new TextDecoder();
    this.writable = new WritableStream<Uint8Array>({
      write: (chunk) => {
        buffer += decoder.decode(chunk, { stream: true });
        let end;
        while ((end = buffer.indexOf("\n")) >= 0) {
          this.command(buffer.slice(0, end));
          buffer = buffer.slice(end + 1);
        }
      },
    });
    this.lastTick = Date.now();
    this.timers = [setInterval(() => this.tick(), 40), setInterval(() => this.telemetry(), 250)];
  }

  async close(): Promise<void> {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    this.halt("USB disconnected");
    this.run = this.hold = defaultCurrent;
    try { this.out?.close(); } catch { /* already closed */ }
    this.out = null;
    this.opened = false;
    this.readable = this.writable = null;
  }

  /** The cable was pulled or the board reset. */
  drop(): void {
    try { this.out?.error(new Error("The device has been lost.")); } catch { /* reader gone */ }
    this.out = null;
    this.host.emit("disconnect", this);
  }

  private emit(message: unknown): void {
    try { this.out?.enqueue(new TextEncoder().encode(JSON.stringify(message) + "\n")); } catch { /* closed */ }
  }

  private get factor(): number { return { full: 1, half: 2, quarter: 4, eighth: 8, sixteenth: 16 }[this.resolution] ?? 1; }
  /** Two-phase drive: the coil currents are a quarter turn apart and one
   *  full step advances both by 90 electrical degrees. */
  private windings(): [number, number] {
    const peak = !this.enabled ? 0 : this.powerDemo ? peakMa(this.holding ? this.hold : this.run) / 1000 :
      this.options.frame === "nema23" ? 2 : 0.8;
    const angle = (this.position * Math.PI) / 2;
    const round = (value: number) => Math.round(value * 1000) / 1000 + 0;
    return [round(peak * Math.cos(angle)), round(peak * Math.sin(angle))];
  }
  // A supply that can't deliver is never ready, including the instant between
  // the settle time and the tick that records the fault.
  private get powerReady(): boolean { return this.voltage > 5 && !this.powerFault && !this.options.nopd && Date.now() >= this.powerAt; }

  private halt(reason: string): void {
    this.mode = "stopped";
    this.enabled = this.holding = false;
    this.speed = this.target = 0;
    this.remaining = null;
    this.stopReason = reason;
  }

  private finish(reason: string): void {
    this.mode = "stopped";
    this.speed = this.target = 0;
    this.remaining = null;
    this.holding = this.enabled = this.holdAfter;
    this.stopReason = reason;
    this.telemetry();
  }

  private tick(): void {
    const now = Date.now(), dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    if (this.options.nopd && this.voltage > 5 && now >= this.powerAt && !this.powerFault) {
      this.powerFault = `No ${this.voltage} V contract from the USB-C supply`;
      this.telemetry();
    }
    if (this.powerDemo && now - this.lastHeartbeat > 1500) this.run = this.hold = defaultCurrent;
    if (this.enabled && now - this.lastHeartbeat > 1500) {
      this.halt("Browser heartbeat lost");
      this.telemetry();
    }
    const working = this.enabled;
    this.temperature += ((working ? (this.holding ? 38 : 46) : this.options.hot ? 63 : 27) - this.temperature) * dt * 0.04;
    if (this.mode === "stopped") return;
    if (this.mode === "steps" && this.remaining !== null) {
      // Start slowing once the remaining distance equals the stopping distance.
      const stopping = (this.speed * this.speed) / (2 * this.acceleration);
      if (this.remaining <= stopping) this.target = Math.sign(this.target || this.speed) * 0.0001;
    }
    const change = this.acceleration * dt, gap = this.target - this.speed;
    this.speed += Math.abs(gap) <= change ? gap : Math.sign(gap) * change;
    let moved = this.speed * dt;
    if (this.remaining !== null) {
      if (Math.abs(moved) >= this.remaining || Math.abs(this.speed) < 1) {
        moved = Math.sign(moved || this.target) * this.remaining;
        this.position += moved;
        this.position = Math.round(this.position * 16) / 16;
        return this.finish("Step move complete");
      }
      this.remaining -= Math.abs(moved);
    }
    this.position += moved;
    if (this.mode === "braking" && Math.abs(this.speed) < 1) {
      this.position = Math.round(this.position * this.factor) / this.factor;
      this.finish("Jog release complete");
    }
  }

  private command(line: string): void {
    let c: Record<string, any>;
    try { c = JSON.parse(line); } catch { return; }
    const cmd = c.cmd;
    if (cmd === "heartbeat") { this.lastHeartbeat = Date.now(); return; }
    let error = "";
    const moving = this.enabled && !this.holding;
    const speed = () => (Number(c.speed_sps) / ({ full: 1, half: 2, quarter: 4, eighth: 8, sixteenth: 16 }[c.resolution as string] ?? 1));
    if (cmd === "status") this.telemetry();
    else if (cmd === "stop") this.halt("Stopped by user");
    else if (cmd === "jog" || cmd === "start") {
      if (!this.powerReady) error = "Motor power is not ready";
      else if (this.temperature >= 75) error = "Thermal shutdown";
      else if (!(Number(c.speed_sps) > 0) || ![1, -1].includes(c.direction)) error = "Invalid motion request";
      else if (cmd === "jog" && this.mode === "steps") error = "Finish the step move first";
      else if (c.ramp_ms !== undefined && c.ramp_ms !== 400) error = "Ramp duration is fixed at 400 ms";
      else if (c.ramp_ms === undefined && !(c.acceleration_sps2 >= 10 && c.acceleration_sps2 <= 1000)) error = "Acceleration must be 10-1000";
      else {
        this.lastHeartbeat = Date.now();
        this.resolution = c.resolution;
        this.enabled = true;
        this.holding = false;
        this.stopReason = "";
        this.acceleration = Math.max(0.5, (c.ramp_ms ? Number(c.speed_sps) / 0.4 : Number(c.acceleration_sps2)) / this.factor);
        this.target = c.direction * speed();
        this.holdAfter = c.hold_position === true;
        if (cmd === "start" && c.mode === "steps") {
          this.mode = "steps";
          this.speed = 0;
          this.remaining = Number(c.steps) / this.factor;
        } else {
          this.mode = "continuous";
          this.remaining = null;
          if (Math.sign(this.speed) !== Math.sign(this.target)) this.speed = 0;
        }
      }
    } else if (cmd === "decelerate") {
      if (this.mode === "continuous") {
        this.mode = "braking";
        this.target = 0;
        this.holdAfter = c.hold_position === true;
      }
    } else if (cmd === "set_motor_current" && this.powerDemo) {
      const run = c.run_percent, hold = c.hold_percent;
      if (this.enabled || Date.now() - this.lastHeartbeat > 1500 || !validCurrent({ run, hold }) ||
          (run > defaultCurrent && c.accept_risk !== true)) error = "Invalid current settings";
      else { this.run = run; this.hold = hold; }
    } else if (cmd === "set_pd_voltage") {
      if (moving || this.holding) error = "Stop motor before changing voltage";
      else if (![5, 9, 12, 15, 20, 28].includes(c.voltage)) error = "Invalid voltage";
      else {
        this.voltage = c.voltage;
        this.powerFault = "";
        this.powerAt = Date.now() + (this.options.frame === "nema17" ? 2000 : 900);
      }
    } else if (cmd === "set_device_name") {
      this.options.name = String(c.name);
      setTimeout(() => this.restart(), 750);
    } else if (cmd === "bootloader") {
      this.halt("Entering bootloader");
      setTimeout(() => { this.bootloader = true; this.drop(); }, 100);
      return;
    } else if (cmd !== "beep" && cmd !== "set_led") error = "Unknown command";
    if (c.id !== undefined) this.emit({ type: "ack", id: c.id, ok: !error, ...(error ? { error } : {}), device_name: this.options.name });
  }

  /** Reset: the port disappears, then enumerates again. */
  restart(): void {
    this.voltage = 5;
    this.position = 0;
    this.halt("");
    this.drop();
    setTimeout(() => { this.bootloader = false; this.host.emit("connect", this); }, 1200);
  }

  private telemetry(): void {
    const o = this.options, nema23 = o.frame === "nema23";
    this.emit({
      type: "telemetry", protocol: 3,
      board: nema23 ? "RP2040 / NEMA23 WAGO Rev N / DRV8462" : "RP2040 / DRV8825 / RGB",
      board_id: nema23 ? "rp2040_drv8462_nema23" : "rp2040_drv8825",
      device_id: o.serial, device_name: o.name, usb_name_supported: true,
      firmware: "native-c-pio", firmware_version: this.version, firmware_build: "51mu1a7ed0000000",
      ...(this.powerDemo ? {
        board: "NEMA17", board_id: ss8812tBoard, firmware: "native-c-ch32", firmware_version: ss8812tVersion,
        run_current_percent: this.run, hold_current_percent: this.hold,
        peak_setpoint_ma: this.enabled ? peakMa(this.holding ? this.hold : this.run) : 0,
        pd_contract_mw: this.powerReady ? 13500 : 0,
      } : {}),
      temperature_c: Math.round(this.temperature * 10) / 10, sensor_error: null, thermal_alert: false,
      driver_fault_asserted: false, restarting: false,
      motor_enabled: this.enabled, motor_holding: this.holding, motion_mode: this.mode === "steps" ? "steps" : this.mode,
      stop_reason: this.stopReason, step_resolution: this.resolution,
      position_full_steps: Math.round(this.position * 16) / 16,
      profile_speed_sps: Math.abs(this.speed) * this.factor,
      acceleration_sps2: Math.round(this.acceleration * this.factor * 100) / 100,
      winding_current_a: this.windings(), current_a: Math.hypot(...this.windings()), current_available: true,
      led_color: this.powerFault ? (Math.floor(Date.now() / 250) % 2 ? "red" : "off") : this.mode === "stopped" ? "green" : "blue",
      pd_voltage_requested: this.voltage, pd_request_sent: this.voltage > 5, motor_power_ready: this.powerReady,
      power_state: this.powerFault ? "Power fault: request voltage again after correcting the fault"
        : this.powerReady ? "Motor power ready" : this.voltage > 5 ? "Requesting motor voltage" : "Motor rail off",
      power_error: this.powerFault,
      capabilities: {
        resolutions: { full: 1, half: 2, quarter: 4, eighth: 8, sixteenth: 16 },
        full_steps_per_revolution: 200, min_speed_sps: 0.01, max_speed_sps: null, max_steps: 100000,
        start_below_c: 60, shutdown_c: 75, heartbeat_timeout_ms: 1500, fixed_ramp_ms: 400,
        acceleration_supported: true, min_acceleration_sps2: 10, max_acceleration_sps2: 1000,
        jog_update_supported: true, deceleration_supported: true, hold_position_supported: true,
        pd_voltages: nema23 ? [5, 9, 12, 15, 20, 28] : [5, 9, 12, 15, 20],
        pd_settle_ms: nema23 ? 0 : 2000,
        ...(this.powerDemo ? {
          current_control_supported: true, max_peak_ma: maxPeakMa, pd_override_above_v: 9, pd_voltages: [9],
          resolutions: { full: 1, half: 2, quarter: 4 }, max_speed_rpm: 800,
        } : {}),
      },
      ...(o.sense ? {
        power_state: undefined,
        pd_fault_kind: this.voltage > 5 && Date.now() >= this.powerAt + 500 && !this.powerReady ? "negotiation" : "none",
        power_error: this.powerReady ? "" : this.voltage <= 5 ? "Select motor voltage"
          : Date.now() < this.powerAt ? "Waiting for PD settling" : "PD POWER_GOOD is low",
      } : {}),
    });
  }
}

export class SimSerial implements SerialLike {
  ports: SimPort[];
  private granted = new Set<SimPort>();
  private listeners = { connect: new Set<(event: Event) => void>(), disconnect: new Set<(event: Event) => void>() };

  constructor(spec = "") {
    const count: Record<string, number> = {};
    this.ports = spec.split(",").map((entry) => entry.trim()).filter(Boolean).map((entry, index) => {
      const [kind, ...flags] = entry.toLowerCase().split(":");
      const frame = kind === "nema23" ? "nema23" : "nema17";
      const n = (count[frame] = (count[frame] ?? 0) + 1);
      return new SimPort({
        frame, name: `${frame === "nema23" ? "NEMA23" : "NEMA17"} motor${n > 1 ? " " + n : ""}`,
        serial: "51m" + String(index + 1).padStart(13, "0"),
        old: flags.includes("old"), nopd: flags.includes("nopd"), hot: flags.includes("hot"), sense: flags.includes("sense"),
      }, this);
    });
  }

  addEventListener(type: "connect" | "disconnect", listener: (event: Event) => void): void {
    this.listeners[type].add(listener);
  }

  emit(type: "connect" | "disconnect", port: SimPort): void {
    if (!this.granted.has(port)) return;
    const event = { type, target: port, port } as unknown as Event;
    for (const listener of this.listeners[type]) listener(event);
  }

  async getPorts(): Promise<PortLike[]> {
    return this.ports.filter((port) => this.granted.has(port) && !port.bootloader);
  }

  /** The "Simulated Motor" button: a motor that exists only in this page.
   *  One that was removed from the list comes back before a new one is made. */
  create(): SimPort {
    const idle = this.ports.find((port) => port.simulated && !port.opened);
    if (idle) return idle;
    const made = this.ports.filter((port) => port.simulated);
    const count = (frame: string) => made.filter((port) => port.options.frame === frame).length;
    const frame = count("nema17") <= count("nema23") ? "nema17" : "nema23";
    const n = count(frame) + 1;
    const port = new SimPort({
      frame, name: `Simulated ${frame === "nema23" ? "NEMA23" : "NEMA17"}${n > 1 ? " " + n : ""}`,
      serial: `simulated-${frame}-${n}`, old: false, nopd: false, hot: false,
    }, this);
    port.simulated = true;
    this.ports = [...this.ports, port];
    this.granted.add(port);
    return port;
  }

  /** Stands in for the browser's chooser: hands out the next unused motor. */
  async requestPort(): Promise<PortLike> {
    const port = this.ports.find((p) => !p.opened && !p.bootloader && !this.granted.has(p)) ?? this.ports.find((p) => !p.opened && !p.bootloader);
    if (!port) throw new DOMException("No port selected.", "NotFoundError");
    this.granted.add(port);
    return port;
  }

  /** Stands in for the RPI-RP2 drive of whichever motor is in its bootloader. */
  drive(latest: (frame: "nema17" | "nema23") => string): DriveLike {
    const port = this.ports.find((p) => p.bootloader);
    return {
      getFileHandle: async (name) => {
        if (!port) throw new DOMException("Not found", "NotFoundError");
        if (name === "INFO_UF2.TXT") return { getFile: async () => ({ text: async () => "UF2 Bootloader v3.0\nModel: Raspberry Pi RP2\nBoard-ID: RPI-RP2\n" }) };
        return {
          createWritable: async () => ({
            write: async () => { await new Promise((resolve) => setTimeout(resolve, 1200)); },
            close: async () => {
              port.version = latest(port.options.frame);
              setTimeout(() => { port.bootloader = false; this.emit("connect", port); }, 1500);
            },
          }),
        };
      },
    };
  }
}
