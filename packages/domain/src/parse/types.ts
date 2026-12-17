/** Shared vocabulary of the shared `../types` module, re-declared for reference:
 * parse adds only its own report shapes here. */
import type { LoadType } from '../types';

/** Catalog of store identifiers accepted by `parseTrip` (spec §3). */
export type StoreCatalog = readonly string[];

/** One parsed stop: catalog store id with its expanded base load types. */
export interface ParsedStop {
  /** Store identifier exactly as spelled in the catalog. */
  id: string;
  /** Expanded base load types (T and F already expanded, deduplicated, in order). */
  types: LoadType[];
}

/** Why a piece of the trip text was discarded. */
export type IgnoredReason =
  /** 1–2 alphanumeric ID not present in the catalog. */
  | 'unknown-id'
  /** Token that is not an ID shape (e.g. long words like MANDO). */
  | 'unknown-token'
  /** Known type without dock assignment that the grammar must skip (CH, spec §1). */
  | 'unsupported-type';

/** A piece of the trip text that was discarded, with the reason. */
export interface IgnoredToken {
  /** Piece of text as written by the driver. */
  token: string;
  reason: IgnoredReason;
}

/** Result of parsing a trip description (TDD §3). */
export interface ParseResult {
  /** Stops in delivery order; repeated IDs merge into their first occurrence. */
  stops: ParsedStop[];
  /** Everything discarded, in text order. */
  ignored: IgnoredToken[];
}
