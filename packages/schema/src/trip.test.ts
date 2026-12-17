import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  loadTypeSchema,
  loadTypeTokenSchema,
  tripKindSchema,
  tripStatusSchema,
  tripStopSchema,
  tripSchema,
  type Trip,
  type TripStop,
} from './trip';

const UUID = {
  trip: '0196a3d1-7b2a-7000-8000-000000000010',
  client: '0196a3d1-7b2a-7000-8000-000000000011',
  driver: '0196a3d1-7b2a-7000-8000-000000000012',
  truck: '0196a3d1-7b2a-7000-8000-000000000013',
  store1: '0196a3d1-7b2a-7000-8000-000000000014',
  store2: '0196a3d1-7b2a-7000-8000-000000000015',
  stop1: '0196a3d1-7b2a-7000-8000-000000000016',
  stop2: '0196a3d1-7b2a-7000-8000-000000000017',
  stop3: '0196a3d1-7b2a-7000-8000-000000000018',
  store3: '0196a3d1-7b2a-7000-8000-000000000019',
};

const stop1 = {
  id: UUID.stop1,
  position: 0,
  storeId: UUID.store1,
  types: ['V'],
  carts: 2,
  done: false,
};
const stop2 = {
  id: UUID.stop2,
  position: 1,
  storeId: UUID.store2,
  types: ['S', 'V', 'C', 'P'],
  carts: 0,
  done: true,
};

const validOpenTrip = {
  id: UUID.trip,
  clientId: UUID.client,
  driverId: UUID.driver,
  truckId: UUID.truck,
  tripDate: '2026-12-16',
  shift: 'M',
  kind: 'ruta',
  loadLabel: 'Ruta 1',
  status: 'open',
  kmStart: 120000,
  kmEnd: null,
  openedAt: '2026-12-16T08:00:00Z',
  closedAt: null,
  version: 1,
  stops: [stop1, stop2],
};

describe('tripSchema', () => {
  it('accepts a complete open trip and preserves its fields', () => {
    expect(tripSchema.parse(validOpenTrip)).toEqual(validOpenTrip);
  });

  it('applies the database defaults for kind, status, version and stops', () => {
    const parsed = tripSchema.parse({
      id: UUID.trip,
      clientId: UUID.client,
      driverId: UUID.driver,
      truckId: UUID.truck,
      tripDate: '2026-12-16',
      shift: null,
      loadLabel: null,
      kmStart: 120000,
      kmEnd: null,
      openedAt: '2026-12-16T08:00:00Z',
      closedAt: null,
    });
    expect(parsed.kind).toBe('ruta');
    expect(parsed.status).toBe('open');
    expect(parsed.version).toBe(1);
    expect(parsed.stops).toEqual([]);
  });

  it('accepts a closed trip with final km and close timestamp', () => {
    const closed = {
      ...validOpenTrip,
      status: 'closed',
      kmEnd: 120150,
      closedAt: '2026-12-16T18:30:00Z',
    };
    expect(tripSchema.parse(closed).status).toBe('closed');
  });

  it('rejects a closed trip without km_end or closed_at', () => {
    expect(
      tripSchema.safeParse({ ...validOpenTrip, status: 'closed', kmEnd: 120150 }).success,
    ).toBe(false);
    expect(
      tripSchema.safeParse({ ...validOpenTrip, status: 'closed', closedAt: '2026-12-16T18:30:00Z' })
        .success,
    ).toBe(false);
  });

  it('rejects an open trip that already carries km_end or closed_at', () => {
    expect(tripSchema.safeParse({ ...validOpenTrip, kmEnd: 120150 }).success).toBe(false);
    expect(
      tripSchema.safeParse({ ...validOpenTrip, closedAt: '2026-12-16T18:30:00Z' }).success,
    ).toBe(false);
  });

  it('rejects km_end below km_start (TDD §7 CHECK)', () => {
    expect(
      tripSchema.safeParse({
        ...validOpenTrip,
        status: 'closed',
        kmEnd: 119999,
        closedAt: '2026-12-16T18:30:00Z',
      }).success,
    ).toBe(false);
  });

  it('rejects a negative km_start', () => {
    expect(tripSchema.safeParse({ ...validOpenTrip, kmStart: -1 }).success).toBe(false);
  });

  it('rejects unknown shifts and kinds', () => {
    expect(tripSchema.safeParse({ ...validOpenTrip, shift: 'X' }).success).toBe(false);
    expect(tripSchema.safeParse({ ...validOpenTrip, kind: 'internal' }).success).toBe(false);
    expect(tripSchema.safeParse({ ...validOpenTrip, kind: 'neveras' }).success).toBe(true);
    expect(tripSchema.safeParse({ ...validOpenTrip, kind: 'carros' }).success).toBe(true);
    expect(tripKindSchema.safeParse('ruta').success).toBe(true);
  });

  it('accepts only the open and closed statuses', () => {
    expect(tripStatusSchema.safeParse('open').success).toBe(true);
    expect(tripStatusSchema.safeParse('closed').success).toBe(true);
    expect(tripStatusSchema.safeParse('draft').success).toBe(false);
  });

  it('requires ISO dates and UTC timestamps', () => {
    expect(tripSchema.safeParse({ ...validOpenTrip, tripDate: '16-12-2026' }).success).toBe(false);
    expect(tripSchema.safeParse({ ...validOpenTrip, openedAt: '2026-12-16' }).success).toBe(false);
    expect(
      tripSchema.safeParse({ ...validOpenTrip, openedAt: '2026-12-16T08:00:00' }).success,
    ).toBe(false);
  });

  it('requires the explicit nulls of nullable columns', () => {
    const withoutShift: Record<string, unknown> = { ...validOpenTrip };
    delete withoutShift.shift;
    expect(tripSchema.safeParse(withoutShift).success).toBe(false);
  });

  it('requires consecutive stop positions starting at 0', () => {
    const threeStops = [
      stop1,
      stop2,
      { ...stop1, id: UUID.stop3, position: 2, storeId: UUID.store3 },
    ];
    expect(tripSchema.safeParse({ ...validOpenTrip, stops: threeStops }).success).toBe(true);
    expect(
      tripSchema.safeParse({ ...validOpenTrip, stops: [{ ...stop1, position: 1 }] }).success,
    ).toBe(false);
    expect(
      tripSchema.safeParse({ ...validOpenTrip, stops: [stop1, { ...stop2, position: 0 }] }).success,
    ).toBe(false);
    expect(
      tripSchema.safeParse({ ...validOpenTrip, stops: [stop1, { ...stop2, position: 2 }] }).success,
    ).toBe(false);
  });
});

describe('tripStopSchema', () => {
  it('applies the database defaults for types, carts and done', () => {
    const parsed = tripStopSchema.parse({ id: UUID.stop1, position: 0, storeId: UUID.store1 });
    expect(parsed.types).toEqual([]);
    expect(parsed.carts).toBe(0);
    expect(parsed.done).toBe(false);
  });

  it('rejects duplicate load types in one stop', () => {
    expect(tripStopSchema.safeParse({ ...stop1, types: ['S', 'S'] }).success).toBe(false);
  });

  it('rejects negative carts and unknown types', () => {
    expect(tripStopSchema.safeParse({ ...stop1, carts: -1 }).success).toBe(false);
    expect(tripStopSchema.safeParse({ ...stop1, types: ['X'] }).success).toBe(false);
  });
});

describe('load types and abbreviated tokens (spec §1)', () => {
  it('keeps contracts on the base types S, V, C, P, RC', () => {
    for (const base of ['S', 'V', 'C', 'P', 'RC']) {
      expect(loadTypeSchema.safeParse(base).success).toBe(true);
    }
    expect(loadTypeSchema.safeParse('T').success).toBe(false);
    expect(loadTypeSchema.safeParse('F').success).toBe(false);
    expect(loadTypeSchema.safeParse('X').success).toBe(false);
  });

  it('accepts the raw tokens T and F only at the input boundary', () => {
    for (const token of ['S', 'V', 'C', 'P', 'RC', 'T', 'F']) {
      expect(loadTypeTokenSchema.safeParse(token).success).toBe(true);
    }
    expect(loadTypeTokenSchema.safeParse('X').success).toBe(false);
    expect(loadTypeTokenSchema.safeParse('s').success).toBe(false);
  });
});

it('exposes the inferred types', () => {
  expectTypeOf<Trip['status']>().toEqualTypeOf<'open' | 'closed'>();
  expectTypeOf<Trip['kind']>().toEqualTypeOf<'ruta' | 'neveras' | 'carros'>();
  expectTypeOf<Trip['kmEnd']>().toEqualTypeOf<number | null>();
  expectTypeOf<TripStop['types']>().toEqualTypeOf<('S' | 'V' | 'C' | 'P' | 'RC')[]>();
});
