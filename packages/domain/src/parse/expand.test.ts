import { describe, expect, expectTypeOf, it } from 'vitest';
import { expandTypes } from './index';
import type { LoadType, LoadTypeToken } from '../types';

describe('expandTypes', () => {
  it('expands T into all four base types (spec §1)', () => {
    expect(expandTypes(['T'])).toEqual(['S', 'V', 'C', 'P']);
  });

  it('expands F into P+V+C (spec §1)', () => {
    expect(expandTypes(['F'])).toEqual(['P', 'V', 'C']);
  });

  it('passes base types through untouched', () => {
    expect(expandTypes(['S'])).toEqual(['S']);
    expect(expandTypes(['V'])).toEqual(['V']);
    expect(expandTypes(['C'])).toEqual(['C']);
    expect(expandTypes(['P'])).toEqual(['P']);
    expect(expandTypes(['RC'])).toEqual(['RC']);
  });

  it('expands inside a mixed list, in order, without duplicates', () => {
    expect(expandTypes(['S', 'T', 'V'])).toEqual(['S', 'V', 'C', 'P']);
    expect(expandTypes(['F', 'T'])).toEqual(['P', 'V', 'C', 'S']);
    expect(expandTypes(['T', 'F'])).toEqual(['S', 'V', 'C', 'P']);
  });

  it('returns an empty list for empty input', () => {
    expect(expandTypes([])).toEqual([]);
  });

  it('does not mutate its input', () => {
    const input: LoadTypeToken[] = ['T', 'F'];
    expandTypes(input);
    expect(input).toEqual(['T', 'F']);
  });

  it('is deterministic: same input, same output', () => {
    expect(expandTypes(['T', 'RC'])).toEqual(expandTypes(['T', 'RC']));
  });

  it('returns base load types only', () => {
    expectTypeOf(expandTypes(['T'])).toEqualTypeOf<LoadType[]>();
  });
});
