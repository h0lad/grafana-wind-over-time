import type { Options, Range } from '../types';
import { DEFAULT_OPTIONS } from '../types';

const HOUR = 3600000;

export function forecastRange(range: Range, options: Partial<Options>): { range: Range; boundary?: number } {
  if (!options.forecastWindow) {
    return { range };
  }
  const future = options.futureHours ?? DEFAULT_OPTIONS.futureHours;
  if (!Number.isFinite(future) || future <= 0 || future > 720) {
    throw new Error('Forecast hours must be greater than zero and at most 720.');
  }
  if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || range.to <= range.from) {
    throw new Error('Select a finite, non-empty time range.');
  }
  return { range: { from: range.from, to: range.to + future * HOUR }, boundary: range.to };
}
