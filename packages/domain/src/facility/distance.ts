/**
 * Distance over an installation-as-data (03-DOMAIN-PLANNER-SPEC §2, TDD §3).
 *
 * The platform is a reversed-C corridor without a left lane: the distance
 * between two points is `|pos_a − pos_b|` in metres along the path. A route
 * starts at the facility entry, visits the docks of the order in sequence and
 * returns to the start, so its distance is the sum of consecutive leg lengths.
 * The installation is always a `Facility` argument, never a constant.
 */

import type { DockCode, Facility } from '../types';

export interface DistanceOptions {
  /** First point of the path, in metres along the corridor; defaults to `facility.entry`. */
  start?: number;
  /** Whether the path returns to the start point at the end; defaults to `true`. */
  roundTrip?: boolean;
}

/** Total metres between consecutive points of a path; 0 for fewer than two points. */
export function pathDistance(points: readonly number[]): number {
  let total = 0;
  let prev: number | undefined;
  for (const point of points) {
    if (prev !== undefined) {
      total += Math.abs(point - prev);
    }
    prev = point;
  }
  return total;
}

/** Metres between two docks along the corridor: `|pos_a − pos_b|` (spec §2). */
export function dockDistance(facility: Facility, a: DockCode, b: DockCode): number {
  return Math.abs(dockPosition(facility, a) - dockPosition(facility, b));
}

/**
 * Metres of a route that starts at `facility.entry` (or `options.start`),
 * visits the docks of `order` in sequence and, by default, returns to the
 * start point. Pure and deterministic.
 */
export function distance(
  facility: Facility,
  order: readonly DockCode[],
  options: DistanceOptions = {},
): number {
  const start = options.start ?? facility.entry;
  const points = [start, ...order.map((dock) => dockPosition(facility, dock))];
  if (options.roundTrip ?? true) {
    points.push(start);
  }
  return pathDistance(points);
}

function dockPosition(facility: Facility, dock: DockCode): number {
  const pos = facility.docks[dock];
  if (pos === undefined) {
    throw new TypeError(`facility ${facility.id} has no position for dock ${dock}`);
  }
  return pos;
}
