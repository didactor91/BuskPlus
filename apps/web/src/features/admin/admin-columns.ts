/**
 * T-210 · column definitions of the admin views, one entry per admin entity
 * (RFC FR-A1/FR-A2): clients, trucks, users, stores, facilities and refuels.
 * Labels are UI text → Spanish; identifiers stay English.
 */

import type { BpDataTableColumn } from './bp-data-table.js';
import type { AdminEntity } from './admin-data.js';

export interface AdminEntityDef {
  readonly value: AdminEntity;
  readonly label: string;
  readonly columns: readonly BpDataTableColumn[];
}

const yesNo = (value: unknown): string => {
  if (value === true) return 'Sí';
  if (value === false) return 'No';
  return '';
};

const shortDate = (value: unknown): string =>
  typeof value === 'string' ? value.slice(0, 10) : '';

export const ADMIN_ENTITY_DEFS: readonly AdminEntityDef[] = [
  {
    value: 'clients',
    label: 'Clientes',
    columns: [
      { key: 'name', label: 'Nombre' },
      { key: 'createdAt', label: 'Creado', format: shortDate },
    ],
  },
  {
    value: 'trucks',
    label: 'Camiones',
    columns: [
      { key: 'plate', label: 'Matrícula' },
      { key: 'alias', label: 'Alias' },
      { key: 'active', label: 'Activo', format: yesNo },
    ],
  },
  {
    value: 'users',
    label: 'Usuarios',
    columns: [
      { key: 'name', label: 'Nombre' },
      { key: 'email', label: 'Email' },
      { key: 'role', label: 'Rol' },
      { key: 'active', label: 'Activo', format: yesNo },
    ],
  },
  {
    value: 'stores',
    label: 'Tiendas',
    columns: [
      { key: 'name', label: 'Nombre' },
      { key: 'shopCode', label: 'Código' },
      { key: 'city', label: 'Ciudad' },
      { key: 'active', label: 'Activa', format: yesNo },
    ],
  },
  {
    value: 'facilities',
    label: 'Instalaciones',
    columns: [
      { key: 'name', label: 'Nombre' },
      { key: 'entry', label: 'Entrada' },
    ],
  },
  {
    value: 'refuels',
    label: 'Repostajes',
    columns: [
      { key: 'refuelDate', label: 'Fecha', format: shortDate },
      { key: 'km', label: 'Km' },
      { key: 'liters', label: 'Litros' },
    ],
  },
];

/** Column definition lookup; unknown entities fall back to `undefined`. */
export function entityDefOf(entity: AdminEntity): AdminEntityDef | undefined {
  return ADMIN_ENTITY_DEFS.find((def) => def.value === entity);
}

/** Page size requested from the API so the table pages locally. */
export const ADMIN_FETCH_LIMIT = 200;
