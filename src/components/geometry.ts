import type { Window } from '../types';
import { fromWallTime, toWallTime } from '../model/timezone';

const TIME_STEPS_MS = [
  1000, 5000, 15000, 30000, 60000, 300000, 900000, 1800000, 3600000, 10800000, 21600000, 43200000, 86400000, 172800000,
  604800000, 2592000000,
];
const MAX_TICKS = 50;
const LAST_STEP_MS = 2592000000;

export function niceMaximum(value: number): number {
  const maximum = Math.max(1, value);
  const power = 10 ** Math.floor(Math.log10(maximum));
  const fraction = maximum / power;
  let roundedFraction = 10;

  if (fraction <= 1) {
    roundedFraction = 1;
  } else if (fraction <= 2) {
    roundedFraction = 2;
  } else if (fraction <= 5) {
    roundedFraction = 5;
  }

  return Math.min(Number.MAX_VALUE, roundedFraction * power);
}

export function timeTicks(from: number, to: number, count: number, timeZone = 'UTC'): number[] {
  const target = (to - from) / Math.max(1, count);
  const step =
    TIME_STEPS_MS.find((candidate) => candidate >= target) ?? LAST_STEP_MS * Math.ceil(target / LAST_STEP_MS);
  const ticks: number[] = [];

  let wall = Math.ceil(toWallTime(from, timeZone) / step) * step;

  for (let guard = 0; ticks.length < MAX_TICKS && guard < MAX_TICKS * 4; guard += 1, wall += step) {
    const tick = fromWallTime(wall, timeZone);

    if (tick > to) {
      break;
    }

    if (tick >= from && (!ticks.length || tick > ticks.at(-1)!)) {
      ticks.push(tick);
    }
  }

  return ticks.length ? ticks : [from, to];
}

export function directionSegments(rows: Window[], gap: number): Array<readonly [Window, Window]> {
  const segments: Array<readonly [Window, Window]> = [];

  for (let index = 1; index < rows.length; index += 1) {
    const previous = rows[index - 1];
    const row = rows[index];

    if (
      previous.direction === null ||
      row.direction === null ||
      Math.abs(previous.direction - row.direction) > 180 ||
      row.time - previous.time > gap
    ) {
      continue;
    }

    segments.push([previous, row]);
  }

  return segments;
}

export interface BarbParts {
  knots: number;
  flags: number;
  full: number;
  half: boolean;
  numeric: boolean;
}

export function barbParts(speed: number): BarbParts {
  const knots = speed / (1852 / 3600);
  const rounded = Math.round(knots / 5) * 5;
  const flags = Math.floor(rounded / 50);
  const full = Math.floor((rounded % 50) / 10);

  return { knots, flags, full, half: rounded % 10 >= 5, numeric: flags > 4 };
}

export function sampleBarbs(
  rows: Window[],
  limit: number,
  spacing = rows.length > 1 ? (rows.at(-1)!.time - rows[0].time) / Math.max(1, limit - 1) : 0
): Window[] {
  const selected: Window[] = [];

  for (let index = rows.length - 1; index >= 0 && selected.length < limit; index -= 1) {
    if (!selected.length || selected.at(-1)!.time - rows[index].time >= spacing) {
      selected.push(rows[index]);
    }
  }

  return selected.reverse();
}
