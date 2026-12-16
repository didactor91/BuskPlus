/**
 * Store catalog search (RFC FR-D1: name, ID or city).
 * Ported from the `norm()`/`search()` logic of legacy/BuskPlu_v11.html:
 * every query token must match the shop ID (with leading-zero equivalence,
 * so "9" finds "09"), the name or the address (which carries the city).
 */

import { normalize } from './address-format.js';
import type { StaticStore } from './stores-data.js';

export const normalizeText = normalize;

interface IndexedStore {
  readonly store: StaticStore;
  readonly idNorm: string;
  readonly idNum: string;
  readonly nameNorm: string;
  readonly addrNorm: string;
}

const indexStore = (store: StaticStore): IndexedStore => {
  const idNorm = normalize(store.shopId);
  return {
    store,
    idNorm,
    idNum: idNorm.replace(/^0+(?=.)/, ''),
    nameNorm: normalize(store.name),
    addrNorm: normalize(store.address),
  };
};

const isNumeric = (token: string): boolean => /^[0-9]+$/.test(token);

const matchesToken = (entry: IndexedStore, token: string): boolean => {
  const idMatch =
    entry.idNorm === token ||
    entry.idNum === token ||
    entry.idNorm.startsWith(token);
  // Numeric tokens only search the ID so address digits (street numbers,
  // postal codes) never pollute results; text tokens search ID, name and
  // address (which carries the city).
  if (isNumeric(token)) return idMatch;
  return idMatch || entry.nameNorm.includes(token) || entry.addrNorm.includes(token);
};

/** Filters the catalog; a blank query returns the catalog in its own order. */
export function searchStores(
  stores: readonly StaticStore[],
  query: string,
): readonly StaticStore[] {
  const tokens = normalize(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return [...stores];
  const indexed = stores.map(indexStore);
  return indexed
    .filter((entry) => tokens.every((token) => matchesToken(entry, token)))
    .map((entry) => entry.store);
}
