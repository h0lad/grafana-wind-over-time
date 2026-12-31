import type { DataFrame } from '@grafana/data';
import { analyze } from '../../../src/model/pipeline';
import React from 'react';
import { render, screen } from '@testing-library/react';
import type { Analysis, View, Window } from '../../../src/types';
import { DEFAULT_OPTIONS } from '../../../src/types';
import { WindHistoryPlot } from '../../../src/components/WindHistoryPlot';

const theme = {
  background: '#181b20',
  foreground: '#eee',
  secondary: '#aab',
  grid: '#445',
  blue: '#8bf',
  amber: '#db8',
};
const row: Window = {
  start: 0,
  end: 1000,
  time: 1000,
  speed: 50,
  direction: 355,
  sd: 12,
  state: 'wind',
  resultant: 0.95,
  speedCoverage: 1,
  directionCoverage: 1,
  calmFraction: 0,
  sectors: [{ lower: 350, upper: 360, speed: 50, duration: 1000 }],
};
const analysis: Analysis = {
  rows: [row],
  options: DEFAULT_OPTIONS,
  range: { from: 0, to: 2000 },
  gap: 1000,
  rejected: 0,
  partial: false,
  windowSeconds: DEFAULT_OPTIONS.windowSeconds,
  timeZone: 'UTC',
};

it.each(['colour', 'aligned', 'sectors', 'barbs'] as View[])(
  'renders %s with explicit axes and no malformed SVG coordinates',
  (view) => {
    const { container } = render(
      <WindHistoryPlot analysis={analysis} width={900} height={500} theme={theme} view={view} />
    );
    expect(screen.getByTestId('wind-history-plot')).toHaveAttribute('data-view', view);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined\)/);
    expect(container.textContent).toContain('Time (UTC)');
    expect(container.querySelector('desc')?.textContent).toContain('Time runs upward');
  }
);

it('requires raw observations for the sector distribution', () => {
  render(
    <WindHistoryPlot
      analysis={{ ...analysis, options: { ...DEFAULT_OPTIONS, dataKind: 'reported' } }}
      width={900}
      height={500}
      theme={theme}
      view="sectors"
    />
  );
  expect(screen.getByRole('status')).toHaveTextContent('cannot be recovered');
});

it('requests more panel space instead of overlapping its scales', () => {
  render(<WindHistoryPlot analysis={analysis} width={300} height={200} theme={theme} view="aligned" />);
  expect(screen.getByRole('status')).toHaveTextContent('Enlarge');
});

it('isolates SVG definitions across multiple panel instances', () => {
  const { container } = render(
    <>
      <WindHistoryPlot analysis={analysis} width={900} height={500} theme={theme} view="colour" />
      <WindHistoryPlot analysis={analysis} width={900} height={500} theme={theme} view="colour" />
    </>
  );
  const ids = [...container.querySelectorAll('[id]')].map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
});

it('retains the sector distribution when the circular mean is undefined', () => {
  const { container } = render(
    <WindHistoryPlot
      analysis={{ ...analysis, rows: [{ ...row, state: 'undefined', direction: null, sd: null }] }}
      width={900}
      height={500}
      theme={theme}
      view="sectors"
    />
  );
  expect(container.querySelector('rect > title')?.textContent).toContain('Conditional mean speed');
});

it.each(['colour', 'aligned', 'sectors'] as View[])(
  'keeps %s point positions and colours invariant when speed units change',
  (view) => {
    const { container, rerender } = render(
      <WindHistoryPlot analysis={analysis} width={900} height={500} theme={theme} view={view} />
    );
    const geometry = () =>
      [...container.querySelectorAll('circle,line,rect')].map((e) =>
        [...e.attributes].filter((a) => !['clip-path', 'id'].includes(a.name)).map((a) => [a.name, a.value])
      );
    const before = geometry();
    rerender(
      <WindHistoryPlot
        analysis={{ ...analysis, options: { ...DEFAULT_OPTIONS, displayUnit: 'km/h' } }}
        width={900}
        height={500}
        theme={theme}
        view={view}
      />
    );
    expect(geometry()).toEqual(before);
    expect(container.textContent).toContain('km/h');
    expect(container.textContent).toContain('180.00 km/h');
  }
);

it('changes both data colours and colour-bar stops when a palette changes', () => {
  const { container, rerender } = render(
    <WindHistoryPlot analysis={analysis} width={900} height={500} theme={theme} view="sectors" />
  );
  const initial = container.querySelector('rect > title')!.parentElement!.getAttribute('fill');
  rerender(
    <WindHistoryPlot
      analysis={{ ...analysis, options: { ...DEFAULT_OPTIONS, colourScale: 'viridis' } }}
      width={900}
      height={500}
      theme={theme}
      view="sectors"
    />
  );
  expect(container.querySelector('rect > title')!.parentElement!.getAttribute('fill')).not.toBe(initial);
  expect(container.querySelector('stop')).toHaveAttribute('stop-color', '#440154');
});

it('keeps a finite speed axis when converting an extreme reported value near floating-point limits', () => {
  const r = { ...row, speed: 4e307, sectors: [] };
  const { container } = render(
    <WindHistoryPlot
      analysis={{ ...analysis, rows: [r], options: { ...DEFAULT_OPTIONS, dataKind: 'reported', displayUnit: 'km/h' } }}
      width={900}
      height={500}
      theme={theme}
      view="aligned"
    />
  );
  expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
});

it('preserves SI geometry across units even at the floating-point representability boundary', () => {
  const r = { ...row, speed: 4e307, sd: null, resultant: null, sectors: [] };
  const a = { ...analysis, rows: [r], options: { ...DEFAULT_OPTIONS, dataKind: 'reported' as const } };
  const { container, rerender } = render(
    <WindHistoryPlot analysis={a} width={900} height={500} theme={theme} view="aligned" />
  );
  const points = () =>
    [...container.querySelectorAll('circle')].map((e) => [e.getAttribute('cx'), e.getAttribute('cy')]);
  const before = points();
  rerender(
    <WindHistoryPlot
      analysis={{ ...a, options: { ...a.options, displayUnit: 'km/h' } }}
      width={900}
      height={500}
      theme={theme}
      view="aligned"
    />
  );
  expect(points()).toEqual(before);
  expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
});

it('labels the time axis and tooltips in the dashboard zone and marks an automatic window', () => {
  const { container } = render(
    <WindHistoryPlot
      analysis={{
        ...analysis,
        timeZone: 'Europe/Berlin',
        windowSeconds: 1800,
        range: { from: Date.UTC(2026, 6, 18), to: Date.UTC(2026, 6, 18, 6) },
        rows: [
          {
            ...row,
            start: Date.UTC(2026, 6, 18),
            end: Date.UTC(2026, 6, 18, 0, 30),
            time: Date.UTC(2026, 6, 18, 0, 15),
          },
        ],
      }}
      width={900}
      height={500}
      theme={theme}
      view="colour"
    />
  );
  expect(container.textContent).toContain('Time (Europe/Berlin)');
  expect(container.textContent).toContain('30 min (auto) circular mean');
  expect(container.textContent).toContain('18 Jul 2026 02:00:00 – 18 Jul 2026 02:30:00 (Europe/Berlin)');
  expect(container.textContent).toContain('02:00');
  expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
});

it.each(['colour', 'aligned', 'sectors', 'barbs'] as View[])(
  'marks the forecast boundary inside the %s time axis',
  (view) => {
    const { rerender } = render(
      <WindHistoryPlot analysis={analysis} width={900} height={500} theme={theme} view={view} forecastBoundary={600} />
    );
    const line = screen.getByTestId('forecast-boundary');
    expect(line.getAttribute('y1')).toBe(line.getAttribute('y2'));
    expect(screen.getByText(/Prognosestart/)).toBeInTheDocument();
    rerender(<WindHistoryPlot analysis={analysis} width={900} height={500} theme={theme} view={view} />);
    expect(screen.queryByTestId('forecast-boundary')).not.toBeInTheDocument();
  }
);

it.each(['reported', 'instantaneous'] as const)(
  'leaves missing %s speeds blank while retaining genuine calm zeros',
  (dataKind) => {
    const speeds = [5, 5, null, 5, 0, 5];
    const a: Analysis = {
      ...analysis,
      options: { ...DEFAULT_OPTIONS, dataKind },
      range: { from: 0, to: 6000 },
      rows: speeds.map((speed, i) => ({
        ...row,
        time: i * 1000,
        start: i * 1000,
        end: i * 1000,
        speed,
        state: speed === null ? 'missing' : speed === 0 ? 'calm' : 'wind',
        direction: speed === null || speed === 0 ? null : 90,
        sectors: [],
      })),
    };
    render(<WindHistoryPlot analysis={a} width={900} height={500} theme={theme} view="aligned" />);
    const speedLayer = screen.getByText('Speed (m/s)').closest('g')!;
    const points = [...speedLayer.querySelectorAll('circle')];
    const lines = [...speedLayer.querySelectorAll('line[stroke="#db8"]')];
    expect(points).toHaveLength(5);
    expect(lines).toHaveLength(3);
    expect(points[3].querySelector('title')?.textContent).toContain('Speed: 0.00 m/s');
    const zeroX = Number(points[3].getAttribute('cx'));
    expect(points.filter((p) => Number(p.getAttribute('cx')) === zeroX)).toHaveLength(1);
    const missingY = (Number(points[1].getAttribute('cy')) + Number(points[2].getAttribute('cy'))) / 2;
    expect(
      lines.every((l) => Number(l.getAttribute('y1')) !== missingY && Number(l.getAttribute('y2')) !== missingY)
    ).toBe(true);
    expect(lines.some((l) => Number(l.getAttribute('y1')) > missingY && Number(l.getAttribute('y2')) < missingY)).toBe(
      false
    );
  }
);

describe('sector duration over twelve hours', () => {
  const hour = 3600000;
  const from = Date.UTC(2026, 11, 30);
  function simulate(
    directions: Array<number | null>,
    speeds: number[],
    clip = 0,
    options: Partial<Analysis['options']> = {}
  ) {
    const times = Array.from({ length: 720 }, (_, minute) => from + minute * 60000);
    const frame = {
      refId: 'A',
      length: times.length,
      fields: [
        { name: 'time', type: 'time', config: {}, values: times },
        {
          name: 'direction',
          type: 'number',
          config: {},
          values: times.map((_, i) => directions[i % directions.length]),
        },
        { name: 'speed', type: 'number', config: {}, values: times.map((_, i) => speeds[i % speeds.length]) },
      ],
    } as DataFrame;
    const range = { from: from + clip, to: from + 12 * hour };
    const result = analyze([frame], { ...DEFAULT_OPTIONS, windowSeconds: 3600, maxGapSeconds: 60, ...options }, range, {
      now: range.to,
      timeZone: 'UTC',
    });
    const { container } = render(
      <WindHistoryPlot analysis={result} width={900} height={500} theme={theme} view="sectors" />
    );
    const blocks = Array.from(container.querySelectorAll('rect')).filter((el) => el.textContent?.includes('Sector:'));
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    expect(screen.getByText('Time in sector')).toBeInTheDocument();
    return { blocks, rows: result.rows };
  }

  it('keeps S and SW separate even when every hourly mean points SSW', () => {
    const { rows, blocks } = simulate([180, 225], [5]);
    expect(rows).toHaveLength(12);
    expect(blocks).toHaveLength(24);
    rows.forEach((row) => expect(row.direction).toBeCloseTo(202.5));
    for (const block of blocks) {
      expect(block).toHaveAttribute('fill-opacity', '1');
      expect(Number(block.getAttribute('width'))).toBeCloseTo(((900 - 92 - 85) * 5) / 90);
      expect(block).toHaveTextContent('1800.0 s (50.0% of window)');
    }
  });

  it('keeps a one-minute SW excursion visible beside 59 minutes of S at the same speed', () => {
    const { blocks } = simulate([...Array(59).fill(180), 225], [5]);
    expect(blocks[0].getAttribute('fill')).toBe(blocks[1].getAttribute('fill'));
    expect(Number(blocks[0].getAttribute('width'))).toBeCloseTo(((((900 - 92 - 85) * 10) / 90) * 59) / 60);
    expect(Number(blocks[1].getAttribute('width'))).toBe(1.5);
    expect(blocks[1]).toHaveTextContent('60.0 s (1.7% of window)');
  });

  it('uses the clipped window and excludes calm, invalid and missing samples from sector durations', () => {
    const { blocks } = simulate(
      [359, 360, 359, 360, 359, 360, 359, null, 359, 360],
      [5, 5, 5, 5, 5, 5, 5, 5, 0, NaN],
      hour / 2
    );
    expect(blocks).toHaveLength(24);
    expect(blocks[0]).toHaveTextContent('Sector: [0°, 10°)');
    expect(blocks[0]).toHaveTextContent('540.0 s (30.0% of window)');
    expect(blocks[1]).toHaveTextContent('720.0 s (40.0% of window)');
    expect(blocks[2]).toHaveTextContent('1080.0 s (30.0% of window)');
  });

  it('leaves insufficiently covered windows blank', () => {
    expect(simulate([180, 225], [5, Infinity]).blocks).toHaveLength(0);
  });

  it('can retain the former fixed-axis opacity encoding', () => {
    const { blocks } = simulate([180, 225], [5], 0, { adaptiveAxis: false, durationEncoding: 'opacity' });
    expect(Number(blocks[0].getAttribute('fill-opacity'))).toBeCloseTo(0.6);
    expect(Number(blocks[0].getAttribute('width'))).toBeCloseTo(((900 - 92 - 85) * 10) / 360);
  });

  it('draws a continuous north crossing on the fitted axis but breaks at a data gap', () => {
    const directions = Array.from({ length: 720 }, (_, i) => (i < 60 ? 359 : i < 120 ? 1 : i < 180 ? null : 2));
    simulate(directions, [5], 0, { sectorMean: true, showConcentration: true });
    const line = screen.getByTestId('sector-mean').getAttribute('d')!;
    expect(line.match(/M/g)).toHaveLength(2);
    expect(line.match(/L/g)).toHaveLength(9);
    expect(screen.getByTestId('concentration').querySelectorAll('line')).toHaveLength(11);
  });

  it('preserves opposite winds without drawing a false mean or spread', () => {
    const { blocks } = simulate([0, 180], [5], 0, { sectorMean: true, sectorSpread: true, showConcentration: true });
    expect(blocks).toHaveLength(24);
    expect(screen.getByTestId('sector-mean')).toHaveAttribute('d', '');
    expect(screen.queryByTestId('sector-spread')).toBeNull();
    expect(screen.getByTestId('concentration')).toHaveTextContent('R = 0.000');
  });

  it('caps the color without losing the underlying speed or hiding overflow', () => {
    const { blocks } = simulate([180, 225], [5, 20], 0, { speedMaximum: 5, sectorMean: true, sectorSpread: true });
    expect(blocks[0].getAttribute('fill')).toEqual(blocks[1].getAttribute('fill'));
    expect(blocks[1]).toHaveTextContent('20.00 m/s');
    expect(blocks[1]).toHaveTextContent('Above color scale');
    expect(screen.getAllByTestId('speed-overflow')).toHaveLength(12);
    expect(screen.getByTestId('sector-spread')).toBeInTheDocument();
  });
});
