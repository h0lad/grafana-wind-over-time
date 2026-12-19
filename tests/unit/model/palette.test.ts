import { COLOUR_SCALES, DEFAULT_OPTIONS } from '../../../src/types';
import { colourGradient, colourStops, speedColour } from '../../../src/components/palette';
import { validate } from '../../../src/model/options';

it.each([
  ['cividis', '#00224e', '#fee838'],
  ['viridis', '#440154', '#fde725'],
  ['magma', '#000004', '#fcfdbf'],
  ['inferno', '#000004', '#fcffa4'],
] as const)('uses the original complete %s palette with increasing lightness', (scale, first, last) => {
  const colours = colourStops(scale);
  expect(colours).toHaveLength(256);
  expect(speedColour(0, 10, scale)).toBe(first);
  expect(speedColour(10, 10, scale)).toBe(last);
  expect(speedColour(-1, 10, scale)).toBe(first);
  expect(speedColour(11, 10, scale)).toBe(last);
  const luminance = (hex: string) => {
    const linear = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  for (let i = 1; i < colours.length; i++) {
    expect(luminance(colours[i]) - luminance(colours[i - 1])).toBeGreaterThan(-0.0005);
  }
});

it('keeps existing dashboards on cividis and rejects an unknown colour scale', () => {
  expect(validate({}).colourScale).toBe('cividis');
  expect(() => validate({ colourScale: 'jet' as never })).toThrow('sequential');
  expect(COLOUR_SCALES).toHaveLength(5);
});

it.each(['steps', 'gradient'] as const)(
  'keeps user %s colors tied to physical speed rather than visible maximum',
  (mode) => {
    const options = {
      ...DEFAULT_OPTIONS,
      colourScale: 'speedStops' as const,
      speedColorInterpolation: mode,
      speedColors: [
        { from: 0, color: '#000000' },
        { from: 10, color: '#ffffff' },
      ],
    };
    for (const maximum of [1, 10, 1000])
      {expect(speedColour(5, maximum, 'speedStops', options)).toBe(mode === 'steps' ? '#000000' : '#636363');}
    expect(colourGradient('speedStops', 20, options).at(-1)).toEqual({ offset: 1, color: '#ffffff' });
    expect(() => validate({ ...options, speedColors: [] })).toThrow('speed color limits');
    expect(() => validate({ ...options, speedColorInterpolation: 'bad' as never })).toThrow('color mapping');
  }
);
