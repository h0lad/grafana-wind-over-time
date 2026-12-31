import type { DataFrame } from '@grafana/data';
import type { Analysis, Observation, Options, Range, Window } from '../types';
import { validate } from './options';
import { circular, radians } from './circular';
import { displaySpeed, extract, isCalm, MAX_TIMESTAMP_MS } from './observations';
import { fromWallTime, resolveTimeZone, toWallTime, zoneOffset } from './timezone';

const MAX_REPORTED_OBSERVATIONS = 5000;
const MAX_WINDOWS = 2000;
const COVERAGE_TOLERANCE = 1e-12;
const MEDIAN_GAP_MULTIPLIER = 3;
const HOUR_MS = 3600000;
const WEEK_SECONDS = 604800;
const AUTO_WINDOW_SECONDS = [
  1,
  2,
  5,
  10,
  15,
  20,
  30,
  60,
  120,
  300,
  600,
  900,
  1200,
  1800,
  3600,
  7200,
  10800,
  21600,
  43200,
  86400,
  172800,
  WEEK_SECONDS,
];

export interface WindowPlan {
  windowSeconds: number;
  boundaries: number[];
}

export interface AnalysisContext {
  timeZone?: string;
  now?: number;
  fitToData?: boolean;
  forecastBoundary?: number;
}

interface Accumulator {
  row: Window;

  speedTime: number;
  speedSum: number;
  windTime: number;
  calmTime: number;

  directionTime: number;
  sin: number;
  cos: number;
  samples: number;

  sectorTime: number[];
  sectorSum: number[];
}

export function inferGap(observations: Observation[], specified: number, range: Range): number {
  if (specified > 0) {
    return specified * 1000;
  }

  return medianCadence(observations, range) * MEDIAN_GAP_MULTIPLIER;
}

function medianCadence(observations: Observation[], range: Range) {
  const local = observations.filter((row) => row.time >= range.from && row.time <= range.to);
  const differences = local
    .slice(1)
    .map((row, index) => row.time - local[index].time)
    .filter((difference) => difference > 0);
  differences.sort((left, right) => left - right);

  if (!differences.length) {
    return 0;
  }

  const middle = Math.floor(differences.length / 2);
  return differences.length % 2 ? differences[middle] : (differences[middle - 1] + differences[middle]) / 2;
}

function reportedState(row: Observation, calmThreshold: number): Window['state'] {
  if (row.speed === null) {
    return 'missing';
  }

  if (isCalm(row.speed, calmThreshold)) {
    return 'calm';
  }

  if (row.direction === null) {
    return 'direction-missing';
  }

  return 'wind';
}

function reported(rows: Observation[], options: Options, range: Range): Window[] {
  return rows
    .filter((row) => row.time >= range.from && row.time <= range.to)
    .map((row) => {
      const state = reportedState(row, options.calmThreshold);

      return {
        start: row.time,
        end: row.time,
        time: row.time,
        state,
        speed: row.speed,
        direction: state === 'wind' ? row.direction : null,
        sd: null,
        resultant: null,
        speedCoverage: null,
        directionCoverage: null,
        calmFraction: null,
        sectors: [],
      };
    });
}

function emptyWindow(start: number, end: number): Window {
  return {
    start,
    end,
    time: (start + end) / 2,
    state: 'missing',
    speed: null,
    direction: null,
    sd: null,
    resultant: null,
    speedCoverage: 0,
    directionCoverage: 0,
    calmFraction: null,
    sectors: [],
  };
}

function emptyAccumulator(start: number, end: number, sectorCount: number): Accumulator {
  return {
    row: emptyWindow(start, end),
    speedTime: 0,
    speedSum: 0,
    windTime: 0,
    calmTime: 0,
    directionTime: 0,
    sin: 0,
    cos: 0,
    samples: 0,
    sectorTime: Array(sectorCount).fill(0),
    sectorSum: Array(sectorCount).fill(0),
  };
}

function observationEnd(observations: Observation[], index: number, range: Range, gap: number): number {
  const row = observations[index];

  return Math.min(range.to, observations[index + 1]?.time ?? row.time + gap, row.time + gap);
}

function accumulateBlock(
  accumulator: Accumulator,
  speed: number,
  direction: number | null,
  duration: number,
  options: Options,
  sectorCount: number
): void {
  accumulator.speedTime += duration;
  accumulator.speedSum += speed * duration;

  if (isCalm(speed, options.calmThreshold)) {
    accumulator.calmTime += duration;
    return;
  }

  accumulator.windTime += duration;

  if (direction === null) {
    return;
  }

  accumulator.directionTime += duration;
  accumulator.sin += Math.sin(radians(direction)) * duration;
  accumulator.cos += Math.cos(radians(direction)) * duration;
  accumulator.samples += 1;

  const sector = Math.min(sectorCount - 1, Math.floor(direction / options.sectorWidth));
  accumulator.sectorTime[sector] += duration;
  accumulator.sectorSum[sector] += speed * duration;
}

function boundaryIndex(boundaries: number[], time: number, inclusive: boolean): number {
  let low = 0;
  let high = boundaries.length - 1;
  let found = -1;

  while (low <= high) {
    const middle = (low + high) >> 1;

    if (boundaries[middle] < time || (inclusive && boundaries[middle] === time)) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return found;
}

function supportStart(observations: Observation[], index: number, range: Range, gap: number): number {
  const time = observations[index].time;

  if (index === 0 && time > range.from && time - range.from <= gap) {
    return range.from;
  }

  return Math.max(range.from, time);
}

function accumulate(
  observations: Observation[],
  options: Options,
  range: Range,
  gap: number,
  accumulators: Accumulator[],
  boundaries: number[],
  sectorCount: number
): void {
  for (let index = 0; index < observations.length; index += 1) {
    const observation = observations[index];
    const speed = observation.speed;

    if (speed === null || observation.time >= range.to) {
      continue;
    }

    const start = supportStart(observations, index, range, gap);
    const end = observationEnd(observations, index, range, gap);

    if (!(end > start)) {
      continue;
    }

    const firstBlock = Math.max(0, boundaryIndex(boundaries, start, true));
    const lastBlock = Math.min(accumulators.length - 1, boundaryIndex(boundaries, end, false));

    for (let block = firstBlock; block <= lastBlock; block += 1) {
      const accumulator = accumulators[block];
      const duration = Math.min(end, accumulator.row.end) - Math.max(start, accumulator.row.start);

      if (!(duration > 0)) {
        continue;
      }

      accumulateBlock(accumulator, speed, observation.direction, duration, options, sectorCount);
    }
  }
}

function finalizeSectors(accumulator: Accumulator, sectorWidth: number): Window['sectors'] {
  const sectors: Window['sectors'] = [];

  for (let index = 0; index < accumulator.sectorTime.length; index += 1) {
    const duration = accumulator.sectorTime[index];

    if (duration > 0) {
      sectors.push({
        lower: index * sectorWidth,
        upper: (index + 1) * sectorWidth,
        speed: accumulator.sectorSum[index] / duration,
        duration,
      });
    }
  }

  return sectors;
}

function finalizeAccumulator(accumulator: Accumulator, options: Options): Window {
  const row = accumulator.row;

  row.speedCoverage = Math.min(1, accumulator.speedTime / (row.end - row.start));
  row.directionCoverage =
    accumulator.windTime > 0 ? Math.min(1, accumulator.directionTime / accumulator.windTime) : null;
  row.calmFraction = accumulator.speedTime > 0 ? accumulator.calmTime / accumulator.speedTime : null;

  if (row.speedCoverage + COVERAGE_TOLERANCE < options.minCoverage || accumulator.speedTime === 0) {
    return row;
  }

  row.speed = accumulator.speedSum / accumulator.speedTime;

  if (!Number.isFinite(row.speed) || accumulator.sectorSum.some((sum) => !Number.isFinite(sum))) {
    throw new Error(
      'A speed value is outside the numeric range that duration-weighted averaging supports. Check the input unit and values.'
    );
  }

  if (accumulator.windTime === 0) {
    row.state = 'calm';
    return row;
  }

  if (row.directionCoverage === null || row.directionCoverage + COVERAGE_TOLERANCE < options.minCoverage) {
    row.state = 'direction-missing';
    return row;
  }

  const stats = circular(accumulator.sin, accumulator.cos, accumulator.directionTime);
  row.direction = stats.direction;
  row.resultant = stats.resultant;
  row.sd = accumulator.samples >= 2 ? stats.sd : null;
  row.state = stats.direction === null ? 'undefined' : 'wind';
  row.sectors = finalizeSectors(accumulator, options.sectorWidth);
  return row;
}

export function effectiveWindowSeconds(configured: number, range: Range): number {
  const needed = (range.to - range.from) / 1000 / (MAX_WINDOWS - 2);

  if (configured >= needed) {
    return configured;
  }

  return AUTO_WINDOW_SECONDS.find((seconds) => seconds >= needed) ?? Math.ceil(needed / WEEK_SECONDS) * WEEK_SECONDS;
}

function fixedBoundaries(range: Range, step: number, zone: string): number[] {
  const offset = zoneOffset(range.from, zone);
  const origin = Math.floor((range.from + offset) / step) * step - offset;
  const count = Math.ceil((range.to - origin) / step);

  if (count > MAX_WINDOWS) {
    throw new Error(
      'This range needs more than 2,000 time windows. Increase the window duration or reduce the selected range.'
    );
  }

  return Array.from({ length: count + 1 }, (_, index) => origin + index * step);
}

function wallClockBoundaries(range: Range, step: number, zone: string): number[] {
  const boundaries: number[] = [];
  let wall = Math.floor(toWallTime(range.from, zone) / step) * step - step;

  while (boundaries.length === 0 || boundaries.at(-1)! < range.to) {
    const boundary = fromWallTime(wall, zone);

    if (!boundaries.length || boundary > boundaries.at(-1)!) {
      boundaries.push(boundary);
    }

    if (boundaries.length > MAX_WINDOWS + 3) {
      throw new Error(
        'This range needs more than 2,000 time windows. Increase the window duration or reduce the selected range.'
      );
    }

    wall += step;
  }

  while (boundaries.length > 2 && boundaries[1] <= range.from) {
    boundaries.shift();
  }

  if (boundaries[0] > range.from) {
    boundaries.unshift(range.from);
  }

  return boundaries;
}

export function planWindows(range: Range, configuredSeconds: number, timeZone = 'UTC'): WindowPlan {
  const zone = resolveTimeZone(timeZone);
  const windowSeconds = effectiveWindowSeconds(configuredSeconds, range);
  const step = windowSeconds * 1000;
  const boundaries =
    step > HOUR_MS && zone !== 'UTC' ? wallClockBoundaries(range, step, zone) : fixedBoundaries(range, step, zone);

  return { windowSeconds, boundaries };
}

function aggregateWindows(
  observations: Observation[],
  options: Options,
  range: Range,
  gap: number,
  plan: WindowPlan,
  until: number
): Window[] {
  if (!(gap > 0)) {
    throw new Error(
      'Cannot infer the sample cadence from a single timestamp. Set a maximum hold explicitly, or select a range with more than one timestamp.'
    );
  }

  const sectorCount = 360 / options.sectorWidth;
  const accumulators: Accumulator[] = [];
  const { boundaries } = plan;

  for (let index = 0; index + 1 < boundaries.length && boundaries[index] < until; index += 1) {
    const start = Math.max(range.from, boundaries[index]);
    const end = Math.min(until, boundaries[index + 1]);

    if (end > start) {
      accumulators.push(emptyAccumulator(start, end, sectorCount));
    }
  }

  const supported = accumulators.map((accumulator) => accumulator.row.start);
  supported.push(accumulators.at(-1)?.row.end ?? range.from);

  accumulate(observations, options, { from: range.from, to: until }, gap, accumulators, supported, sectorCount);
  return accumulators.map((accumulator) => finalizeAccumulator(accumulator, options));
}

export function aggregate(
  observations: Observation[],
  options: Options,
  range: Range,
  gap: number,
  timeZone = 'UTC',
  until = range.to
): Window[] {
  if (options.dataKind === 'reported') {
    const rows = reported(observations, options, range);

    if (rows.length > MAX_REPORTED_OBSERVATIONS) {
      throw new Error('This range has more than 5,000 reported values. Select a shorter time range.');
    }

    return rows;
  }

  return aggregateWindows(
    observations,
    options,
    range,
    gap,
    planWindows(range, options.windowSeconds, timeZone),
    until
  );
}

function dataEnd(observations: Observation[], range: Range, now: number): number {
  const horizon = Math.max(now, observations.at(-1)?.time ?? -Infinity);

  return Math.min(range.to, Math.max(range.from, horizon));
}

function availableRange(
  observations: Observation[],
  selected: Range,
  options: Options,
  gap: number,
  boundary?: number
): Range | undefined {
  const first = observations.find((row) => row.time >= selected.from && row.time <= selected.to && row.speed !== null);
  if (!first) {
    return undefined;
  }
  let index = observations.length - 1;
  while (observations[index].time > selected.to || observations[index].speed === null) {
    index--;
  }
  const last = observations[index];
  let to = last.time;
  if (options.dataKind === 'instantaneous') {
    const interval = options.maxGapSeconds > 0 ? medianCadence(observations, selected) : gap / MEDIAN_GAP_MULTIPLIER;
    to = observationEnd(observations, index, selected, Math.min(interval || gap, gap));
    if (boundary !== undefined && last.time <= boundary) {
      to = Math.min(to, boundary);
    }
  }
  if (to > first.time) {
    return { from: first.time, to };
  }
  const padding = Math.min(30000, (selected.to - selected.from) / 2);
  return { from: Math.max(selected.from, first.time - padding), to: Math.min(selected.to, first.time + padding) };
}

export function analyze(
  series: DataFrame[],
  input: Partial<Options>,
  selected: Range,
  context: AnalysisContext = {}
): Analysis {
  const original = validate(input);
  const options = { ...original };
  options.showGustPeaks = Boolean(
    options.showGustPeaks && options.gustField && !options.gustDirectionField && options.view !== 'gusts'
  );
  if (options.view === 'gusts') {
    options.dataKind = 'reported';
    options.calmThreshold = 0;
  }
  const timeZone = resolveTimeZone(context.timeZone ?? 'UTC');

  if (
    !Number.isFinite(selected.from) ||
    !Number.isFinite(selected.to) ||
    !(selected.to > selected.from) ||
    Math.abs(selected.from) > MAX_TIMESTAMP_MS ||
    Math.abs(selected.to) > MAX_TIMESTAMP_MS
  ) {
    throw new Error('The selected time range is empty or not valid. Select a finite time range.');
  }

  const { observations, rejected } = extract(series, options);
  const gap = inferGap(observations, options.maxGapSeconds, selected);
  const fitted = context.fitToData
    ? availableRange(observations, selected, options, gap, context.forecastBoundary)
    : selected;
  const range = fitted ?? selected;
  let rows: Window[];
  let windowSeconds = options.windowSeconds;
  let partial = false;

  if (!fitted) {
    rows = [];
  } else if (options.dataKind === 'reported') {
    rows = aggregate(observations, options, range, gap);
  } else {
    const plan = planWindows(range, options.windowSeconds, timeZone);
    const until = dataEnd(observations, range, context.now ?? Date.now());
    windowSeconds = plan.windowSeconds;
    rows = until > range.from ? aggregateWindows(observations, options, range, gap, plan, until) : [];
    partial = rows.length > 0 && (plan.boundaries[0] < range.from || plan.boundaries.at(-1)! > rows.at(-1)!.end);
  }

  if (context.fitToData && rows.length) {
    const first = rows.findIndex((row) => row.speed !== null);
    if (first < 0) {
      rows = [];
    } else {
      let end = rows.length;
      while (rows[end - 1].speed === null) {
        end--;
      }
      rows = rows.slice(first, end);
      if (options.dataKind === 'instantaneous') {
        range.from = rows[0].start;
        range.to = rows[rows.length - 1].end;
      }
    }
  }

  if (options.showGustPeaks && rows.length) {
    let index = 0;
    for (const sample of observations) {
      if (sample.gust === undefined || sample.time < range.from || sample.time > range.to) {
        continue;
      }
      while (index + 1 < rows.length && sample.time >= rows[index + 1].start) {
        index++;
      }
      const row = rows[index];
      if (sample.time >= row.start && sample.time <= row.end && (!row.gust || sample.gust > row.gust.speed)) {
        row.gust = { time: sample.time, speed: sample.gust };
      }
    }
  }

  const invalidDisplay = rows.some(
    (row) =>
      (row.speed !== null && !Number.isFinite(displaySpeed(row.speed, options.displayUnit))) ||
      row.sectors.some((sector) => !Number.isFinite(displaySpeed(sector.speed, options.displayUnit)))
  );

  if (invalidDisplay) {
    throw new Error(
      'Converting speeds to the display unit overflows the numeric range. Choose a different display unit.'
    );
  }

  return {
    rows,
    options: options.view === 'gusts' ? original : options,
    range,
    gap,
    rejected,
    partial,
    windowSeconds,
    timeZone,
  };
}
