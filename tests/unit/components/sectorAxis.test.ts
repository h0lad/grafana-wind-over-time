import { compassTicks, fullCircle, project, sectorAxis, speedTicks } from '../../../src/components/sectorAxis';
import { validate } from '../../../src/model/options';
import type { Window } from '../../../src/types';

function bins(angles: number[], width = 10) {
  return [{ sectors: angles.map((lower) => ({ lower, upper: lower + width, speed: 5, duration: 100 })) }] as Window[];
}

it('fits across north and preserves the full extent of every occupied bin', () => {
  const axis = sectorAxis(bins([350, 0, 10]), 10);
  expect(axis.span).toBeLessThan(100);
  expect(project(1, axis) - project(359, axis)).toBe(2);
  expect(compassTicks(axis, 400).filter((t) => t.label === 'N')).toHaveLength(1);
  expect(sectorAxis([], 10)).toEqual(fullCircle);
  expect(sectorAxis(bins([0, 90, 180, 270], 90), 90)).toEqual(fullCircle);
});

it.each([5, 10, 15, 20, 30, 45, 90])('keeps every %i degree sector visible across the seam', (width) => {
  for (let start = 0; start < 360; start += width) {
    for (let count = 1; count <= 360 / width; count++) {
      const angles = Array.from({ length: count }, (_, i) => (start + i * width) % 360);
      const axis = sectorAxis(bins(angles, width), width);
      const centers = angles.map((a) => project(a + width / 2, axis));
      expect(Math.min(...centers) - width / 2).toBeGreaterThanOrEqual(axis.start);
      expect(Math.max(...centers) + width / 2).toBeLessThanOrEqual(axis.start + axis.span);
    }
  }
});

it('adapts labels and gives the speed legend readable ticks', () => {
  expect([160, 400, 850].map((w) => compassTicks(fullCircle, w).length)).toEqual([5, 9, 17]);
  expect(speedTicks(5, 280)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(speedTicks(20, 280)).toEqual([0, 5, 10, 15, 20]);
  expect(speedTicks(1.5e308, 300).every(Number.isFinite)).toBe(true);
});

it.each([-1, Infinity, NaN, Number.MAX_VALUE])('rejects invalid speed maximum %p', (speedMaximum) => {
  expect(() => validate({ speedMaximum })).toThrow();
});

it('keeps an enabled mean visible when it lands inside the largest unoccupied arc', () => {
  const rows = bins([0, 120, 240]);
  rows[0].direction = 60;
  expect(sectorAxis(rows, 10).span).toBeLessThan(360);
  expect(sectorAxis(rows, 10, true)).toEqual(fullCircle);
});
