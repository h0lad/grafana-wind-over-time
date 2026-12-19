import type { GrafanaTheme2 } from '@grafana/data';
import { createTheme } from '@grafana/data';
import { useTheme2 } from '@grafana/ui';
import { useMemo } from 'react';

type PlainObject = Record<string, unknown>;

let defaultTheme: GrafanaTheme2 | undefined;

function getDefaultTheme(): GrafanaTheme2 {
  return (defaultTheme ??= createTheme());
}

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function mergeDeep(base: unknown, override: unknown): unknown {
  if (override === undefined || override === null) {
    return base;
  }

  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override;
  }

  const merged: PlainObject = { ...base };

  for (const key of Object.keys(override)) {
    merged[key] = mergeDeep(base[key], override[key]);
  }

  return merged;
}

export function completeTheme(theme: unknown): GrafanaTheme2 {
  return mergeDeep(getDefaultTheme(), theme) as GrafanaTheme2;
}

export function useSafeTheme(): GrafanaTheme2 {
  const theme = useTheme2();

  return useMemo(() => completeTheme(theme), [theme]);
}

export function useStyles<T>(getStyles: (theme: GrafanaTheme2) => T): T {
  const theme = useSafeTheme();

  return useMemo(() => getStyles(theme), [getStyles, theme]);
}
