import type { LoadType, LoadTypeToken } from '../types';

/** Abbreviations of the delivery note = combinations of base types (spec §1). */
const ABBREVIATIONS: Readonly<Record<'T' | 'F', readonly LoadType[]>> = {
  T: ['S', 'V', 'C', 'P'],
  F: ['P', 'V', 'C'],
};

const basesOf = (token: LoadTypeToken): readonly LoadType[] =>
  token === 'T' ? ABBREVIATIONS.T : token === 'F' ? ABBREVIATIONS.F : [token];

/**
 * Expands the abbreviations T and F into base load types (spec §1).
 * Deduplicates and keeps first-occurrence order. Pure and deterministic.
 */
export function expandTypes(types: readonly LoadTypeToken[]): LoadType[] {
  const expanded: LoadType[] = [];
  for (const token of types) {
    for (const base of basesOf(token)) {
      if (!expanded.includes(base)) expanded.push(base);
    }
  }
  return expanded;
}
