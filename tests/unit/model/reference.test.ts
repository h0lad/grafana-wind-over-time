import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import type { DataFrame } from '@grafana/data';
import { DEFAULT_OPTIONS } from '../../../src/types';
import { analyze } from '../../../src/model/pipeline';
import { circular, radians, wrap } from '../../../src/model/circular';
import provenance from '../../fixtures/dwd-provenance.json';
const oracle = JSON.parse(
  gunzipSync(readFileSync(path.join(__dirname, '../../fixtures/circular-oracle.json.gz'))).toString('utf8')
) as { cases: Array<{ angles: number[]; weights: number[]; meanDegrees: number; sdDegrees: number }> };

for (const station of provenance.stations) {
  const content = gunzipSync(readFileSync(path.join(__dirname, '../../fixtures', `dwd-${station.id}.csv.gz`))).toString(
    'utf8'
  );
  const rows = content
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => {
      const [id, stamp, quality, speed, direction] = line.split(';').map((s) => s.trim());
      const time = Date.UTC(
        +stamp.slice(0, 4),
        +stamp.slice(4, 6) - 1,
        +stamp.slice(6, 8),
        +stamp.slice(8, 10),
        +stamp.slice(10, 12)
      );
      return { id: +id, time, quality: +quality, speed: +speed, direction: +direction };
    });
  const series: DataFrame[] = [
    {
      length: rows.length,
      refId: 'DWD',
      fields: [
        { name: 'time', type: 'time', config: {}, values: rows.map((r) => r.time) },
        { name: 'speed', type: 'number', config: {}, values: rows.map((r) => r.speed) },
        { name: 'direction', type: 'number', config: {}, values: rows.map((r) => r.direction) },
      ],
    } as DataFrame,
  ];
  const range = { from: rows[0].time, to: rows.at(-1)!.time };
  const result = analyze(series, { ...DEFAULT_OPTIONS, dataKind: 'reported' }, range);

  it(`${station.name}: preserves the archived DWD subset and its checksum`, () => {
    expect(createHash('sha256').update(content).digest('hex')).toBe(station.fixtureSha256);
    expect(rows).toHaveLength(station.rows);
    expect(new Set(rows.map((r) => r.quality))).toEqual(new Set(station.qualityLevels));
    expect(rows.every((r) => r.id === +station.id)).toBe(true);
    expect(rows.every((r, i) => !i || r.time - rows[i - 1].time === 600000)).toBe(true);
  });

  it(`${station.name}: preserves every valid reported speed and timestamp without a second average`, () => {
    expect(result.rows).toHaveLength(rows.length);
    expect(result.rows.map((r) => r.speed)).toEqual(rows.map((r) => r.speed));
    expect(result.rows.map((r) => r.time)).toEqual(rows.map((r) => r.time));
    expect(Math.max(...result.rows.map((r) => r.speed!))).toBe(station.maximumReportedSpeed);
    expect(result.rows.reduce((sum, r) => sum + r.speed!, 0) / rows.length).toBeCloseTo(
      station.meanOfReportedSpeeds,
      12
    );
  });

  it(`${station.name}: preserves direction convention and does not invent raw-data spread or sectors`, () => {
    result.rows.forEach((r, i) => {
      expect(r.direction).toBe(rows[i].speed < 0.5 ? null : wrap(rows[i].direction));
      expect(r.sd).toBeNull();
      expect(r.sectors).toHaveLength(0);
    });
    expect(result.rows.filter((r) => r.state === 'calm')).toHaveLength(station.calm);
  });
}

it.each(oracle.cases.map((c, i) => [i, c] as const))(
  'matches independent SciPy weighted circular statistics, benchmark %i',
  (_, c) => {
    const weight = c.weights.reduce((a, b) => a + b, 0);
    const sine = c.angles.reduce((sum, angle, i) => sum + Math.sin(radians(angle)) * c.weights[i], 0);
    const cosine = c.angles.reduce((sum, angle, i) => sum + Math.cos(radians(angle)) * c.weights[i], 0);
    const actual = circular(sine, cosine, weight);
    const error = Math.abs(((actual.direction! - c.meanDegrees + 540) % 360) - 180);
    expect(error).toBeLessThan(1e-10);
    expect(actual.sd).toBeCloseTo(c.sdDegrees, 9);
  }
);
