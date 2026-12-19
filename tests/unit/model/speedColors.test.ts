import {
  BEAUFORT_LIMITS,
  COLOR_UNIT_SCALE,
  DEFAULT_SPEED_COLORS,
  colorPreset,
  configuredSpeedColor,
  speedColorGradient,
  speedFromColorUnit,
  speedInColorUnit,
  validSpeedColors,
} from '../../../src/model/speedColors';

const stops = [
  { from: 0, color: '#000000' },
  { from: 10, color: '#ffffff' },
];

it.each(['strength', 'blue', 'gale', 'gradient'])('provides a valid, independent %s preset', (preset) => {
  const first = colorPreset(preset);
  expect(validSpeedColors(first)).toBe(true);
  expect(first).not.toBe(colorPreset(preset));
  expect(first.at(-1)!.from).toBe(32.7);
});

it('keeps every Beaufort force separately configurable, including force 12 and beyond', () => {
  expect(DEFAULT_SPEED_COLORS.map((stop) => stop.from)).toEqual(BEAUFORT_LIMITS);
  expect(new Set(DEFAULT_SPEED_COLORS.map((stop) => stop.color)).size).toBe(13);
  expect(configuredSpeedColor(80, DEFAULT_SPEED_COLORS, 'steps')).toBe('#8e2679');
});

it.each([
  null,
  {},
  [],
  [stops[0]],
  [{ from: 1, color: '#000000' }, stops[1]],
  [{ from: 0, color: 'red' }, stops[1]],
  [
    { from: 0, color: '#000000' },
    { from: NaN, color: '#ffffff' },
  ],
  [
    { from: 0, color: '#000000' },
    { from: 0, color: '#ffffff' },
  ],
  [{ from: 0, color: '#000000' }, null],
  Array.from({ length: 17 }, (_, from) => ({ from, color: '#ffffff' })),
])('rejects malformed or ambiguous limits: %p', (value) => {
  expect(validSpeedColors(value)).toBe(false);
});

it.each([
  [-1, '#000000'],
  [0, '#000000'],
  [9.999, '#000000'],
  [10, '#ffffff'],
  [100, '#ffffff'],
  [Infinity, '#ffffff'],
  [NaN, '#000000'],
])('uses inclusive lower limits at %p', (speed, expected) => {
  expect(configuredSpeedColor(speed as number, stops, 'steps')).toBe(expected);
});

it('interpolates perceptually in Oklab and clamps outside the configured domain', () => {
  expect(configuredSpeedColor(0, stops, 'gradient')).toBe('#000000');
  expect(configuredSpeedColor(10, stops, 'gradient')).toBe('#ffffff');
  expect(configuredSpeedColor(20, stops, 'gradient')).toBe('#ffffff');
  expect(configuredSpeedColor(5, stops, 'gradient')).toBe('#636363');
});

it('draws exact discontinuities in the color bar, including a limit equal to the scale maximum', () => {
  expect(speedColorGradient(stops, 'steps', 20)).toEqual([
    { offset: 0, color: '#000000' },
    { offset: 0.5, color: '#000000' },
    { offset: 0.5, color: '#ffffff' },
    { offset: 1, color: '#ffffff' },
  ]);
  expect(speedColorGradient(stops, 'steps', 10)).toEqual([
    { offset: 0, color: '#000000' },
    { offset: 1, color: '#000000' },
    { offset: 1, color: '#ffffff' },
    { offset: 1, color: '#ffffff' },
  ]);
  expect(speedColorGradient(stops, 'steps', 5)).toEqual([
    { offset: 0, color: '#000000' },
    { offset: 1, color: '#000000' },
  ]);
  const ramp = speedColorGradient(stops, 'gradient', 10);
  expect(ramp).toHaveLength(256);
  expect(ramp[0]).toEqual({ offset: 0, color: '#000000' });
  expect(ramp.at(-1)).toEqual({ offset: 1, color: '#ffffff' });
});

it.each(Object.keys(COLOR_UNIT_SCALE) as Array<keyof typeof COLOR_UNIT_SCALE>)(
  'converts %s without changing physical limits',
  (unit) => {
    for (const speed of BEAUFORT_LIMITS) {
      expect(speedFromColorUnit(speedInColorUnit(speed, unit), unit)).toBeCloseTo(speed, 12);
    }
  }
);

it('uses integer Beaufort limits rather than treating force as a linear speed unit', () => {
  BEAUFORT_LIMITS.forEach((speed, force) => {
    expect(speedInColorUnit(speed, 'bft')).toBe(force);
    expect(speedFromColorUnit(force, 'bft')).toBe(speed);
  });
  expect(speedInColorUnit(80, 'bft')).toBe(12);
});
