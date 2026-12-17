/**
 * T-105 · plan template repository (TDD §7): parameterized SQL for the
 * weekly templates and their nested trips/stops. Template ids are
 * server-generated; stop positions follow the array order, and trip
 * positions are derived per `weekday`+`shift` group.
 */
import { randomUUID } from 'node:crypto';

import type { Sql, TransactionSql } from 'postgres';
import { planTemplateSchema, type PlanTemplate } from '@buskplu/schema';

import { validateTruckExists, validateStoresBelongToClient } from '../trips/repository';

import type { CreateTemplateInput, PatchTemplateInput, PlanTripInput } from './contracts';

interface TemplateRow {
  readonly id: string;
  readonly client_id: string;
  readonly truck_id: string | null;
  readonly name: string;
  readonly route_no: number | null;
}

interface TripRow {
  readonly id: string;
  readonly template_id: string;
  readonly weekday: number;
  readonly shift: string;
  readonly position: number;
  readonly kind: string;
  readonly load_label: string | null;
}

interface StopRow {
  readonly id: string;
  readonly plan_trip_id: string;
  readonly position: number;
  readonly store_id: string;
  readonly types: string[];
}

function mapTemplate(
  row: TemplateRow,
  tripRows: readonly TripRow[],
  stopRows: readonly StopRow[],
): PlanTemplate {
  const stopsByTrip = new Map<string, StopRow[]>();
  for (const stop of stopRows) {
    const list = stopsByTrip.get(stop.plan_trip_id) ?? [];
    list.push(stop);
    stopsByTrip.set(stop.plan_trip_id, list);
  }
  return planTemplateSchema.parse({
    id: row.id,
    clientId: row.client_id,
    truckId: row.truck_id,
    name: row.name,
    routeNo: row.route_no,
    trips: tripRows.map((trip) => ({
      id: trip.id,
      weekday: trip.weekday,
      shift: trip.shift,
      position: trip.position,
      kind: trip.kind,
      loadLabel: trip.load_label,
      stops: (stopsByTrip.get(trip.id) ?? []).map((stop) => ({
        id: stop.id,
        position: stop.position,
        storeId: stop.store_id,
        types: stop.types,
      })),
    })),
  });
}

async function insertTemplateChildren(
  handle: Sql | TransactionSql,
  templateId: string,
  clientId: string,
  trips: readonly PlanTripInput[],
): Promise<void> {
  // Shared invariant with trips: every stop references a store of the
  // template's own client (TDD §7 stores are client-scoped).
  await validateStoresBelongToClient(
    handle,
    clientId,
    trips.flatMap((trip) => trip.stops.map((stop) => stop.storeId)),
  );

  const counters = new Map<string, number>();
  for (const trip of trips) {
    const groupKey = `${trip.weekday}${trip.shift}`;
    const position = counters.get(groupKey) ?? 0;
    counters.set(groupKey, position + 1);

    const tripId = randomUUID();
    await handle`INSERT INTO plan_trips (id, template_id, weekday, shift, position, kind, load_label)
      VALUES (${tripId}, ${templateId}, ${trip.weekday}, ${trip.shift}, ${position}, ${trip.kind}, ${trip.loadLabel})`;
    for (const [stopPosition, stop] of trip.stops.entries()) {
      await handle`INSERT INTO plan_stops (id, plan_trip_id, position, store_id, types)
        VALUES (${randomUUID()}, ${tripId}, ${stopPosition}, ${stop.storeId}, ${stop.types})`;
    }
  }
}

/** Creates the template with its trips and stops in one transaction. */
export async function createTemplate(sql: Sql, input: CreateTemplateInput): Promise<PlanTemplate> {
  if (input.truckId !== null) {
    await validateTruckExists(sql, input.truckId);
  }
  const templateId = randomUUID();
  await sql.begin(async (tx) => {
    await tx`INSERT INTO plan_templates (id, client_id, truck_id, name, route_no)
      VALUES (${templateId}, ${input.clientId}, ${input.truckId}, ${input.name}, ${input.routeNo})`;
    await insertTemplateChildren(tx, templateId, input.clientId, input.trips);
  });
  const stored = await loadTemplate(sql, templateId);
  if (stored === null) {
    throw new Error(`template ${templateId} vanished right after creation`);
  }
  return stored;
}

async function loadTemplateRows(
  handle: Sql | TransactionSql,
  templateId: string,
): Promise<{
  readonly template: TemplateRow | null;
  readonly trips: readonly TripRow[];
  readonly stops: readonly StopRow[];
}> {
  const templates = await handle<TemplateRow[]>`SELECT id, client_id, truck_id, name, route_no
    FROM plan_templates WHERE id = ${templateId}`;
  const template = templates[0] ?? null;
  if (template === null) {
    return { template: null, trips: [], stops: [] };
  }
  const trips = await handle<
    TripRow[]
  >`SELECT id, template_id, weekday, shift, position, kind, load_label
    FROM plan_trips WHERE template_id = ${templateId}
    ORDER BY weekday, shift, position`;
  const tripIds = trips.map((trip) => trip.id);
  const stops =
    tripIds.length === 0
      ? []
      : await handle<StopRow[]>`SELECT id, plan_trip_id, position, store_id, types
        FROM plan_stops WHERE plan_trip_id = ANY(${tripIds}::uuid[])
        ORDER BY position`;
  return { template, trips, stops };
}

/** Loads one template as the `@buskplu/schema` contract, or `null`. */
export async function loadTemplate(sql: Sql, templateId: string): Promise<PlanTemplate | null> {
  const { template, trips, stops } = await loadTemplateRows(sql, templateId);
  return template === null ? null : mapTemplate(template, trips, stops);
}

/**
 * Lists templates ordered deterministically; `clientIds === null` means all
 * (admin), otherwise only the given clients (`user_clients` scoping).
 */
export async function listTemplates(
  sql: Sql,
  clientIds: readonly string[] | null,
): Promise<readonly PlanTemplate[]> {
  const rows =
    clientIds === null
      ? await sql<TemplateRow[]>`SELECT id, client_id, truck_id, name, route_no
        FROM plan_templates
        ORDER BY client_id, lower(name), id`
      : clientIds.length === 0
        ? []
        : await sql<TemplateRow[]>`SELECT id, client_id, truck_id, name, route_no
          FROM plan_templates
          WHERE client_id = ANY(${[...clientIds]}::uuid[])
          ORDER BY client_id, lower(name), id`;
  if (rows.length === 0) {
    return [];
  }

  const templateIds = rows.map((row) => row.id);
  const trips = await sql<
    TripRow[]
  >`SELECT id, template_id, weekday, shift, position, kind, load_label
    FROM plan_trips WHERE template_id = ANY(${templateIds}::uuid[])
    ORDER BY weekday, shift, position`;
  const tripIds = trips.map((trip) => trip.id);
  const stops =
    tripIds.length === 0
      ? []
      : await sql<StopRow[]>`SELECT id, plan_trip_id, position, store_id, types
        FROM plan_stops WHERE plan_trip_id = ANY(${tripIds}::uuid[])
        ORDER BY position`;

  const tripsByTemplate = new Map<string, TripRow[]>();
  for (const row of rows) {
    tripsByTemplate.set(row.id, []);
  }
  for (const trip of trips) {
    tripsByTemplate.get(trip.template_id)?.push(trip);
  }
  return rows.map((row) => {
    const tripRows = tripsByTemplate.get(row.id) ?? [];
    const tripIdsOfTemplate = new Set(tripRows.map((trip) => trip.id));
    return mapTemplate(
      row,
      tripRows,
      stops.filter((stop) => tripIdsOfTemplate.has(stop.plan_trip_id)),
    );
  });
}

/**
 * Applies the patch in one transaction: top-level fields and, when present,
 * a full replacement of the trip list (its stops cascade). Returns `null`
 * when the template does not exist.
 */
export async function updateTemplate(
  sql: Sql,
  templateId: string,
  patch: PatchTemplateInput,
): Promise<PlanTemplate | null> {
  return sql.begin(async (tx) => {
    const { template } = await loadTemplateRows(tx, templateId);
    if (template === null) {
      return null;
    }

    if (patch.truckId !== null && patch.truckId !== undefined) {
      await validateTruckExists(tx, patch.truckId);
    }

    await tx`UPDATE plan_templates SET
        truck_id = ${'truckId' in patch ? (patch.truckId ?? null) : template.truck_id},
        name = ${patch.name ?? template.name},
        route_no = ${'routeNo' in patch ? (patch.routeNo ?? null) : template.route_no}
      WHERE id = ${templateId}`;

    if (patch.trips !== undefined) {
      await tx`DELETE FROM plan_trips WHERE template_id = ${templateId}`;
      await insertTemplateChildren(tx, templateId, template.client_id, patch.trips);
    }

    const { template: updated, trips, stops } = await loadTemplateRows(tx, templateId);
    if (updated === null) {
      throw new Error(`template ${templateId} vanished inside its transaction`);
    }
    return mapTemplate(updated, trips, stops);
  });
}
