export const defaultCurrent = 30;
export const maxPeakMa = 1320;
export const peakMa = (percent: number) => maxPeakMa * percent / 100;
export interface CurrentLevels { run: number; hold: number }

export function validCurrent(levels: CurrentLevels): boolean {
  const valid = (value: number) => Number.isInteger(value) && value >= 10 && value <= 100 && value % 5 === 0;
  return valid(levels.run) && valid(levels.hold) && levels.hold <= levels.run;
}
