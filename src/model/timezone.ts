const HOUR_MS = 3600000;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(key: string, zone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const id = `${key}|${zone}`;
  let cached = formatters.get(id);

  if (!cached) {
    cached = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone });
    formatters.set(id, cached);
  }

  return cached;
}

function isSupported(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function browserZone(): string {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

  return zone && isSupported(zone) ? zone : 'UTC';
}

export function resolveTimeZone(zone?: string | null): string {
  const value = (zone ?? '').trim();

  if (!value || value === 'browser' || value === 'default') {
    return browserZone();
  }

  if (/^utc$/i.test(value)) {
    return 'UTC';
  }

  return isSupported(value) ? value : 'UTC';
}

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClock(time: number, zone: string): WallClock {
  const parts = formatter('parts', zone, {
    era: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(time);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const era = parts.find((part) => part.type === 'era')?.value ?? '';
  const year = value('year');

  return {
    year: /^B/i.test(era) ? 1 - year : year,
    month: value('month'),
    day: value('day'),
    hour: value('hour') % 24,
    minute: value('minute'),
    second: value('second'),
  };
}

export function zoneOffset(time: number, zone: string): number {
  if (zone === 'UTC') {
    return 0;
  }

  const clock = wallClock(time, zone);
  const date = new Date(0);
  date.setUTCFullYear(clock.year, clock.month - 1, clock.day);
  date.setUTCHours(clock.hour, clock.minute, clock.second, 0);
  const whole = Math.floor(time / 1000) * 1000;
  const offset = date.getTime() - whole;

  return Number.isFinite(offset) && Math.abs(offset) < 2 * 24 * HOUR_MS ? offset : 0;
}

export function toWallTime(time: number, zone: string): number {
  return time + zoneOffset(time, zone);
}

export function fromWallTime(wall: number, zone: string): number {
  if (zone === 'UTC') {
    return wall;
  }

  const first = wall - zoneOffset(wall, zone);
  const second = wall - zoneOffset(first, zone);

  if (toWallTime(second, zone) === wall) {
    return second;
  }

  return Math.max(first, second);
}

export function timeLabel(time: number, zone: string, seconds = false): [string, string] {
  const day = formatter('day', zone, { day: '2-digit', month: 'short' }).format(time);
  const clock = formatter(seconds ? 'clock-s' : 'clock', zone, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    ...(seconds ? { second: '2-digit' } : {}),
  }).format(time);

  return [day, clock];
}

export function dateTimeLabel(time: number, zone: string): string {
  const [day, clock] = timeLabel(time, zone, true);

  return `${day} ${wallClock(time, zone).year} ${clock}`;
}

export function yearLabel(from: number, to: number, zone: string): string {
  const first = wallClock(from, zone).year;
  const last = wallClock(to, zone).year;

  return first === last ? String(first) : `${first}–${last}`;
}

export function dayIndex(time: number, zone: string): number {
  return Math.floor(toWallTime(time, zone) / (24 * HOUR_MS));
}
