/**
 * T-102 · role boundary validation. The role always leaves the database as a
 * string; `toRole` is the validation boundary in front of every route that
 * answers with the caller's role.
 */
import { describe, expect, it } from 'vitest';

import { toRole } from './user';

describe('toRole', () => {
  it('accepts every stored role', () => {
    for (const role of ['admin', 'employee', 'driver'] as const) {
      expect(toRole(role)).toBe(role);
    }
  });

  it('throws on a value that is not a stored role', () => {
    expect(() => toRole('superadmin')).toThrow(/unknown role/u);
    expect(() => toRole('')).toThrow(/unknown role/u);
  });
});
