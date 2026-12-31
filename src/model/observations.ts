import type { DataFrame, Field } from '@grafana/data';
import type { Observation, Options, SpeedUnit } from '../types';
import { degrees, wrap } from './circular';

export const UNIT_SCALE: Record<SpeedUnit, number> = { 'm/s': 1, 'km/h': 1 / 3.6, kn: 1852 / 3600, mph: 0.44704 };

export const MAX_OBSERVATIONS = 500000;
export const MAX_TIMESTAMP_MS = 8.64e15;

const TIME_NAMES = /^(time|timestamp|date)$/i;
const SPEED_NAMES = /^(speed|wind[ _-]?speed|velocity|geschwindigkeit)$/i;
const DIRECTION_NAMES = /^(direction|wind[ _-]?(direction|dir)|dir|richtung)$/i;

export interface Extraction {
  observations: Observation[];
  rejected: number;
}

interface WindFrame {
  frame: DataFrame;
  timeField: Field;
  speedField: Field;
  directionField: Field;
  gustField?: Field;
}

interface ObservationConversion {
  observation: Observation;
  valid: boolean;
}

export function isCalm(speed: number, threshold: number): boolean {
  return speed === 0 || speed < threshold;
}

export function displaySpeed(value: number, unit: SpeedUnit): number {
  return value / UNIT_SCALE[unit];
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function pickField(fields: Field[], selected: string, type: string, pattern: RegExp): Field | undefined {
  const matches = fields.filter((field) => {
    const name = field.config.displayName ?? field.name;

    return field.type === type && (selected ? field.name === selected || name === selected : pattern.test(field.name));
  });

  if (matches.length > 1) {
    throw new Error(
      'Field selection is ambiguous: more than one field matches. Select uniquely named fields and a single query reference.'
    );
  }

  return matches[0];
}

function windFrame(frame: DataFrame, options: Options): WindFrame | undefined {
  const timeField = pickField(frame.fields, options.timeField, 'time', TIME_NAMES);
  const speedField = pickField(frame.fields, options.speedField, 'number', SPEED_NAMES);
  const directionField = pickField(frame.fields, options.directionField, 'number', DIRECTION_NAMES);

  if (!timeField || !speedField || !directionField) {
    return undefined;
  }

  const gustField =
    options.showGustPeaks && options.gustField ? pickField(frame.fields, options.gustField, 'number', /^$/) : undefined;
  if (gustField && (gustField === speedField || gustField === directionField)) {
    throw new Error('Choose a separate gust field.');
  }
  return { frame, timeField, speedField, directionField, gustField };
}

function selectWindFrame(series: DataFrame[], options: Options): WindFrame {
  const frames = series.filter((frame) => !options.frameRefId || frame.refId === options.frameRefId);
  const candidates = frames
    .map((frame) => windFrame(frame, options))
    .filter((candidate): candidate is WindFrame => candidate !== undefined);

  if (candidates.length !== 1) {
    throw new Error(
      candidates.length
        ? 'Multiple wind series found. Select one query reference, or filter the query to one station.'
        : 'No single data frame contains time, speed and direction fields. Select those fields in one data frame, or join separate query results by exact timestamp first.'
    );
  }

  const candidate = candidates[0];

  if (candidate.frame.length > MAX_OBSERVATIONS) {
    throw new Error('This range has more than 500,000 observations. Select a shorter time range.');
  }

  return candidate;
}

function convertObservation(
  timestamp: number,
  speedValue: unknown,
  directionValue: unknown,
  options: Options
): ObservationConversion {
  const speed = isFiniteNumber(speedValue) && speedValue >= 0 ? speedValue * UNIT_SCALE[options.inputUnit] : NaN;
  let angle = NaN;

  if (isFiniteNumber(directionValue)) {
    angle = options.directionUnit === 'radians' ? degrees(directionValue) : directionValue;
  }

  const validDirection = Number.isFinite(angle) && angle >= 0 && angle <= 360;
  const validSpeed = Number.isFinite(speed);
  const valid = validSpeed && (validDirection || isCalm(speed, options.calmThreshold));
  const direction = validDirection ? wrap(angle + (options.directionConvention === 'to' ? 180 : 0)) : null;

  return {
    observation: {
      time: timestamp,
      speed: validSpeed ? speed : null,
      direction,
    },
    valid,
  };
}

function deduplicate(observations: Observation[]): Observation[] {
  const unique: Observation[] = [];

  for (const observation of observations) {
    const previous = unique.at(-1);

    if (previous?.time === observation.time) {
      if (
        previous.speed !== observation.speed ||
        previous.direction !== observation.direction ||
        previous.gust !== observation.gust
      ) {
        throw new Error(
          'Conflicting observations share a timestamp. Select one station and resolve the duplicate upstream.'
        );
      }
    } else {
      unique.push(observation);
    }
  }

  return unique;
}

function extractGusts(series: DataFrame[], options: Options): Extraction {
  if (!options.gustField) {
    throw new Error('Select a gust speed field under Fields.');
  }
  const candidates = series
    .filter((f) => !options.frameRefId || f.refId === options.frameRefId)
    .flatMap((frame) => {
      const time = pickField(frame.fields, options.timeField, 'time', TIME_NAMES);
      const speed = pickField(frame.fields, options.gustField, 'number', /^$/);
      if (!time || !speed) {
        return [];
      }
      const direction = options.gustDirectionField
        ? pickField(frame.fields, options.gustDirectionField, 'number', /^$/)
        : undefined;
      if (
        direction === speed ||
        (options.gustDirectionField && options.gustDirectionField === options.directionField) ||
        options.gustField === options.speedField
      ) {
        throw new Error('Select separate fields for gust reports and ordinary wind.');
      }
      return [{ frame, time, speed, direction }];
    });
  if (candidates.length !== 1) {
    throw new Error('Select one station frame with time and gust speed.');
  }
  const { frame, time, speed, direction } = candidates[0];
  if (frame.length > MAX_OBSERVATIONS) {
    throw new Error('Too many gust reports. Select a shorter range.');
  }
  let rejected = 0;
  const observations: Observation[] = [];
  for (let i = 0; i < frame.length; i++) {
    const t = time.values[i];
    if (!isFiniteNumber(t) || Math.abs(t) > MAX_TIMESTAMP_MS) {
      rejected++;
      continue;
    }
    const { observation } = convertObservation(t, speed.values[i], direction?.values[i], options);
    if (observation.speed === null || observation.speed > 150) {
      rejected++;
      continue;
    }
    if (observation.speed === 0) {
      observation.direction = null;
    }
    observations.push(observation);
  }
  observations.sort((a, b) => a.time - b.time);
  return { observations, rejected };
}

export function extract(series: DataFrame[], options: Options): Extraction {
  if (options.view === 'gusts') {
    return extractGusts(series, options);
  }
  const { frame, timeField, speedField, directionField, gustField } = selectWindFrame(series, options);
  const observations: Observation[] = [];
  let rejected = 0;

  for (let rowIndex = 0; rowIndex < frame.length; rowIndex += 1) {
    const timestamp: unknown = timeField.values[rowIndex];
    const hasValidTimestamp = isFiniteNumber(timestamp) && Math.abs(timestamp) <= MAX_TIMESTAMP_MS;

    if (!hasValidTimestamp) {
      rejected += 1;
      continue;
    }

    const conversion = convertObservation(
      timestamp,
      speedField.values[rowIndex],
      directionField.values[rowIndex],
      options
    );

    const gust = gustField?.values[rowIndex];
    if (isFiniteNumber(gust) && gust >= 0) {
      const ms = gust * UNIT_SCALE[options.inputUnit];
      if (Number.isFinite(displaySpeed(ms, options.displayUnit)) && ms <= 150) {
        conversion.observation.gust = ms;
      }
    }

    if (!conversion.valid) {
      rejected += 1;
    }

    observations.push(conversion.observation);
  }

  observations.sort((left, right) => left.time - right.time);
  return { observations: deduplicate(observations), rejected };
}
