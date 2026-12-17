// Pure model tests (node environment): RFC FR-D8 refuel rules.
import { describe, expect, it } from 'vitest';
import { buildRefuelInput, validateRefuel, type RefuelFormValues } from './refuel-model.js';
import { isUuidV7 } from '../../sync/uuid7.js';

const VALID: RefuelFormValues = {
  refuelDate: '2026-12-16',
  truckId: 't-1',
  km: 120000,
  liters: 45.5,
};

describe('refuel-model · validation', () => {
  it('accepts a complete form', () => {
    expect(validateRefuel(VALID)).toEqual({});
  });

  it('requires the date', () => {
    expect(validateRefuel({ ...VALID, refuelDate: '' }).refuelDate).toBeTruthy();
    expect(validateRefuel({ ...VALID, refuelDate: '16/12/2026' }).refuelDate).toBeTruthy();
  });

  it('requires the truck', () => {
    expect(validateRefuel({ ...VALID, truckId: null }).truckId).toBeTruthy();
  });

  it('requires the km as a non-negative integer', () => {
    expect(validateRefuel({ ...VALID, km: null }).km).toBeTruthy();
    expect(validateRefuel({ ...VALID, km: -1 }).km).toBeTruthy();
    expect(validateRefuel({ ...VALID, km: 12.5 }).km).toBeTruthy();
  });

  it('requires liters greater than 0', () => {
    expect(validateRefuel({ ...VALID, liters: 0 }).liters).toBeTruthy();
    expect(validateRefuel({ ...VALID, liters: null }).liters).toBeTruthy();
    expect(validateRefuel({ ...VALID, liters: -3 }).liters).toBeTruthy();
  });

  it('caps liters at the api contract maximum', () => {
    expect(validateRefuel({ ...VALID, liters: 100000 }).liters).toBeTruthy();
    expect(validateRefuel({ ...VALID, liters: 99999.99 }).liters).toBeUndefined();
  });
});

describe('refuel-model · payload', () => {
  it('builds the POST payload with a client UUIDv7 id', () => {
    const input = buildRefuelInput(VALID);
    expect(isUuidV7(input.id)).toBe(true);
    expect(input.truckId).toBe('t-1');
    expect(input.refuelDate).toBe('2026-12-16');
    expect(input.km).toBe(120000);
    expect(input.liters).toBe(45.5);
  });
});
