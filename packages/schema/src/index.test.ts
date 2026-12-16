import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  DOCK_KINDS,
  appErrorCodeSchema,
  appErrorSchema,
  dockCodeSchema,
  dockKindSchema,
  facilitySchema,
  loadTypeSchema,
  loadTypeTokenSchema,
  planStopSchema,
  planTemplateSchema,
  planTripSchema,
  problemSchema,
  shiftSchema,
  storeSchema,
  tripKindSchema,
  tripSchema,
  tripStatusSchema,
  tripStopSchema,
  type AppError,
  type DockCode,
  type Facility,
  type LoadType,
  type PlanTemplate,
  type Problem,
  type Store,
  type Trip,
  type TripStop,
} from './index';

describe('index re-exports', () => {
  it('re-exports every aggregate schema, enum and helper schema', () => {
    for (const schema of [
      storeSchema,
      facilitySchema,
      tripSchema,
      tripStopSchema,
      tripKindSchema,
      tripStatusSchema,
      shiftSchema,
      loadTypeSchema,
      loadTypeTokenSchema,
      planTemplateSchema,
      planTripSchema,
      planStopSchema,
      problemSchema,
      appErrorSchema,
      appErrorCodeSchema,
      dockCodeSchema,
      dockKindSchema,
    ]) {
      expect(schema).toBeDefined();
    }
  });

  it('keeps the dock kinds aligned with spec §1 through the re-export', () => {
    expect(DOCK_KINDS.A).toBe('dry');
    expect(DOCK_KINDS.B).toBe('dry');
    expect(DOCK_KINDS.C).toBe('fresh');
    expect(DOCK_KINDS.D).toBe('unload');
    expect(DOCK_KINDS.E).toBe('fresh');
    expect(DOCK_KINDS.F).toBe('fresh');
    expect(DOCK_KINDS.G).toBe('office');
  });

  it('parses a store through the re-exported contract', () => {
    expect(
      storeSchema.safeParse({
        id: '0196a3d1-7b2a-7000-8000-000000000001',
        clientId: '0196a3d1-7b2a-7000-8000-000000000002',
        shopCode: '44',
        name: 'PlusFresc Girona',
        address: null,
        city: null,
        lat: null,
        lng: null,
        phone: null,
        opening: null,
      }).success,
    ).toBe(true);
  });

  it('exposes the inferred types', () => {
    expectTypeOf<Store['shopCode']>().toEqualTypeOf<string>();
    expectTypeOf<Facility['docks']>().toEqualTypeOf<Record<DockCode, number>>();
    expectTypeOf<Trip['status']>().toEqualTypeOf<'open' | 'closed'>();
    expectTypeOf<TripStop['types']>().toEqualTypeOf<LoadType[]>();
    expectTypeOf<PlanTemplate['name']>().toEqualTypeOf<string>();
    expectTypeOf<Problem['type']>().toEqualTypeOf<string>();
    expectTypeOf<AppError['code']>().toEqualTypeOf<string>();
  });
});
