import { blueRamp, hexToRgb, oklabToHex, rgbToOklab } from './colors';

export interface SpeedColor {
  from: number;
  color: string;
}

export type ColorInterpolation = 'steps' | 'gradient';
export type ColorUnit = 'm/s' | 'km/h' | 'kn' | 'mph' | 'bft';

type Lab = [number, number, number];

export const COLOR_UNIT_SCALE = { 'm/s': 1, 'km/h': 1 / 3.6, kn: 1852 / 3600, mph: 0.44704 };
export const BEAUFORT_LIMITS = [0, 0.3, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
export const MAX_COLOR_STOPS = 16;

const STRENGTH_COLORS = [
  '#b5d9f4',
  '#91c5df',
  '#70bcaa',
  '#4eb381',
  '#72bd57',
  '#b3cd45',
  '#f4df47',
  '#ffc247',
  '#f89838',
  '#ed6933',
  '#d83c40',
  '#b62958',
  '#8e2679',
];
const GALE_LIMITS = [0, 10.8, 17.2, 24.5, 32.7];
const GALE_COLORS = ['#70bcaa', '#f4df47', '#f89838', '#d83c40', '#8e2679'];
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function gradientPreset(): SpeedColor[] {
  return [
    { from: 0, color: '#84b9f3' },
    { from: 32.7, color: '#8e2679' },
  ];
}

function galePreset(): SpeedColor[] {
  return GALE_LIMITS.map((from, index) => ({ from, color: GALE_COLORS[index] }));
}

function limitPreset(colors: string[]): SpeedColor[] {
  return BEAUFORT_LIMITS.map((from, index) => ({ from, color: colors[index] }));
}

export function colorPreset(preset: string): SpeedColor[] {
  if (preset === 'gradient') {
    return gradientPreset();
  }

  if (preset === 'gale') {
    return galePreset();
  }

  if (preset === 'blue') {
    return limitPreset(blueRamp(13, true));
  }

  return limitPreset(STRENGTH_COLORS);
}

export const DEFAULT_SPEED_COLORS = colorPreset('strength');

export function validSpeedColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value);
}

function validStop(stop: unknown, previousLimit: number, index: number): stop is SpeedColor {
  if (stop === null || typeof stop !== 'object') {
    return false;
  }

  const candidate = stop as { from?: unknown; color?: unknown };

  if (typeof candidate.from !== 'number' || !Number.isFinite(candidate.from) || candidate.from < 0) {
    return false;
  }

  if (index === 0 ? candidate.from !== 0 : !(candidate.from > previousLimit)) {
    return false;
  }

  return validSpeedColor(candidate.color);
}

export function validSpeedColors(value: unknown): value is SpeedColor[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_COLOR_STOPS) {
    return false;
  }

  let previousLimit = 0;

  for (let index = 0; index < value.length; index += 1) {
    const stop: unknown = value[index];

    if (!validStop(stop, previousLimit, index)) {
      return false;
    }

    previousLimit = stop.from;
  }

  return true;
}

function interpolateColor(startColor: string, endColor: string, fraction: number): string {
  const low = rgbToOklab(hexToRgb(startColor));
  const high = rgbToOklab(hexToRgb(endColor));
  const mixed = low.map((component, axis) => component + fraction * (high[axis] - component)) as Lab;

  return oklabToHex(mixed);
}

export function configuredSpeedColor(value: number, stops: SpeedColor[], interpolation: ColorInterpolation): string {
  if (!Number.isFinite(value)) {
    return value === Infinity ? stops[stops.length - 1].color : stops[0].color;
  }

  let stopIndex = 0;

  while (stopIndex + 1 < stops.length && value >= stops[stopIndex + 1].from) {
    stopIndex += 1;
  }

  const lowerStop = stops[stopIndex];
  const upperStop = stops[stopIndex + 1];

  if (interpolation === 'steps' || !upperStop || value <= lowerStop.from) {
    return lowerStop.color;
  }

  const fraction = Math.min(1, (value - lowerStop.from) / (upperStop.from - lowerStop.from));
  return interpolateColor(lowerStop.color, upperStop.color, fraction);
}

export function speedColorGradient(
  stops: SpeedColor[],
  interpolation: ColorInterpolation,
  maximum: number
): Array<{ offset: number; color: string }> {
  const points = [{ offset: 0, color: configuredSpeedColor(0, stops, interpolation) }];

  if (interpolation === 'gradient') {
    return Array.from({ length: 256 }, (_, index) => ({
      offset: index / 255,
      color: configuredSpeedColor(maximum * (index / 255), stops, interpolation),
    }));
  }

  for (let index = 1; index < stops.length && stops[index].from <= maximum; index += 1) {
    const offset = stops[index].from / maximum;
    const previousColor = stops[index - 1].color;
    const currentColor = stops[index].color;
    points.push({ offset, color: previousColor }, { offset, color: currentColor });
  }

  points.push({ offset: 1, color: configuredSpeedColor(maximum, stops, interpolation) });
  return points;
}

export function speedInColorUnit(speed: number, unit: ColorUnit): number {
  if (unit === 'bft') {
    return BEAUFORT_LIMITS.reduce((force, limit, index) => (speed >= limit ? index : force), 0);
  }

  return speed / COLOR_UNIT_SCALE[unit];
}

export function speedFromColorUnit(value: number, unit: ColorUnit): number {
  return unit === 'bft' ? BEAUFORT_LIMITS[value] : value * COLOR_UNIT_SCALE[unit];
}
