import type { Telemetry } from "./protocol";

export type Family = "nema8" | "nema17" | "nema23" | "nema14" | "stepper";

export interface BoardInfo {
  family: Family;
  /** Short label for the card, e.g. "NEMA17". */
  label: string;
  /** Voltage requested automatically on the first move, when the board has a
   *  software-selectable USB-PD supply. */
  defaultVoltage: number;
  /** Provisional JST profiles must never inherit legacy power settings. */
  fixedVoltage?: number;
}

// 9 V is the voltage the NEMA17 kit was tested and calibrated at; 15 V is the
// bring-up voltage recorded for the NEMA23 boards (firmware-c/NEMA23.md).
const known: Record<string, BoardInfo> = {
  ch32x035_ss8812t_nema17: { family: "nema17", label: "NEMA17", defaultVoltage: 9 },
  ch32x035_tmc2209_nema8: { family: "nema8", label: "NEMA8", defaultVoltage: 9 },
  rp2040_drv8825: { family: "nema17", label: "NEMA17", defaultVoltage: 9 },
  rp2040_drv8825_pd: { family: "nema17", label: "NEMA17", defaultVoltage: 9 },
  rp2040_drv8847: { family: "nema17", label: "NEMA17", defaultVoltage: 9 },
  rp2040_drv8452_nema23: { family: "nema23", label: "NEMA23", defaultVoltage: 15 },
  rp2040_drv8462_nema23: { family: "nema23", label: "NEMA23", defaultVoltage: 15 },
  rp2040_a4988_nema14_jst: { family: "nema14", label: "NEMA14 JST · RP2040", defaultVoltage: 9, fixedVoltage: 9 },
  ch32x035_ss8812t_nema14_jst: { family: "nema14", label: "NEMA14 JST · CH32X035", defaultVoltage: 9, fixedVoltage: 9 },
  rp2040_a4988_nema14: { family: "nema14", label: "NEMA14", defaultVoltage: 15 },
  rp2040_a4988_nema14_v2: { family: "nema14", label: "NEMA14", defaultVoltage: 15 },
};

export function boardInfo(telemetry: Pick<Telemetry, "board_id" | "board"> | null | undefined): BoardInfo {
  const exact = telemetry?.board_id ? known[telemetry.board_id] : undefined;
  if (exact) return exact;
  // Unlisted or older firmware: fall back to the frame size in its name.
  const text = `${telemetry?.board_id ?? ""} ${telemetry?.board ?? ""}`.toLowerCase();
  const match = /nema\s?(14|17|23)/.exec(text);
  if (match?.[1] === "23") return { family: "nema23", label: "NEMA23", defaultVoltage: 15 };
  if (match?.[1] === "17") return { family: "nema17", label: "NEMA17", defaultVoltage: 9 };
  if (match?.[1] === "14") return { family: "nema14", label: "NEMA14", defaultVoltage: 15 };
  return { family: "stepper", label: "Stepper motor", defaultVoltage: 9 };
}

/** The motor voltage to request: the saved choice if the board offers it,
 *  else the board default, else the lowest voltage that powers the motor. */
export function motorVoltage(offered: number[] | undefined, preferred: number | null, fallback: number): number | null {
  const usable = (offered ?? []).filter((v) => v > 5);
  if (!usable.length) return null;
  if (preferred !== null && usable.includes(preferred)) return preferred;
  if (usable.includes(fallback)) return fallback;
  return Math.min(...usable);
}
