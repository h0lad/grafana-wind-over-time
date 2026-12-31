import type { DataFrame } from '@grafana/data';
import { DEFAULT_OPTIONS } from '../../../src/types';
import { analyze } from '../../../src/model/pipeline';

type Record = { time: number; speed: unknown; direction: unknown };
const start = Date.UTC(2024, 0, 1);
const end = start + 600000;
const kinds = [
  'dropout',
  'null-speed',
  'bad-direction',
  'speed-spike',
  'reorder',
  'duplicate',
  'jitter',
  'collision',
  'wrong-clock-unit',
  'drift',
  'strings',
  'non-finite',
] as const;

function input(seed: number, kind: (typeof kinds)[number]) {
  let state = seed + 11;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  let rows: Record[] = Array.from({ length: 60 }, (_, i) => ({
    time: start + i * 10000,
    speed: i % 13 === 0 ? 0.2 : 1 + Math.round(random() * 200) / 10,
    direction: Math.floor(random() * 360),
  }));
  if (kind === 'dropout') {
    rows = rows.filter(() => random() > 0.35);
  }
  if (kind === 'null-speed') {
    rows = rows.map((r) => (random() < 0.3 ? { ...r, speed: null } : r));
  }
  if (kind === 'bad-direction') {
    rows = rows.map((r) =>
      random() < 0.3 ? { ...r, direction: [-999, 999, null, NaN][Math.floor(random() * 4)] } : r
    );
  }
  if (kind === 'speed-spike') {
    rows = rows.map((r) => (random() < 0.2 ? { ...r, speed: 150 + Math.floor(random() * 100) } : r));
  }
  if (kind === 'reorder') {
    for (let i = rows.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
  }
  if (kind === 'duplicate') {
    rows = rows.flatMap((r) => (random() < 0.3 ? [r, { ...r }] : [r]));
  }
  if (kind === 'jitter') {
    rows = rows.map((r) => ({ ...r, time: r.time + (Math.floor(random() * 5) - 2) * 1000 }));
  }
  if (kind === 'collision') {
    rows.push({ ...rows[12], speed: 999 });
  }
  if (kind === 'wrong-clock-unit') {
    rows = rows.map((r) => ({ ...r, time: r.time / 1000 }));
  }
  if (kind === 'drift') {
    rows = rows.map((r, i) => ({ ...r, time: r.time + Math.floor(i / 5) * 1000 }));
  }
  if (kind === 'strings') {
    rows = rows.map((r) => (random() < 0.3 ? { ...r, speed: String(r.speed), direction: String(r.direction) } : r));
  }
  if (kind === 'non-finite') {
    rows = rows.map((r) =>
      random() < 0.3 ? { ...r, speed: [NaN, Infinity, -Infinity, -999][Math.floor(random() * 4)] } : r
    );
  }
  return rows;
}

function frame(rows: Record[]): DataFrame {
  return {
    length: rows.length,
    refId: 'A',
    fields: [
      { name: 'time', type: 'time', config: {}, values: rows.map((r) => r.time) },
      { name: 'speed', type: 'number', config: {}, values: rows.map((r) => r.speed) },
      { name: 'direction', type: 'number', config: {}, values: rows.map((r) => r.direction) },
    ],
  } as DataFrame;
}

function reference(rows: Record[], from: number) {
  const sorted = [...new Map([...rows].sort((a, b) => a.time - b.time).map((r) => [r.time, r])).values()];
  const supported: Array<{ time: number; speed: number; direction: number | null }> = [];
  for (let second = 0; second < 60; second++) {
    const time = from + second * 1000 + 500;
    const leadIn = sorted[0] && sorted[0].time > start && sorted[0].time - start <= 10000 ? sorted[0] : undefined;
    const r = sorted.filter((r) => r.time <= time).at(-1) ?? leadIn;
    if (!r || time - r.time >= 10000 || typeof r.speed !== 'number' || !Number.isFinite(r.speed) || r.speed < 0) {
      continue;
    }
    supported.push({
      time: r.time,
      speed: r.speed,
      direction:
        typeof r.direction === 'number' && Number.isFinite(r.direction) && r.direction >= 0 && r.direction <= 360
          ? r.direction % 360
          : null,
    });
  }
  if (supported.length / 60 < 0.8) {
    return { state: 'missing', speed: null, direction: null, sd: null, coverage: supported.length / 60 };
  }
  const speed = supported.reduce((s, r) => s + r.speed, 0) / supported.length;
  const wind = supported.filter((r) => r.speed >= 0.5);
  if (!wind.length) {
    return { state: 'calm', speed, direction: null, sd: null, coverage: supported.length / 60 };
  }
  const directional = wind.filter((r) => r.direction !== null);
  if (directional.length / wind.length < 0.8) {
    return { state: 'direction-missing', speed, direction: null, sd: null, coverage: supported.length / 60 };
  }
  const durations = new Map<number, number>();
  for (const sample of directional) {
    const lower = Math.floor(sample.direction! / DEFAULT_OPTIONS.sectorWidth) * DEFAULT_OPTIONS.sectorWidth;
    durations.set(lower, (durations.get(lower) ?? 0) + 1000);
  }
  const s = directional.reduce((sum, r) => sum + Math.sin((r.direction! * Math.PI) / 180), 0) / directional.length;
  const c = directional.reduce((sum, r) => sum + Math.cos((r.direction! * Math.PI) / 180), 0) / directional.length;
  const R = Math.min(1, Math.hypot(s, c));
  return {
    durations,
    state: R <= 1e-12 ? 'undefined' : 'wind',
    speed,
    direction: R <= 1e-12 ? null : ((Math.atan2(s, c) * 180) / Math.PI + 360) % 360,
    sd:
      R <= 1e-12 || new Set(directional.map((r) => r.time)).size < 2
        ? null
        : (Math.sqrt(Math.max(0, -2 * Math.log(R))) * 180) / Math.PI,
    coverage: supported.length / 60,
  };
}

for (const kind of kinds) {
  it.each(Array.from({ length: 64 }, (_, i) => i))(
    `${kind}: independent duration-integration oracle, seed %i`,
    (seed) => {
      const rows = input(seed, kind);
      const run = () =>
        analyze([frame(rows)], { ...DEFAULT_OPTIONS, windowSeconds: 60, maxGapSeconds: 10 }, { from: start, to: end });
      if (kind === 'collision') {
        expect(run).toThrow('Conflicting');
        return;
      }
      const actual = run();
      expect(actual.rows).toHaveLength(10);
      actual.rows.forEach((r, i) => {
        const expected = reference(rows, start + i * 60000);
        expect(r.state).toBe(expected.state);
        expect(r.speedCoverage).toBeCloseTo(expected.coverage, 12);
        if (expected.speed === null) {
          expect(r.speed).toBeNull();
        } else {
          expect(r.speed).toBeCloseTo(expected.speed, 10);
        }
        if (expected.direction === null) {
          expect(r.direction).toBeNull();
        } else {
          expect(Math.abs(((r.direction! - expected.direction + 540) % 360) - 180)).toBeLessThan(1e-9);
        }
        if (expected.sd === null) {
          expect(r.sd).toBeNull();
        } else {
          expect(r.sd).toBeCloseTo(expected.sd, 8);
        }
        expect(r.sectors.map(({ lower, duration }) => [lower, duration])).toEqual(
          [...(expected.durations ?? [])].sort(([a], [b]) => a - b)
        );
        expect(r.sectors.every((s) => Number.isFinite(s.speed) && s.speed >= 0.5)).toBe(true);
      });
    }
  );
}

it.each([Number.MAX_VALUE, Infinity, NaN, -1])('rejects invalid or overflowing time-window settings: %p', (value) => {
  expect(() =>
    analyze(
      [frame(input(1, 'dropout'))],
      { ...DEFAULT_OPTIONS, windowSeconds: value, maxGapSeconds: 10 },
      { from: start, to: end }
    )
  ).toThrow();
});

it.each([Number.MAX_VALUE, Infinity, NaN, -1])('rejects invalid or overflowing hold settings: %p', (value) => {
  expect(() =>
    analyze([frame(input(1, 'dropout'))], { ...DEFAULT_OPTIONS, maxGapSeconds: value }, { from: start, to: end })
  ).toThrow();
});
