export interface CircularResult {
  direction: number | null;
  sd: number | null;
  resultant: number | null;
}

export function radians(degreesValue: number): number {
  return (degreesValue * Math.PI) / 180;
}

export function degrees(angle: number): number {
  return (angle * 180) / Math.PI;
}

export function wrap(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

export function circular(sine: number, cosine: number, weight: number): CircularResult {
  if (!(weight > 0)) {
    return { direction: null, sd: null, resultant: null };
  }

  const resultant = Math.min(1, Math.hypot(sine / weight, cosine / weight));

  if (resultant <= 1e-12) {
    return { direction: null, sd: null, resultant };
  }

  return {
    direction: wrap(degrees(Math.atan2(sine, cosine))),
    sd: degrees(Math.sqrt(Math.max(0, -2 * Math.log(resultant)))),
    resultant,
  };
}

export function spreadIntervals(mean: number, sd: number): Array<[number, number]> {
  if (sd >= 180) {
    return [[0, 360]];
  }

  const lower = mean - sd;
  const upper = mean + sd;
  const intervals: Array<[number, number]> = [[Math.max(0, lower), Math.min(360, upper)]];

  if (lower < 0) {
    intervals.push([360 + lower, 360]);
  }
  if (upper > 360) {
    intervals.push([0, upper - 360]);
  }

  return intervals;
}
