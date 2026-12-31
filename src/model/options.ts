import type { Options } from '../types';
import { COLOUR_SCALES, DEFAULT_OPTIONS, VIEWS } from '../types';
import { UNIT_SCALE } from './observations';
import { validSpeedColors } from './speedColors';

const DATA_KINDS = ['instantaneous', 'reported'];
const DIRECTION_UNITS = ['degrees', 'radians'];
const DIRECTION_CONVENTIONS = ['from', 'to'];
const SECTOR_WIDTHS = [5, 10, 15, 20, 30, 45, 90];
const SPEED_COLOR_INTERPOLATIONS = ['steps', 'gradient'];

function isPositive(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function validateSpeedColourScale(options: Options): void {
  const validLimits = validSpeedColors(options.speedColors);
  const validMapping = SPEED_COLOR_INTERPOLATIONS.includes(options.speedColorInterpolation);

  if (options.colourScale === 'speedStops' && (!validLimits || !validMapping)) {
    throw new Error(
      'The speed color limits must start at zero and increase strictly, and the color mapping must be supported.'
    );
  }
}

function validateIdentity(options: Options): void {
  if (!VIEWS.some((view) => view.value === options.view) || !DATA_KINDS.includes(options.dataKind)) {
    throw new Error('The selected view or data interpretation is not supported. Pick one from the panel options.');
  }

  if (!Object.hasOwn(UNIT_SCALE, options.inputUnit) || !Object.hasOwn(UNIT_SCALE, options.displayUnit)) {
    throw new Error('The selected speed unit is not supported. Choose an explicit speed unit.');
  }

  if (!['width', 'opacity'].includes(options.durationEncoding)) {
    throw new Error('Choose width or opacity for sector duration.');
  }
  if (
    !Number.isFinite(options.speedMaximum * 3.6) ||
    !Number.isFinite(options.speedMaximum) ||
    options.speedMaximum < 0 ||
    (options.speedMaximum > 0 && options.speedMaximum < 0.001)
  ) {
    throw new Error('Use zero for automatic colors or a finite speed maximum of at least 0.001 m/s.');
  }

  validateSpeedColourScale(options);

  if (!COLOUR_SCALES.some((scale) => scale.value === options.colourScale)) {
    throw new Error('The selected color scale is not supported. Choose a sequential color scale.');
  }

  if (
    !DIRECTION_UNITS.includes(options.directionUnit) ||
    !DIRECTION_CONVENTIONS.includes(options.directionConvention)
  ) {
    throw new Error(
      'The selected direction unit or convention is not supported. Choose degrees or radians and from or to.'
    );
  }
}

function validateTimeSettings(options: Options): void {
  if (
    !isPositive(options.windowSeconds) ||
    !Number.isFinite(options.windowSeconds * 1000) ||
    options.windowSeconds < 1 ||
    !isPositive(options.minCoverage) ||
    options.minCoverage > 1
  ) {
    throw new Error(
      'Window duration must be at least 1 second, and minimum coverage must be greater than 0 and at most 1.'
    );
  }

  if (
    !Number.isFinite(options.maxGapSeconds) ||
    !Number.isFinite(options.maxGapSeconds * 1000) ||
    options.maxGapSeconds < 0 ||
    !Number.isFinite(options.calmThreshold) ||
    options.calmThreshold < 0
  ) {
    throw new Error('Calm threshold and maximum gap must be finite numbers that are zero or greater.');
  }

  if (!SECTOR_WIDTHS.includes(options.sectorWidth)) {
    throw new Error('Sector width must divide the full circle evenly. Choose one of the widths in the panel options.');
  }
}

export function validate(input: Partial<Options>): Options {
  const options = { ...DEFAULT_OPTIONS, ...input };

  validateIdentity(options);
  validateTimeSettings(options);

  return options;
}
