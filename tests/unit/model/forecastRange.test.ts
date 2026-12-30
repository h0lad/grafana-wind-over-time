import type { DataFrame } from '@grafana/data';
import { DEFAULT_OPTIONS } from '../../../src/types';
import { forecastRange } from '../../../src/model/forecastRange';
import { analyze } from '../../../src/model/pipeline';

const H = 3600000;
const anchor = Date.UTC(2026, 11, 30, 12);
const options = {
  ...DEFAULT_OPTIONS,
  forecastWindow: true,
  pastHours: 24,
  futureHours: 56,
  windowSeconds: 3600,
  maxGapSeconds: 3600,
  minCoverage: 0.8,
  sectorWidth: 15,
};

test('independent 30/70 window preserves true timestamps and floors the selected end hour', () => {
  const view = forecastRange({ from: anchor - 7 * 24 * H, to: anchor + H / 2 }, options);
  expect(view.boundary).toBe(anchor);
  expect(view.range).toEqual({ from: anchor - 24 * H, to: anchor + 56 * H });
  expect((anchor - view.range.from) / (view.range.to - view.range.from)).toBe(0.3);
});

test('old panels retain their original range', () => {
  const range = { from: anchor - H, to: anchor };
  expect(forecastRange(range, DEFAULT_OPTIONS)).toEqual({ range });
});

test.each([NaN, Infinity, 0, -1, 721])('invalid horizon %s is rejected', (futureHours) => {
  expect(() => forecastRange({ from: anchor - H, to: anchor }, { ...options, futureHours })).toThrow();
});

function frame(skip: number[]): DataFrame {
  const times = Array.from({ length: 80 }, (_, i) => anchor + (i - 24) * H).filter(
    (t) => !skip.includes((t - anchor) / H)
  );
  return {
    length: times.length,
    fields: [
      { name: 'time', type: 'time', config: {}, values: times },
      { name: 'speed', type: 'number', config: {}, values: times.map(() => 5) },
      { name: 'direction', type: 'number', config: {}, values: times.map(() => 90) },
    ],
  } as DataFrame;
}

test('future cells reach the last hour; missing middle and tail never get filled', () => {
  const view = forecastRange({ from: anchor - H, to: anchor }, options);
  const complete = analyze([frame([])], options, view.range, { now: view.range.to, timeZone: 'UTC' });
  expect(complete.rows).toHaveLength(80);
  expect(complete.rows.every((r) => r.state === 'wind')).toBe(true);
  const gaps = analyze([frame([10, 54, 55])], options, view.range, { now: view.range.to, timeZone: 'UTC' });
  expect(gaps.rows.filter((r) => r.state === 'missing').map((r) => (r.start - anchor) / H)).toEqual([10, 54, 55]);
  expect(gaps.rows[79].end).toBe(anchor + 56 * H);
});
