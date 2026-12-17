import { describe, expect, expectTypeOf, it } from 'vitest';
import { planTemplateSchema, type PlanTemplate } from './plan';

const UUID = {
  template: '0196a3d1-7b2a-7000-8000-000000000020',
  client: '0196a3d1-7b2a-7000-8000-000000000021',
  truck: '0196a3d1-7b2a-7000-8000-000000000022',
  trip1: '0196a3d1-7b2a-7000-8000-000000000023',
  trip2: '0196a3d1-7b2a-7000-8000-000000000024',
  stop1: '0196a3d1-7b2a-7000-8000-000000000025',
  store1: '0196a3d1-7b2a-7000-8000-000000000026',
  store2: '0196a3d1-7b2a-7000-8000-000000000027',
  stop2: '0196a3d1-7b2a-7000-8000-000000000028',
};

const validPlanTrip = {
  id: UUID.trip1,
  weekday: 1,
  shift: 'M',
  position: 0,
  kind: 'ruta',
  loadLabel: null,
  stops: [
    { id: UUID.stop1, position: 0, storeId: UUID.store1, types: ['S', 'V'] },
    { id: UUID.stop2, position: 1, storeId: UUID.store2, types: [] },
  ],
};

const validTemplate = {
  id: UUID.template,
  clientId: UUID.client,
  truckId: null,
  name: 'Semana tipo',
  routeNo: null,
  trips: [validPlanTrip, { ...validPlanTrip, id: UUID.trip2, weekday: 2, position: 1, stops: [] }],
};

describe('planTemplateSchema', () => {
  it('accepts a complete weekly template and preserves its fields', () => {
    expect(planTemplateSchema.parse(validTemplate)).toEqual(validTemplate);
  });

  it('applies the database defaults for kind and stops', () => {
    const parsed = planTemplateSchema.parse({
      id: UUID.template,
      clientId: UUID.client,
      truckId: null,
      name: 'Semana tipo',
      routeNo: null,
      trips: [{ id: UUID.trip1, weekday: 1, shift: 'M', position: 0, loadLabel: null }],
    });
    expect(parsed.trips[0]?.kind).toBe('ruta');
    expect(parsed.trips[0]?.stops).toEqual([]);
  });

  it('accepts weekdays 1 to 6 (Monday to Saturday, FR-D3)', () => {
    for (const weekday of [1, 6]) {
      expect(
        planTemplateSchema.safeParse({ ...validTemplate, trips: [{ ...validPlanTrip, weekday }] })
          .success,
      ).toBe(true);
    }
    for (const weekday of [0, 7, 1.5]) {
      expect(
        planTemplateSchema.safeParse({ ...validTemplate, trips: [{ ...validPlanTrip, weekday }] })
          .success,
      ).toBe(false);
    }
  });

  it('requires the shift of each scheduled trip', () => {
    const withoutShift: Record<string, unknown> = { ...validPlanTrip };
    delete withoutShift.shift;
    expect(planTemplateSchema.safeParse({ ...validTemplate, trips: [withoutShift] }).success).toBe(
      false,
    );
    expect(
      planTemplateSchema.safeParse({ ...validTemplate, trips: [{ ...validPlanTrip, shift: 'X' }] })
        .success,
    ).toBe(false);
    expect(
      planTemplateSchema.safeParse({ ...validTemplate, trips: [{ ...validPlanTrip, shift: 'T' }] })
        .success,
    ).toBe(true);
  });

  it('accepts an assigned truck or explicit null', () => {
    expect(planTemplateSchema.safeParse({ ...validTemplate, truckId: UUID.truck }).success).toBe(
      true,
    );
    expect(planTemplateSchema.safeParse({ ...validTemplate, truckId: 'x' }).success).toBe(false);
  });

  it('rejects a fractional or negative route number', () => {
    expect(planTemplateSchema.safeParse({ ...validTemplate, routeNo: 3 }).success).toBe(true);
    expect(planTemplateSchema.safeParse({ ...validTemplate, routeNo: 1.5 }).success).toBe(false);
    expect(planTemplateSchema.safeParse({ ...validTemplate, routeNo: -1 }).success).toBe(false);
  });

  it('rejects an empty template name', () => {
    expect(planTemplateSchema.safeParse({ ...validTemplate, name: '' }).success).toBe(false);
  });

  it('rejects duplicate load types in a stop', () => {
    const duplicated = {
      ...validTemplate,
      trips: [{ ...validPlanTrip, stops: [{ ...validPlanTrip.stops[0]!, types: ['S', 'S'] }] }],
    };
    expect(planTemplateSchema.safeParse(duplicated).success).toBe(false);
  });

  it('requires consecutive stop positions starting at 0', () => {
    const misplaced = {
      ...validTemplate,
      trips: [{ ...validPlanTrip, stops: [{ ...validPlanTrip.stops[0]!, position: 1 }] }],
    };
    expect(planTemplateSchema.safeParse(misplaced).success).toBe(false);
    const duplicatedPositions = {
      ...validTemplate,
      trips: [
        {
          ...validPlanTrip,
          stops: [validPlanTrip.stops[0]!, { ...validPlanTrip.stops[1]!, position: 0 }],
        },
      ],
    };
    expect(planTemplateSchema.safeParse(duplicatedPositions).success).toBe(false);
  });
});

it('exposes the inferred type', () => {
  expectTypeOf<PlanTemplate['name']>().toEqualTypeOf<string>();
  expectTypeOf<PlanTemplate['trips'][number]['weekday']>().toEqualTypeOf<number>();
  expectTypeOf<PlanTemplate['truckId']>().toEqualTypeOf<string | null>();
});
