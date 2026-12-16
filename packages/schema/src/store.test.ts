import { describe, expect, expectTypeOf, it } from 'vitest';
import { storeSchema, type Store } from './store';

const UUID_A = '0196a3d1-7b2a-7000-8000-000000000001';
const UUID_B = '0196a3d1-7b2a-7000-8000-000000000002';

const validStore = {
  id: UUID_A,
  clientId: UUID_B,
  shopCode: '44',
  name: 'PlusFresc Girona',
  address: 'C/ Major 1',
  city: 'Girona',
  lat: 41.979,
  lng: 2.821,
  phone: '972000000',
  opening: 'L-D 9:00-21:00',
  hasWifi: true,
  active: true,
};

describe('storeSchema', () => {
  it('accepts a complete store and preserves its fields', () => {
    expect(storeSchema.parse(validStore)).toEqual(validStore);
  });

  it('applies the database defaults for hasWifi and active', () => {
    const parsed = storeSchema.parse({
      id: UUID_A,
      clientId: UUID_B,
      shopCode: '9',
      name: 'PlusFresc',
      address: null,
      city: null,
      lat: null,
      lng: null,
      phone: null,
      opening: null,
    });
    expect(parsed.hasWifi).toBe(false);
    expect(parsed.active).toBe(true);
  });

  it('accepts nullable catalog fields as explicit null', () => {
    const parsed = storeSchema.parse({
      id: UUID_A,
      clientId: UUID_B,
      shopCode: 'A0',
      name: 'PlusFresc',
      address: null,
      city: null,
      lat: null,
      lng: null,
      phone: null,
      opening: null,
    });
    expect(parsed.address).toBeNull();
    expect(parsed.city).toBeNull();
    expect(parsed.lat).toBeNull();
    expect(parsed.lng).toBeNull();
    expect(parsed.phone).toBeNull();
    expect(parsed.opening).toBeNull();
  });

  it('rejects an empty name', () => {
    expect(storeSchema.safeParse({ ...validStore, name: '' }).success).toBe(false);
  });

  it('rejects shop codes that are not 1-2 alphanumeric characters (spec §3)', () => {
    for (const shopCode of ['444', '', '44 ', '4-4']) {
      expect(storeSchema.safeParse({ ...validStore, shopCode }).success).toBe(false);
    }
    expect(storeSchema.safeParse({ ...validStore, shopCode: 'A0' }).success).toBe(true);
  });

  it('rejects out-of-range coordinates', () => {
    expect(storeSchema.safeParse({ ...validStore, lat: 91 }).success).toBe(false);
    expect(storeSchema.safeParse({ ...validStore, lng: -181 }).success).toBe(false);
  });

  it('rejects a phone number that is not a string', () => {
    expect(storeSchema.safeParse({ ...validStore, phone: 972000000 }).success).toBe(false);
  });

  it('exposes the inferred type', () => {
    expectTypeOf<Store['shopCode']>().toEqualTypeOf<string>();
    expectTypeOf<Store['name']>().toEqualTypeOf<string>();
    expectTypeOf<Store['lat']>().toEqualTypeOf<number | null>();
    expectTypeOf<Store['hasWifi']>().toEqualTypeOf<boolean>();
  });
});
