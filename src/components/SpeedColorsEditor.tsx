import type { StandardEditorProps } from '@grafana/data';
import { ColorPicker } from '@grafana/ui';
import React, { useId, useState } from 'react';
import type { ColorUnit, SpeedColor } from '../model/speedColors';
import {
  BEAUFORT_LIMITS,
  DEFAULT_SPEED_COLORS,
  MAX_COLOR_STOPS,
  colorPreset,
  speedFromColorUnit,
  speedInColorUnit,
  validSpeedColors,
  validSpeedColor,
} from '../model/speedColors';
import { useSafeTheme } from './theme';

const COLOR_UNITS: ColorUnit[] = ['m/s', 'km/h', 'kn', 'mph', 'bft'];
const MIN_STOP_COUNT = 2;

function replaceStop(stops: SpeedColor[], stopIndex: number, patch: Partial<SpeedColor>): SpeedColor[] {
  return stops.map((stop, index) => (index === stopIndex ? { ...stop, ...patch } : stop));
}

function nextStopLimit(stops: SpeedColor[], unit: ColorUnit): number {
  const last = stops.at(-1)!;

  if (unit !== 'bft') {
    return last.from + 5;
  }

  return BEAUFORT_LIMITS[speedInColorUnit(last.from, 'bft') + 1];
}

function parsedLimit(input: string, unit: ColorUnit): number {
  return input === '' ? NaN : speedFromColorUnit(Number(input), unit);
}

function controlStyle(theme: ReturnType<typeof useSafeTheme>): React.CSSProperties {
  return {
    minWidth: 0,
    width: '100%',
    color: theme.colors.text.primary,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.medium}`,
    borderRadius: theme.shape.radius.default,
    padding: '4px 6px',
    minHeight: 30,
    font: 'inherit',
  };
}

function monospaceStyle(theme: ReturnType<typeof useSafeTheme>, fontSize?: number): React.CSSProperties {
  if (fontSize === undefined) {
    return { fontFamily: theme.typography.fontFamilyMonospace };
  }

  return {
    fontFamily: theme.typography.fontFamilyMonospace,
    fontSize,
  };
}

export function SpeedColorsEditor({ value, onChange }: StandardEditorProps<SpeedColor[]>) {
  const theme = useSafeTheme();
  const editorId = useId();
  const [unit, setUnit] = useState<ColorUnit>('m/s');
  const [preset, setPreset] = useState('strength');
  const [draft, setDraft] = useState<SpeedColor[] | undefined>();
  const [previousValue, setPreviousValue] = useState(value);

  if (previousValue !== value) {
    setPreviousValue(value);
    setDraft(undefined);
  }

  const stops = draft ?? (validSpeedColors(value) ? value : DEFAULT_SPEED_COLORS);
  const valid = validSpeedColors(stops);
  const beaufort = stops.every((stop) => BEAUFORT_LIMITS.includes(stop.from));
  const control = controlStyle(theme);

  const update = (next: SpeedColor[]) => {
    setDraft(next);

    if (validSpeedColors(next)) {
      onChange(next);
    }
  };

  const applyPreset = () => {
    setDraft(undefined);
    onChange(colorPreset(preset));
  };

  const changeLimit = (stopIndex: number, input: string) => {
    update(replaceStop(stops, stopIndex, { from: parsedLimit(input, unit) }));
  };

  const changeColor = (stopIndex: number, color: string) => {
    update(replaceStop(stops, stopIndex, { color }));
  };

  const removeStop = (stopIndex: number) => {
    update(stops.filter((_, index) => index !== stopIndex));
  };

  const addStop = () => {
    const last = stops.at(-1)!;
    update([...stops, { from: nextStopLimit(stops, unit), color: last.color }]);
  };

  return (
    <div data-testid="speed-colors-editor" style={{ display: 'grid', gap: 8, fontVariantNumeric: 'tabular-nums' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8 }}>
        <select
          aria-label="Color preset"
          style={control}
          value={preset}
          onChange={(event) => setPreset(event.target.value)}
        >
          <option value="strength">Beaufort wind strength</option>
          <option value="gale">Gale and storm emphasis</option>
          <option value="blue">Windrose blue</option>
          <option value="gradient">Two-color ramp</option>
        </select>
        <button type="button" style={control} onClick={applyPreset}>
          Apply
        </button>
      </div>
      <label htmlFor={`${editorId}-unit`}>Edit limits in</label>
      <select
        id={`${editorId}-unit`}
        aria-label="Color limit unit"
        style={control}
        value={unit}
        onChange={(event) => setUnit(event.target.value as ColorUnit)}
      >
        {COLOR_UNITS.map((item) => (
          <option key={item} value={item} disabled={item === 'bft' && !beaufort}>
            {item === 'bft' ? 'Beaufort' : item}
          </option>
        ))}
      </select>
      {stops.map((stop, index) => (
        <div
          key={index}
          data-testid="speed-color-stop"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(75px, 1fr) 32px 76px 24px',
            gap: 6,
            alignItems: 'center',
          }}
        >
          <input
            aria-label={`Lower speed limit ${index + 1}`}
            type="number"
            style={control}
            min={0}
            max={unit === 'bft' ? 12 : undefined}
            step={unit === 'bft' ? 1 : 'any'}
            disabled={index === 0}
            value={Number.isFinite(stop.from) ? Number(speedInColorUnit(stop.from, unit).toPrecision(12)) : ''}
            onChange={(event) => changeLimit(index, event.target.value)}
          />
          <ColorPicker color={stop.color} onChange={(color) => changeColor(index, color)} enableNamedColors={false} />
          <input
            aria-label={`Color hex ${index + 1}`}
            value={stop.color}
            style={{ ...control, ...monospaceStyle(theme, 11) }}
            onChange={(event) => changeColor(index, event.target.value)}
          />
          <button
            type="button"
            style={control}
            aria-label={`Remove color stop ${index + 1}`}
            disabled={index === 0 || stops.length <= MIN_STOP_COUNT}
            onClick={() => removeStop(index)}
          >
            ×
          </button>
        </div>
      ))}
      {!valid && (
        <div role="alert" style={{ color: theme.colors.error.text }}>
          Use 2 to 16 strictly increasing limits starting at 0, with opaque hex colors. The last valid palette stays
          active.
        </div>
      )}
      <button
        type="button"
        style={control}
        disabled={stops.length >= MAX_COLOR_STOPS || (unit === 'bft' && stops.at(-1)!.from >= 32.7)}
        onClick={addStop}
      >
        Add color stop
      </button>
    </div>
  );
}

export function SpeedColorValueEditor({ value, onChange, item }: StandardEditorProps<string>) {
  const theme = useSafeTheme();
  const [draft, setDraft] = useState<string>();
  const [previousValue, setPreviousValue] = useState(value);

  if (previousValue !== value) {
    setPreviousValue(value);
    setDraft(undefined);
  }

  const color = draft ?? value;

  const update = (next: string) => {
    setDraft(next);

    if (validSpeedColor(next)) {
      onChange(next);
    }
  };

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: '32px minmax(0, 1fr)', gap: 8, alignItems: 'center' }}>
        <ColorPicker color={color} onChange={update} enableNamedColors={false} />
        <input
          id={item?.id}
          aria-label={item?.name ?? 'Hex color'}
          value={color}
          onChange={(event) => update(event.target.value)}
          style={{ ...controlStyle(theme), font: undefined, ...monospaceStyle(theme) }}
        />
      </div>
      {!validSpeedColor(color) && (
        <div role="alert" style={{ color: theme.colors.error.text }}>
          Enter an opaque 6-digit hex color. The last valid color stays active.
        </div>
      )}
    </div>
  );
}
