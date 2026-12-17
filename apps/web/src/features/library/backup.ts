/**
 * Backup serialization (T-023, TDD §12): JSON compatible with the v11
 * backups (`buskplu-copia-AAAA-MM-DD.json`, `{ app: 'buskplu', v: 1,
 * kind: 'backup', at, state: { trips, active, plan }, lib }`) so both
 * directions — export to v11 and import from v11 — keep working. Our typed
 * feature shapes are converted to/from the legacy shapes and validated with
 * the `@buskplu/schema` enums through the route/plan validation boundaries.
 */
import { loadTypeSchema, tripKindSchema } from '@buskplu/schema';
import type { LoadType, TripKind } from '@buskplu/schema';
import type { RouteState, RouteTrip } from '../route/route-model.js';
import { parseRouteTrip } from '../route/trips-adapter.js';
import type { PlanEntry, PlanEntryMap, PlanWeek } from '../plan/plan-model.js';
import { emptyPlanWeek, newId, parsePlanWeek } from '../plan/plan-model.js';
import type { LibraryState, SavedData, SavedItem } from './library-model.js';

export const BACKUP_APP = 'buskplu';
export const BACKUP_VERSION = 1;
export const BACKUP_KIND = 'backup' as const;

/** v11 file name: local date as `buskplu-copia-AAAA-MM-DD.json`. */
export const backupFileName = (now: Date = new Date()): string => {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${BACKUP_APP}-copia-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
};

/* ---------- v11 shapes (import boundary, mirrors legacy/BuskPlu_v11.html) ---------- */

interface V11Stop {
  readonly id: string;
  readonly types: LoadType[];
  readonly carros?: number;
  readonly nevera?: boolean;
  readonly done?: boolean;
}

interface V11Trip {
  readonly id: string;
  readonly name: string;
  readonly load: string;
  readonly note: string;
  readonly kind: TripKind;
  readonly done: boolean;
  readonly end: number;
  readonly kmStart: number | null;
  readonly kmEnd: number | null;
  readonly stops: readonly V11Stop[];
}

interface V11Plan {
  readonly name: string;
  readonly day: number;
  readonly shift: string;
  readonly t: Readonly<Record<string, readonly V11Trip[]>>;
}

interface V11Item {
  readonly id: string;
  readonly kind: 'route' | 'plan';
  readonly name: string;
  readonly at: number;
  readonly data:
    | { readonly trips?: readonly V11Trip[] }
    | { readonly name?: string; readonly t?: Readonly<Record<string, readonly V11Trip[]>> };
}

export interface BackupPayload {
  readonly app: typeof BACKUP_APP;
  readonly v: number;
  readonly kind: typeof BACKUP_KIND;
  readonly at: number;
  readonly state: {
    readonly trips: readonly V11Trip[];
    readonly active: string | null;
    readonly plan: V11Plan;
  };
  readonly lib: readonly V11Item[];
}

export interface ParsedBackup {
  readonly route: RouteState;
  readonly plan: PlanWeek;
  readonly library: LibraryState;
}

const toText = (value: unknown, limit: number): string =>
  typeof value === 'string' ? value.slice(0, limit) : '';

const toKm = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';

const parseKind = (value: unknown): TripKind => {
  const parsed = tripKindSchema.safeParse(value);
  return parsed.success ? parsed.data : 'ruta';
};

/* ---------- export: typed shapes → v11 shapes ---------- */

const tripToV11 = (trip: RouteTrip): V11Trip => ({
  id: trip.id,
  name: trip.label,
  load: '',
  note: '',
  kind: trip.kind,
  done: trip.stops.some((stop) => stop.done),
  end: 0,
  kmStart: trip.kmStart,
  kmEnd: trip.kmEnd,
  stops: trip.stops.map((stop) => ({
    id: stop.storeId,
    types: [...stop.types],
    carros: stop.carts,
    nevera: false,
    done: stop.done,
  })),
});

const entryToV11 = (entry: PlanEntry): V11Trip => ({
  id: '',
  name: entry.name,
  load: entry.load,
  note: entry.note,
  kind: entry.kind,
  done: false,
  end: 0,
  kmStart: null,
  kmEnd: null,
  stops: entry.stops.map((stop) => ({ id: stop.storeId, types: [...stop.types] })),
});

const entriesToV11 = (entries: PlanEntryMap): Record<string, readonly V11Trip[]> => {
  const result: Record<string, readonly V11Trip[]> = {};
  for (const [key, list] of Object.entries(entries)) result[key] = list.map(entryToV11);
  return result;
};

const planToV11 = (plan: PlanWeek): V11Plan => ({
  name: plan.name,
  day: plan.day,
  shift: plan.shift,
  t: entriesToV11(plan.entries),
});

const itemToV11 = (item: SavedItem): V11Item => ({
  id: item.id,
  kind: item.kind,
  name: item.name,
  at: item.at,
  data:
    item.kind === 'route' && 'trips' in item.data
      ? { trips: item.data.trips.map(tripToV11) }
      : 'name' in item.data
        ? { name: item.data.name, t: entriesToV11(item.data.entries) }
        : { trips: [] },
});

/** Builds the v11-compatible backup file object. */
export const buildBackupPayload = (input: {
  route: RouteState;
  plan: PlanWeek;
  library: LibraryState;
  at?: number;
}): BackupPayload => ({
  app: BACKUP_APP,
  v: BACKUP_VERSION,
  kind: BACKUP_KIND,
  at: input.at ?? Date.now(),
  state: {
    trips: input.route.trips.map(tripToV11),
    active: input.route.activeId,
    plan: planToV11(input.plan),
  },
  lib: input.library.items.map(itemToV11),
});

/** Builds the v11-compatible single-item file object (`Guardar` export). */
export const buildItemPayload = (
  item: SavedItem,
  at: number = Date.now(),
): {
  app: typeof BACKUP_APP;
  v: number;
  kind: SavedItem['kind'];
  id: string;
  name: string;
  at: number;
  data: V11Item['data'];
} => ({
  app: BACKUP_APP,
  v: BACKUP_VERSION,
  kind: item.kind,
  id: item.id,
  name: item.name,
  at,
  data: itemToV11(item).data,
});

/* ---------- import: v11 shapes → typed shapes ---------- */

const stopFromV11 = (
  value: unknown,
): { storeId: string; types: LoadType[]; carts: number; done: boolean } | null => {
  if (!isObject(value)) return null;
  const id = value['id'] ?? value['storeId'];
  if (typeof id !== 'string' || id === '') return null;
  const types: LoadType[] = [];
  const rawTypes = value['types'];
  if (Array.isArray(rawTypes)) {
    for (const token of rawTypes) {
      const parsed = loadTypeSchema.safeParse(token);
      if (parsed.success && !types.includes(parsed.data)) types.push(parsed.data);
    }
  }
  return {
    storeId: id,
    types,
    carts: toKm(value['carros'] ?? value['carts']) ?? 0,
    done: value['done'] === true,
  };
};

const tripFromV11 = (value: unknown): RouteTrip | null => {
  if (!isObject(value)) return null;
  const id = typeof value['id'] === 'string' && value['id'] !== '' ? value['id'] : newId();
  const rawStops = value['stops'];
  const stops: { storeId: string; types: LoadType[]; carts: number; done: boolean }[] = [];
  if (Array.isArray(rawStops)) {
    for (const stop of rawStops) {
      const parsed = stopFromV11(stop);
      if (parsed !== null) stops.push(parsed);
    }
  }
  return parseRouteTrip({
    id,
    label: toText(value['name'] ?? value['label'], 40),
    kind: parseKind(value['kind']),
    kmStart: toKm(value['kmStart']),
    kmEnd: toKm(value['kmEnd']),
    stops,
  });
};

const tripsFromV11 = (value: unknown): readonly RouteTrip[] => {
  if (!Array.isArray(value)) return [];
  return value.map(tripFromV11).filter((trip): trip is RouteTrip => trip !== null);
};

const entriesFromV11 = (value: unknown): PlanEntryMap => {
  // `parsePlanWeek` accepts both `id` and `storeId` keys, so run the map
  // through the same validation boundary the plan store uses.
  return parsePlanWeek({ name: '', day: 1, shift: 'T', t: value })?.entries ?? {};
};

const itemFromV11 = (value: unknown, fallbackAt: number): SavedItem | null => {
  if (!isObject(value)) return null;
  const kind = value['kind'];
  if (kind !== 'route' && kind !== 'plan') return null;
  const id = typeof value['id'] === 'string' && value['id'] !== '' ? value['id'] : newId();
  const rawAt = value['at'];
  const at = typeof rawAt === 'number' && Number.isFinite(rawAt) && rawAt >= 0 ? rawAt : fallbackAt;
  const name = toText(value['name'], 60).trim() || 'Sin nombre';
  const data = isObject(value['data']) ? value['data'] : {};
  let saved: SavedData;
  if (kind === 'route') {
    saved = { trips: tripsFromV11(data['trips']) };
  } else {
    saved = {
      name: toText(data['name'], 60),
      entries: entriesFromV11(data['t'] ?? data['entries']),
    };
  }
  return { id, kind, name, at, data: saved };
};

const itemsFromV11 = (value: unknown, fallbackAt: number): readonly SavedItem[] => {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 100)
    .map((item) => itemFromV11(item, fallbackAt))
    .filter((item): item is SavedItem => item !== null);
};

/** Parses a v11/BuskPlu backup file; null when it is not a valid backup. */
export const parseBackupPayload = (raw: string): ParsedBackup | null => {
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  if (value['app'] !== BACKUP_APP || value['v'] !== BACKUP_VERSION || value['kind'] !== BACKUP_KIND)
    return null;
  const state = isObject(value['state']) ? value['state'] : {};
  if ('trips' in state && !Array.isArray(state['trips'])) return null;
  const at = typeof value['at'] === 'number' && Number.isFinite(value['at']) ? value['at'] : 0;
  const trips = tripsFromV11(state['trips']);
  const rawActive = state['active'];
  const activeId =
    typeof rawActive === 'string' && trips.some((trip) => trip.id === rawActive) ? rawActive : null;
  const plan = parsePlanWeek(state['plan']) ?? emptyPlanWeek();
  return {
    route: { trips, activeId },
    plan,
    library: { items: itemsFromV11(value['lib'], at) },
  };
};

export interface ParsedItemImport {
  readonly item: SavedItem;
}

/** Parses a single-item export file (`kind: 'route' | 'plan'`). */
export const parseItemPayload = (raw: string): ParsedItemImport | null => {
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  if (value['app'] !== BACKUP_APP || value['v'] !== BACKUP_VERSION) return null;
  if (value['kind'] !== 'route' && value['kind'] !== 'plan') return null;
  const item = itemFromV11(value, Date.now());
  return item === null ? null : { item };
};
