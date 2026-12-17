import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  DOCK_KINDS,
  dockKindSchema,
  facilitySchema,
  type DockCode,
  type Facility,
} from './facility';

const CLIENT_ID = '0196a3d1-7b2a-7000-8000-000000000003';

// Positions taken from the example installation in 03-DOMAIN-PLANNER-SPEC §2.
const validFacility = {
  id: 'supsa',
  clientId: CLIENT_ID,
  name: 'SUPSA',
  entry: 160,
  docks: { A: 230, B: 90, C: 40, D: 0, E: 25, F: 430, G: 85 },
};

describe('facilitySchema', () => {
  it('accepts the installation-as-data shape of spec §2', () => {
    const parsed = facilitySchema.parse(validFacility);
    expect(parsed.id).toBe('supsa');
    expect(parsed.entry).toBe(160);
    expect(parsed.docks.F).toBe(430);
  });

  it('requires every standard dock of spec §1', () => {
    const withoutA = {
      ...validFacility,
      docks: { B: 90, C: 40, D: 0, E: 25, F: 430, G: 85 },
    };
    expect(facilitySchema.safeParse(withoutA).success).toBe(false);
  });

  it('rejects unknown dock codes', () => {
    expect(
      facilitySchema.safeParse({ ...validFacility, docks: { ...validFacility.docks, Z: 1 } })
        .success,
    ).toBe(false);
  });

  it('rejects negative or fractional positions', () => {
    expect(
      facilitySchema.safeParse({ ...validFacility, docks: { ...validFacility.docks, A: -1 } })
        .success,
    ).toBe(false);
    expect(facilitySchema.safeParse({ ...validFacility, entry: 160.5 }).success).toBe(false);
    expect(facilitySchema.safeParse({ ...validFacility, entry: -1 }).success).toBe(false);
  });

  it('rejects an empty identifier', () => {
    expect(facilitySchema.safeParse({ ...validFacility, id: '' }).success).toBe(false);
  });

  it('maps each standard dock to its kind per spec §1', () => {
    expect(DOCK_KINDS).toEqual({
      A: 'dry',
      B: 'dry',
      C: 'fresh',
      D: 'unload',
      E: 'fresh',
      F: 'fresh',
      G: 'office',
    });
  });

  it('rejects unknown dock kinds', () => {
    expect(dockKindSchema.safeParse('wet').success).toBe(false);
    expect(dockKindSchema.safeParse('dry').success).toBe(true);
  });

  it('exposes the inferred type', () => {
    expectTypeOf<Facility['entry']>().toEqualTypeOf<number>();
    expectTypeOf<Facility['docks']>().toEqualTypeOf<Record<DockCode, number>>();
  });
});
