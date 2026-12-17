/**
 * T-105 · trip content comparison (ADR-007). Unit-tested pure: the sync
 * duplicate detection depends on exactly these functions — one normalized
 * shape per side, order-independent dock comparison and a merged view of
 * update patches — so every equality/inequality class is observable here.
 */
import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type { TripDto, TripStopDto } from './contracts';
import { contentOfCommand, contentOfTrip, contentsEqual, mergedContent } from './content';
import type { CreateTripCommand } from './repository';

const CLIENT = randomUUID();
const DRIVER = randomUUID();
const TRUCK = randomUUID();
const STORE = randomUUID();

function stopDto(overrides: Partial<Omit<TripStopDto, 'id' | 'storeId'>> = {}): TripStopDto {
  return {
    id: randomUUID(),
    position: 0,
    storeId: STORE,
    types: ['S', 'V'],
    carts: 3,
    done: false,
    note: null,
    docks: {},
    ...overrides,
  };
}

function tripDto(
  overrides: Partial<Omit<TripDto, 'stops'>> & { readonly stops?: readonly TripStopDto[] } = {},
): TripDto {
  return {
    id: randomUUID(),
    clientId: CLIENT,
    driverId: DRIVER,
    truckId: TRUCK,
    tripDate: '2026-03-10',
    shift: 'M',
    kind: 'ruta',
    loadLabel: 'Ruta 12',
    status: 'open',
    kmStart: 120_000,
    kmEnd: null,
    openedAt: '2026-03-10T07:00:00Z',
    closedAt: null,
    version: 1,
    ...overrides,
    stops: overrides.stops ?? [stopDto()],
  };
}

function createCommand(
  overrides: Partial<Omit<CreateTripCommand, 'stops'>> = {},
): CreateTripCommand {
  return {
    id: tripDto().id,
    clientId: CLIENT,
    driverId: DRIVER,
    truckId: TRUCK,
    tripDate: '2026-03-10',
    shift: 'M',
    kind: 'ruta',
    loadLabel: 'Ruta 12',
    kmStart: 120_000,
    stops: [
      {
        id: randomUUID(),
        storeId: STORE,
        types: ['S'],
        carts: 1,
        done: false,
        note: null,
        docks: {},
      },
    ],
    ...overrides,
  };
}

describe('normalized dock comparison', () => {
  it('normalizes dock key order (JSON order-independence of the sync comparison)', () => {
    const shared = stopDto({ docks: { A: 2, B: 1 } });
    const left = tripDto({ stops: [shared] });
    const right = tripDto({ stops: [{ ...shared, docks: { B: 1, A: 2 } }] });
    expect(contentsEqual(contentOfTrip(left), contentOfTrip(right))).toBe(true);
  });

  it('still distinguishes different cart counts per dock', () => {
    const left = tripDto({ stops: [stopDto({ docks: { A: 2 } })] });
    const right = tripDto({ stops: [stopDto({ docks: { A: 3 } })] });
    expect(contentsEqual(contentOfTrip(left), contentOfTrip(right))).toBe(false);
  });
});

describe('contentOfTrip / contentOfCommand', () => {
  it('copies the trip level fields verbatim', () => {
    const trip = tripDto({ shift: null, loadLabel: null, kmStart: 5 });
    const content = contentOfTrip(trip);
    expect(content).toMatchObject({
      clientId: CLIENT,
      truckId: TRUCK,
      tripDate: '2026-03-10',
      shift: null,
      kind: 'ruta',
      loadLabel: null,
      kmStart: 5,
    });
  });

  it('copies the stop fields, decrypting nothing (note/docks pass through)', () => {
    const note = stopDto({ note: 'Dejar palés', docks: { A: 6 } });
    const content = contentOfTrip(tripDto({ stops: [note] }));
    expect(content.stops[0]).toMatchObject({
      storeId: STORE,
      types: ['S', 'V'],
      carts: 3,
      done: false,
      note: 'Dejar palés',
      docks: [['A', 6]],
    });
  });

  it('commands and trips with the same content are equal (REST↔sync parity)', () => {
    const stop = {
      id: randomUUID(),
      storeId: STORE,
      types: ['S' as const],
      carts: 1,
      done: false,
      note: null,
      docks: { A: 6 },
    };
    const trip = tripDto({
      stops: [{ ...stopDto(), id: stop.id, types: ['S'], carts: 1, docks: { A: 6 } }],
    });
    const command = createCommand({ stops: [stop] });
    expect(contentsEqual(contentOfTrip(trip), contentOfCommand(command))).toBe(true);
  });
});

describe('mergedContent (absent fields keep the stored value)', () => {
  it('keeps every stored field for an empty patch', () => {
    const trip = tripDto();
    const merged = mergedContent(trip, {});
    expect(contentsEqual(contentOfTrip(trip), merged)).toBe(true);
  });

  it('overrides the fields the patch carries', () => {
    const trip = tripDto();
    const merged = mergedContent(trip, {
      truckId: randomUUID(),
      tripDate: '2026-03-11',
      kind: 'neveras',
      kmStart: 121_000,
    });
    expect(merged).toMatchObject({
      truckId: merged.truckId,
      tripDate: '2026-03-11',
      kind: 'neveras',
      kmStart: 121_000,
      shift: 'M',
      loadLabel: 'Ruta 12',
    });
  });

  it('clears shift and loadLabel explicitly with null, keeps them when the key is absent', () => {
    const trip = tripDto();
    const cleared = mergedContent(trip, { shift: null, loadLabel: null });
    expect(cleared.shift).toBeNull();
    expect(cleared.loadLabel).toBeNull();

    const kept = mergedContent(trip, { kmStart: 122_000 });
    expect(kept.shift).toBe('M');
    expect(kept.loadLabel).toBe('Ruta 12');
  });

  it('replaces the whole stop list when stops are present', () => {
    const trip = tripDto();
    const replacement = [stopDto({ docks: { D: 4 } })];
    const merged = mergedContent(trip, { stops: replacement });
    expect(merged.stops).toHaveLength(1);
    expect(merged.stops[0]).toMatchObject({ docks: [['D', 4]] });

    const kept = mergedContent(tripDto({ stops: [stopDto({ docks: { A: 6 } })] }), {
      kmStart: 123_000,
    });
    expect(kept.stops).toHaveLength(1);
    expect(kept.stops[0]?.docks).toEqual([['A', 6]]);
  });
});

describe('contentsEqual', () => {
  it('is false when any compared field differs', () => {
    const base = contentOfTrip(tripDto());
    for (const mutated of [
      contentOfTrip(tripDto({ kmStart: 1 })),
      contentOfTrip(tripDto({ shift: 'T' })),
      contentOfTrip(tripDto({ stops: [] })),
      contentOfTrip(tripDto({ stops: [stopDto({ carts: 4 })] })),
      contentOfTrip(tripDto({ stops: [stopDto({ note: 'x' })] })),
    ]) {
      expect(contentsEqual(base, mutated)).toBe(false);
    }
    expect(contentsEqual(base, base)).toBe(true);
  });

  it('is exact: the stop list order participates in the comparison', () => {
    const first = stopDto();
    const second = stopDto({ carts: 9, docks: { A: 2, B: 1 } });
    expect(
      contentsEqual(
        contentOfTrip(tripDto({ stops: [first, second] })),
        contentOfTrip(tripDto({ stops: [second, first] })),
      ),
    ).toBe(false);

    // dock key order inside one stop still does not matter
    const reorderedKeys = tripDto({ stops: [{ ...second, docks: { B: 1, A: 2 } }, first] });
    expect(
      contentsEqual(
        contentOfTrip(tripDto({ stops: [second, first] })),
        contentOfTrip(reorderedKeys),
      ),
    ).toBe(true);
  });
});
