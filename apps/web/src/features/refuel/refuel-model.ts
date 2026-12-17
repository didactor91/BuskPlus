/**
 * T-220 · refuel model (RFC §4.1 FR-D8): pure validation rules for the
 * repostajes form — date, truck, km (integer ≥ 0) and liters (> 0, capped
 * at the api contract maximum). The payload mirrors `CreateRefuelInput`
 * of `apps/api/src/admin/contracts.ts` (T-200): client-generated UUIDv7 id
 * (TDD §5.3), truck UUID, ISO date, km int, liters > 0.
 */
import { createUuidV7 } from '../../sync/uuid7.js';

export interface RefuelFormValues {
  readonly refuelDate: string;
  readonly truckId: string | null;
  readonly km: number | null;
  readonly liters: number | null;
}

export interface RefuelFieldErrors {
  readonly refuelDate?: string;
  readonly truckId?: string;
  readonly km?: string;
  readonly liters?: string;
}

/** Mirrors `CreateRefuelInput` of the api (zod `createRefuelInputSchema`). */
export interface RefuelInput {
  readonly id: string;
  readonly truckId: string;
  readonly refuelDate: string;
  readonly km: number;
  readonly liters: number;
}

/** Mirrors `RefuelDto` of the api (T-200). */
export interface RefuelCreated {
  readonly id: string;
  readonly driverId: string;
  readonly truckId: string;
  readonly refuelDate: string;
  readonly km: number;
  readonly liters: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LITERS = 99999.99;

const isInt = (value: number | null): value is number =>
  value !== null && Number.isInteger(value);

export function validateRefuel(values: RefuelFormValues): RefuelFieldErrors {
  const errors: { refuelDate?: string; truckId?: string; km?: string; liters?: string } = {};
  if (!ISO_DATE.test(values.refuelDate) || Number.isNaN(Date.parse(values.refuelDate))) {
    errors.refuelDate = 'La fecha es obligatoria (AAAA-MM-DD).';
  }
  if (values.truckId === null || values.truckId === '') {
    errors.truckId = 'Elige un camión.';
  }
  if (!isInt(values.km) || values.km < 0) {
    errors.km = 'Los km son obligatorios (entero ≥ 0).';
  }
  if (values.liters === null || Number.isNaN(values.liters) || values.liters <= 0) {
    errors.liters = 'Los litros deben ser mayores que 0.';
  } else if (values.liters > MAX_LITERS) {
    errors.liters = 'Los litros no pueden superar 99999.99.';
  }
  return errors;
}

/** Builds the POST payload of a validated form. */
export function buildRefuelInput(
  values: RefuelFormValues,
  uuid: () => string = createUuidV7,
): RefuelInput {
  if (values.truckId === null || values.km === null || values.liters === null) {
    throw new Error('refuel: the values must pass validateRefuel before building the input');
  }
  return {
    id: uuid(),
    truckId: values.truckId,
    refuelDate: values.refuelDate,
    km: values.km,
    liters: values.liters,
  };
}
