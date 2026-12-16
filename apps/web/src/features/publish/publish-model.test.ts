// Pure model tests (node environment): RFC §4.1 F3 publishing rules.
import { describe, expect, it } from 'vitest';
import {
  buildCloseEnqueue,
  buildCreateTrip,
  initialDraft,
  needsClientSelector,
  orderedTrucks,
  todayIso,
  validateKmEnd,
  validateStep1,
  validateStep2,
  type DriverContext,
  type PublishDraft,
} from './publish-model.js';
import { isUuidV7 } from '../../sync/uuid7.js';

const CONTEXT_ONE: DriverContext = {
  trucks: [
    { id: 't-2', label: '2222 ABC' },
    { id: 't-1', label: '1111 ABC' },
  ],
  clients: [{ id: 'c-1', name: 'PlusFresc' }],
  defaultTruckId: 't-1',
  defaultClientId: 'c-1',
};

const CONTEXT_MULTI: DriverContext = {
  trucks: [{ id: 't-1', label: '1111 ABC' }],
  clients: [
    { id: 'c-1', name: 'PlusFresc' },
    { id: 'c-2', name: 'Otro cliente' },
  ],
  defaultTruckId: 't-1',
};

const VALID_STEP1: PublishDraft = {
  tripDate: '2026-12-16',
  truckId: 't-1',
  kmStart: 120000,
  clientId: null,
  stops: [],
};

describe('publish-model · step 1 defaults', () => {
  it('todayIso returns the local date as YYYY-MM-DD', () => {
    // 2026-12-16 23:30 local time must stay the same local day.
    const now = new Date(2026, 11, 16, 23, 30).getTime();
    expect(todayIso(now)).toBe('2026-12-16');
  });

  it('initialDraft defaults the date to today', () => {
    const now = new Date(2026, 11, 16, 10, 0).getTime();
    const draft = initialDraft(CONTEXT_ONE, now);
    expect(draft.tripDate).toBe('2026-12-16');
    expect(draft.kmStart).toBeNull();
    expect(draft.stops).toEqual([]);
  });

  it('initialDraft picks the driver default truck', () => {
    const draft = initialDraft(CONTEXT_ONE);
    expect(draft.truckId).toBe('t-1');
  });

  it('initialDraft falls back to the first truck when there is no default', () => {
    const draft = initialDraft({ trucks: CONTEXT_ONE.trucks });
    expect(draft.truckId).toBe('t-2');
  });

  it('initialDraft picks the single client automatically', () => {
    expect(initialDraft(CONTEXT_ONE).clientId).toBe('c-1');
  });

  it('initialDraft leaves the client open when the driver has several', () => {
    expect(initialDraft(CONTEXT_MULTI).clientId).toBeNull();
  });

  it('initialDraft prefers the default client when set', () => {
    const draft = initialDraft({ ...CONTEXT_MULTI, defaultClientId: 'c-2' });
    expect(draft.clientId).toBe('c-2');
  });
});

describe('publish-model · truck ordering', () => {
  it('puts the driver default truck first, then the rest in order', () => {
    const ordered = orderedTrucks(CONTEXT_ONE);
    expect(ordered.map((truck) => truck.id)).toEqual(['t-1', 't-2']);
  });

  it('keeps the given order when no default truck exists', () => {
    const ordered = orderedTrucks({ trucks: CONTEXT_ONE.trucks });
    expect(ordered.map((truck) => truck.id)).toEqual(['t-2', 't-1']);
  });

  it('returns no trucks when the context has none', () => {
    expect(orderedTrucks({})).toEqual([]);
  });
});

describe('publish-model · client selector rule', () => {
  it('hides the client selector for a single client', () => {
    expect(needsClientSelector(CONTEXT_ONE)).toBe(false);
  });

  it('hides the client selector when there is no client list', () => {
    expect(needsClientSelector({ trucks: [] })).toBe(false);
  });

  it('shows the client selector only for more than one client', () => {
    expect(needsClientSelector(CONTEXT_MULTI)).toBe(true);
  });
});

describe('publish-model · step 1 validation', () => {
  it('accepts a complete step 1', () => {
    expect(validateStep1(VALID_STEP1)).toEqual({});
  });

  it('requires a date', () => {
    const errors = validateStep1({ ...VALID_STEP1, tripDate: '' });
    expect(errors.tripDate).toBeTruthy();
  });

  it('rejects a malformed date', () => {
    const errors = validateStep1({ ...VALID_STEP1, tripDate: '16/12/2026' });
    expect(errors.tripDate).toBeTruthy();
  });

  it('requires a truck', () => {
    const errors = validateStep1({ ...VALID_STEP1, truckId: null });
    expect(errors.truckId).toBeTruthy();
  });

  it('requires the initial km', () => {
    const errors = validateStep1({ ...VALID_STEP1, kmStart: null });
    expect(errors.kmStart).toBeTruthy();
  });

  it('rejects a negative or non-integer initial km', () => {
    expect(validateStep1({ ...VALID_STEP1, kmStart: -1 }).kmStart).toBeTruthy();
    expect(validateStep1({ ...VALID_STEP1, kmStart: 12.5 }).kmStart).toBeTruthy();
  });
});

describe('publish-model · step 2 validation', () => {
  const draft: PublishDraft = {
    ...VALID_STEP1,
    stops: [{ storeId: 'st-1', types: ['S', 'V'] }],
  };

  it('accepts a complete step 2 with one client', () => {
    expect(validateStep2(draft, CONTEXT_ONE)).toEqual({});
  });

  it('requires the client only when the driver has more than one', () => {
    const errors = validateStep2({ ...draft, clientId: null }, CONTEXT_MULTI);
    expect(errors.clientId).toBeTruthy();
    expect(validateStep2({ ...draft, clientId: null }, CONTEXT_ONE).clientId).toBeUndefined();
  });

  it('requires at least one stop', () => {
    const errors = validateStep2({ ...draft, stops: [] }, CONTEXT_ONE);
    expect(errors.stops).toBeTruthy();
  });

  it('requires at least one load type per stop', () => {
    const errors = validateStep2(
      { ...draft, stops: [{ storeId: 'st-1', types: [] }] },
      CONTEXT_ONE,
    );
    expect(errors.stops).toBeTruthy();
  });
});

describe('publish-model · create payload', () => {
  const draft: PublishDraft = {
    ...VALID_STEP1,
    clientId: 'c-2',
    stops: [{ storeId: 'st-1', types: ['S'] }],
  };

  it('builds a UUIDv7 trip id for the outbox mutation', () => {
    const plan = buildCreateTrip(draft);
    expect(isUuidV7(plan.tripId)).toBe(true);
    expect(plan.enqueue.type).toBe('trip.create');
    expect(plan.enqueue.tripId).toBe(plan.tripId);
  });

  it('carries truck, date, km and stops in the sync payload', () => {
    const plan = buildCreateTrip(draft);
    const payload = plan.enqueue.payload;
    expect(payload.truckId).toBe('t-1');
    expect(payload.tripDate).toBe('2026-12-16');
    expect(payload.kmStart).toBe(120000);
    expect(payload.clientId).toBe('c-2');
    expect(payload.stops?.length).toBe(1);
    expect(payload.stops?.[0]?.storeId).toBe('st-1');
    expect(payload.stops?.[0]?.types).toEqual(['S']);
  });

  it('gives every stop a UUIDv7 id', () => {
    const plan = buildCreateTrip(draft);
    const stop = plan.enqueue.payload.stops?.[0];
    expect(stop && isUuidV7(stop.id)).toBe(true);
  });

  it('omits clientId when none was chosen', () => {
    const plan = buildCreateTrip({ ...draft, clientId: null });
    expect(plan.enqueue.payload.clientId).toBeUndefined();
  });
});

describe('publish-model · close with final km', () => {
  it('requires the final km', () => {
    expect(validateKmEnd(null, 120000)).toBeTruthy();
  });

  it('rejects a final km below the initial km', () => {
    expect(validateKmEnd(119999, 120000)).toBeTruthy();
  });

  it('accepts a final km equal or above the initial km', () => {
    expect(validateKmEnd(120000, 120000)).toBeNull();
    expect(validateKmEnd(120450, 120000)).toBeNull();
  });

  it('rejects non-integer final km', () => {
    expect(validateKmEnd(120.5, 120)).toBeTruthy();
  });

  it('builds the trip.close outbox mutation', () => {
    const enqueue = buildCloseEnqueue('01234567-7abc-7def-8abc-abcdefabcdef', 121000);
    expect(enqueue.type).toBe('trip.close');
    expect(enqueue.tripId).toBe('01234567-7abc-7def-8abc-abcdefabcdef');
    expect(enqueue.payload).toEqual({ kmEnd: 121000 });
  });
});
