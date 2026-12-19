import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const start = Date.UTC(2026, 6, 18);
const rows = ['time,speed,direction'];
let seed = 20260718;
let noise = 0;
for (let seconds = 0; seconds <= 21600; seconds += 10) {
  const h = seconds / 3600;
  if (h >= 2.1 && h < 2.25) {
    continue;
  }
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  noise = 0.8 * noise + (seed / 2 ** 32 - 0.5) * 8;
  let direction = (205 + h * 36 + 32 * Math.sin(h * 1.6) + 7 * Math.sin(h * 9) + noise) % 360;
  let speed = 5.2 + 2.2 * Math.sin(h * 2.4) + 0.4 * Math.sin(h * 25) + 40 * Math.exp(-(((h - 1.2) / 0.16) ** 2));
  if (h >= 1.5 && h < 5 / 3) {
    direction = seconds % 20 === 0 ? 0 : 180;
    speed = 5.5;
  }
  if (h >= 4.65 && h < 4.95) {
    speed = 0.2;
  }
  rows.push(`${new Date(start + seconds * 1000).toISOString()},${speed.toFixed(5)},${direction.toFixed(5)}`);
}
const views = ['colour', 'aligned', 'sectors', 'barbs'];
const titles = ['Direction colored by speed', 'Direction and aligned speed', 'Sector–time speed map', 'Wind barbs'];
const datasource = { uid: 'wind-testdata', type: 'grafana-testdata-datasource' };
const dashboard = {
  uid: 'wind-over-time-example',
  title: 'Wind over Time · synthetic example',
  schemaVersion: 39,
  version: 1,
  editable: true,
  timezone: 'utc',
  refresh: '',
  tags: ['synthetic'],
  time: { from: new Date(start).toISOString(), to: new Date(start + 21600000).toISOString() },
  panels: views.map((view, i) => ({
    id: i + 1,
    title: `${titles[i]} · synthetic data`,
    type: 'homelab-windovertime-panel',
    datasource,
    gridPos: { x: (i % 2) * 12, y: Math.floor(i / 2) * 22, w: 12, h: 22 },
    options: {
      view,
      dataKind: 'instantaneous',
      windowSeconds: 600,
      maxGapSeconds: 30,
      minCoverage: 0.8,
      calmThreshold: 0.5,
      sectorWidth: 10,
      inputUnit: 'm/s',
      displayUnit: 'm/s',
      showSpread: true,
    },
    fieldConfig: { defaults: {}, overrides: [] },
    targets: [{ refId: 'A', datasource, scenarioId: 'csv_content', csvContent: rows.join('\n') }],
  })),
};
mkdirSync('provisioning/dashboards', { recursive: true });
writeFileSync('provisioning/dashboards/example.json', JSON.stringify(dashboard));

const dwdSource = gunzipSync(readFileSync('tests/fixtures/dwd-01048.csv.gz'))
  .toString('utf8')
  .trim()
  .split('\n')
  .slice(1);
const dwdRows = [
  'time,speed,direction',
  ...dwdSource.map((line) => {
    const [, stamp, , speed, direction] = line.split(';').map((v) => v.trim());
    const time = Date.UTC(
      +stamp.slice(0, 4),
      +stamp.slice(4, 6) - 1,
      +stamp.slice(6, 8),
      +stamp.slice(8, 10),
      +stamp.slice(10, 12)
    );
    return `${new Date(time).toISOString()},${speed},${direction}`;
  }),
];
const dwdDashboard = {
  ...dashboard,
  uid: 'wind-over-time-dwd',
  title: 'Wind over Time · DWD Dresden-Klotzsche · reported 10-minute means',
  tags: ['DWD', 'CC BY 4.0'],
  time: { from: '2024-01-01T00:00:00Z', to: '2024-01-08T00:00:00Z' },
  panels: dashboard.panels.map((panel, i) => ({
    ...panel,
    title: `${titles[i]} · DWD reported 10-min means`,
    options: { ...panel.options, dataKind: 'reported', maxGapSeconds: 1800 },
    targets: [{ ...panel.targets[0], csvContent: dwdRows.join('\n') }],
  })),
};
writeFileSync('provisioning/dashboards/dwd.json', JSON.stringify(dwdDashboard));
