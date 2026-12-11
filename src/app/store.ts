import type { Family } from "./boards";
import { MotorDevice, type DeviceHost, type Notify } from "./device";
import { firmwareState, sha256Hex, type Manifest } from "./firmware";
import { isPresetKeys, keysId, nextKeys, rememberKeys, validKeys, type KeyScheme } from "./keys";
import type { PortLike, SerialLike } from "./protocol";

const RP2040_VENDOR = 0x2e8a;
const CUSTOM_KEYS = "motorcontrol:custom-keys";
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The slice of the File System Access API used to copy a UF2 to RPI-RP2. */
export interface DriveLike {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    getFile?(): Promise<{ text(): Promise<string> }>;
    createWritable?(): Promise<{ write(data: ArrayBuffer): Promise<void>; close(): Promise<void> }>;
  }>;
}

/** Motorcontrol Desktop's native updater (desktop/ui/bridge.js). */
export interface DesktopUpdater {
  identify(path: string): Promise<{ board: string; device: string; current: string; target: string; build: string }>;
  flash(path: string, expected: unknown): Promise<string>;
}

/** Hands out motors that exist only in the page (src/app/sim.ts). */
export interface SimulatorLike {
  create(): PortLike;
  addEventListener?: SerialLike["addEventListener"];
}

export interface StoreOptions {
  /** Real hardware. Auto Detect and the NEMA buttons only ever look here. */
  serial: SerialLike | null;
  /** Only the "Simulated Motor" button reaches this. */
  simulator?: SimulatorLike | null;
  notify: Notify;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  now?: () => number;
  loadManifest?: () => Promise<Manifest>;
  loadImage?: (file: string) => Promise<ArrayBuffer>;
  pickDrive?: () => Promise<DriveLike>;
  desktop?: DesktopUpdater | null;
}

export class MotorStore {
  devices: MotorDevice[] = [];
  /** The last few custom key schemes, newest first, offered to every motor. */
  savedKeys: KeyScheme[] = [];
  manifest: Manifest | null = null;
  busy = false;
  version = 0;
  readonly supported: boolean;

  private listeners = new Set<() => void>();
  private host: DeviceHost;
  private opening = new Set<PortLike>();
  private images = new Map<string, ArrayBuffer>();

  constructor(private options: StoreOptions) {
    this.supported = !!options.serial;
    this.host = {
      notify: options.notify,
      changed: this.changed,
      now: options.now ?? (() => Date.now()),
      storage: options.storage ?? null,
    };
    try {
      const saved: unknown = JSON.parse(options.storage?.getItem(CUSTOM_KEYS) || "[]");
      if (Array.isArray(saved))
        for (const scheme of saved.map(validKeys).reverse()) if (scheme) this.savedKeys = rememberKeys(this.savedKeys, scheme);
    } catch { /* unreadable storage: no saved schemes */ }
    for (const source of [options.serial, options.simulator]) {
      source?.addEventListener?.("disconnect", (event) => {
        const port = ((event as Event & { port?: PortLike }).port ?? event.target) as PortLike;
        void this.devices.find((d) => d.port === port)?.markLost();
      });
      // A motor that was allowed before shows up by itself when plugged back in.
      source?.addEventListener?.("connect", (event) => {
        void this.addFromPort(event.target as unknown as PortLike, true);
      });
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getVersion = (): number => this.version;
  private changed = (): void => {
    this.version++;
    for (const listener of this.listeners) listener();
  };

  /** Heartbeats and staleness. Call start() once from the page. */
  start(): () => void {
    const beat = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      for (const device of this.devices) device.heartbeat();
    }, 400);
    const refresh = setInterval(() => { if (this.devices.length) this.changed(); }, 500);
    void this.options.loadManifest?.().then((manifest) => { this.manifest = manifest; this.changed(); }).catch(() => {});
    void this.restore();
    return () => { clearInterval(beat); clearInterval(refresh); };
  }

  get desktop(): DesktopUpdater | null { return this.options.desktop ?? null; }
  get anyOutdated(): boolean {
    return this.devices.some((d) => d.last && !d.lost && !d.simulated && firmwareState(d.last, this.manifest).outdated);
  }
  get canSimulate(): boolean { return !!this.options.simulator; }

  // ── keyboard keys ─────────────────────────────────────────────────────

  /** The user picked keys for a motor. A custom pair is remembered. */
  setKeys(device: MotorDevice, keys: KeyScheme): void {
    const scheme = validKeys(keys);
    if (!scheme) return;
    if (!isPresetKeys(scheme)) {
      this.savedKeys = rememberKeys(this.savedKeys, scheme);
      try { this.options.storage?.setItem(CUSTOM_KEYS, JSON.stringify(this.savedKeys)); } catch { /* private mode */ }
    }
    device.updateSettings({ keys: scheme, keysAuto: false });
  }

  /** Other motors in the list that answer to the same keys. */
  sharingKeys(device: MotorDevice, keys: KeyScheme): MotorDevice[] {
    return this.devices.filter((d) => d !== device && d.settings.keys && keysId(d.settings.keys) === keysId(keys));
  }

  /** A newly listed motor takes the first scheme nobody else has. Keys the
   *  user chose are kept, even when shared; keys handed out earlier are
   *  swapped if another motor took them in the meantime. */
  private assignKeys(device: MotorDevice): void {
    const { keys, keysAuto } = device.settings;
    if (!keysAuto || (keys && !this.sharingKeys(device, keys).length)) return;
    const used = this.devices.flatMap((d) => (d !== device && d.settings.keys ? [d.settings.keys] : []));
    device.updateSettings({ keys: nextKeys(used, this.savedKeys), keysAuto: true });
  }

  // ── finding motors ────────────────────────────────────────────────────

  private async grantedPorts(): Promise<PortLike[]> {
    const ports = (await this.options.serial?.getPorts?.().catch(() => [])) ?? [];
    return ports.filter((port) => {
      const vendor = port.getInfo?.().usbVendorId;
      return (vendor === undefined || vendor === RP2040_VENDOR) && !this.devices.some((d) => d.port === port) && !this.opening.has(port);
    });
  }

  /** Reopen every motor this browser was already allowed to use. */
  async restore(): Promise<MotorDevice[]> {
    const added = await Promise.all((await this.grantedPorts()).map((port) => this.addFromPort(port, true)));
    return added.filter((d): d is MotorDevice => !!d);
  }

  async autoDetect(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.changed();
    try {
      const found = await this.restore();
      if (found.length) {
        this.options.notify("success", found.length === 1 ? `Found ${found[0]!.name}.` : `Found ${found.length} motors.`, "detect");
        return;
      }
      await this.choose(null);
    } finally {
      this.busy = false;
      this.changed();
    }
  }

  /** Open the browser's device chooser. `expected` is the button the user pressed. */
  async add(expected: Family): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.changed();
    try { await this.choose(expected); }
    finally { this.busy = false; this.changed(); }
  }

  /** The "Simulated Motor" button. The only way a simulated motor appears. */
  async addSimulated(): Promise<void> {
    if (this.busy || !this.options.simulator) return;
    this.busy = true;
    this.changed();
    try { await this.addFromPort(this.options.simulator.create(), false); }
    finally { this.busy = false; this.changed(); }
  }

  private async choose(expected: Family | null): Promise<void> {
    let port: PortLike;
    try {
      port = await this.options.serial!.requestPort({ filters: [{ usbVendorId: RP2040_VENDOR }] });
    } catch (error) {
      if ((error as Error).name !== "NotFoundError") this.options.notify("error", (error as Error).message, "detect");
      return; // NotFoundError: the chooser was dismissed
    }
    const device = await this.addFromPort(port, false);
    if (device && expected && device.board.family !== expected && device.board.family !== "stepper")
      this.options.notify("info", `That one is a ${device.board.label} motor. It was added.`, "detect");
  }

  private async addFromPort(port: PortLike, quiet: boolean): Promise<MotorDevice | null> {
    if (this.opening.has(port)) return null;
    const open = this.devices.find((d) => d.port === port);
    if (open) {
      if (!quiet) this.options.notify("info", `${open.name} is already in the list.`, "detect");
      return null;
    }
    this.opening.add(port);
    const device = new MotorDevice(this.host);
    try {
      try {
        await device.attach(port);
      } catch {
        if (!quiet) this.options.notify("error", "Couldn't open that device. Close other tabs or apps using it, then try again.", "detect");
        return null;
      }
      const kind = await device.identify(quiet ? 1500 : 3000);
      if (kind !== "stepper") {
        await device.close();
        if (kind === "bldc") this.options.notify("info", "That is a brushless (BLDC) controller. Open the BLDC page under More.", "detect");
        else if (!quiet) this.options.notify("error", "No motor answered on that device. Use the port marked DATA.", "detect");
        return null;
      }
      const previous = this.devices.find((d) => d.id && d.id === device.id);
      if (previous?.port) { // the same motor through a second port object
        await device.close();
        return null;
      }
      if (previous) {
        device.inherit(previous);
        this.devices = this.devices.map((d) => (d === previous ? device : d));
      } else {
        this.devices = [...this.devices, device];
        this.assignKeys(device);
      }
      void device.send("status").catch(() => {});
      this.changed();
      return device;
    } finally {
      this.opening.delete(port);
    }
  }

  async remove(device: MotorDevice): Promise<void> {
    if (device.port) await device.stop().catch(() => {});
    await device.close();
    this.devices = this.devices.filter((d) => d !== device);
    this.changed();
  }

  stopAll(): void {
    for (const device of this.devices) if (device.port) void device.stop();
  }

  // ── firmware update ───────────────────────────────────────────────────

  private byId(id: string): MotorDevice | undefined {
    return this.devices.find((d) => d.id === id);
  }
  private setUpdate(id: string, update: MotorDevice["update"]): void {
    const device = this.byId(id);
    if (device) device.update = update;
    this.changed();
  }

  /** Step 1: check the image and restart the board into its USB bootloader. */
  async startUpdate(device: MotorDevice): Promise<void> {
    const id = device.id, fw = firmwareState(device.last, this.manifest);
    if (!id || !fw.image || device.simulated || device.update?.step === "preparing") return;
    const target = fw.image.version;
    this.setUpdate(id, { step: "preparing", target });
    try {
      const image = await this.options.loadImage!(fw.image.file);
      if ((await sha256Hex(image)) !== fw.image.sha256) throw Error("The firmware download failed its integrity check.");
      this.images.set(id, image);
      if (device.port) await device.stop().catch(() => {});
      const path = device.port?.path;
      if (this.options.desktop && path) return await this.updateNatively(id, path, target);
      device.restartingUntil = this.host.now() + 120_000;
      if (fw.selfReboot && device.port) {
        await device.send("bootloader", {}, false).catch(() => {});
        await sleep(400);
        await device.markLost();
        this.setUpdate(id, { step: "drive", target });
      } else {
        await device.markLost();
        this.setUpdate(id, { step: "manual-boot", target });
      }
    } catch (error) {
      this.setUpdate(id, { step: "error", target, message: (error as Error).message });
    }
  }

  /** Step 2, from a click: copy the image onto the RPI-RP2 drive. */
  async writeUpdate(device: MotorDevice): Promise<void> {
    const id = device.id, update = device.update, image = id ? this.images.get(id) : undefined;
    if (!id || !update || !image || !this.options.pickDrive) return;
    const target = update.target;
    let drive: DriveLike;
    try {
      drive = await this.options.pickDrive();
    } catch { return; } // picker dismissed
    try {
      const info = await (await drive.getFileHandle("INFO_UF2.TXT")).getFile!();
      if (!(await info.text()).includes("RPI-RP2")) throw Error();
    } catch {
      this.setUpdate(id, { step: "drive", target, message: "That isn't the motor's drive. Choose the drive named RPI-RP2." });
      return;
    }
    this.setUpdate(id, { step: "writing", target });
    try {
      const file = await (await drive.getFileHandle("MOTOR.UF2", { create: true })).createWritable!();
      await file.write(image);
      // The board restarts the moment the last block lands, so the browser
      // often cannot finish closing the file. The version check decides.
      await file.close().catch(() => {});
    } catch { /* same: verified below */ }
    await this.awaitRestart(id, target);
  }

  private async updateNatively(id: string, path: string, target: string): Promise<void> {
    // The native updater refuses to run while any dashboard holds a port.
    for (const other of this.devices) {
      if (other.port) { other.restartingUntil = this.host.now() + 120_000; await other.markLost(); }
    }
    this.setUpdate(id, { step: "writing", target });
    const expected = await this.options.desktop!.identify(path);
    await this.options.desktop!.flash(path, expected);
    await this.awaitRestart(id, target);
  }

  private async awaitRestart(id: string, target: string): Promise<void> {
    this.setUpdate(id, { step: "restarting", target });
    const deadline = this.host.now() + 40_000;
    while (this.host.now() < deadline) {
      await sleep(700);
      await this.restore();
      const device = this.byId(id);
      if (!device?.port || !device.live) continue;
      this.images.delete(id);
      const running = device.last?.firmware_version;
      if (running === target) {
        this.setUpdate(id, { step: "done", target });
        this.options.notify("success", `${device.name} now runs firmware ${target}.`, id + ":update");
      } else {
        this.setUpdate(id, { step: "error", target, message: `The motor restarted but still reports ${running ?? "an unknown version"}.` });
      }
      return;
    }
    this.setUpdate(id, { step: "error", target, message: "The motor didn't come back. Unplug DATA, plug it back in, then press Auto Detect." });
  }

  dismissUpdate(device: MotorDevice): void {
    device.update = null;
    this.changed();
  }
}
