/**
 * Facility aggregate: the installation as data (03-DOMAIN-PLANNER-SPEC §2,
 * TDD §7 `facilities` + `docks`).
 *
 * The installation is a reversed-C corridor; `entry` and every dock position
 * are metres along that corridor, so distances are `|pos_a − pos_b|`.
 * `docks` maps each standard dock code of spec §1 to its position; all seven
 * standard docks are required and no others are accepted.
 * `id` is a stable identifier: a slug ("supsa" per spec §2) or a UUID.
 */
import { z } from 'zod';

export const dockCodeSchema = z.enum(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
export type DockCode = z.infer<typeof dockCodeSchema>;

export const dockKindSchema = z.enum(['dry', 'fresh', 'unload', 'office']);
export type DockKind = z.infer<typeof dockKindSchema>;

/** Kind of each standard dock per spec §1 (A/B dry, C/E/F fresh, D unload, G office). */
export const DOCK_KINDS: Record<DockCode, DockKind> = {
  A: 'dry',
  B: 'dry',
  C: 'fresh',
  D: 'unload',
  E: 'fresh',
  F: 'fresh',
  G: 'office',
};

export const facilitySchema = z.object({
  id: z.string().min(1),
  clientId: z.uuid(),
  name: z.string().min(1),
  entry: z.number().int().min(0),
  docks: z.record(dockCodeSchema, z.number().int().min(0)),
});
export type Facility = z.infer<typeof facilitySchema>;
