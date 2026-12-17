import { describe, expect, it } from 'vitest';
import { STORES } from './stores-data.js';
import { searchStores, normalizeText } from './store-search.js';

const byId =
  (shopId: string): ((store: (typeof STORES)[number]) => boolean) =>
  (store) =>
    store.shopId === shopId;

describe('stores-data', () => {
  it('carries the full legacy catalog: 93 unique shops', () => {
    expect(STORES.length).toBe(93);
    expect(new Set(STORES.map((s) => s.shopId)).size).toBe(93);
  });
});

describe('normalizeText', () => {
  it('strips diacritics, lowercases and collapses separators', () => {
    expect(normalizeText('  Plaça  LA-SAL  ')).toBe('placa la sal');
  });
});

describe('searchStores', () => {
  it('returns the whole catalog for a blank query', () => {
    expect(searchStores(STORES, '').length).toBe(93);
    expect(searchStores(STORES, '   ')).toEqual(STORES);
  });

  it('searches by shop name, accent-insensitive', () => {
    const results = searchStores(STORES, 'agramunt');
    expect(results.length).toBe(1);
    expect(results[0]?.shopId).toBe('08');
  });

  it('searches by name with diacritics in the query', () => {
    expect(searchStores(STORES, 'Plaça').some(byId('01'))).toBe(true);
  });

  it('searches by shop ID including leading-zero and unpadded variants', () => {
    expect(searchStores(STORES, 'b5').map((s) => s.shopId)).toEqual(['B5']);
    expect(searchStores(STORES, '09').map((s) => s.shopId)).toEqual(['09']);
    expect(searchStores(STORES, '9').map((s) => s.shopId)).toEqual(['09']);
  });

  it('searches by city', () => {
    const results = searchStores(STORES, 'cambrils');
    expect(results.map((s) => s.shopId).sort()).toEqual(['04', '19']);
  });

  it('requires every token to match (AND semantics)', () => {
    expect(searchStores(STORES, 'tarragona vilafortuny').map((s) => s.shopId)).toEqual(['19']);
  });

  it('keeps catalog order for multi-token matches', () => {
    const results = searchStores(STORES, 'lleida');
    const positions = results.map((s) => STORES.indexOf(s));
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(results.length).toBeGreaterThan(10);
  });

  it('returns an empty array when nothing matches', () => {
    expect(searchStores(STORES, 'zzzz')).toEqual([]);
  });
});
