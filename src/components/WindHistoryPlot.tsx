import React, { useId } from 'react';
import type { Analysis, Options, View, Window } from '../types';
import { SPEED_UNITS, VIEWS } from '../types';
import { displaySpeed } from '../model/observations';
import { spreadIntervals } from '../model/circular';
import { colourGradient, speedColour } from './palette';
import { barbParts, directionSegments, niceMaximum, sampleBarbs, timeTicks } from './geometry';
import { dateTimeLabel, dayIndex, timeLabel, yearLabel } from '../model/timezone';
import { fullCircle, sectorAxis, project, compassTicks, speedTicks } from './sectorAxis';
import type { Axis } from './sectorAxis';
import { MeanOverlay, ConcentrationStrip } from './SectorOverlay';
import type { BarbParts } from './geometry';

export interface PlotTheme {
  background: string;
  foreground: string;
  secondary: string;
  grid: string;
  blue: string;
  amber: string;
  fontFamily?: string;
}

interface Props {
  analysis: Analysis;
  width: number;
  height: number;
  theme: PlotTheme;
  view: View;
  forecastBoundary?: number;
}

interface PlotGeometry {
  left: number;
  right: number;
  top: number;
  bottom: number;

  directionRight: number;
  plotHeight: number;
}

const STATUS_LABELS: Record<Window['state'], string> = {
  wind: 'Wind',
  calm: 'Calm wind',
  missing: 'Insufficient speed coverage',
  'direction-missing': 'Insufficient direction coverage',
  undefined: 'Mean direction undefined (resultant length is near zero)',
};
const MIN_POINT_RADIUS = 0.9;
const MAX_POINT_RADIUS = 2.7;
const MIN_PLOT_HEIGHT = 240;

function connectionGap(analysis: Analysis): number {
  return analysis.options.dataKind === 'reported' ? analysis.gap : analysis.windowSeconds * 1000 * 2;
}

export function formatDuration(seconds: number): string {
  if (seconds >= 86400 && seconds % 86400 === 0) {
    return `${seconds / 86400} d`;
  }

  if (seconds >= 3600 && seconds % 3600 === 0) {
    return `${seconds / 3600} h`;
  }

  if (seconds >= 60 && seconds % 60 === 0) {
    return `${seconds / 60} min`;
  }

  return `${seconds} s`;
}

function windowLabel(analysis: Analysis): string {
  const auto = analysis.windowSeconds !== analysis.options.windowSeconds ? ' (auto)' : '';

  return `${formatDuration(analysis.windowSeconds)}${auto}`;
}

function rowTimeLabel(row: Window, timeZone: string): string {
  if (row.start !== row.end) {
    return `${dateTimeLabel(row.start, timeZone)} – ${dateTimeLabel(row.end, timeZone)} (${timeZone})`;
  }

  return `${dateTimeLabel(row.time, timeZone)} (${timeZone})`;
}

function rowDescription(row: Window, analysis: Analysis): string {
  const unit = analysis.options.displayUnit;

  const speed = row.speed !== null ? `Speed: ${displaySpeed(row.speed, unit).toFixed(2)} ${unit}` : 'Speed unavailable';
  const direction =
    row.direction !== null
      ? `Wind from ${row.direction.toFixed(1)}° (clockwise from true north)`
      : 'Direction not shown';
  const sd = row.sd !== null ? `Circular SD: ${row.sd.toFixed(1)}°` : 'Circular SD unavailable';
  const resultant = row.resultant !== null ? `Resultant length R: ${row.resultant.toFixed(4)}` : '';

  const speedCoverage = row.speedCoverage !== null ? `Speed coverage: ${(row.speedCoverage * 100).toFixed(1)}%` : '';
  const directionCoverage =
    row.directionCoverage !== null
      ? `Direction coverage among non-calm samples: ${(row.directionCoverage * 100).toFixed(1)}%`
      : '';
  const calmFraction =
    row.calmFraction !== null ? `Calm share of supported time: ${(row.calmFraction * 100).toFixed(1)}%` : '';

  return [
    rowTimeLabel(row, analysis.timeZone),
    STATUS_LABELS[row.state],
    speed,
    direction,
    sd,
    resultant,
    speedCoverage,
    directionCoverage,
    calmFraction,
  ]
    .filter(Boolean)
    .join('\n');
}

function barbLengthOf(parts: BarbParts): number {
  const feathers = parts.flags * 9 + parts.full * 4 + (parts.half ? 4 : 0) + 8;

  return Math.max(29, feathers);
}

function barbFeathers(parts: BarbParts, colour: string): React.ReactNode[] {
  const feathers: React.ReactNode[] = [];

  if (parts.numeric) {
    return feathers;
  }

  let offset = barbLengthOf(parts);

  for (let index = 0; index < parts.flags; index += 1) {
    feathers.push(
      <path key={`flag-${index}`} d={`M0 ${-offset} L11 ${-offset + 5} L0 ${-offset + 8} Z`} fill={colour} />
    );
    offset -= 9;
  }

  for (let index = 0; index < parts.full; index += 1) {
    feathers.push(<path key={`full-${index}`} d={`M0 ${-offset} L11 ${-offset + 5}`} />);
    offset -= 4;
  }

  if (parts.half) {
    feathers.push(<path key="half" d={`M0 ${-offset} L6 ${-offset + 3}`} />);
  }

  return feathers;
}

function Barb({ row, x, y, colour }: { row: Window; x: number; y: number; colour: string }): React.ReactElement | null {
  if (row.state === 'calm') {
    return <circle cx={x} cy={y} r={4} fill="none" stroke={colour} strokeWidth={1.3} />;
  }

  if (row.direction === null || row.speed === null) {
    return null;
  }

  const parts = barbParts(row.speed);
  const length = barbLengthOf(parts);
  const staffLength = parts.numeric ? 29 : length;
  const caption = Number.isFinite(parts.knots) ? `${parts.knots.toFixed(0)} kt` : `${row.speed} m/s`;

  return (
    <g>
      <g
        transform={`translate(${x} ${y}) rotate(${row.direction})`}
        stroke={colour}
        fill="none"
        strokeWidth={1.2}
        strokeLinecap="round"
      >
        <path d={`M0 0 V${-staffLength}`} />
        {barbFeathers(parts, colour)}
      </g>
      {parts.numeric && (
        <text x={x + 38} y={y + 4} fill={colour} fontSize={10}>
          {caption}
        </text>
      )}
    </g>
  );
}

function PlotDefs({
  gradient,
  hatch,
  clip,
  options,
  maximum,
  coloured,
  secondary,
  left,
  top,
  directionRight,
  plotHeight,
}: {
  gradient: string;
  hatch: string;
  clip: string;
  options: Options;
  maximum: number;
  coloured: boolean;
  secondary: string;
  left: number;
  top: number;
  directionRight: number;
  plotHeight: number;
}) {
  return (
    <defs>
      {coloured && (
        <linearGradient id={gradient} x1="0" x2="0" y1="1" y2="0">
          {colourGradient(options.colourScale, maximum, options).map((stop, index) => (
            <stop key={index} offset={`${stop.offset * 100}%`} stopColor={stop.color} />
          ))}
        </linearGradient>
      )}
      <pattern id={hatch} width={7} height={7} patternUnits="userSpaceOnUse">
        <path d="M-1 1L1-1M0 7L7 0M6 8L8 6" stroke={secondary} strokeWidth={0.65} opacity={0.35} />
      </pattern>
      <clipPath id={clip}>
        <rect x={left} y={top} width={directionRight - left} height={plotHeight} />
      </clipPath>
    </defs>
  );
}

function TimeAxis({
  ticks,
  timeToY,
  left,
  right,
  grid,
  secondary,
  from,
  to,
  timeZone,
}: {
  ticks: number[];
  timeToY: (time: number) => number;
  left: number;
  right: number;
  grid: string;
  secondary: string;
  from: number;
  to: number;
  timeZone: string;
}) {
  const lineHeight = 15;
  const bottom = timeToY(from);
  const label = 'Time (' + timeZone + ') · ' + yearLabel(from, to, timeZone) + ' ↑';
  const compact = label.length * 6.5 > bottom - timeToY(to) + 48;
  return (
    <>
      {ticks.map((tick, index) => {
        const [date, time] = timeLabel(tick, timeZone, to - from < 120000);
        const clock = to - from < 1000 ? time.slice(3) + '.' + new Date(tick).toISOString().slice(-4, -1) : time;
        const showDate =
          index === 0 ||
          index === ticks.length - 1 ||
          dayIndex(tick, timeZone) !== dayIndex(ticks[index - 1], timeZone);
        const y = timeToY(tick);
        const clockY = Math.min(bottom, y + (showDate ? lineHeight - 4 : 4));
        return (
          <g key={tick}>
            <line x1={left} x2={right} y1={y} y2={y} stroke={grid} strokeWidth={0.7} />
            <text
              x={left - 15}
              y={showDate ? clockY - lineHeight : clockY}
              textAnchor="end"
              fontSize={11}
              fill={secondary}
            >
              {showDate && <tspan x={left - 15}>{date}</tspan>}
              <tspan x={left - 15} dy={showDate ? lineHeight : 0}>
                {clock}
              </tspan>
            </text>
          </g>
        );
      })}
      <text
        transform={`translate(16 ${(timeToY(from) + timeToY(to)) / 2}) rotate(-90)`}
        textAnchor="middle"
        fontSize={11}
        fill={secondary}
      >
        {compact && <title>{label}</title>}
        {compact ? 'Time ↑' : label}
      </text>
    </>
  );
}

function DirectionTicks({
  axis,
  pixels,
  angleToX,
  top,
  bottom,
  grid,
  secondary,
}: {
  axis: Axis;
  pixels: number;
  angleToX: (angle: number) => number;
  top: number;
  bottom: number;
  grid: string;
  secondary: string;
}) {
  return (
    <>
      {compassTicks(axis, pixels).map(({ angle, label, degrees }) => (
        <g key={angle}>
          <line x1={angleToX(angle)} x2={angleToX(angle)} y1={top} y2={bottom} stroke={grid} strokeWidth={0.7} />
          <text x={angleToX(angle)} y={bottom + 21} textAnchor="middle" fill={secondary} fontSize={11}>
            <tspan>{label}</tspan>
            <tspan x={angleToX(angle)} dy={18}>
              {degrees}°
            </tspan>
          </text>
        </g>
      ))}
    </>
  );
}

function stateFill(row: Window, amber: string, secondary: string, hatch: string): string {
  if (row.state === 'calm') {
    return amber;
  }
  if (row.state === 'undefined') {
    return secondary;
  }
  return `url(#${hatch})`;
}

function StateBands({
  rows,
  analysis,
  geometry,
  timeToY,
  amber,
  secondary,
  hatch,
}: {
  rows: Window[];
  analysis: Analysis;
  geometry: PlotGeometry;
  timeToY: (time: number) => number;
  amber: string;
  secondary: string;
  hatch: string;
}) {
  return (
    <>
      {rows.map((row) => (
        <g key={`state-${row.time}`}>
          <title>{rowDescription(row, analysis)}</title>
          <rect
            x={geometry.left}
            y={timeToY(row.end)}
            width={geometry.directionRight - geometry.left}
            height={Math.max(0.5, timeToY(row.start) - timeToY(row.end))}
            fill={stateFill(row, amber, secondary, hatch)}
            opacity={row.state === 'calm' || row.state === 'undefined' ? 0.07 : 0.7}
          />
        </g>
      ))}
    </>
  );
}

function sectorOpacity(share: number): number {
  return 0.2 + 0.8 * share;
}

function SectorLayer({
  axis,
  theme,
  analysis,
  angleToX,
  timeToY,
  maximum,
  clip,
}: {
  analysis: Analysis;
  angleToX: (angle: number) => number;
  timeToY: (time: number) => number;
  maximum: number;
  clip: string;
  axis: Axis;
  theme: PlotTheme;
}) {
  const unit = analysis.options.displayUnit;
  const byWidth = analysis.options.durationEncoding === 'width';
  const slot = angleToX(analysis.options.sectorWidth) - angleToX(0);

  const blocks = analysis.rows.flatMap((row) =>
    row.sectors.map((sector) => {
      const share = Math.min(1, sector.duration / (row.end - row.start));
      const center = angleToX(project((sector.lower + sector.upper) / 2, axis));
      const width = byWidth ? Math.min(slot, Math.max(1.5, slot * share)) : slot;
      const overflow = sector.speed > maximum;
      return (
        <g key={`${row.time}-${sector.lower}`}>
          <rect
            fillOpacity={byWidth ? 1 : sectorOpacity(share)}
            x={center - width / 2}
            y={timeToY(row.end)}
            width={width}
            height={Math.max(0.25, timeToY(row.start) - timeToY(row.end))}
            fill={speedColour(Math.min(sector.speed, maximum), maximum, analysis.options.colourScale, analysis.options)}
          >
            <title>
              {`${rowDescription(row, analysis)}\nSector: [${sector.lower}°, ${sector.upper}°)\nConditional mean speed: ${displaySpeed(sector.speed, unit).toFixed(2)} ${unit}\nDuration with data: ${(sector.duration / 1000).toFixed(1)} s (${(100 * share).toFixed(1)}% of window)${overflow ? ' · Above color scale' : ''}`}
            </title>
          </rect>
          {overflow && (
            <path
              data-testid="speed-overflow"
              pointerEvents="none"
              transform={`translate(${center} ${timeToY(row.time)})`}
              d="M-4 3L0 -4L4 3Z"
              fill={theme.foreground}
              stroke={theme.background}
            />
          )}
        </g>
      );
    })
  );
  return (
    <g clipPath={`url(#${clip})`}>
      {analysis.options.sectorMean ? (
        <MeanOverlay
          rows={analysis.rows}
          axis={axis}
          x={angleToX}
          y={timeToY}
          foreground={theme.foreground}
          background={theme.background}
          spread={analysis.options.sectorSpread}
        >
          {blocks}
        </MeanOverlay>
      ) : (
        blocks
      )}
    </g>
  );
}

function BarbLayer({
  sampled,
  analysis,
  geometry,
  timeToY,
  amber,
  foreground,
}: {
  sampled: Window[];
  analysis: Analysis;
  geometry: PlotGeometry;
  timeToY: (time: number) => number;
  amber: string;
  foreground: string;
}) {
  return (
    <g>
      {sampled.map((row) => (
        <g key={row.time} data-testid="wind-barb">
          <title>{rowDescription(row, analysis)}</title>
          <Barb
            row={row}
            x={(geometry.left + geometry.right) / 2}
            y={timeToY(row.time)}
            colour={row.state === 'calm' ? amber : foreground}
          />
        </g>
      ))}
    </g>
  );
}

function DirectionLayer({
  analysis,
  angleToX,
  timeToY,
  pointRadius,
  clip,
  view,
  maximum,
  blue,
  foreground,
}: {
  analysis: Analysis;
  angleToX: (angle: number) => number;
  timeToY: (time: number) => number;
  pointRadius: number;
  clip: string;
  view: View;
  maximum: number;
  blue: string;
  foreground: string;
}) {
  const options = analysis.options;
  const directional = directionSegments(analysis.rows, connectionGap(analysis));

  return (
    <g clipPath={`url(#${clip})`}>
      {options.showSpread &&
        analysis.rows.flatMap((row) =>
          row.direction !== null && row.sd !== null
            ? spreadIntervals(row.direction, row.sd).map(([low, high], index) => (
                <line
                  key={`spread-${row.time}-${index}`}
                  x1={angleToX(low)}
                  x2={angleToX(high)}
                  y1={timeToY(row.time)}
                  y2={timeToY(row.time)}
                  stroke={blue}
                  opacity={0.22}
                  strokeWidth={1.4}
                >
                  <title>{rowDescription(row, analysis)}</title>
                </line>
              ))
            : []
        )}
      {directional.map(([previous, row]) => (
        <line
          key={`line-${row.time}`}
          x1={angleToX(previous.direction!)}
          x2={angleToX(row.direction!)}
          y1={timeToY(previous.time)}
          y2={timeToY(row.time)}
          stroke={
            view === 'colour'
              ? speedColour(previous.speed! / 2 + row.speed! / 2, maximum, options.colourScale, options)
              : blue
          }
          strokeWidth={1}
          opacity={0.85}
        />
      ))}
      {analysis.rows
        .filter((row) => row.direction !== null)
        .map((row) => (
          <circle
            key={row.time}
            cx={angleToX(row.direction!)}
            cy={timeToY(row.time)}
            r={pointRadius}
            stroke={view === 'colour' ? foreground : 'none'}
            strokeWidth={0.35}
            fill={view === 'colour' ? speedColour(row.speed!, maximum, options.colourScale, options) : blue}
          >
            <title>{rowDescription(row, analysis)}</title>
          </circle>
        ))}
    </g>
  );
}

function AlignedSpeedLayer({
  analysis,
  geometry,
  timeToY,
  pointRadius,
  speedLeft,
  theme,
  grid,
  secondary,
  amber,
  displayMaximum,
  maximum,
}: {
  analysis: Analysis;
  geometry: PlotGeometry;
  timeToY: (time: number) => number;
  pointRadius: number;
  speedLeft: number;
  theme: PlotTheme;
  grid: string;
  secondary: string;
  amber: string;
  displayMaximum: number;
  maximum: number;
}) {
  const { right, top, bottom, plotHeight } = geometry;

  const speedX = (value: number) => speedLeft + (value / maximum) * (right - speedLeft);
  const options = analysis.options;
  const linkGap = connectionGap(analysis);
  const showGusts = options.showGustPeaks;
  const windColor = showGusts ? theme.foreground : amber;
  const steps = showGusts && right - speedLeft < 180 ? 2 : 4;
  const gustCount = analysis.rows.filter((row) => row.gust).length;
  const symbolSize = Math.max(1.5, Math.min(4, pointRadius + 1));

  return (
    <g>
      {showGusts && (
        <g fontSize={11} data-testid="gust-key">
          <line x1={speedLeft} x2={speedLeft + 12} y1={12} y2={12} stroke={windColor} strokeWidth={1.5} />
          <text x={speedLeft + 16} y={16} fill={windColor}>
            {options.dataKind === 'reported' ? 'Wind' : 'Mean'}
          </text>
          <path d="M0 -4L4 0L0 4L-4 0Z" transform={`translate(${speedLeft + 62} 12)`} fill={amber} />
          <text x={speedLeft + 71} y={16} fill={amber}>
            {gustCount ? 'Gust' : 'Gust –'}
          </text>
        </g>
      )}
      {Array.from({ length: steps + 1 }, (_, i) => i).map((index) => {
        const position = speedLeft + (index / steps) * (right - speedLeft);
        return (
          <g key={index}>
            <line x1={position} x2={position} y1={top} y2={bottom} stroke={grid} strokeWidth={0.7} />
            <text x={position} y={bottom + 21} textAnchor="middle" fill={secondary} fontSize={11}>
              {Number((displayMaximum * (index / steps)).toPrecision(3))}
            </text>
          </g>
        );
      })}
      {analysis.rows.map((row, index) => {
        const previous = analysis.rows[index - 1];
        if (!previous || previous.speed === null || row.speed === null || row.time - previous.time > linkGap) {
          return null;
        }
        return (
          <line
            key={row.time}
            x1={speedX(previous.speed)}
            x2={speedX(row.speed)}
            y1={timeToY(previous.time)}
            y2={timeToY(row.time)}
            stroke={windColor}
            strokeWidth={1.2}
          >
            <title>{rowDescription(row, analysis)}</title>
          </line>
        );
      })}
      {analysis.rows
        .filter((row) => row.speed !== null)
        .map((row) => (
          <circle
            key={row.time}
            cx={speedX(row.speed!)}
            cy={timeToY(row.time)}
            r={Math.min(1.5, pointRadius)}
            fill={windColor}
          >
            <title>{rowDescription(row, analysis)}</title>
          </circle>
        ))}
      {showGusts &&
        analysis.rows.map(
          ({ gust }) =>
            gust && (
              <path
                key={gust.time}
                data-testid="gust-peak"
                transform={`translate(${speedX(gust.speed)} ${timeToY(gust.time)}) scale(${symbolSize})`}
                d="M0 -1L1 0L0 1L-1 0Z"
                fill={amber}
                stroke={theme.background}
                strokeWidth={0.75}
                vectorEffect="non-scaling-stroke"
              >
                <title>{`Peak gust · ${displaySpeed(gust.speed, options.displayUnit).toFixed(2)} ${options.displayUnit}\nReported ${dateTimeLabel(gust.time, analysis.timeZone)}`}</title>
              </path>
            )
        )}
      <rect
        pointerEvents="none"
        x={speedLeft}
        y={top}
        width={right - speedLeft}
        height={plotHeight}
        stroke={grid}
        fill="none"
      />
      <text x={(speedLeft + right) / 2} y={bottom + 61} textAnchor="middle" fill={secondary} fontSize={11}>
        Speed ({options.displayUnit})
      </text>
    </g>
  );
}

function QualityMarkers({
  rows,
  analysis,
  left,
  timeToY,
  amber,
  secondary,
}: {
  rows: Window[];
  analysis: Analysis;
  left: number;
  timeToY: (time: number) => number;
  amber: string;
  secondary: string;
}) {
  return (
    <>
      {rows.map((row) => {
        const colour = row.state === 'calm' ? amber : secondary;

        return (
          <g key={`quality-${row.time}`}>
            <title>{rowDescription(row, analysis)}</title>
            {row.state === 'calm' ? (
              <circle cx={left - 5} cy={timeToY(row.time)} r={2.5} fill="none" stroke={colour} />
            ) : (
              <path d={`M${left - 5} ${timeToY(row.time) - 3}l3 3-3 3-3-3Z`} fill={colour} />
            )}
          </g>
        );
      })}
    </>
  );
}

function ColourBar({
  overflow,
  width,
  geometry,
  gradient,
  grid,
  secondary,
  displayMaximum,
  unit,
}: {
  width: number;
  geometry: PlotGeometry;
  gradient: string;
  grid: string;
  secondary: string;
  displayMaximum: number;
  overflow: boolean;
  unit: Options['displayUnit'];
}) {
  const { right, top, bottom, plotHeight } = geometry;

  return (
    <g>
      <rect x={right + 20} y={top} width={12} height={plotHeight} fill={`url(#${gradient})`} stroke={grid} />
      {overflow && (
        <text x={right + 26} y={top - 9} textAnchor="middle" fill={secondary} fontSize={10}>
          ▲<title>Above color scale</title>
        </text>
      )}
      {speedTicks(displayMaximum, plotHeight).map((value) => (
        <text
          key={value}
          x={right + 39}
          y={bottom - (value / displayMaximum) * plotHeight + 4}
          fill={secondary}
          fontSize={10}
        >
          {Number(value.toPrecision(3))}
        </text>
      ))}
      <text
        transform={`translate(${width - 10} ${(top + bottom) / 2}) rotate(-90)`}
        textAnchor="middle"
        fill={secondary}
        fontSize={11}
      >
        Speed ({unit})
      </text>
    </g>
  );
}

function colourScaleDescription(options: Options): string {
  const speedStops =
    options.colourScale === 'speedStops'
      ? `Mapping: ${options.speedColorInterpolation}, lower limits in m/s: ${options.speedColors
          .map((stop) => `${stop.from}:${stop.color}`)
          .join(', ')}.`
      : '';

  return `Speed color scale: ${options.colourScale}. ${speedStops} Display speed unit: ${options.displayUnit}. Color normalization and axis positions use the same underlying SI range across units. `;
}

function plotHeading(view: View, analysis: Analysis, width: number, sampledCount: number, rowCount: number): string {
  const options = analysis.options;

  if (view === 'sectors') {
    const speed = width < 460 ? '' : ' · mean speed';
    const mean = options.sectorMean ? ' · Mean direction' : '';
    const spread = options.sectorMean && options.sectorSpread ? ' ±1 SD' : '';
    return `${windowLabel(analysis)} × ${options.sectorWidth}°${speed}${mean}${spread}`;
  }

  if (view === 'barbs') {
    if (width < 650) {
      return 'Wind from true north · feathers in kt';
    }

    return `Wind from true north · half 5 / full 10 / flag 50 kt · ${sampledCount}/${rowCount} windows`;
  }

  if (options.dataKind === 'reported') {
    return 'Reported direction';
  }

  const spreadLabel = options.showSpread ? ' ±1 circular SD' : '';
  return `${windowLabel(analysis)} circular mean${spreadLabel}`;
}

function gustSpeedText(value: number, decimals: number) {
  return value > 0 && value < 10 ** -decimals ? Number(value.toPrecision(2)).toString() : value.toFixed(decimals);
}

function GustPlot({ analysis, width, height, theme, forecastBoundary }: Props) {
  const gradient = 'gust-' + useId().replace(/:/g, '');
  const { rows, range, options, timeZone } = analysis;
  if (!rows.length) {
    return <div role="status">No gust reports in the selected time range.</div>;
  }
  const directed = rows.some((r) => r.direction !== null);
  const unknown = directed && rows.some((r) => r.direction === null);
  const peak = rows.reduce((m, r) => Math.max(m, r.speed!), 0);
  const unit = options.displayUnit;
  const displayedPeak = displaySpeed(peak, unit);
  const step = 10 ** Math.floor(Math.log10(Math.max(1, displayedPeak))) / 2;
  const displayMaximum = Math.max(1, Math.ceil(displayedPeak / step) * step);
  const maximum = displayMaximum / displaySpeed(1, unit);
  const top = 36,
    bottom = height - 90,
    left = 92,
    right = width - (directed ? 85 : 24),
    directionRight = right - (unknown ? 44 : 0),
    plotHeight = bottom - top;
  const geometry = { top, bottom, left, right, directionRight, plotHeight };
  const y = (t: number) => bottom - ((t - range.from) / (range.to - range.from)) * plotHeight;
  const ticks =
    range.to - range.from < 1000
      ? [range.from, range.to]
      : timeTicks(range.from, range.to, Math.max(2, Math.floor(plotHeight / 65)), timeZone);
  const x = (a: number) => left + ((directionRight - left) * a) / (directed ? 360 : displayMaximum);
  const { grid, secondary } = theme;
  const marks = new Map<string, { row: Window; speeds: number[] }>();
  for (const row of rows) {
    const key = row.time + '@' + (directed ? row.direction : row.speed);
    const mark = marks.get(key);
    if (mark) {
      mark.speeds.push(row.speed!);
      if (row.speed! > mark.row.speed!) {
        mark.row = row;
      }
    } else {
      marks.set(key, { row, speeds: [row.speed!] });
    }
  }
  const heading = 'Gust reports · n=' + rows.length + ' · Max ' + gustSpeedText(displayedPeak, 1) + ' ' + unit;
  const radius = Math.min(5.5, Math.max(1.25, Math.sqrt(((directionRight - left) * plotHeight) / marks.size) * 0.34));
  const ordered = Array.from(marks).sort((a, b) => a[1].row.speed! - b[1].row.speed!);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      data-testid="wind-history-plot"
      data-view="gusts"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={heading}
      style={{ display: 'block', fontFamily: theme.fontFamily ?? 'Arial, sans-serif' }}
    >
      <desc>
        Coincident reports share a diamond. Peak speeds are drawn last. Time runs upward. No inferred direction or
        duration.
      </desc>
      <PlotDefs
        gradient={gradient}
        hatch={gradient + 'h'}
        clip={gradient + 'c'}
        options={options}
        maximum={maximum}
        coloured={directed}
        secondary={secondary}
        left={left}
        top={top}
        directionRight={directionRight}
        plotHeight={plotHeight}
      />
      <rect width={width} height={height} fill={theme.background} />
      <text x={left} y={17} fill={theme.foreground} fontSize={12}>
        {heading}
      </text>
      <TimeAxis
        ticks={ticks}
        timeToY={y}
        left={left}
        right={right}
        grid={grid}
        secondary={secondary}
        from={range.from}
        to={range.to}
        timeZone={timeZone}
      />
      {directed ? (
        <>
          <DirectionTicks
            axis={fullCircle}
            pixels={directionRight - left}
            angleToX={x}
            top={top}
            bottom={bottom}
            grid={grid}
            secondary={secondary}
          />
          <ColourBar
            width={width}
            geometry={geometry}
            gradient={gradient}
            grid={grid}
            secondary={secondary}
            displayMaximum={displayMaximum}
            unit={unit}
            overflow={false}
          />
        </>
      ) : (
        speedTicks(displayMaximum, directionRight - left).map((v) => (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={top} y2={bottom} stroke={grid} />
            <text x={x(v)} y={bottom + 20} textAnchor="middle" fill={secondary} fontSize={11}>
              {Number(v.toFixed(2))}
            </text>
          </g>
        ))
      )}
      {unknown && (
        <g>
          <rect x={right - 25} width={26} y={top} height={plotHeight} fill={secondary} opacity={0.1} />
          <text x={right - 12} y={bottom + 18} textAnchor="middle" fill={secondary}>
            ?
          </text>
        </g>
      )}
      {forecastBoundary !== undefined && forecastBoundary > range.from && forecastBoundary < range.to && (
        <line
          x1={left}
          x2={right}
          y1={y(forecastBoundary)}
          y2={y(forecastBoundary)}
          stroke={secondary}
          strokeDasharray="5 4"
        >
          <title>Forecast start</title>
        </line>
      )}
      {ordered.map(([key, { row: r, speeds }]) => {
        const speed = displaySpeed(r.speed!, unit);
        const px = !directed ? x(speed) : r.direction === null ? right - 12 : x(r.direction);
        return (
          <path
            key={key}
            data-testid="gust-event"
            transform={`translate(${px},${y(r.time)})`}
            d={`M0 ${-radius} L${radius} 0 0 ${radius} ${-radius} 0 Z`}
            fill={directed ? speedColour(r.speed!, maximum, options.colourScale, options) : theme.amber}
            stroke={theme.foreground}
            strokeOpacity={0.75}
            strokeWidth={Math.min(radius * 0.16, 0.8) * (speeds.length > 1 ? 2.5 : 1)}
          >
            <title>
              {dateTimeLabel(r.time, timeZone) +
                (r.time % 1000 ? '.' + new Date(r.time).toISOString().slice(-4, -1) : '') +
                ' · ' +
                (speeds.length > 12
                  ? speeds.length + ' reports · Max ' + gustSpeedText(speed, 2)
                  : speeds.map((v) => gustSpeedText(displaySpeed(v, unit), 2)).join(' / ')) +
                ' ' +
                unit +
                ' · ' +
                (r.direction === null ? 'Direction unavailable' : 'From ' + Number(r.direction.toFixed(2)) + '°')}
            </title>
          </path>
        );
      })}
      <text x={(left + directionRight) / 2} y={bottom + 59} textAnchor="middle" fontSize={12} fill={theme.foreground}>
        {directed ? 'Gust direction · from' : 'Gust speed · ' + unit}
      </text>
      {unknown && (
        <text x={(left + directionRight) / 2} y={bottom + 77} textAnchor="middle" fontSize={11} fill={secondary}>
          ? · Direction unavailable ({rows.filter((r) => r.direction === null).length})
        </text>
      )}
    </svg>
  );
}

export function WindHistoryPlot({ analysis, width, height, theme, view, forecastBoundary }: Props) {
  const key = useId().replace(/:/g, '');
  const gradient = `speed-${key}`;
  const hatch = `missing-${key}`;
  const clip = `clip-${key}`;
  const { rows, range, options } = analysis;
  const coloured = view === 'colour' || view === 'sectors';

  if (width < (view === 'aligned' ? 560 : 350) || height < MIN_PLOT_HEIGHT) {
    return (
      <div role="status" style={{ padding: 16, color: theme.secondary }}>
        Enlarge the panel to show labeled axes and units.
      </div>
    );
  }

  if (view === 'gusts') {
    return (
      <GustPlot
        analysis={analysis}
        width={width}
        height={height}
        theme={theme}
        view={view}
        forecastBoundary={forecastBoundary}
      />
    );
  }

  if (view === 'sectors' && options.dataKind !== 'instantaneous') {
    return (
      <div role="status" style={{ padding: 16, color: theme.secondary }}>
        Sector maps need individual observations. A direction distribution cannot be recovered from reported means.
      </div>
    );
  }

  const showGusts = options.showGustPeaks && width >= 560;
  const compactGust = options.showGustPeaks && !showGusts;
  const gustPeak = options.showGustPeaks ? rows.reduce((max, row) => Math.max(max, row.gust?.speed ?? -1), -1) : -1;
  const barbLength = rows.reduce((longest, row) => Math.max(longest, barbLengthOf(barbParts(row.speed ?? 0))), 29);
  const top = view === 'barbs' ? barbLength + 36 : 36;
  const bottom = height - (view === 'barbs' ? Math.max(barbLength + 16, showGusts ? 78 : 0) : 90);
  const left = 92;
  const insetScale = coloured && showGusts;
  const right = width - (coloured && !insetScale ? 85 : 24);
  const strip = view === 'sectors' && options.showConcentration;
  const axis =
    view === 'sectors' && options.adaptiveAxis ? sectorAxis(rows, options.sectorWidth, options.sectorMean) : fullCircle;
  const speedLane = view === 'aligned' || showGusts;
  const speedLeft = showGusts
    ? right - Math.max(115, Math.round((right - left) * 0.31))
    : left + (right - left) * 0.61 + 52;
  const directionRight = (speedLane ? speedLeft - (insetScale ? 110 : showGusts ? 44 : 52) : right) - (strip ? 44 : 0);
  const plotHeight = bottom - top;
  const pointRadius = Math.max(
    MIN_POINT_RADIUS,
    Math.min(MAX_POINT_RADIUS, (plotHeight / Math.max(1, rows.length)) * 0.5)
  );
  const geometry: PlotGeometry = { left, right, top, bottom, directionRight, plotHeight };

  const timeToY = (time: number) => bottom - ((time - range.from) / (range.to - range.from)) * plotHeight;
  const angleToX = (angle: number) => left + ((angle - axis.start) / axis.span) * (directionRight - left);
  const peak = rows.reduce(
    (maximum, row) =>
      Math.max(
        maximum,
        row.speed ?? 0,
        row.sectors.reduce((sectorPeak, sector) => Math.max(sectorPeak, sector.speed), 0)
      ),
    0
  );
  const roundedMaximum = niceMaximum(peak);
  const automaticMaximum = SPEED_UNITS.every((unit) => Number.isFinite(displaySpeed(roundedMaximum, unit)))
    ? roundedMaximum
    : peak;
  const maximum = view === 'sectors' && options.speedMaximum > 0 ? options.speedMaximum : automaticMaximum;
  const displayMaximum = displaySpeed(maximum, options.displayUnit);

  const speedMaximum = showGusts && gustPeak > peak ? niceMaximum(gustPeak) : showGusts ? automaticMaximum : maximum;
  const ticks = timeTicks(range.from, range.to, Math.max(2, Math.floor(plotHeight / 65)), analysis.timeZone);
  const barbLimit = Math.max(2, Math.floor(plotHeight / (2 * barbLength + 14)));
  const sampled = sampleBarbs(rows, barbLimit, (range.to - range.from) / (barbLimit - 1));
  const heading = plotHeading(view, analysis, showGusts ? directionRight : width, sampled.length, rows.length);
  const viewLabel = VIEWS.find((option) => option.value === view)?.label ?? view;

  const stateBands = rows.filter(
    (row) => row.state !== 'wind' && row.start < row.end && !(view === 'sectors' && row.state === 'undefined')
  );
  const statusRows = rows.filter((row) => row.state !== 'wind');

  let mainLayer: React.ReactNode;

  if (view === 'sectors') {
    mainLayer = (
      <SectorLayer
        axis={axis}
        theme={theme}
        analysis={analysis}
        angleToX={angleToX}
        timeToY={timeToY}
        maximum={maximum}
        clip={clip}
      />
    );
  } else if (view === 'barbs') {
    mainLayer = (
      <BarbLayer
        sampled={sampled}
        analysis={analysis}
        geometry={{ ...geometry, right: directionRight }}
        timeToY={timeToY}
        amber={theme.amber}
        foreground={theme.foreground}
      />
    );
  } else {
    mainLayer = (
      <DirectionLayer
        analysis={analysis}
        angleToX={angleToX}
        timeToY={timeToY}
        pointRadius={pointRadius}
        clip={clip}
        view={view}
        maximum={maximum}
        blue={theme.blue}
        foreground={theme.foreground}
      />
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      data-testid="wind-history-plot"
      data-view={view}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${viewLabel}: wind direction from true north and speed over time (${analysis.timeZone})`}
      style={{
        display: 'block',
        fontFamily: theme.fontFamily ?? 'Inter, Helvetica, Arial, sans-serif',
        fontVariantNumeric: 'tabular-nums',
        letterSpacing: 'normal',
      }}
    >
      <title>{`Wind over Time: ${viewLabel}`}</title>
      <desc>
        {showGusts &&
          'Diamonds show supplied gust maxima at report time. Gusts have no inferred direction or duration. '}
        {coloured && colourScaleDescription(options)}
        {view === 'sectors' &&
          `Color shows mean speed in each sector. Block ${options.durationEncoding} increases with its share of the time window. `}
        {`Rejected records: ${analysis.rejected}. Edge windows clipped: ${analysis.partial}. `}
        {view === 'barbs' &&
          `Showing ${sampled.length} of ${rows.length} windows as wind barbs, without re-averaging. Half feather 5 kt, full feather 10 kt, flag 50 kt. Non-calm speeds below 2.5 kt use an unfeathered staff. `}
        Time runs upward. Direction is clockwise from true north. Calm, missing and undefined mean direction are shown
        separately.{' '}
        {options.dataKind === 'instantaneous'
          ? `${windowLabel(analysis)} windows in ${analysis.timeZone} with duration-weighted unit-vector direction and scalar mean speed. Observations are held forward for up to ${analysis.gap / 1000} s, and a window needs at least ${options.minCoverage * 100}% coverage. Direction statistics exclude calm samples.`
          : 'Reported observations appear at their supplied timestamps. They are not re-averaged.'}
      </desc>
      <PlotDefs
        gradient={gradient}
        hatch={hatch}
        clip={clip}
        options={options}
        maximum={maximum}
        coloured={coloured}
        secondary={theme.secondary}
        left={left}
        top={top}
        directionRight={directionRight}
        plotHeight={plotHeight}
      />
      <rect width={width} height={height} fill={theme.background} />
      <text x={left} y={16} fill={theme.secondary} fontSize={11}>
        {compactGust
          ? view === 'barbs'
            ? 'Wind · kt'
            : view === 'sectors'
              ? windowLabel(analysis)
              : 'Direction'
          : heading}
      </text>
      {compactGust && (
        <text x={width - 14} y={16} fill={theme.amber} fontSize={11} textAnchor="end" data-testid="gust-compact">
          {gustPeak < 0
            ? 'Gust –'
            : `◆ Max gust ${Number(displaySpeed(gustPeak, options.displayUnit).toFixed(1))} ${options.displayUnit}`}
        </text>
      )}
      {view === 'aligned' && !showGusts && (
        <text x={directionRight + 52} y={16} fill={theme.secondary} fontSize={11}>
          {options.dataKind === 'reported' ? 'Reported speed' : 'Scalar mean speed'}
        </text>
      )}
      <TimeAxis
        ticks={ticks}
        timeToY={timeToY}
        left={left}
        right={insetScale ? directionRight : right}
        grid={theme.grid}
        secondary={theme.secondary}
        from={range.from}
        to={range.to}
        timeZone={analysis.timeZone}
      />
      {view !== 'barbs' && (
        <DirectionTicks
          axis={axis}
          pixels={directionRight - left}
          angleToX={angleToX}
          top={top}
          bottom={bottom}
          grid={theme.grid}
          secondary={theme.secondary}
        />
      )}
      <StateBands
        rows={stateBands}
        analysis={analysis}
        geometry={geometry}
        timeToY={timeToY}
        amber={theme.amber}
        secondary={theme.secondary}
        hatch={hatch}
      />
      {mainLayer}
      {strip && (
        <ConcentrationStrip
          rows={rows}
          x={directionRight + 20}
          y={timeToY}
          colour={theme.foreground}
          grid={theme.grid}
          top={top}
          bottom={bottom}
        />
      )}
      {forecastBoundary !== undefined && forecastBoundary > range.from && forecastBoundary < range.to && (
        <g>
          <line
            data-testid="forecast-boundary"
            x1={left}
            x2={insetScale ? directionRight : right}
            y1={timeToY(forecastBoundary)}
            y2={timeToY(forecastBoundary)}
            stroke={theme.foreground}
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
          <text
            x={left + 6}
            y={timeToY(forecastBoundary) - 7}
            fill={theme.foreground}
            stroke={theme.background}
            strokeWidth={3}
            paintOrder="stroke"
            fontSize={10}
          >
            {directionRight - left < 190
              ? 'Prognosestart'
              : `Prognosestart · ${dateTimeLabel(forecastBoundary, analysis.timeZone)}`}
          </text>
        </g>
      )}
      {insetScale &&
        ticks.map((t) => (
          <line
            key={t}
            x1={speedLeft}
            x2={right}
            y1={timeToY(t)}
            y2={timeToY(t)}
            stroke={theme.grid}
            strokeWidth={0.7}
          />
        ))}
      {insetScale && forecastBoundary !== undefined && forecastBoundary > range.from && forecastBoundary < range.to && (
        <line
          x1={speedLeft}
          x2={right}
          y1={timeToY(forecastBoundary)}
          y2={timeToY(forecastBoundary)}
          stroke={theme.foreground}
          strokeWidth={1.5}
          strokeDasharray="6 4"
        />
      )}
      {speedLane && (
        <AlignedSpeedLayer
          theme={theme}
          speedLeft={speedLeft}
          analysis={analysis}
          geometry={geometry}
          timeToY={timeToY}
          pointRadius={pointRadius}
          grid={theme.grid}
          secondary={theme.secondary}
          amber={theme.amber}
          displayMaximum={displaySpeed(speedMaximum, options.displayUnit)}
          maximum={speedMaximum}
        />
      )}
      <QualityMarkers
        rows={statusRows}
        analysis={analysis}
        left={left}
        timeToY={timeToY}
        amber={theme.amber}
        secondary={theme.secondary}
      />
      <rect x={left} y={top} width={directionRight - left} height={plotHeight} fill="none" stroke={theme.grid} />
      {view === 'colour' || view === 'sectors' ? (
        <ColourBar
          overflow={view === 'sectors' && rows.some((r) => r.sectors.some((s) => s.speed > maximum))}
          width={insetScale ? speedLeft - 25 : width}
          geometry={insetScale ? { ...geometry, right: speedLeft - 110 } : geometry}
          gradient={gradient}
          grid={theme.grid}
          secondary={theme.secondary}
          displayMaximum={displayMaximum}
          unit={options.displayUnit}
        />
      ) : null}
      {view !== 'barbs' && (
        <text x={(left + directionRight) / 2} y={bottom + 61} textAnchor="middle" fill={theme.secondary} fontSize={11}>
          {axis.span < 360
            ? 'Direction from true north (°) · fitted'
            : showGusts || width < 800
              ? 'Direction from true north (°)'
              : 'Direction from true north (°), clockwise · 0° ≡ 360°'}
        </text>
      )}
      {view === 'sectors' && (
        <g transform={`translate(${width / 2 - 112} ${bottom + 80})`} fill={theme.secondary} fontSize={10}>
          <text>Time in sector</text>
          {[0.1, 0.5, 1].map((share, index) => (
            <g key={share} transform={`translate(${78 + 53 * index} 0)`}>
              <rect
                x={options.durationEncoding === 'width' ? 9 * (1 - share) : 0}
                y={-9}
                width={options.durationEncoding === 'width' ? 18 * share : 18}
                height={10}
                fill={theme.foreground}
                fillOpacity={options.durationEncoding === 'width' ? 1 : sectorOpacity(share)}
              />
              <text x={21}>{share * 100}%</text>
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}
