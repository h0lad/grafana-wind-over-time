import type { Window } from '../types';
import { wrap } from '../model/circular';

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const fullCircle = { start: 0, span: 360 };
export type Axis = typeof fullCircle;

export function sectorAxis(rows: Window[], width: number, includeMean = false): Axis {
  const occupied = new Set<number>();
  for (const row of rows) {
    for (const sector of row.sectors) {
      occupied.add(sector.lower);
    }
  }
  const angles = [...occupied].sort((a, b) => a - b);
  if (!angles.length) {
    return fullCircle;
  }
  let gap = 0;
  let first = 0;
  for (let i = 0; i < angles.length; i++) {
    const next = angles[i + 1] ?? angles[0] + 360;
    const empty = next - angles[i] - width;
    if (empty > gap) {
      gap = empty;
      first = wrap(next);
    }
  }
  const extent = 360 - gap;
  const padding = Math.max(10, (60 - extent) / 2);
  const start = Math.floor((first - padding) / 22.5) * 22.5;
  const end = Math.ceil((first + extent + padding) / 22.5) * 22.5;
  if (end - start >= 360) {
    return fullCircle;
  }
  const axis = { start, span: end - start };
  if (
    includeMean &&
    rows.some(({ direction }) => {
      if (direction === null) {
        return false;
      }
      const a = project(direction, axis);
      return a < start || a > end;
    })
  ) {
    return fullCircle;
  }
  return axis;
}

export function project(angle: number, axis: Axis) {
  if (axis.span === 360) {
    return angle;
  }
  const center = axis.start + axis.span / 2;
  return angle + 360 * Math.round((center - angle) / 360);
}

export function compassTicks(axis: Axis, pixels: number) {
  const step = [22.5, 45, 90].find((s) => (pixels * s) / axis.span >= 42) ?? 90;
  const ticks = [];
  for (let a = Math.ceil(axis.start / step) * step; a <= axis.start + axis.span; a += step) {
    const degrees = wrap(a);
    ticks.push({ angle: a, label: COMPASS[degrees / 22.5], degrees: a === 360 && axis.span === 360 ? 360 : degrees });
  }
  return ticks;
}

export function speedTicks(maximum: number, height: number) {
  const target = maximum / Math.max(2, Math.min(6, Math.floor(height / 38)));
  const base = 10 ** Math.floor(Math.log10(target));
  const step = ([1, 2, 2.5, 5, 10].find((n) => n * base >= target) ?? 10) * base;
  const values = [0];
  for (let i = 1; i <= 6 && i * step < maximum * (1 - 22 / height); i++) {
    values.push(i * step);
  }
  values.push(maximum);
  return values;
}
