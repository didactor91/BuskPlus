/**
 * T-220 · publish model (RFC §4.1 FR-D7 + «Reglas del flujo de publicar
 * viaje (F3)»): pure rules for the multi-step publish flow, shared by the
 * flow components and their tests.
 *
 * - Step 1: date (defaults to today), truck (the driver default is the
 *   first option) and initial km.
 * - Step 2: stores and load types, which opens and sends the trip.
 * - The client selector only appears when the driver works for more than
 *   one client.
 * - Closing asks the final km (≥ initial km) and builds a `trip.close`
 *   outbox mutation.
 *
 * Trip ids are client UUIDv7 (TDD §5.3/§7): the server contract rejects
 * other versions, and the id is the idempotency key of the outbox
 * mutation. Stop `storeId`s are the UUID keys of `GET /api/v1/stores`
 * (the shop codes of the Mi Ruta route feature never reach this payload).
 */
import type { CreateTripSyncPayload, CreateTripStopInput } from '../../api/contracts.js';
import type { OutboxEnqueueInput } from '../../sync/outbox.js';
import { createUuidV7 } from '../../sync/uuid7.js';
import type { LoadType } from '@buskplu/schema';

export interface TruckOption {
  readonly id: string;
  readonly label: string;
}

export interface ClientOption {
  readonly id: string;
  readonly name: string;
}

export interface StoreOption {
  /** UUID of the store (`GET /api/v1/stores`), not the shop code. */
  readonly value: string;
  readonly label: string;
}

/** Driver context injected by the host (me/trucks/clients of TDD §8). */
export interface DriverContext {
  readonly trucks?: readonly TruckOption[];
  readonly clients?: readonly ClientOption[];
  readonly defaultTruckId?: string | null;
  readonly defaultClientId?: string | null;
}

export interface PublishStop {
  readonly storeId: string;
  readonly types: readonly LoadType[];
}

export interface PublishDraft {
  readonly tripDate: string;
  readonly truckId: string | null;
  readonly kmStart: number | null;
  readonly clientId: string | null;
  readonly stops: readonly PublishStop[];
}

export interface PublishFieldErrors {
  readonly tripDate?: string;
  readonly truckId?: string;
  readonly kmStart?: string;
  readonly clientId?: string;
  readonly kmEnd?: string;
  readonly stops?: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Local calendar date (YYYY-MM-DD) of the given instant. */
export function todayIso(nowMs: number = Date.now()): string {
  const day = new Date(nowMs);
  const month = `${day.getMonth() + 1}`.padStart(2, '0');
  const date = `${day.getDate()}`.padStart(2, '0');
  return `${day.getFullYear()}-${month}-${date}`;
}

const isInt = (value: number | null): value is number =>
  value !== null && Number.isInteger(value);

/** Truck options with the driver default first, then the rest in order. */
export function orderedTrucks(context: DriverContext): readonly TruckOption[] {
  const trucks = context.trucks ?? [];
  const { defaultTruckId } = context;
  if (defaultTruckId === undefined || defaultTruckId === null) return trucks;
  const head = trucks.filter((truck) => truck.id === defaultTruckId);
  const tail = trucks.filter((truck) => truck.id !== defaultTruckId);
  return [...head, ...tail];
}

/** RFC F3: the client selector only appears for more than one client. */
export function needsClientSelector(context: DriverContext): boolean {
  return (context.clients?.length ?? 0) > 1;
}

/** Step 1 defaults: date today, default truck, single client preselected. */
export function initialDraft(context: DriverContext, nowMs: number = Date.now()): PublishDraft {
  const trucks = orderedTrucks(context);
  const clients = context.clients ?? [];
  const clientId =
    context.defaultClientId ??
    (clients.length === 1 ? (clients[0]?.id ?? null) : null);
  return {
    tripDate: todayIso(nowMs),
    truckId: context.defaultTruckId ?? (trucks[0]?.id ?? null),
    kmStart: null,
    clientId: clientId ?? null,
    stops: [],
  };
}

export function validateStep1(draft: PublishDraft): PublishFieldErrors {
  const errors: { tripDate?: string; truckId?: string; kmStart?: string } = {};
  if (!ISO_DATE.test(draft.tripDate) || Number.isNaN(Date.parse(draft.tripDate))) {
    errors.tripDate = 'La fecha es obligatoria (AAAA-MM-DD).';
  }
  if (draft.truckId === null) {
    errors.truckId = 'Elige un camión.';
  }
  if (!isInt(draft.kmStart) || draft.kmStart < 0) {
    errors.kmStart = 'Los km iniciales son obligatorios (entero ≥ 0).';
  }
  return errors;
}

export function validateStep2(draft: PublishDraft, context: DriverContext): PublishFieldErrors {
  const errors: { clientId?: string; stops?: string } = {};
  if (needsClientSelector(context) && draft.clientId === null) {
    errors.clientId = 'Elige el cliente del viaje.';
  }
  if (draft.stops.length === 0) {
    errors.stops = 'Añade al menos una parada con su tipo de carga.';
  }
  if (draft.stops.some((stop) => stop.storeId === '' || stop.types.length === 0)) {
    errors.stops = 'Cada parada necesita tienda y al menos un tipo de carga.';
  }
  return errors;
}

export interface CreateTripPlan {
  readonly tripId: string;
  readonly enqueue: Extract<OutboxEnqueueInput, { type: 'trip.create' }>;
}

/** Builds the `trip.create` outbox mutation of a validated draft. */
export function buildCreateTrip(
  draft: PublishDraft,
  uuid: () => string = createUuidV7,
): CreateTripPlan {
  if (draft.truckId === null || draft.kmStart === null) {
    throw new Error('publish: the draft must pass validateStep1 before building the trip');
  }
  const stops: CreateTripStopInput[] = draft.stops.map((stop) => ({
    id: uuid(),
    storeId: stop.storeId,
    types: [...stop.types],
  }));
  const payload: CreateTripSyncPayload = {
    truckId: draft.truckId,
    tripDate: draft.tripDate,
    kmStart: draft.kmStart,
    ...(draft.clientId !== null ? { clientId: draft.clientId } : {}),
    stops,
  };
  const tripId = uuid();
  return { tripId, enqueue: { type: 'trip.create', tripId, payload } };
}

/** Final km rule: required, integer, ≥ initial km. */
export function validateKmEnd(kmEnd: number | null, kmStart: number): string | null {
  if (!isInt(kmEnd) || kmEnd < kmStart) {
    return 'Los km finales son obligatorios y deben ser ≥ los km iniciales.';
  }
  return null;
}

export function buildCloseEnqueue(
  tripId: string,
  kmEnd: number,
): Extract<OutboxEnqueueInput, { type: 'trip.close' }> {
  return { type: 'trip.close', tripId, payload: { kmEnd } };
}
