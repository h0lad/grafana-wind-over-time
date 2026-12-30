import React from 'react';
import type { ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { dateTime } from '@grafana/data';
import { WindHistoryPanel } from '../../../src/components/WindHistoryPanel';
import { WindHistoryPlot } from '../../../src/components/WindHistoryPlot';
import { DEFAULT_OPTIONS } from '../../../src/types';

jest.mock('@grafana/ui', () => ({ useTheme2: () => undefined }));
jest.mock('../../../src/components/WindHistoryPlot', () => ({
  WindHistoryPlot: jest.fn(() => <svg data-testid="mock-plot" />),
}));

const plot = WindHistoryPlot as jest.Mock;
const props = {
  data: {
    series: [
      {
        refId: 'A',
        length: 3,
        fields: [
          { name: 'time', type: 'time', config: {}, values: [0, 60000, 120000] },
          { name: 'speed', type: 'number', config: {}, values: [2, 4, 8] },
          { name: 'direction', type: 'number', config: {}, values: [0, 90, 180] },
        ],
      },
    ],
  },
  options: { ...DEFAULT_OPTIONS, view: 'colour' },
  width: 900,
  height: 600,
  timeRange: { from: dateTime(0), to: dateTime(120000) },
  onOptionsChange: jest.fn(),
} as unknown as ComponentProps<typeof WindHistoryPanel>;

beforeEach(() => {
  plot.mockImplementation(() => <svg data-testid="mock-plot" />);
  props.onOptionsChange = jest.fn();
});

it('uses the completed Grafana theme and updates controls without mutating speed limits', () => {
  render(<WindHistoryPanel {...props} />);
  expect(screen.getByTestId('mock-plot')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Display speed unit'), { target: { value: 'km/h' } });
  expect(props.onOptionsChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ displayUnit: 'km/h', speedColors: DEFAULT_OPTIONS.speedColors })
  );
  fireEvent.change(screen.getByLabelText('Speed color scale'), { target: { value: 'speedStops' } });
  expect(props.onOptionsChange).toHaveBeenLastCalledWith(expect.objectContaining({ colourScale: 'speedStops' }));
  fireEvent.change(screen.getByLabelText('Wind history view'), { target: { value: 'barbs' } });
  expect(props.onOptionsChange).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'barbs' }));
});

it('reports data errors and requests space without drawing misleading axes', () => {
  const { rerender } = render(
    <WindHistoryPanel {...props} options={{ ...DEFAULT_OPTIONS, inputUnit: 'bad' as never }} />
  );
  expect(screen.getByRole('alert')).toHaveTextContent('explicit speed unit');
  rerender(<WindHistoryPanel {...props} width={200} />);
  expect(screen.getByRole('status')).toHaveTextContent('Enlarge');
  expect(screen.queryByTestId('mock-plot')).not.toBeInTheDocument();
});

it.each([new Error(''), new Error('render fault'), 'non-error throw'])(
  'contains render failures, including empty error messages: %p',
  (failure) => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    plot.mockImplementation(() => {
      throw failure;
    });
    try {
      render(<WindHistoryPanel {...props} />);
      expect(screen.getByRole('alert')).toHaveTextContent('Wind over Time failed to render');
    } finally {
      log.mockRestore();
    }
  }
);

it('passes the dashboard time zone into the analysis', () => {
  plot.mockClear();
  render(<WindHistoryPanel {...props} timeZone="Europe/Berlin" />);
  expect(plot.mock.calls.at(-1)[0].analysis.timeZone).toBe('Europe/Berlin');
  render(<WindHistoryPanel {...props} timeZone="utc" />);
  expect(plot.mock.calls.at(-1)[0].analysis.timeZone).toBe('UTC');
});

it('passes an independent future range and boundary through the panel adapter', () => {
  plot.mockClear();
  render(
    <WindHistoryPanel
      {...props}
      options={{ ...DEFAULT_OPTIONS, forecastWindow: true, pastHours: 24, futureHours: 56 }}
    />
  );
  const rendered = plot.mock.calls.at(-1)[0];
  expect(rendered.forecastBoundary).toBe(0);
  expect(rendered.analysis.range).toEqual({ from: -24 * 3600000, to: 56 * 3600000 });
  expect(rendered.analysis.rows.at(-1).end).toBe(56 * 3600000);
  expect(rendered.analysis.rows.at(-1).state).toBe('missing');
});
