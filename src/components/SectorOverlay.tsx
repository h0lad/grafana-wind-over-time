import React from 'react';
import type { Window } from '../types';
import type { Axis } from './sectorAxis';
import { project } from './sectorAxis';

interface OverlayProps {
  rows: Window[];
  axis: Axis;
  x: (angle: number) => number;
  y: (time: number) => number;
  foreground: string;
  background: string;
  spread: boolean;
  children: React.ReactNode;
}

export function MeanOverlay({ rows, axis, x, y, foreground, background, spread, children }: OverlayProps) {
  const line: string[] = [];
  const bands: string[] = [];
  let previous: number | undefined;
  let end: number | undefined;
  for (const row of rows) {
    if (row.direction === null || row.state !== 'wind') {
      previous = undefined;
      continue;
    }
    const a = project(row.direction, axis);
    const connected = previous !== undefined && end === row.start && Math.abs(a - previous) < 180;
    const point = `${x(a)} ${y(row.time)}`;
    line.push(connected ? `L${point}` : `M${point}h0`);
    previous = a;
    end = row.end;
    if (spread && row.sd !== null) {
      const radius = Math.min(row.sd, 180);
      for (const center of [a - 360, a, a + 360]) {
        const low = Math.max(axis.start, center - radius);
        const high = Math.min(axis.start + axis.span, center + radius);
        if (high > low) {
          bands.push(`M${x(low)} ${y(row.end)}H${x(high)}V${y(row.start)}H${x(low)}Z`);
        }
      }
    }
  }
  return (
    <>
      {bands.length > 0 && (
        <path
          pointerEvents="none"
          data-testid="sector-spread"
          d={bands.join(' ')}
          fill={foreground}
          fillOpacity={0.09}
        />
      )}
      {children}
      <g pointerEvents="none" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={line.join(' ')} stroke={background} strokeWidth={3.5} />
        <path data-testid="sector-mean" d={line.join(' ')} stroke={foreground} strokeWidth={1.4} />
      </g>
    </>
  );
}

export function ConcentrationStrip({
  rows,
  x,
  y,
  colour,
  grid,
  top,
  bottom,
}: {
  rows: Window[];
  x: number;
  y: (time: number) => number;
  colour: string;
  grid: string;
  top: number;
  bottom: number;
}) {
  return (
    <g transform={`translate(${x} 0)`} data-testid="concentration">
      <text x={12} y={top - 9} fill={colour} textAnchor="middle" fontSize={11}>
        R<title>Directional concentration from 0 to 1</title>
      </text>
      <rect y={top} width={24} height={bottom - top} fill={grid} fillOpacity={0.22} />
      {rows.map(
        (row) =>
          row.resultant !== null &&
          (row.sd !== null || row.state === 'undefined') && (
            <g key={row.time}>
              <title>{`Directional concentration R = ${row.resultant.toFixed(3)}`}</title>
              <rect y={y(row.end)} width={24} height={y(row.start) - y(row.end)} fill="transparent" />
              <line
                x1={24 * row.resultant}
                x2={24 * row.resultant}
                y1={y(row.start)}
                y2={y(row.end)}
                stroke={colour}
                strokeWidth={2.5}
              />
            </g>
          )
      )}
      <text y={bottom + 14} fontSize={9} fill={colour}>
        0
      </text>
      <text x={24} y={bottom + 14} textAnchor="end" fontSize={9} fill={colour}>
        1
      </text>
    </g>
  );
}
