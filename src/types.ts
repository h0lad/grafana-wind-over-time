import type { ColorInterpolation, SpeedColor } from './model/speedColors';
import { DEFAULT_SPEED_COLORS } from './model/speedColors';

export type View = 'colour' | 'aligned' | 'sectors' | 'barbs' | 'gusts';
export type ColourScale = 'cividis' | 'viridis' | 'magma' | 'inferno' | 'speedStops';
export type SpeedUnit = 'm/s' | 'km/h' | 'kn' | 'mph';
export type State = 'wind' | 'calm' | 'missing' | 'direction-missing' | 'undefined';

export interface Options {
  view: View;
  dataKind: 'instantaneous' | 'reported';
  frameRefId: string;
  timeField: string;
  speedField: string;
  gustField: string;
  gustDirectionField: string;
  showGustPeaks: boolean;
  directionField: string;

  inputUnit: SpeedUnit;
  displayUnit: SpeedUnit;
  colourScale: ColourScale;
  speedColors: SpeedColor[];
  speedColorInterpolation: ColorInterpolation;
  directionUnit: 'degrees' | 'radians';
  directionConvention: 'from' | 'to';

  windowSeconds: number;
  maxGapSeconds: number;
  minCoverage: number;
  calmThreshold: number;

  sectorWidth: number;
  adaptiveAxis: boolean;
  durationEncoding: 'width' | 'opacity';
  sectorMean: boolean;
  sectorSpread: boolean;
  showConcentration: boolean;
  speedMaximum: number;
  showSpread: boolean;
  forecastWindow: boolean;
  futureHours: number;
}

export interface Observation {
  gust?: number;
  time: number;
  speed: number | null;
  direction: number | null;
}

export interface Range {
  from: number;
  to: number;
}

export interface Sector {
  lower: number;
  upper: number;
  speed: number;
  duration: number;
}

export interface Window {
  gust?: { time: number; speed: number };
  start: number;
  end: number;
  time: number;
  state: State;

  speed: number | null;
  direction: number | null;
  sd: number | null;
  resultant: number | null;

  speedCoverage: number | null;
  directionCoverage: number | null;
  calmFraction: number | null;

  sectors: Sector[];
}

export interface Analysis {
  rows: Window[];
  options: Options;

  range: Range;
  gap: number;
  rejected: number;
  partial: boolean;

  windowSeconds: number;
  timeZone: string;
}

export const DEFAULT_OPTIONS: Options = {
  view: 'aligned',
  dataKind: 'instantaneous',
  frameRefId: '',
  timeField: '',
  speedField: '',
  gustField: '',
  gustDirectionField: '',
  showGustPeaks: false,
  directionField: '',

  inputUnit: 'm/s',
  displayUnit: 'm/s',
  colourScale: 'cividis',
  speedColors: DEFAULT_SPEED_COLORS,
  speedColorInterpolation: 'steps',
  directionUnit: 'degrees',
  directionConvention: 'from',

  windowSeconds: 600,
  maxGapSeconds: 0,
  minCoverage: 0.8,
  calmThreshold: 0.5,

  sectorWidth: 10,
  adaptiveAxis: true,
  durationEncoding: 'width',
  sectorMean: false,
  sectorSpread: false,
  showConcentration: false,
  speedMaximum: 0,
  showSpread: true,
  forecastWindow: false,
  futureHours: 56,
};

export const VIEWS: Array<{ value: View; label: string }> = [
  { value: 'colour', label: 'Direction colored by speed' },
  { value: 'aligned', label: 'Direction and aligned speed' },
  { value: 'sectors', label: 'Sector–time speed map' },
  { value: 'barbs', label: 'Wind barbs' },
  { value: 'gusts', label: 'Gust reports' },
];

export const COLOUR_SCALES: Array<{ value: ColourScale; label: string }> = [
  { value: 'cividis', label: 'Cividis' },
  { value: 'viridis', label: 'Viridis' },
  { value: 'magma', label: 'Magma' },
  { value: 'inferno', label: 'Inferno' },
  { value: 'speedStops', label: 'Speed colors' },
];

export const SPEED_UNITS: SpeedUnit[] = ['m/s', 'km/h', 'kn', 'mph'];
