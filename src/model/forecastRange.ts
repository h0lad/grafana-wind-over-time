import type { Options, Range } from '../types';

const HOUR = 3600000;

export function forecastRange(range: Range, options: Partial<Options>): { range: Range; boundary?: number } {
  if (!options.forecastWindow) {
    return { range };
  }
  const past = options.pastHours ?? 24;
  const future = options.futureHours ?? 56;
  if (![past, future].every((n) => Number.isFinite(n) && n > 0 && n <= 720) || !Number.isFinite(range.to)) {
    throw new Error('Forecast view requires finite past/future horizons between 0 and 720 hours.');
  }
  const boundary = Math.floor(range.to / HOUR) * HOUR;
  return { range: { from: boundary - past * HOUR, to: boundary + future * HOUR }, boundary };
}
