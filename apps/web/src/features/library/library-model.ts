/**
 * Library model (T-023): the Guardadas catalog, v11 parity (TDD §12).
 * Items are `{ id, kind, name, at, data }` snapshots of Mi Ruta or of a
 * weekly plan; `data` keeps the typed shapes of the features (route trips,
 * plan entries) and the backup serializer converts to/from the v11 JSON
 * shapes. Read-back always goes through the validation boundaries of the
 * route and plan features.
 */
import type { RouteTrip } from '../route/route-model.js';
import { parseRouteTrip } from '../route/trips-adapter.js';
import type { PlanEntryMap } from '../plan/plan-model.js';
import { parseEntryMap } from '../plan/plan-model.js';

export type SavedKind = 'route' | 'plan';

export interface SavedRouteData {
  readonly trips: readonly RouteTrip[];
}

export interface SavedPlanData {
  readonly name: string;
  readonly entries: PlanEntryMap;
}

export type SavedData = SavedRouteData | SavedPlanData;

export interface SavedItem {
  readonly id: string;
  readonly kind: SavedKind;
  readonly name: string;
  readonly at: number;
  readonly data: SavedData;
}

export interface SavedItemSummary {
  readonly id: string;
  readonly kind: SavedKind;
  readonly name: string;
  readonly at: number;
}

export interface LibraryState {
  readonly items: readonly SavedItem[];
}

export const emptyLibraryState = (): LibraryState => ({ items: [] });

export const newSavedItemId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `l${Date.now().toString(36)}${Math.floor(Math.random() * 1_000_000).toString(36)}`;
};

export const summarize = (items: readonly SavedItem[]): readonly SavedItemSummary[] =>
  items.map((item) => ({ id: item.id, kind: item.kind, name: item.name, at: item.at }));

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';

const toText = (value: unknown, limit: number): string =>
  typeof value === 'string' ? value.slice(0, limit) : '';

const parseItem = (value: unknown): SavedItem | null => {
  if (!isObject(value)) return null;
  const kind = value['kind'];
  if (kind !== 'route' && kind !== 'plan') return null;
  const rawAt = value['at'];
  const at = typeof rawAt === 'number' && Number.isFinite(rawAt) && rawAt >= 0 ? rawAt : Date.now();
  const id = toText(value['id'], 64).trim();
  if (kind === 'route') {
    const rawTrips = (value['data'] as Record<string, unknown> | undefined)?.['trips'];
    const trips: RouteTrip[] = [];
    if (Array.isArray(rawTrips)) {
      for (const trip of rawTrips) {
        const parsed = parseRouteTrip(trip);
        if (parsed !== null) trips.push(parsed);
      }
    }
    return {
      id: id === '' ? newSavedItemId() : id,
      kind,
      name: toText(value['name'], 60).trim() || 'Sin nombre',
      at,
      data: { trips },
    };
  }
  const data = value['data'];
  if (!isObject(data)) return null;
  return {
    id: id === '' ? newSavedItemId() : id,
    kind,
    name: toText(value['name'], 60).trim() || 'Sin nombre',
    at,
    data: { name: toText(data['name'], 60), entries: parseEntryMap(data['entries'] ?? data['t']) },
  };
};

/** Structural validation boundary for everything read back from storage. */
export const parseLibraryState = (value: unknown): LibraryState | null => {
  if (!isObject(value)) return null;
  const rawItems = value['items'];
  if (!Array.isArray(rawItems)) return null;
  const items: SavedItem[] = [];
  for (const entry of rawItems.slice(0, 100)) {
    const parsed = parseItem(entry);
    if (parsed !== null) items.push(parsed);
  }
  return { items };
};
