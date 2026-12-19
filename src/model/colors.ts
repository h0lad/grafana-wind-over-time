export const LIGHT_STOPS = [
  '#84b9f3',
  '#6aabf1',
  '#519ced',
  '#338ced',
  '#257de0',
  '#2370cd',
  '#1b64be',
  '#1757ac',
  '#0f4a96',
  '#0e3d7e',
];

export const DARK_STOPS = [
  '#1757ac',
  '#1b64be',
  '#2370cd',
  '#257de0',
  '#338ced',
  '#519ced',
  '#6aabf1',
  '#84b9f3',
  '#9dc8f7',
  '#b6d5f8',
  '#cce3fd',
];

export const CLASS_COLOR_COUNT = 7;

type Lab = [number, number, number];

export function hexToRgb(hex: string): [number, number, number] {
  const digits = hex.replace('#', '');

  return [parseInt(digits.slice(0, 2), 16), parseInt(digits.slice(2, 4), 16), parseInt(digits.slice(4, 6), 16)];
}

function toLinear(channel: number): number {
  const normalized = channel / 255;

  return normalized <= 0.04045 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

function fromLinear(value: number): number {
  const channel = value <= 0.0031308 ? value * 12.92 : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;

  return Math.max(0, Math.min(255, Math.round(channel * 255)));
}

export function rgbToOklab([red, green, blue]: [number, number, number]): Lab {
  const linearRed = toLinear(red);
  const linearGreen = toLinear(green);
  const linearBlue = toLinear(blue);
  const coneL = Math.cbrt(0.4122214708 * linearRed + 0.5363325363 * linearGreen + 0.0514459929 * linearBlue);
  const coneM = Math.cbrt(0.2119034982 * linearRed + 0.6806995451 * linearGreen + 0.1073969566 * linearBlue);
  const coneS = Math.cbrt(0.0883024619 * linearRed + 0.2817188376 * linearGreen + 0.6299787005 * linearBlue);

  return [
    0.2104542553 * coneL + 0.793617785 * coneM - 0.0040720468 * coneS,
    1.9779984951 * coneL - 2.428592205 * coneM + 0.4505937099 * coneS,
    0.0259040371 * coneL + 0.7827717662 * coneM - 0.808675766 * coneS,
  ];
}

export function oklabToHex([lightness, axisA, axisB]: Lab): string {
  const coneL = Math.pow(lightness + 0.3963377774 * axisA + 0.2158037573 * axisB, 3);
  const coneM = Math.pow(lightness - 0.1055613458 * axisA - 0.0638541728 * axisB, 3);
  const coneS = Math.pow(lightness - 0.0894841775 * axisA - 1.291485548 * axisB, 3);
  const red = fromLinear(4.0767416621 * coneL - 3.3077115913 * coneM + 0.2309699292 * coneS);
  const green = fromLinear(-1.2684380046 * coneL + 2.6097574011 * coneM - 0.3413193965 * coneS);
  const blue = fromLinear(-0.0041960863 * coneL - 0.7034186147 * coneM + 1.707614701 * coneS);

  return '#' + [red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('');
}

function isWithinSegment(labs: Lab[], index: number, target: number): boolean {
  return (target - labs[index][0]) * (target - labs[index + 1][0]) <= 0;
}

function lightnessSegment(labs: Lab[], target: number): number {
  let index = 0;

  while (index < labs.length - 2 && !isWithinSegment(labs, index, target)) {
    index += 1;
  }

  return index;
}

export function equalLightnessRamp(stops: string[], count: number): string[] {
  const colorCount = Math.max(0, Math.floor(count));

  if (colorCount === 0) {
    return [];
  }

  if (colorCount === 1) {
    return [stops[0]];
  }

  const labs = stops.map((stop) => rgbToOklab(hexToRgb(stop)));
  const first = labs[0][0];
  const last = labs[labs.length - 1][0];

  return Array.from({ length: colorCount }, (_, index) => {
    const target = index === colorCount - 1 ? last : first + ((last - first) * index) / (colorCount - 1);
    const segment = lightnessSegment(labs, target);
    const start = labs[segment];
    const end = labs[segment + 1];
    const span = end[0] - start[0];
    const fraction = span === 0 ? 0 : (target - start[0]) / span;

    return oklabToHex([target, start[1] + (end[1] - start[1]) * fraction, start[2] + (end[2] - start[2]) * fraction]);
  });
}

export function blueRamp(count: number, isDark: boolean): string[] {
  return equalLightnessRamp(isDark ? DARK_STOPS : LIGHT_STOPS, count);
}

export function customRamp(lowHex: string, highHex: string, count: number): string[] {
  const colorCount = Math.max(0, Math.floor(count));

  if (colorCount === 0) {
    return [];
  }

  if (colorCount === 1) {
    return [lowHex];
  }

  const low = rgbToOklab(hexToRgb(lowHex));
  const high = rgbToOklab(hexToRgb(highHex));

  return Array.from({ length: colorCount }, (_, index) => {
    if (index === 0) {
      return lowHex;
    }

    if (index === colorCount - 1) {
      return highHex;
    }

    const fraction = index / (colorCount - 1);

    return oklabToHex([
      low[0] + (high[0] - low[0]) * fraction,
      low[1] + (high[1] - low[1]) * fraction,
      low[2] + (high[2] - low[2]) * fraction,
    ]);
  });
}
