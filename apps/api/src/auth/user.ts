/**
 * T-102 · user types shared by the auth module (TDD §7 `users`, §8 roles).
 */
import { z } from 'zod';

export type Role = 'admin' | 'employee' | 'driver';

export const ROLE_SCHEMA = z.enum(['admin', 'employee', 'driver']);

/** Validates a role value coming out of the database (validation boundary). */
export function toRole(value: string): Role {
  const parsed = ROLE_SCHEMA.safeParse(value);
  if (!parsed.success) {
    throw new Error(`unknown role "${value}"`);
  }
  return parsed.data;
}

/** The session user attached to a request by `authGuard`. */
export interface AuthUser {
  readonly id: string;
  readonly role: Role;
  readonly name: string;
}
