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

it('fits history and forecast when Grafana Last or the configured horizon changes', () => {
  const hour = 3600000;
  const end = Date.UTC(2026, 0, 1);
  const times = Array.from({ length: 14 * 24 + 12 }, (_, i) => end + (i - 14 * 24) * hour);
  const series = {
    ...props.data.series[0],
    length: times.length,
    fields: props.data.series[0].fields.map((field, i) => ({
      ...field,
      values: i === 0 ? times : times.map(() => (i === 1 ? 4 : 180)),
    })),
  };
  const data = { ...props.data, series: [series] };
  const panel = (hours: number, futureHours: number, forecastWindow = true) => (
    <WindHistoryPanel
      {...props}
      data={data}
      options={{ ...DEFAULT_OPTIONS, forecastWindow, futureHours, windowSeconds: 3600, maxGapSeconds: 3600 }}
      timeRange={{ from: dateTime(end - hours * hour), to: dateTime(end), raw: { from: `now-${hours}h`, to: 'now' } }}
    />
  );
  const { rerender } = render(panel(30 * 24, 56));
  const rendered = () => plot.mock.calls.at(-1)[0];
  expect(rendered().analysis.range).toEqual({ from: end - 14 * 24 * hour, to: end + 12 * hour });
  expect(rendered().forecastBoundary).toBe(end);
  rerender(panel(6, 56));
  expect(rendered().analysis.range).toEqual({ from: end - 6 * hour, to: end + 12 * hour });
  rerender(panel(6, 4));
  expect(rendered().analysis.range).toEqual({ from: end - 6 * hour, to: end + 4 * hour });
  expect(rendered().analysis.rows).toHaveLength(10);
  rerender(panel(30 * 24, 4, false));
  expect(rendered().analysis.range).toEqual({ from: end - 14 * 24 * hour, to: end });
  expect(rendered().forecastBoundary).toBeUndefined();
});

it('shows an explicit empty state outside the available dates', () => {
  render(
    <WindHistoryPanel
      {...props}
      timeRange={{ from: dateTime(300000), to: dateTime(600000), raw: { from: 'now-5m', to: 'now' } }}
    />
  );
  expect(screen.getByRole('status')).toHaveTextContent('No usable wind data');
  expect(screen.queryByTestId('mock-plot')).toBeNull();
});

it('recovers the view selector when gust reports and ordinary wind are not both available', () => {
  const options = { ...DEFAULT_OPTIONS, speedField: 'absent', gustField: 'speed' };
  const { rerender } = render(<WindHistoryPanel {...props} options={options} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show gust reports' }));
  expect(props.onOptionsChange).toHaveBeenLastCalledWith({ ...options, view: 'gusts' });
  rerender(<WindHistoryPanel {...props} options={{ ...options, view: 'gusts' }} />);
  expect(screen.getByRole('button', { name: 'Download gust reports as CSV' })).toBeInTheDocument();
  rerender(<WindHistoryPanel {...props} options={{ ...options, view: 'gusts', gustField: 'absent' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Show wind' }));
  expect(props.onOptionsChange).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'colour' }));
});
