import { describe, expect, expectTypeOf, it } from 'vitest';
import { parseTrip } from './index';
import type { IgnoredToken, ParseResult, ParsedStop } from './index';
import type { LoadType } from '../types';

describe('parseTrip (spec §3)', () => {
  // --- Ejemplos obligatorios de la especificación ---
  it('parses «28 (V) + 19 (T)» → 28:V, 19:T (expanded)', () => {
    expect(parseTrip('28 (V) + 19 (T)', ['28', '19'])).toEqual({
      stops: [
        { id: '28', types: ['V'] },
        { id: '19', types: ['S', 'V', 'C', 'P'] },
      ],
      ignored: [],
    });
  });

  it('parses «65 + 23 (S) + RC 22» → 65:S, 23:S, 22:recogida', () => {
    expect(parseTrip('65 + 23 (S) + RC 22', ['65', '23', '22'])).toEqual({
      stops: [
        { id: '65', types: ['S'] },
        { id: '23', types: ['S'] },
        { id: '22', types: ['RC'] },
      ],
      ignored: [],
    });
  });

  it('parses «17 + 48 (V) + A0 + 31 (T)» with the given catalog', () => {
    const result = parseTrip('17 + 48 (V) + A0 + 31 (T)', ['17', '48', 'A0', '31']);
    expect(result.stops).toEqual([
      { id: '17', types: ['V'] },
      { id: '48', types: ['V'] },
      { id: 'A0', types: ['S', 'V', 'C', 'P'] },
      { id: '31', types: ['S', 'V', 'C', 'P'] },
    ]);
    expect(result.ignored).toEqual([]);
  });

  // --- Gramática ---
  it('a group applies to all preceding IDs that still have no type (spec §3)', () => {
    const result = parseTrip('9 + 12 (V) + 15 (T)', ['9', '12', '15']);
    expect(result.stops).toEqual([
      { id: '9', types: ['V'] },
      { id: '12', types: ['V'] },
      { id: '15', types: ['S', 'V', 'C', 'P'] },
    ]);
  });

  it('inside a group, types are separated by + and deduplicated', () => {
    expect(parseTrip('12 (S+V)', ['12']).stops).toEqual([{ id: '12', types: ['S', 'V'] }]);
    expect(parseTrip('12 (V + S + V)', ['12']).stops).toEqual([{ id: '12', types: ['V', 'S'] }]);
    expect(parseTrip('12 (T+F)', ['12']).stops).toEqual([
      { id: '12', types: ['S', 'V', 'C', 'P'] },
    ]);
  });

  it('RC marks the next ID as recogida', () => {
    expect(parseTrip('RC 22', ['22']).stops).toEqual([{ id: '22', types: ['RC'] }]);
    expect(parseTrip('12 + RC 22', ['12', '22']).stops).toEqual([
      { id: '12', types: [] },
      { id: '22', types: ['RC'] },
    ]);
  });

  it('RC may also appear as a type inside a group', () => {
    expect(parseTrip('12 (RC)', ['12']).stops).toEqual([{ id: '12', types: ['RC'] }]);
  });

  it('the RC mark is consumed by the next ID-shaped token even if it is discarded', () => {
    const result = parseTrip('RC 99 21', ['21']);
    expect(result.stops).toEqual([{ id: '21', types: [] }]);
    expect(result.ignored).toEqual([{ token: '99', reason: 'unknown-id' }]);
  });

  it('a stop already typed keeps its types when a later group appears (spec §3: «aún sin tipo»)', () => {
    expect(parseTrip('9 (S) + 9 (V)', ['9']).stops).toEqual([{ id: '9', types: ['S'] }]);
  });

  it('repeated IDs merge into a single stop at the first occurrence', () => {
    expect(parseTrip('12 + 12 (S)', ['12']).stops).toEqual([{ id: '12', types: ['S'] }]);
  });

  it('a stop never reached by a group keeps an empty type list', () => {
    expect(parseTrip('12', ['12']).stops).toEqual([{ id: '12', types: [] }]);
  });

  it('accepts an unclosed group and applies its content', () => {
    expect(parseTrip('12 (S', ['12']).stops).toEqual([{ id: '12', types: ['S'] }]);
  });

  it('treats 9 and 09 as the same ID, keeping the catalog spelling', () => {
    expect(parseTrip('9', ['09']).stops).toEqual([{ id: '09', types: [] }]);
    expect(parseTrip('09', ['9']).stops).toEqual([{ id: '9', types: [] }]);
  });

  it('matches IDs case-insensitively, keeping the catalog spelling', () => {
    expect(parseTrip('a0', ['A0']).stops).toEqual([{ id: 'A0', types: [] }]);
    expect(parseTrip('A0', ['a0']).stops).toEqual([{ id: 'a0', types: [] }]);
  });

  // --- Errores e informes ---
  it('discards an ID missing from the catalog and reports it in ignored', () => {
    expect(parseTrip('99 + 12 (S)', ['12'])).toEqual({
      stops: [{ id: '12', types: ['S'] }],
      ignored: [{ token: '99', reason: 'unknown-id' }],
    });
  });

  it('ignores long words such as MANDO and V-MANDOS and reports them', () => {
    const mando = parseTrip('MANDO 12', ['12']);
    expect(mando.stops).toEqual([{ id: '12', types: [] }]);
    expect(mando.ignored).toEqual([{ token: 'MANDO', reason: 'unknown-token' }]);

    const vMandos = parseTrip('V-MANDOS 12', ['12']);
    expect(vMandos.stops).toEqual([{ id: '12', types: [] }]);
    expect(vMandos.ignored).toEqual([
      { token: 'V', reason: 'unknown-id' },
      { token: 'MANDOS', reason: 'unknown-token' },
    ]);
  });

  it('reports unknown and unsupported tokens inside a group', () => {
    expect(parseTrip('12 (S+X)', ['12'])).toEqual({
      stops: [{ id: '12', types: ['S'] }],
      ignored: [{ token: 'X', reason: 'unknown-token' }],
    });
    expect(parseTrip('12 (S+CH)', ['12'])).toEqual({
      stops: [{ id: '12', types: ['S'] }],
      ignored: [{ token: 'CH', reason: 'unsupported-type' }],
    });
  });

  it('returns empty results for empty or separator-only text', () => {
    expect(parseTrip('', ['12'])).toEqual({ stops: [], ignored: [] });
    expect(parseTrip('  + , ; ( ) - ', ['12'])).toEqual({ stops: [], ignored: [] });
  });

  it('accepts extra separators around tokens', () => {
    expect(parseTrip('  9 , 12 ; +15 ', ['9', '12', '15']).stops.map((s) => s.id)).toEqual([
      '9',
      '12',
      '15',
    ]);
  });

  // --- Pureza y determinismo ---
  it('is pure: repeated calls return equal results and inputs are not mutated', () => {
    const text = '9 + 12 (T) + RC 15';
    const catalog = ['9', '12', '15'];
    const first = parseTrip(text, catalog);
    const second = parseTrip(text, catalog);
    expect(first).toEqual(second);
    expect(catalog).toEqual(['9', '12', '15']);
  });

  it('has the ParseResult shape', () => {
    const result = parseTrip('12 (S)', ['12']);
    expectTypeOf(result).toEqualTypeOf<ParseResult>();
    expectTypeOf(result.stops).toEqualTypeOf<ParsedStop[]>();
    expectTypeOf(result.ignored).toEqualTypeOf<IgnoredToken[]>();
    expectTypeOf(result.stops[0]!.types).toEqualTypeOf<LoadType[]>();
  });
});
