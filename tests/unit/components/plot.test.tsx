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
