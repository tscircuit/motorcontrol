import type { Telemetry } from "./protocol";

export interface FirmwareImage {
  file: string;
  version: string;
  build?: string;
  sha256: string;
}
/** dist/firmware/manifest.json: board_id → the image this site ships. */
export type Manifest = Record<string, FirmwareImage>;

// This board uses the image bundled with Desktop, never an RP2040 UF2.
export const ss8812tBoard = "ch32x035_ss8812t_nema17";
export const ss8812tVersion = "0.5.0";

/** Minimum version for boards the site ships no image for. */
export const requiredVersion = "1.0.17";

function parse(version: string | undefined): number[] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? "");
  return match ? match.slice(1).map(Number) : null;
}

export function compareVersions(a: string, b: string): number {
  const left = parse(a), right = parse(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return Math.sign(left[i]! - right[i]!);
  return 0;
}

export interface FirmwareState {
  /** What the board reports, or "Unknown". */
  current: string;
  /** The version to move to, when an update is advised. */
  target: string;
  outdated: boolean;
  versionKnown: boolean;
  /** An image for this exact board ships with the site. */
  image: FirmwareImage | null;
  /** The board accepts the `bootloader` command, so no button press is needed. */
  selfReboot: boolean;
  reason: string;
}

export function firmwareState(telemetry: Telemetry | null, manifest: Manifest | null): FirmwareState {
  const ss8812t = telemetry?.board_id === ss8812tBoard;
  const image = (!ss8812t && telemetry?.board_id && manifest?.[telemetry.board_id]) || null;
  // The SS8812T firmware has a separate version series from the RP2040 releases.
  const target = ss8812t ? ss8812tVersion : image?.version ?? requiredVersion;
  const native = telemetry?.firmware === "native-c-pio" || telemetry?.firmware === "native-c-ch32";
  const version = telemetry?.firmware_version;
  if (!native || !parse(version)) {
    return {
      current: version || "Unknown", target, outdated: true, versionKnown: false, image, selfReboot: false,
      reason: "This firmware version can't be verified. Install the current firmware.",
    };
  }
  const outdated = compareVersions(version!, target) < 0;
  return {
    current: version!, target, outdated, versionKnown: true, image, selfReboot: true,
    reason: outdated ? `Firmware ${target} is available.` : "Firmware is up to date.",
  };
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
