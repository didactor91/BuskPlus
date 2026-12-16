/**
 * T-103 · catalog services (TDD §8, RFC FR-D1/FR-A2): access rules for the
 * authenticated catalog reads. Non-admin users are scoped to their own
 * clients (`user_clients`); admins see everything. A facility of another
 * client is answered like an unknown facility (404, never 200/403 with
 * identity) so existence is not disclosed to foreign users.
 */
import { z } from 'zod';
import type { Sql } from 'postgres';
import type { Facility, Store } from '@buskplu/schema';

import type { AuthUser } from '../auth';
import { AppError } from '../core/errors';

import {
  findFacility,
  isUserClientMember,
  listAllStores,
  listFacilityDocks,
  listStoresForUserClients,
  toFacility,
} from './repository';

function facilityNotFound(): AppError {
  // One identical problem for "unknown" and "not yours": no existence leak.
  return new AppError({
    code: 'NOT_FOUND',
    status: 404,
    title: 'Not Found',
    detail: 'Facility not found',
  });
}

/** Same validation the `uuid` primary key applies in the database. */
const FACILITY_ID_SCHEMA = z.uuid();

export interface CatalogService {
  /** `GET /api/v1/stores`: the caller's client stores, all for admin. */
  listStoresForUser(user: AuthUser): Promise<readonly Store[]>;
  /** `GET /api/v1/facilities/:id`: the facility and its docks, or 404. */
  getFacilityForUser(user: AuthUser, facilityId: string): Promise<Facility>;
}

export function createCatalogService(sql: Sql): CatalogService {
  return {
    async listStoresForUser(user: AuthUser) {
      if (user.role === 'admin') {
        return listAllStores(sql);
      }
      return listStoresForUserClients(sql, user.id);
    },

    async getFacilityForUser(user: AuthUser, facilityId: string) {
      // A malformed id is simply not a facility: 404 (and never a 500 from
      // the database rejecting a non-uuid parameter).
      if (!FACILITY_ID_SCHEMA.safeParse(facilityId).success) {
        throw facilityNotFound();
      }

      const facility = await findFacility(sql, facilityId);
      if (facility === null) {
        throw facilityNotFound();
      }

      if (user.role !== 'admin' && !(await isUserClientMember(sql, user.id, facility.client_id))) {
        throw facilityNotFound();
      }

      const docks = await listFacilityDocks(sql, facilityId);
      return toFacility(facility, docks);
    },
  };
}
