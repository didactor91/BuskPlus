/** Base load types (spec §1). T and F are abbreviations expanded at parse time. */
export type LoadType = 'S' | 'V' | 'C' | 'P' | 'RC';

/** Tokens accepted in a trip description before expansion: base types plus T and F. */
export type LoadTypeToken = LoadType | 'T' | 'F';

/** Dock codes of an installation (spec §1–§2). */
export const DOCK_CODES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
export type DockCode = (typeof DOCK_CODES)[number];

/** Installation modeled as data; distances use |pos_a - pos_b| along the path (spec §2). */
export interface Facility {
  id: string;
  entry: number;
  docks: Record<DockCode, number>;
}

/** One stop of the delivery order, as consumed by the load planner (spec §4). */
export interface StopInput {
  /** Store identifier from the catalog. */
  id: string;
  /** Expanded base load types of the stop. */
  types: LoadType[];
  /** Carts loaded per dock; missing docks mean zero. */
  carts: Partial<Record<DockCode, number>>;
}

export interface PlanInput {
  stops: StopInput[];
  facility: Facility;
  /** 30 = 3×10 or 34 = turned 12/11/11 (spec §4). */
  capacity?: 30 | 34;
  /** Visit D first to unload empties. Caller decides the default (not on the first trip of a shift). */
  withEmpties?: boolean;
  /** Load ice at C and leave it at F (C before F). */
  ice?: boolean;
}

/** A cart in a column; columns are unloaded from the back (spec §5 rule 2). */
export interface Cart {
  /** 1-based position of the stop in the delivery order. */
  stop: number;
  storeId: string;
  dock: DockCode;
  /** True when the cart sits in front of a later stop's cart (must be moved). */
  blocked: boolean;
}

export interface DeliveryStep {
  stop: number;
  outFrom: number[];
  movedEmpties: number;
  putEmpties: [col: number, n: number][];
}

/** Planner output (spec §6). */
export interface PlanResult {
  order: DockCode[];
  meters: number;
  columns: Cart[][];
  blocked: number;
  over: number;
  emptyMoves: number;
  deliverySteps: DeliveryStep[];
}
