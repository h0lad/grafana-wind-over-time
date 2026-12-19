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

  return { frame, timeField, speedField, directionField };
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
      if (previous.speed !== observation.speed || previous.direction !== observation.direction) {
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

export function extract(series: DataFrame[], options: Options): Extraction {
  const { frame, timeField, speedField, directionField } = selectWindFrame(series, options);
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

    if (!conversion.valid) {
      rejected += 1;
    }

    observations.push(conversion.observation);
  }

  observations.sort((left, right) => left.time - right.time);
  return { observations: deduplicate(observations), rejected };
}
