export const defaultCurrent = 30;
export const maxPeakMa = 1320;
export const peakMa = (percent: number) => maxPeakMa * percent / 100;
export interface CurrentLevels { run: number; hold: number }

export function validCurrent(levels: CurrentLevels): boolean {
  const valid = (value: number) => Number.isInteger(value) && value >= 10 && value <= 100 && value % 5 === 0;
  return valid(levels.run) && valid(levels.hold) && levels.hold <= levels.run;
}

export const powerStops = [25, 50, 75, 100];

// A native stepped range rounds 30% to 25% and 95% to 100% before handling keys.
// Start from the actual Run setting when it falls between stops.
export function powerStopForKey(run: number, key: string): number | null {
  if (powerStops.includes(run)) return null;
  switch (key) {
    case "Home": return 25;
    case "End": return 100;
    case "ArrowUp": case "ArrowRight": case "PageUp": return Math.ceil(run / 25) * 25;
    case "ArrowDown": case "ArrowLeft": case "PageDown": return Math.max(25, Math.floor(run / 25) * 25);
    default: return null;
  }
}
