import React, { useMemo, useRef } from 'react';
import type { GrafanaTheme2, PanelProps } from '@grafana/data';
import { useSafeTheme } from './theme';
import type { Analysis, ColourScale, Options, SpeedUnit, View, Window } from '../types';
import { COLOUR_SCALES, SPEED_UNITS, VIEWS } from '../types';
import { analyze } from '../model/pipeline';
import { forecastRange } from '../model/forecastRange';
import { displaySpeed } from '../model/observations';
import { WindHistoryPlot } from './WindHistoryPlot';
import type { PlotTheme } from './WindHistoryPlot';

interface ControlsProps {
  options: Options;
  stacked: boolean;
  colours: PlotTheme;
  button: React.CSSProperties;

  onOptionsChange: (options: Options) => void;
  onCsv: () => void;
  onSvg: () => void;
}

function csvHeader(unit: SpeedUnit): string[] {
  return [
    'start_utc',
    'end_utc',
    'state',
    `scalar_speed_${unit}`,
    'direction_from_true_north_deg',
    'circular_sd_deg',
    'resultant_length',
    'speed_coverage',
    'direction_coverage_of_noncalm',
    'calm_fraction_of_support',
  ];
}

function download(content: string, type: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;

  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function panelTheme(theme: GrafanaTheme2): PlotTheme {
  return {
    background: theme.colors.background.primary,
    foreground: theme.colors.text.primary,
    secondary: theme.colors.text.secondary,
    grid: theme.colors.border.weak,
    blue: theme.colors.primary.main,
    amber: theme.colors.warning.text,
    fontFamily: theme.typography.fontFamily,
  };
}

function buttonStyle(theme: GrafanaTheme2, colours: PlotTheme): React.CSSProperties {
  return {
    color: colours.foreground,
    background: theme.colors.background.secondary,
    border: `1px solid ${colours.grid}`,
    borderRadius: 4,
    padding: '4px 8px',
    fontFamily: theme.typography.fontFamily,
    fontSize: 12,
    lineHeight: '20px',
    height: 30,
    boxSizing: 'border-box',
    cursor: 'pointer',
  };
}

function csvRow(row: Window, unit: SpeedUnit, gusts: boolean): string {
  const values = [
    new Date(row.start).toISOString(),
    new Date(row.end).toISOString(),
    row.state,
    row.speed === null ? '' : displaySpeed(row.speed, unit),
    row.direction ?? '',
    row.sd ?? '',
    row.resultant ?? '',
    row.speedCoverage ?? '',
    row.directionCoverage ?? '',
    row.calmFraction ?? '',
  ];

  if (gusts) {
    values.push(
      row.gust ? displaySpeed(row.gust.speed, unit) : '',
      row.gust ? new Date(row.gust.time).toISOString() : ''
    );
  }
  return values.join(',');
}

function csvContent(analysis: Analysis): string {
  const unit = analysis.options.displayUnit;
  if (analysis.options.view === 'gusts') {
    return [
      ['report_utc', `gust_speed_${unit}`, 'gust_from_true_north_deg'].join(','),
      ...analysis.rows.map((row) =>
        [
          new Date(row.time).toISOString(),
          Number(displaySpeed(row.speed!, unit).toPrecision(15)),
          row.direction ?? '',
        ].join(',')
      ),
    ].join('\r\n');
  }
  const gusts = analysis.options.showGustPeaks;
  const fields = csvHeader(unit);
  if (gusts) {
    fields.push(`peak_gust_${unit}`, 'gust_report_utc');
  }
  const header = fields.join(',');
  const lines = analysis.rows.map((row) => csvRow(row, unit, gusts));

  return [header, ...lines].join('\r\n');
}

function downloadSvg(root: HTMLDivElement | null): void {
  const chart = root?.querySelector('svg');

  if (chart) {
    download(new XMLSerializer().serializeToString(chart), 'image/svg+xml;charset=utf-8', 'wind-over-time.svg');
  }
}

function MessagePanel({
  width,
  height,
  role,
  color,
  padding,
  children,
}: {
  width: number;
  height: number;
  role: 'alert' | 'status';
  color: string;
  padding: number;
  children: React.ReactNode;
}) {
  return (
    <div
      data-testid="wind-history-panel"
      role={role}
      style={{
        width,
        height,
        boxSizing: 'border-box',
        overflow: 'auto',
        padding,
        color,
      }}
    >
      {children}
    </div>
  );
}

function SelectControl({ label, color, children }: React.PropsWithChildren<{ label: string; color: string }>) {
  return (
    <label
      style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, margin: 0, fontWeight: 'inherit', color }}
    >
      <span>{label}</span>
      {children}
    </label>
  );
}

function PanelControls({ options, stacked, colours, button, onOptionsChange, onCsv, onSvg }: ControlsProps) {
  const showColours = options.view === 'colour' || options.view === 'sectors' || options.view === 'gusts';
  const controlsHeight = stacked ? 72 : 38;

  return (
    <div
      style={{
        height: controlsHeight,
        display: 'grid',
        gridTemplateColumns: stacked ? 'minmax(0, 1fr) auto' : 'minmax(100px, 1fr) auto auto',
        gridTemplateRows: stacked ? '38px 34px' : '38px',
        columnGap: 8,
        padding: '0 8px',
        alignItems: 'center',
      }}
    >
      <SelectControl label="View" color={colours.secondary}>
        <select
          aria-label="Wind history view"
          value={options.view}
          onChange={(event) => onOptionsChange({ ...options, view: event.target.value as View })}
          style={{ ...button, minWidth: 0, flex: 1, maxWidth: 240 }}
        >
          {VIEWS.filter((v) => v.value !== 'gusts' || options.gustField).map((view) => (
            <option key={view.value} value={view.value}>
              {view.label}
            </option>
          ))}
        </select>
      </SelectControl>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          gridArea: stacked ? '2 / 1 / 3 / 3' : '1 / 2 / 2 / 3',
        }}
      >
        {showColours && (
          <SelectControl label="Colors" color={colours.secondary}>
            <select
              aria-label="Speed color scale"
              value={options.colourScale}
              onChange={(event) => onOptionsChange({ ...options, colourScale: event.target.value as ColourScale })}
              style={{ ...button, width: 100 }}
            >
              {COLOUR_SCALES.map((scale) => (
                <option key={scale.value} value={scale.value}>
                  {scale.label}
                </option>
              ))}
            </select>
          </SelectControl>
        )}
        <SelectControl label="Speed" color={colours.secondary}>
          <select
            aria-label="Display speed unit"
            value={options.displayUnit}
            onChange={(event) => onOptionsChange({ ...options, displayUnit: event.target.value as SpeedUnit })}
            style={{ ...button, width: 75 }}
          >
            {SPEED_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
          </select>
        </SelectControl>
      </div>
      <div style={{ display: 'flex', gap: 8, gridArea: stacked ? '1 / 2 / 2 / 3' : '1 / 3 / 2 / 4' }}>
        <button
          style={button}
          onClick={onCsv}
          aria-label={options.view === 'gusts' ? 'Download gust reports as CSV' : 'Download window statistics as CSV'}
        >
          CSV
        </button>
        <button style={button} onClick={onSvg} aria-label="Download chart as SVG">
          SVG
        </button>
      </div>
    </div>
  );
}

function PanelBody({ data, options, timeRange, timeZone, width, height, onOptionsChange }: PanelProps<Options>) {
  const theme = useSafeTheme();
  const root = useRef<HTMLDivElement>(null);
  const from = timeRange.from.valueOf();
  const to = timeRange.to.valueOf();
  const result = useMemo(() => {
    try {
      const view = forecastRange({ from, to }, options);
      return {
        boundary: view.boundary,
        analysis: analyze(data.series, options, view.range, {
          timeZone,
          fitToData: true,
          forecastBoundary: view.boundary,
          ...(view.boundary !== undefined ? { now: view.range.to } : {}),
        }),
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'The wind analysis failed.' };
    }
  }, [data.series, options, from, to, timeZone]);

  const colours = panelTheme(theme);

  const recover = options.gustField && (
    <div style={{ marginTop: 8 }}>
      <button
        style={buttonStyle(theme, colours)}
        onClick={() => onOptionsChange({ ...options, view: options.view === 'gusts' ? 'colour' : 'gusts' })}
      >
        {options.view === 'gusts' ? 'Show wind' : 'Show gust reports'}
      </button>
    </div>
  );
  if (!result.analysis) {
    return (
      <MessagePanel width={width} height={height} role="alert" color={colours.foreground} padding={16}>
        {result.error}
        {recover}
      </MessagePanel>
    );
  }

  if (!result.analysis.rows.length && result.analysis.options.view !== 'gusts') {
    return (
      <MessagePanel width={width} height={height} role="status" color={colours.secondary} padding={16}>
        No usable wind data in the selected time range.{recover}
      </MessagePanel>
    );
  }

  if (width < 300 || height < 180) {
    return (
      <MessagePanel width={width} height={height} role="status" color={colours.secondary} padding={8}>
        Enlarge the panel to show labeled wind axes.
      </MessagePanel>
    );
  }

  const analysis = result.analysis;
  const viewOptions = analysis.options;
  const showColours = viewOptions.view === 'colour' || viewOptions.view === 'sectors' || viewOptions.view === 'gusts';
  const stacked = width < (showColours ? 680 : 480);
  const controlsHeight = stacked ? 72 : 38;

  const button = buttonStyle(theme, colours);
  const csv = () => download(csvContent(analysis), 'text/csv;charset=utf-8', 'wind-over-time.csv');
  const svg = () => downloadSvg(root.current);

  return (
    <div
      ref={root}
      data-testid="wind-history-panel"
      style={{
        width,
        height,
        overflow: 'hidden',
        background: colours.background,
        color: colours.foreground,
        fontFamily: theme.typography.fontFamily,
        fontSize: 12,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <PanelControls
        options={viewOptions}
        stacked={stacked}
        colours={colours}
        button={button}
        onOptionsChange={onOptionsChange}
        onCsv={csv}
        onSvg={svg}
      />
      <WindHistoryPlot
        analysis={analysis}
        width={width}
        height={Math.max(0, height - controlsHeight)}
        theme={colours}
        view={viewOptions.view}
        forecastBoundary={result.boundary}
      />
    </div>
  );
}

interface BoundaryState {
  failure?: { message: string };
}
class Boundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  state: BoundaryState = {};
  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { failure: { message: error instanceof Error ? error.message : String(error) } };
  }
  render() {
    return this.state.failure ? (
      <div data-testid="wind-history-error" role="alert">
        Wind over Time failed to render: {this.state.failure.message}
      </div>
    ) : (
      this.props.children
    );
  }
}

export const WindHistoryPanel: React.FC<PanelProps<Options>> = (props) => (
  <Boundary>
    <PanelBody {...props} />
  </Boundary>
);
