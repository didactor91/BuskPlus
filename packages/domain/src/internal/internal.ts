/**
 * Internal trips of an installation (03-DOMAIN-PLANNER-SPEC §4, TDD §3):
 * `neveras` = D → F and `hielo` sin tiendas = C → F. Neither trip passes
 * through G, and D appears only as the first stop of the neveras trip.
 * The installation is always a `Facility` argument, never a constant.
 */

import { distance } from '../facility';
import type { DockCode, Facility } from '../types';

/** Route and metres of an internal trip (planner-output shape of spec §6). */
export interface InternalTrip {
  order: DockCode[];
  meters: number;
}

/** Build an internal trip for the given dock order; pure and deterministic. */
function internalTrip(facility: Facility, order: readonly DockCode[]): InternalTrip {
  return { order: [...order], meters: distance(facility, order) };
}

/** Ice trip (`hielo` sin tiendas): load at C and leave at F, in that order (spec §4). */
export function iceTrip(facility: Facility): InternalTrip {
  return internalTrip(facility, ['C', 'F']);
}

/** Fridges trip (`neveras`): starts at D and finishes at F (spec §4). */
export function neverasTrip(facility: Facility): InternalTrip {
  return internalTrip(facility, ['D', 'F']);
}
