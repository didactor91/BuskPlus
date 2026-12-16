import { DOCK_CODES, type DockCode, type LoadType, type LoadTypeToken } from '../types';
import { expandTypes } from './expand';

/** Warning reported when CH (charcutería) appears: it has no dock assignment (spec §1). */
export const CH_DOCK_WARNING = 'CH (charcutería) no tiene muelle asignado; se ignora.';

/** Docks needed by each base load type (spec §1 table). */
const DOCKS_BY_TYPE: Readonly<Record<LoadType, readonly DockCode[]>> = {
  S: ['A', 'B'],
  V: ['E'],
  C: ['F'],
  P: ['C'],
  RC: [],
};

/**
 * Docks needed by the given load types, in canonical `DOCK_CODES` order.
 * Accepts abbreviations T and F and CH. CH is ignored; the warning is pushed
 * once into the optional `warnings` out-param, keeping the function pure.
 */
export function docksFor(
  types: readonly (LoadTypeToken | 'CH')[],
  warnings?: string[],
): DockCode[] {
  const needed = new Set<DockCode>();
  let hasCharcuteria = false;
  for (const token of types) {
    if (token === 'CH') {
      hasCharcuteria = true;
      continue;
    }
    for (const base of expandTypes([token])) {
      for (const dock of DOCKS_BY_TYPE[base]) needed.add(dock);
    }
  }
  if (hasCharcuteria && warnings) warnings.push(CH_DOCK_WARNING);
  return DOCK_CODES.filter((dock) => needed.has(dock));
}
