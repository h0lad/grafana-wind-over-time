import type { DataFrame } from '@grafana/data';
import type { Options } from '../../../src/types';
import { DEFAULT_OPTIONS } from '../../../src/types';
import { analyze, effectiveWindowSeconds, planWindows } from '../../../src/model/pipeline';
import { timeTicks } from '../../../src/components/geometry';
import {
  dateTimeLabel,
  dayIndex,
  fromWallTime,
  resolveTimeZone,
  timeLabel,
  toWallTime,
  yearLabel,
  zoneOffset,
} from '../../../src/model/timezone';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const BERLIN = 'Europe/Berlin';
const KOLKATA = 'Asia/Kolkata';

const frame = (rows: Array<[number, number | null, number | null]>): DataFrame =>
  ({
    refId: 'A',
    length: rows.length,
    fields: [
      { name: 'time', type: 'time', config: {}, values: rows.map((r) => r[0]) },
      { name: 'speed', type: 'number', config: {}, values: rows.map((r) => r[1]) },
      { name: 'direction', type: 'number', config: {}, values: rows.map((r) => r[2]) },
    ],
  }) as DataFrame;

const series = (from: number, to: number, cadence: number, offset = 0) =>
  frame(
    Array.from({ length: Math.floor((to - from - offset) / cadence) + 1 }, (_, i) => [
      from + offset + i * cadence,
      5,
      (i * 7) % 360,
    ])
  );

const options = (patch: Partial<Options> = {}): Options => ({ ...DEFAULT_OPTIONS, ...patch });

describe('time zone resolution and labels', () => {
  it('maps Grafana zone values to IANA zones and falls back to UTC for unknown names', () => {
    expect(resolveTimeZone('utc')).toBe('UTC');
    expect(resolveTimeZone('UTC')).toBe('UTC');
    expect(resolveTimeZone(BERLIN)).toBe(BERLIN);
    expect(resolveTimeZone('Not/AZone')).toBe('UTC');
    expect(resolveTimeZone('browser')).toBe('UTC');
    expect(resolveTimeZone('')).toBe('UTC');
    expect(resolveTimeZone(undefined)).toBe('UTC');
  });

  it('computes offsets across daylight-saving changes and half-hour zones', () => {
    expect(zoneOffset(Date.UTC(2026, 0, 15), BERLIN)).toBe(HOUR);
    expect(zoneOffset(Date.UTC(2026, 6, 15), BERLIN)).toBe(2 * HOUR);
    expect(zoneOffset(Date.UTC(2026, 6, 15), KOLKATA)).toBe(5.5 * HOUR);
    expect(zoneOffset(Date.UTC(2026, 6, 15), 'America/New_York')).toBe(-4 * HOUR);
    expect(zoneOffset(-62198755200000, BERLIN)).toBeGreaterThan(0);
  });

  it('converts wall-clock times back, moving skipped times forward', () => {
    const summer = Date.UTC(2026, 6, 18, 10);
    expect(fromWallTime(toWallTime(summer, BERLIN), BERLIN)).toBe(summer);
    expect(fromWallTime(Date.UTC(2026, 2, 29, 2), BERLIN)).toBe(Date.UTC(2026, 2, 29, 1));
  });

  it('formats labels in the dashboard zone', () => {
    const time = Date.UTC(2026, 6, 17, 22, 30);
    expect(timeLabel(time, 'UTC')).toEqual(['17 Jul', '22:30']);
    expect(timeLabel(time, BERLIN)).toEqual(['18 Jul', '00:30']);
    expect(timeLabel(time, BERLIN, true)).toEqual(['18 Jul', '00:30:00']);
    expect(dateTimeLabel(time, BERLIN)).toBe('18 Jul 2026 00:30:00');
    expect(yearLabel(Date.UTC(2025, 11, 31, 23, 30), Date.UTC(2026, 0, 1), 'UTC')).toBe('2025–2026');
    expect(yearLabel(Date.UTC(2025, 11, 31, 23, 30), Date.UTC(2026, 0, 1), BERLIN)).toBe('2026');
    expect(dayIndex(time, BERLIN)).toBe(dayIndex(time, 'UTC') + 1);
  });
});

describe('time ticks', () => {
  it('places hourly ticks on whole local hours in half-hour zones', () => {
    const from = Date.UTC(2026, 6, 18);
    const ticks = timeTicks(from, from + 6 * HOUR, 6, KOLKATA);
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.every((tick) => timeLabel(tick, KOLKATA)[1].endsWith(':00'))).toBe(true);
    expect(ticks.every((tick) => tick % HOUR === 30 * 60000)).toBe(true);
  });

  it('places daily ticks on local midnight across a daylight-saving change', () => {
    const from = Date.UTC(2026, 9, 20);
    const ticks = timeTicks(from, from + 12 * DAY, 10, BERLIN);
    expect(ticks.length).toBeGreaterThan(5);
    expect(ticks.every((tick) => timeLabel(tick, BERLIN)[1] === '00:00')).toBe(true);
    expect(new Set(ticks.map((tick) => zoneOffset(tick, BERLIN))).size).toBe(2);
  });

  it('keeps sub-hour ticks strictly increasing through the repeated autumn hour', () => {
    const from = Date.UTC(2026, 9, 24, 23);
    const ticks = timeTicks(from, from + 4 * HOUR, 16, BERLIN);
    expect(ticks.every((tick, i) => !i || tick > ticks[i - 1])).toBe(true);
    expect(ticks.at(-1)! - ticks[0]).toBeGreaterThan(3 * HOUR);
  });
});

describe('window planning', () => {
  it('keeps the configured window when it fits and picks a standard longer one when it does not', () => {
    expect(effectiveWindowSeconds(600, { from: 0, to: 7 * DAY })).toBe(600);
    expect(effectiveWindowSeconds(600, { from: 0, to: 30 * DAY })).toBe(1800);
    expect(effectiveWindowSeconds(700, { from: 0, to: 14 * DAY })).toBe(700);
    expect(effectiveWindowSeconds(700, { from: 0, to: 17 * DAY })).toBe(900);
    expect(effectiveWindowSeconds(600, { from: 0, to: 365 * DAY })).toBe(21600);
    expect(effectiveWindowSeconds(60, { from: 0, to: 100 * 365 * DAY })).toBe(3 * 604800);
  });

  it('aligns hourly windows to whole local hours in a half-hour zone', () => {
    const from = Date.UTC(2026, 6, 18);
    const { boundaries } = planWindows({ from, to: from + DAY }, 3600, KOLKATA);
    expect(boundaries.slice(1).every((b) => timeLabel(b, KOLKATA)[1].endsWith(':00'))).toBe(true);
  });

  it('keeps 10-minute windows identical to UTC alignment in whole-hour zones', () => {
    const from = Date.UTC(2026, 9, 24, 12, 3);
    const range = { from, to: from + 2 * DAY };
    expect(planWindows(range, 600, BERLIN).boundaries).toEqual(planWindows(range, 600, 'UTC').boundaries);
  });

  it('starts daily windows at local midnight, including the 25-hour day', () => {
    const from = Date.UTC(2026, 9, 20, 12);
    const { boundaries } = planWindows({ from, to: from + 10 * DAY }, 86400, BERLIN);
    expect(boundaries[0]).toBeLessThanOrEqual(from);
    expect(boundaries.at(-1)!).toBeGreaterThanOrEqual(from + 10 * DAY);
    expect(boundaries.every((b) => timeLabel(b, BERLIN)[1] === '00:00')).toBe(true);
    const lengths = boundaries.slice(1).map((b, i) => b - boundaries[i]);
    expect(lengths).toContain(25 * HOUR);
    expect(new Set(lengths)).toEqual(new Set([DAY, 25 * HOUR]));
  });
});

describe('analysis of past and current ranges', () => {
  it('analyzes a range in the past exactly like any other range', () => {
    const from = Date.UTC(2025, 0, 10);
    const to = from + DAY;
    const result = analyze([series(from, to, 60000)], options(), { from, to }, { now: Date.UTC(2026, 11, 19) });
    expect(result.rows).toHaveLength(144);
    expect(result.rows.every((row) => row.state === 'wind')).toBe(true);
    expect(result.partial).toBe(false);
  });

  it('enlarges the window for a 30-day past range instead of failing', () => {
    const from = Date.UTC(2025, 0, 1);
    const to = from + 30 * DAY;
    const result = analyze([series(from, to, 600000)], options(), { from, to }, { now: to + DAY });
    expect(result.windowSeconds).toBe(1800);
    expect(result.rows).toHaveLength(1440);
    expect(result.rows.every((row) => row.state === 'wind')).toBe(true);
  });

  it('plots each window at its centre', () => {
    const from = Date.UTC(2025, 0, 10);
    const result = analyze([series(from, from + HOUR, 60000)], options(), { from, to: from + HOUR }, { now: 0 });
    expect(result.rows[0]).toMatchObject({ start: from, end: from + 600000, time: from + 300000 });
  });

  it('does not mark the start of the range as missing when the query begins just after it', () => {
    const from = Date.UTC(2025, 0, 10, 0, 8);
    const to = Date.UTC(2025, 0, 10, 6);
    const result = analyze([series(from, to, 600000, 120000)], options(), { from, to }, { now: to + DAY });
    expect(result.rows[0]).toMatchObject({ start: from, state: 'wind', speedCoverage: 1 });
  });

  it('still reports a real gap at the start of the range', () => {
    const from = Date.UTC(2025, 0, 10);
    const to = from + 6 * HOUR;
    const result = analyze(
      [series(from, to, 60000, 2 * HOUR)],
      options({ maxGapSeconds: 180 }),
      { from, to },
      { now: to + DAY }
    );
    expect(result.rows.slice(0, 11).every((row) => row.state === 'missing')).toBe(true);
  });

  it('stops at now instead of drawing the rest of today as missing data', () => {
    const from = Date.UTC(2026, 11, 19);
    const to = from + DAY;
    const now = from + 10 * HOUR + 5 * 60000;
    const result = analyze([series(from, now, 60000)], options(), { from, to }, { now });
    expect(result.rows.at(-1)!.end).toBe(now);
    expect(result.rows).toHaveLength(61);
    expect(result.rows.every((row) => row.state === 'wind')).toBe(true);
  });

  it('keeps forecast windows after now when the data reaches into the future', () => {
    const from = Date.UTC(2026, 11, 19);
    const to = from + DAY;
    const result = analyze([series(from, to, 60000)], options(), { from, to }, { now: from + HOUR });
    expect(result.rows).toHaveLength(144);
  });

  it('returns no windows for a range that lies entirely in the future without data', () => {
    const from = Date.UTC(2027, 0, 1);
    const result = analyze([series(0, 120000, 60000)], options(), { from, to: from + DAY }, { now: from - DAY });
    expect(result.rows).toEqual([]);
  });

  it('records the resolved dashboard zone and aligns daily windows to it', () => {
    const from = Date.UTC(2026, 5, 30, 22);
    const to = from + 400 * DAY;
    const result = analyze(
      [series(from, to, 3 * HOUR)],
      options({ windowSeconds: 86400 }),
      { from, to },
      { timeZone: BERLIN, now: to }
    );
    expect(result.timeZone).toBe(BERLIN);
    expect(result.rows.slice(1).every((row) => timeLabel(row.start, BERLIN)[1] === '00:00')).toBe(true);
  });
});
