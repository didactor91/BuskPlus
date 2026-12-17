/**
 * T-105 · trip content comparison (ADR-007): the sync module replays outbox
 * mutations and must distinguish "already applied" (duplicate) from a real
 * conflict. A mutation is a duplicate when applying it would leave the trip
 * exactly as stored, so both sides are compared through one normalized shape.
 */
import type { CreateTripCommand, UpdateTripPatch } from './repository';
import type { TripDto } from './contracts';

/** Sorted `dock → carts` pairs so JSON comparison is order-independent. */
function normalizedDocks(
  docks: Readonly<Record<string, number>>,
): readonly (readonly [string, number])[] {
  return Object.entries(docks).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export interface TripStopContent {
  readonly id: string;
  readonly storeId: string;
  readonly types: readonly string[];
  readonly carts: number;
  readonly done: boolean;
  readonly note: string | null;
  readonly docks: readonly (readonly [string, number])[];
}

export interface TripContent {
  readonly clientId: string;
  readonly truckId: string;
  readonly tripDate: string;
  readonly shift: string | null;
  readonly kind: string;
  readonly loadLabel: string | null;
  readonly kmStart: number;
  readonly stops: readonly TripStopContent[];
}

/** The stored content of a trip, including the decrypted stop notes. */
export function contentOfTrip(trip: TripDto): TripContent {
  return {
    clientId: trip.clientId,
    truckId: trip.truckId,
    tripDate: trip.tripDate,
    shift: trip.shift,
    kind: trip.kind,
    loadLabel: trip.loadLabel,
    kmStart: trip.kmStart,
    stops: trip.stops.map((stop) => ({
      id: stop.id,
      storeId: stop.storeId,
      types: [...stop.types],
      carts: stop.carts,
      done: stop.done,
      note: stop.note,
      docks: normalizedDocks(stop.docks),
    })),
  };
}

/** The content a create command would produce (stop positions by order). */
export function contentOfCommand(command: CreateTripCommand): TripContent {
  return {
    clientId: command.clientId,
    truckId: command.truckId,
    tripDate: command.tripDate,
    shift: command.shift,
    kind: command.kind,
    loadLabel: command.loadLabel,
    kmStart: command.kmStart,
    stops: command.stops.map((stop) => ({
      id: stop.id,
      storeId: stop.storeId,
      types: [...stop.types],
      carts: stop.carts,
      done: stop.done,
      note: stop.note,
      docks: normalizedDocks(stop.docks),
    })),
  };
}

/**
 * The content the patch would produce applied to the current trip: absent
 * fields keep the stored value; `stops`, when present, replace the list.
 */
export function mergedContent(trip: TripDto, patch: UpdateTripPatch): TripContent {
  return {
    clientId: trip.clientId,
    truckId: patch.truckId ?? trip.truckId,
    tripDate: patch.tripDate ?? trip.tripDate,
    shift: 'shift' in patch ? (patch.shift ?? null) : trip.shift,
    kind: patch.kind ?? trip.kind,
    loadLabel: 'loadLabel' in patch ? (patch.loadLabel ?? null) : trip.loadLabel,
    kmStart: patch.kmStart ?? trip.kmStart,
    stops: (patch.stops ?? trip.stops).map((stop) => ({
      id: stop.id,
      storeId: stop.storeId,
      types: [...stop.types],
      carts: stop.carts,
      done: stop.done,
      note: stop.note,
      docks: normalizedDocks(stop.docks),
    })),
  };
}

/** Exact-content equality over the normalized shapes. */
export function contentsEqual(a: TripContent, b: TripContent): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
