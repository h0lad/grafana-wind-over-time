import type { DataFrame } from '@grafana/data';
import type { Observation, Options } from '../../../src/types';
import { DEFAULT_OPTIONS } from '../../../src/types';
import { aggregate, analyze, inferGap } from '../../../src/model/pipeline';
import { validate } from '../../../src/model/options';
import { circular, degrees, radians, spreadIntervals, wrap } from '../../../src/model/circular';
import { displaySpeed, extract } from '../../../src/model/observations';
import { barbParts, directionSegments, niceMaximum, sampleBarbs, timeTicks } from '../../../src/components/geometry';
import { timeLabel, yearLabel } from '../../../src/model/timezone';

const opts = (patch: Partial<Options> = {}) => ({ ...DEFAULT_OPTIONS, windowSeconds: 2, maxGapSeconds: 1, ...patch });
const frame = (rows: Array<[number, unknown, unknown]>, refId = 'A'): DataFrame =>
  ({
    refId,
    length: rows.length,
    fields: [
      { name: 'time', type: 'time', config: {}, values: rows.map((r) => r[0]) },
      { name: 'speed', type: 'number', config: {}, values: rows.map((r) => r[1]) },
      { name: 'direction', type: 'number', config: {}, values: rows.map((r) => r[2]) },
    ],
  }) as DataFrame;
const wind = (rows: Array<[number, unknown, unknown]>, patch: Partial<Options> = {}, to = 2000, from = 0) =>
  analyze([frame(rows)], opts(patch), { from, to });

it('takes the short circular mean across north, with a circular standard deviation', () => {
  const r = wind([
    [0, 4, 359],
    [1000, 4, 1],
  ]).rows[0];
  expect(Math.min(r.direction!, 360 - r.direction!)).toBeLessThan(1e-10);
  expect(r.sd).toBeCloseTo(1, 3);
  expect(r.resultant).toBeCloseTo(Math.cos(radians(1)), 10);
});

it('withholds the undefined mean of opposite winds but preserves their sector distribution', () => {
  const r = wind([
    [0, 4, 0],
    [1000, 8, 180],
  ]).rows[0];
  expect(r).toMatchObject({ state: 'undefined', direction: null, sd: null, speed: 6 });
  expect(r.sectors.map((s) => s.lower)).toEqual([0, 180]);
  expect(r.sectors.map((s) => s.speed)).toEqual([4, 8]);
});

it('uses elapsed support for irregular samples, not record counts or speed-weighted directions', () => {
  const r = wind(
    [
      [0, 2, 0],
      [1000, 6, 90],
    ],
    { windowSeconds: 4, maxGapSeconds: 3 },
    4000
  ).rows[0];
  expect(r.speed).toBe(5);
  expect(r.direction).toBeCloseTo(degrees(Math.atan2(3, 1)), 9);
  expect(r.resultant).toBeCloseTo(Math.sqrt(10) / 4, 9);
});

it('does not use a future timestamp to extend a measurement across the maximum hold', () => {
  const a = wind(
    [
      [0, 4, 90],
      [1000, 4, 90],
      [2000, 4, 90],
      [60000, 4, 90],
    ],
    { windowSeconds: 60, maxGapSeconds: 0 },
    60000
  );
  expect(a.gap).toBe(3000);
  expect(a.rows[0].state).toBe('missing');
  expect(a.rows[0].speedCoverage).toBeCloseTo(5 / 60);
  expect(a.rows[0].speed).toBeNull();
});

it('clips support to the range and splits a held observation at window boundaries', () => {
  const a = wind(
    [
      [0, 2, 30],
      [3000, 8, 60],
    ],
    { windowSeconds: 2, maxGapSeconds: 3 },
    3500,
    500
  );
  expect(a.partial).toBe(true);
  expect(a.rows.map((r) => [r.start, r.end])).toEqual([
    [500, 2000],
    [2000, 3500],
  ]);
  expect(a.rows[0].speed).toBe(2);
  expect(a.rows[1].speed).toBe(4);
  expect(a.rows.every((r) => r.speedCoverage === 1)).toBe(true);
});

it('does not fabricate variability from one contributing observation', () => {
  const r = wind([[0, 8, 90]], { maxGapSeconds: 2 }).rows[0];
  expect(r.direction).toBe(90);
  expect(r.sd).toBeNull();
});

it('preserves true zero speed and calm with unavailable direction', () => {
  const a = wind([
    [0, 0, null],
    [1000, 0.2, null],
  ]);
  expect(a.rows[0]).toMatchObject({ speed: 0.1, state: 'calm', direction: null, calmFraction: 1 });
  expect(a.rejected).toBe(0);
});

it('excludes calm only from direction, while retaining it in scalar speed', () => {
  const r = wind([
    [0, 0.2, 180],
    [1000, 2, 90],
  ]).rows[0];
  expect(r).toMatchObject({ speed: 1.1, direction: 90, calmFraction: 0.5, directionCoverage: 1 });
});

it('distinguishes unavailable direction from unavailable speed', () => {
  const r = wind([
    [0, 4, null],
    [1000, 4, 90],
  ]).rows[0];
  expect(r).toMatchObject({ speed: 4, state: 'direction-missing', direction: null, directionCoverage: 0.5 });
});

it('invalid samples interrupt previous support instead of carrying it through', () => {
  const r = wind(
    [
      [0, 4, 90],
      [1000, null, null],
    ],
    { maxGapSeconds: 10 }
  ).rows[0];
  expect(r.state).toBe('missing');
  expect(r.speedCoverage).toBe(0.5);
});

it('is invariant to splitting a constant-duration measurement into equally spaced observations', () => {
  const a = wind([[0, 5, 270]], { maxGapSeconds: 2 }).rows[0];
  const b = wind([
    [0, 5, 270],
    [500, 5, 270],
    [1000, 5, 270],
    [1500, 5, 270],
  ]).rows[0];
  expect(a.speed).toBe(b.speed);
  expect(a.direction).toBe(b.direction);
  expect(a.sectors).toEqual(b.sectors);
});

it('keeps sector speed conditional on that sector and respects the periodic endpoint', () => {
  const r = wind(
    [
      [0, 3, 360],
      [1000, 9, 20],
    ],
    { sectorWidth: 10 }
  ).rows[0];
  expect(r.sectors).toEqual([
    { lower: 0, upper: 10, speed: 3, duration: 1000 },
    { lower: 20, upper: 30, speed: 9, duration: 1000 },
  ]);
});

it('does not average reported values a second time or derive their original spread', () => {
  const a = wind(
    [
      [0, 4, 359],
      [1000, 8, 1],
    ],
    { dataKind: 'reported', windowSeconds: 600 }
  );
  expect(a.rows.map((r) => r.direction)).toEqual([359, 1]);
  expect(
    a.rows.every((r) => r.sd === null && r.resultant === null && r.speedCoverage === null && !r.sectors.length)
  ).toBe(true);
});

it('does not clip high wind speeds to Beaufort or any arbitrary speed ceiling', () => {
  const r = wind(
    [
      [0, 160, 90],
      [1000, 200, 90],
    ],
    { inputUnit: 'km/h', displayUnit: 'km/h' }
  ).rows[0];
  expect(displaySpeed(r.speed!, 'km/h')).toBeCloseTo(180, 8);
});

it.each([
  ['m/s', 10],
  ['km/h', 36],
  ['kn', 10 / (1852 / 3600)],
  ['mph', 10 / 0.44704],
] as const)('converts %s to SI without changing the observation', (inputUnit, speed) => {
  expect(wind([[0, speed, 90]], { inputUnit, maxGapSeconds: 2 }).rows[0].speed).toBeCloseTo(10, 10);
});

it('converts radians and a toward convention to meteorological from direction', () => {
  expect(
    wind([[0, 4, Math.PI / 2]], { directionUnit: 'radians', directionConvention: 'to', maxGapSeconds: 2 }).rows[0]
      .direction
  ).toBe(270);
});

it.each([null, NaN, Infinity, -1, '4'])('never coerces invalid speed %p into zero', (value) => {
  expect(wind([[0, value, 90]], { maxGapSeconds: 2 }).rows[0].speed).toBeNull();
});

it.each([-999, 361, Infinity, NaN, '90'])(
  'rejects invalid direction %p rather than wrapping sentinel values',
  (value) => {
    expect(wind([[0, 4, value]], { maxGapSeconds: 2 }).rows[0].state).toBe('direction-missing');
  }
);

it('sorts out-of-order observations and safely collapses identical duplicates', () => {
  const r = wind([
    [1000, 4, 90],
    [0, 4, 90],
    [1000, 4, 90],
  ]).rows[0];
  expect(r.speedCoverage).toBe(1);
});

it('rejects conflicting duplicates and multiple stations instead of merging them', () => {
  expect(() =>
    wind([
      [0, 4, 90],
      [0, 5, 90],
    ])
  ).toThrow('Conflicting');
  expect(() => analyze([frame([[0, 4, 90]]), frame([[0, 4, 90]], 'B')], opts(), { from: 0, to: 2000 })).toThrow(
    'Multiple'
  );
  expect(
    analyze([frame([[0, 4, 90]]), frame([[0, 6, 90]], 'B')], opts({ frameRefId: 'B', maxGapSeconds: 2 }), {
      from: 0,
      to: 2000,
    }).rows[0].speed
  ).toBe(6);
});

it('does not join separate frames implicitly or guess among ambiguous fields', () => {
  const f = frame([[0, 4, 90]]);
  expect(() =>
    extract(
      [
        { ...f, fields: f.fields.slice(0, 2) },
        { ...f, fields: [f.fields[0], f.fields[2]] },
      ],
      opts()
    )
  ).toThrow('one data frame');
  expect(() => extract([{ ...f, fields: [...f.fields, { ...f.fields[1], name: 'wind_speed' }] }], opts())).toThrow(
    'ambiguous'
  );
  expect(
    extract([{ ...f, fields: [...f.fields, { ...f.fields[1], name: 'wind_speed' }] }], opts({ speedField: 'speed' }))
      .observations
  ).toHaveLength(1);
});

it('supports explicit field names and ignores malformed timestamps', () => {
  const f = frame([
    [NaN, 4, 90],
    [Infinity, 4, 90],
    [0, 4, 90],
  ]);
  f.fields[0].name = 'when';
  f.fields[1].name = 'wind';
  f.fields[2].name = 'azimuth';
  expect(extract([f], opts({ timeField: 'when', speedField: 'wind', directionField: 'azimuth' }))).toMatchObject({
    rejected: 2,
    observations: [{ time: 0, speed: 4, direction: 90 }],
  });
});

it('uses the conventional median for an even number of cadence intervals', () => {
  const r: Observation[] = [0, 1000, 4000].map((time) => ({ time, speed: 4, direction: 90 }));
  expect(inferGap(r, 0, { from: 0, to: 4000 })).toBe(6000);
  expect(inferGap(r, 5, { from: 0, to: 4000 })).toBe(5000);
});

it('requires explicit support when cadence cannot be inferred', () => {
  expect(() => wind([[0, 4, 90]], { maxGapSeconds: 0 })).toThrow('cadence');
});

it.each([
  { view: 'bad' },
  { dataKind: 'bad' },
  { inputUnit: 'bad' },
  { displayUnit: 'bad' },
  { directionUnit: 'bad' },
  { directionConvention: 'bad' },
  { windowSeconds: 0 },
  { minCoverage: 0 },
  { minCoverage: 1.1 },
  { calmThreshold: -1 },
  { maxGapSeconds: NaN },
  { sectorWidth: 7 },
])('rejects unsupported options %p', (patch) => {
  expect(() => validate(patch as Partial<Options>)).toThrow();
});

it.each([
  { from: 1, to: 0 },
  { from: NaN, to: 2000 },
  { from: 0, to: Infinity },
])('rejects an invalid selected range %p', (range) => {
  expect(() => analyze([frame([[0, 4, 90]])], opts(), range)).toThrow('time range');
});

it('switches to a longer standard window instead of failing on long ranges, and rejects excessive reported records', () => {
  const long = wind([[0, 4, 90]], {}, 5000000);
  expect(long.windowSeconds).toBe(5);
  expect(long.rows.length).toBeLessThanOrEqual(2000);
  const rows: Observation[] = Array.from({ length: 5001 }, (_, time) => ({ time, speed: 4, direction: 90 }));
  expect(() => aggregate(rows, opts({ dataKind: 'reported' }), { from: 0, to: 6000 }, 1)).toThrow('5,000');
});

it('returns unavailable circular statistics for no support and exact concentration for fixed direction', () => {
  expect(circular(0, 0, 0)).toEqual({ direction: null, sd: null, resultant: null });
  expect(circular(2, 0, 2)).toEqual({ direction: 90, sd: 0, resultant: 1 });
  expect(wrap(-90)).toBe(270);
});

it('splits angular spread at either north boundary and covers the circle for very broad spread', () => {
  expect(spreadIntervals(5, 10)).toEqual([
    [0, 15],
    [355, 360],
  ]);
  expect(spreadIntervals(355, 10)).toEqual([
    [345, 360],
    [0, 5],
  ]);
  expect(spreadIntervals(180, 181)).toEqual([[0, 360]]);
});

it('never draws a line through north, an absent direction or a long data gap', () => {
  const a = wind(
    [
      [0, 4, 359],
      [1000, 4, 1],
      [2000, 4, null],
      [3000, 4, 90],
      [9000, 4, 100],
    ],
    { dataKind: 'reported' },
    10000
  );
  expect(directionSegments(a.rows, 2000)).toHaveLength(0);
});

it('encodes barbs in exact knot increments and preserves numeric values above glyph capacity', () => {
  expect(barbParts((65 * 1852) / 3600)).toMatchObject({ flags: 1, full: 1, half: true, numeric: false });
  expect(barbParts(300)).toMatchObject({ numeric: true });
  expect(barbParts(0.6)).toMatchObject({ flags: 0, full: 0, half: false });
});

it('subsamples glyphs without averaging or replacing endpoints', () => {
  const rows = wind(
    [
      [0, 4, 90],
      [1000, 5, 100],
      [2000, 6, 110],
      [3000, 7, 120],
    ],
    { dataKind: 'reported' },
    4000
  ).rows;
  expect(sampleBarbs(rows, 10)).toEqual(rows);
  expect(sampleBarbs(rows, 2)).toEqual([rows[0], rows[3]]);
});

it.each([0, 1, 2, 4, 8, 25, 100, 450])('chooses a speed axis maximum that includes %p', (value) => {
  expect(niceMaximum(value)).toBeGreaterThanOrEqual(value);
});

it('uses UTC ticks even across daylight-saving transitions', () => {
  const start = Date.UTC(2026, 9, 25, 0);
  const ticks = timeTicks(start, start + 3600000 * 6, 4);
  expect(ticks.every((t) => t % 10800000 === 0)).toBe(true);
  expect(timeLabel(start, 'UTC')).toEqual(['25 Oct', '00:00']);
  expect(timeTicks(10, 11, 4)).toEqual([10, 11]);
  expect(timeTicks(0, 1e12, 4).length).toBeGreaterThan(0);
});

it('never assigns a direction to zero speed, even when the positive calm cutoff is disabled', () => {
  expect(
    wind(
      [
        [0, 0, null],
        [1000, 0, 180],
      ],
      { calmThreshold: 0 }
    ).rows[0]
  ).toMatchObject({ state: 'calm', speed: 0, direction: null });
  expect(wind([[0, 0, 180]], { dataKind: 'reported', calmThreshold: 0 }).rows[0].state).toBe('calm');
});

it('treats a value exactly at a positive calm threshold as non-calm', () => {
  expect(wind([[0, 0.5, 90]], { maxGapSeconds: 2 }).rows[0].state).toBe('wind');
});

it('reports numeric overflow explicitly instead of emitting infinite speed', () => {
  expect(() => wind([[0, Number.MAX_VALUE, 90]], { maxGapSeconds: 2 })).toThrow('numeric range');
  expect(() => wind([[0, 1e308, 90]], { dataKind: 'reported', displayUnit: 'mph' })).toThrow('numeric range');
  expect(niceMaximum(Number.MAX_VALUE)).toBe(Number.MAX_VALUE);
});

it('labels the year explicitly, including ranges spanning a new year', () => {
  const from = Date.UTC(2023, 11, 31);
  expect(yearLabel(from, from + 60000, 'UTC')).toBe('2023');
  expect(yearLabel(from, Date.UTC(2024, 0, 1), 'UTC')).toBe('2023–2024');
});

it('prevents overlapping barb glyphs in clustered reported times while retaining the latest window', () => {
  const rows = wind(
    [
      [0, 4, 90],
      [1, 5, 100],
      [2, 6, 110],
      [3000, 7, 120],
    ],
    { dataKind: 'reported' },
    4000
  ).rows;
  expect(sampleBarbs(rows, 10, 1000).map((r) => r.time)).toEqual([2, 3000]);
});

describe('data-bounded chart range', () => {
  const selected = { from: 0, to: 60000 };
  const context = { fitToData: true, now: 60000 };
  it.each(['reported', 'instantaneous'] as const)(
    'trims invalid edges and keeps calm, speed-only and internal gaps in %s mode',
    (dataKind) => {
      const rows: Array<[number, unknown, unknown]> = [
        [61000, 8, 90],
        [14000, 5, null],
        [13000, null, 0],
        [12000, 0, null],
        [11000, -1, 90],
        [-1000, 3, 80],
        [15000, NaN, 90],
      ];
      const result = analyze([frame(rows)], opts({ dataKind, windowSeconds: 1 }), selected, context);
      expect(result.range).toEqual({ from: 12000, to: dataKind === 'reported' ? 14000 : 15000 });
      expect(result.rows.map((row) => row.state)).toEqual(['calm', 'missing', 'direction-missing']);
      expect(selected).toEqual({ from: 0, to: 60000 });
    }
  );

  it('does not turn a maximum hold into empty forecast hours', () => {
    const result = analyze(
      [
        frame([
          [0, 1, 0],
          [1000, 1, 90],
          [2000, 1, 180],
        ]),
      ],
      opts({ maxGapSeconds: 3600 }),
      selected,
      { ...context, forecastBoundary: 2000 }
    );
    expect(result.range).toEqual({ from: 0, to: 2000 });
  });

  it('keeps an isolated reported value on a finite axis', () => {
    const result = analyze([frame([[60000, 1, 180]])], opts({ dataKind: 'reported' }), selected, context);
    expect(result.range.from).toBeLessThan(result.range.to);
    expect(result.range.to).toBe(60000);
    expect(result.rows).toHaveLength(1);
  });

  it('does not manufacture coverage from missing speeds', () => {
    expect(
      analyze(
        [
          frame([
            [0, null, 0],
            [1000, -1, 90],
          ]),
        ],
        opts(),
        selected,
        context
      ).rows
    ).toEqual([]);
  });

  it('chooses the aggregation resolution from the available data', () => {
    const day = 86400000;
    const count = 14 * 24;
    const data = frame(Array.from({ length: count }, (_, i) => [16 * day + i * 3600000, 4, 180]));
    const result = analyze(
      [data],
      opts({ windowSeconds: 900, maxGapSeconds: 3600 }),
      { from: 0, to: 30 * day },
      { ...context, now: 30 * day }
    );
    expect(result.windowSeconds).toBe(900);
    expect(result.range).toEqual({ from: 16 * day, to: 30 * day });
    expect(result.rows).toHaveLength(1344);
  });
});

describe('optional gust reports', () => {
  const gustFrame = (gusts: unknown[]) => {
    const f = frame(gusts.map((_, i) => [i * 1000, 3.6, 180]));
    f.fields.push({ ...f.fields[1], name: 'gust', values: gusts });
    return f;
  };
  const settings = opts({ gustField: 'gust', showGustPeaks: true, inputUnit: 'km/h' });
  it('keeps the largest report at its timestamp without holding it across windows', () => {
    const data = gustFrame([0, 36, null, NaN, -1, Infinity, 720, 0]);
    const selected = { from: 0, to: 8000 };
    const result = analyze([data], settings, selected);
    expect(result.rows.map((row) => row.gust)).toEqual([
      { time: 1000, speed: 10 },
      undefined,
      undefined,
      { time: 7000, speed: 0 },
    ]);
    expect(result.rows.every((row) => row.speed === 1)).toBe(true);
    const disabled = analyze([data], { ...settings, gustField: '' }, selected);
    expect(disabled.rows.every((row) => !row.gust)).toBe(true);
    expect(disabled.rows.map((r) => r.sectors)).toEqual(result.rows.map((r) => r.sectors));
  });
  it('keeps reported timestamps and excludes peaks outside the selection', () => {
    const result = analyze(
      [gustFrame([90, 18, null, 36, 90])],
      { ...settings, dataKind: 'reported' },
      { from: 1000, to: 3000 }
    );
    expect(result.rows.map((r) => r.gust?.speed)).toEqual([5, undefined, 10]);
  });
  it('rejects speed reused as a gust field and conflicting duplicate peaks', () => {
    const f = gustFrame([12, 36]);
    expect(() => analyze([f], { ...settings, gustField: 'speed' }, { from: 0, to: 2000 })).toThrow('separate gust');
    f.fields[0].values = [0, 0];
    expect(() => analyze([f], settings, { from: 0, to: 2000 })).toThrow('Conflicting');
  });
});

describe('independent gust reports', () => {
  const sample = frame([
    [1000, 9, 360],
    [1000, 11, 90],
    [1000, 13, 225],
    [1001, 8, null],
    [1002, 0, 180],
    [1003, 151, 10],
    [1004, null, 0],
    [NaN, 12, 270],
    [1005, 6, 361],
  ]);
  sample.fields[1].name = 'peak';
  sample.fields[2].name = 'bearing';
  const settings = opts({ view: 'gusts', gustField: 'peak', gustDirectionField: 'bearing', calmThreshold: 20 });
  const range = { from: 0, to: 2000 };
  it('retains three simultaneous directions, no holds or mean wind dependencies', () => {
    const model = analyze([sample], settings, range, { fitToData: true });
    expect(model.rows.map((r) => [r.speed, r.direction])).toEqual([
      [9, 0],
      [11, 90],
      [13, 225],
      [8, null],
      [0, null],
      [6, null],
    ]);
    expect(model.rejected).toBe(3);
    expect(model.options).toMatchObject({ calmThreshold: 20, dataKind: 'instantaneous' });
  });
  it('keeps scalar data directionless and rejects ambiguous stations or field reuse', () => {
    expect(
      analyze([sample], { ...settings, gustDirectionField: '' }, range).rows.every((r) => r.direction === null)
    ).toBe(true);
    expect(() => analyze([sample, sample], settings, range)).toThrow('one station');
    expect(() => analyze([sample], { ...settings, gustDirectionField: 'peak' }, range)).toThrow('separate');
    expect(() => analyze([sample], { ...settings, gustField: '' }, range)).toThrow('gust speed');
    expect(() => analyze([{ ...sample, length: 500001 }], settings, range)).toThrow('Too many');
  });
});

it('checks physical limits, circular boundaries, time faults and the reported row cap', () => {
  const values = Array.from({ length: 5001 }, (_, i): [number, number, number] => [i, 150, i % 2 ? 360 : 0]);
  const sample = frame(values);
  const config = opts({
    view: 'gusts',
    gustField: 'speed',
    gustDirectionField: 'direction',
    speedField: '',
    directionField: '',
  });
  const rows = analyze([sample], config, { from: 0, to: 4999 }).rows;
  expect(rows).toHaveLength(5000);
  expect(rows.every((r) => r.direction === 0 && r.speed === 150)).toBe(true);
  expect(() => analyze([sample], config, { from: 0, to: 5000 })).toThrow('5,000');
  const broken = frame([
    [Infinity, 8, 90],
    [0, NaN, 30],
    [1, -999, -999],
    [2, 150.01, 360],
    [3, 0, 180],
    [4, 2, Infinity],
    [5, 1, 359.99],
    [6, 4, -0.01],
  ]);
  const result = analyze([broken], config, { from: 0, to: 7 });
  expect(result.rejected).toBe(4);
  expect(result.rows.map((r) => r.direction)).toEqual([null, null, expect.closeTo(359.99, 8), null]);
});
