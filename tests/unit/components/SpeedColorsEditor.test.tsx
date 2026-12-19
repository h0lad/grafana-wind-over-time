import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import React, { useState } from 'react';
import { SpeedColorsEditor, SpeedColorValueEditor } from '../../../src/components/SpeedColorsEditor';
import { DEFAULT_SPEED_COLORS, colorPreset } from '../../../src/model/speedColors';

jest.mock('@grafana/ui', () => ({
  useTheme2: () => undefined,
  ColorPicker: ({ color, onChange }: { color: string; onChange: (color: string) => void }) => (
    <input aria-label={`Color ${color}`} value={color} onChange={(event) => onChange(event.target.value)} />
  ),
}));

function editor(value: unknown = DEFAULT_SPEED_COLORS) {
  const onChange = jest.fn();
  function Harness() {
    const [current, setCurrent] = useState(value);
    return (
      <SpeedColorsEditor
        {...({
          value: current,
          onChange: (next: unknown) => {
            onChange(next);
            setCurrent(next);
          },
        } as ComponentProps<typeof SpeedColorsEditor>)}
      />
    );
  }
  render(<Harness />);
  return onChange;
}

it('switches editing units without changing stored physical limits', () => {
  const onChange = editor();
  fireEvent.change(screen.getByLabelText('Color limit unit'), { target: { value: 'km/h' } });
  expect(screen.getByLabelText('Lower speed limit 9')).toHaveValue(61.92);
  fireEvent.change(screen.getByLabelText('Color limit unit'), { target: { value: 'bft' } });
  expect(screen.getByLabelText('Lower speed limit 9')).toHaveValue(8);
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Add color stop' })).toBeDisabled();
});

it('edits individual colors and keeps limits stable', () => {
  const onChange = editor();
  fireEvent.change(screen.getByLabelText(`Color ${DEFAULT_SPEED_COLORS[8].color}`), { target: { value: '#123456' } });
  const result = onChange.mock.calls.at(-1)![0];
  expect(result[8]).toEqual({ from: 17.2, color: '#123456' });
  expect(result.map((stop: { from: number }) => stop.from)).toEqual(DEFAULT_SPEED_COLORS.map((stop) => stop.from));
});

it('keeps the previous valid configuration active while limits are incomplete, duplicated or descending', () => {
  const onChange = editor(colorPreset('gradient'));
  fireEvent.change(screen.getByLabelText('Lower speed limit 2'), { target: { value: '' } });
  expect(screen.getByRole('alert')).toHaveTextContent('last valid palette');
  expect(screen.getByLabelText('Lower speed limit 2')).toHaveValue(null);
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Lower speed limit 2'), { target: { value: '0' } });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Lower speed limit 2'), { target: { value: '12' } });
  expect(onChange).toHaveBeenLastCalledWith([
    { from: 0, color: '#84b9f3' },
    { from: 12, color: '#8e2679' },
  ]);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('applies presets, adds and removes limits, and protects the base limit', () => {
  const onChange = editor(null);
  expect(screen.getAllByTestId('speed-color-stop')).toHaveLength(13);
  expect(screen.getByLabelText('Lower speed limit 1')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Color preset'), { target: { value: 'gale' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onChange).toHaveBeenLastCalledWith(colorPreset('gale'));
  expect(screen.getAllByTestId('speed-color-stop')).toHaveLength(5);
  fireEvent.click(screen.getByRole('button', { name: 'Add color stop' }));
  expect(onChange.mock.calls.at(-1)![0].at(-1)).toEqual({ from: 37.7, color: '#8e2679' });
  fireEvent.click(screen.getByRole('button', { name: 'Remove color stop 6' }));
  expect(onChange).toHaveBeenLastCalledWith(colorPreset('gale'));
  expect(screen.getByRole('button', { name: 'Remove color stop 1' })).toBeDisabled();
});

it('converts edited speed values to m/s and disables Beaufort editing for arbitrary limits', () => {
  const onChange = editor(colorPreset('gradient'));
  fireEvent.change(screen.getByLabelText('Color limit unit'), { target: { value: 'km/h' } });
  fireEvent.change(screen.getByLabelText('Lower speed limit 2'), { target: { value: '72' } });
  expect(onChange.mock.calls.at(-1)![0][1].from).toBe(20);
  expect(screen.getByRole('option', { name: 'Beaufort' })).toBeDisabled();
});

it('adds a Beaufort boundary and respects the maximum number of stops', () => {
  const onChange = editor([
    { from: 0, color: '#000000' },
    { from: 17.2, color: '#ffffff' },
  ]);
  fireEvent.change(screen.getByLabelText('Color limit unit'), { target: { value: 'bft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add color stop' }));
  expect(onChange.mock.calls.at(-1)![0].at(-1).from).toBe(20.8);
  fireEvent.change(screen.getByLabelText('Lower speed limit 2'), { target: { value: '7' } });
  expect(onChange.mock.calls.at(-1)![0][1].from).toBe(13.9);
});

it('disables adding rows at sixteen limits', () => {
  editor(Array.from({ length: 16 }, (_, from) => ({ from, color: '#123456' })));
  expect(screen.getByRole('button', { name: 'Add color stop' })).toBeDisabled();
});

it('edits exact hex colors directly and rejects incomplete color text', () => {
  const onChange = editor();
  fireEvent.change(screen.getByLabelText('Color hex 9'), { target: { value: '#12' } });
  expect(screen.getByRole('alert')).toHaveTextContent('last valid palette');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Color hex 9'), { target: { value: '#123456' } });
  expect(onChange.mock.calls.at(-1)![0][8]).toEqual({ from: 17.2, color: '#123456' });
});

it('reflects externally restored palettes while preserving invalid edits locally', () => {
  const props = { value: colorPreset('gradient'), onChange: jest.fn() } as unknown as ComponentProps<
    typeof SpeedColorsEditor
  >;
  const { rerender } = render(<SpeedColorsEditor {...props} />);
  fireEvent.change(screen.getByLabelText('Color hex 2'), { target: { value: 'bad' } });
  expect(screen.getByRole('alert')).toBeInTheDocument();
  rerender(<SpeedColorsEditor {...props} value={colorPreset('gale')} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getAllByTestId('speed-color-stop')).toHaveLength(5);
});

it('supports explicit endpoint hex entry, picker changes and external undo', () => {
  const onChange = jest.fn();
  const props = { value: '#112233', onChange } as unknown as ComponentProps<typeof SpeedColorValueEditor>;
  const { rerender } = render(<SpeedColorValueEditor {...props} />);
  fireEvent.change(screen.getByLabelText('Hex color'), { target: { value: '#12' } });
  expect(screen.getByRole('alert')).toHaveTextContent('last valid color');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Hex color'), { target: { value: '#aabbcc' } });
  expect(onChange).toHaveBeenLastCalledWith('#aabbcc');
  fireEvent.change(screen.getByLabelText('Color #aabbcc'), { target: { value: '#445566' } });
  expect(onChange).toHaveBeenLastCalledWith('#445566');
  rerender(<SpeedColorValueEditor {...props} value="#ffffff" />);
  expect(screen.getByLabelText('Hex color')).toHaveValue('#ffffff');
  rerender(<SpeedColorValueEditor {...props} item={{ id: 'paletteLow', name: 'Low speed color' } as never} />);
  expect(screen.getByLabelText('Low speed color')).toHaveAttribute('id', 'paletteLow');
});
