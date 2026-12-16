/**
 * Plan model (T-023): the weekly template Monday–Saturday with M/T shifts
 * (TDD §5.2 `bp-plan-week`, RFC FR-D3). Store ids are the shop codes of the
 * static catalog (like the route feature); load types, kinds and shifts are
 * the shared contracts of `@buskplu/schema`. The persisted shape stays
 * v11-compatible (TDD §12): entries keyed by `${weekday}${shift}`, weekdays
 * 1 (Monday) to 6 (Saturday), and stops that may arrive with the legacy
 * `id` key and are normalized to `storeId`.
 */
import { loadTypeSchema, shiftSchema, tripKindSchema, weekdaySchema } from '@buskplu/schema';
import type { LoadType, Shift, TripKind } from '@buskplu/schema';
import type { RouteTrip } from '../route/route-model.js';

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6;

export interface PlanStopRef {
  /** Shop code from the static catalog (e.g. `28`). */
  readonly storeId: string;
  readonly types: readonly LoadType[];
}

export interface PlanEntry {
  readonly name: string;
  readonly load: string;
  readonly note: string;
  readonly kind: TripKind;
  /** Stops in visiting order; the list position is the template position. */
  readonly stops: readonly PlanStopRef[];
}

/** Planned trips per `${weekday}${shift}` key (`1T`, `2M`…). */
export type PlanEntryMap = Readonly<Record<string, readonly PlanEntry[]>>;

export interface PlanWeek {
  readonly name: string;
  readonly day: Weekday;
  readonly shift: Shift;
  readonly entries: PlanEntryMap;
}

export const PLAN_DAYS: readonly string[] = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
];

export const PLAN_SHIFTS: readonly { readonly id: Shift; readonly label: string }[] = [
  { id: 'M', label: 'Mañana' },
  { id: 'T', label: 'Tarde' },
];

export const planKey = (day: Weekday, shift: Shift): string => `${day}${shift}`;

export const emptyPlanWeek = (): PlanWeek => ({ name: '', day: 1, shift: 'T', entries: {} });

/** Client-side id for entries and saved items (UUIDv7 at sync time). */
export const newId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bp${Date.now().toString(36)}${Math.floor(Math.random() * 1_000_000).toString(36)}`;
};

const toText = (value: unknown, limit: number): string =>
  typeof value === 'string' ? value.slice(0, limit) : '';

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';

const parseStop = (value: unknown): PlanStopRef | null => {
  if (!isObject(value)) return null;
  const storeId = value['storeId'] ?? value['id'];
  if (typeof storeId !== 'string' || storeId === '') return null;
  const types: LoadType[] = [];
  const rawTypes = value['types'];
  if (Array.isArray(rawTypes)) {
    for (const token of rawTypes) {
      const parsed = loadTypeSchema.safeParse(token);
      if (parsed.success && !types.includes(parsed.data)) types.push(parsed.data);
    }
  }
  return { storeId, types };
};

const parseEntry = (value: unknown): PlanEntry | null => {
  if (!isObject(value)) return null;
  const rawStops = value['stops'];
  const stops: PlanStopRef[] = [];
  if (Array.isArray(rawStops)) {
    for (const stop of rawStops.slice(0, 200)) {
      const parsed = parseStop(stop);
      if (parsed !== null) stops.push(parsed);
    }
  }
  const kind = tripKindSchema.safeParse(value['kind'] ?? 'ruta');
  return {
    name: toText(value['name'], 40),
    load: toText(value['load'], 80),
    note: toText(value['note'], 400),
    kind: kind.success ? kind.data : 'ruta',
    stops,
  };
};

const KEY_PATTERN = /^[1-6][MT]$/;

/** Parses an entries map; accepts v11 `t` maps (stops keyed by `id`). */
export const parseEntryMap = (value: unknown): PlanEntryMap => {
  if (!isObject(value)) return {};
  const entries: Record<string, readonly PlanEntry[]> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!KEY_PATTERN.test(key) || !Array.isArray(raw)) continue;
    const slot: PlanEntry[] = [];
    for (const entry of raw.slice(0, 30)) {
      const parsed = parseEntry(entry);
      if (parsed !== null) slot.push(parsed);
    }
    entries[key] = slot;
  }
  return entries;
};

/** Structural validation boundary for everything read back from storage. */
export const parsePlanWeek = (value: unknown): PlanWeek | null => {
  if (!isObject(value)) return null;
  const day = weekdaySchema.safeParse(value['day'] ?? 1);
  const shift = shiftSchema.safeParse(value['shift'] ?? 'T');
  return {
    name: toText(value['name'], 60),
    day: (day.success ? day.data : 1) as Weekday,
    shift: shift.success ? shift.data : 'T',
    entries: parseEntryMap(value['entries'] ?? value['t']),
  };
};

/** Converts a route trip into a template entry (the «Guardar» path). */
export const entryFromTrip = (trip: RouteTrip): PlanEntry => ({
  name: trip.label,
  load: '',
  note: '',
  kind: trip.kind,
  stops: trip.stops.map((stop) => ({ storeId: stop.storeId, types: [...stop.types] })),
});
