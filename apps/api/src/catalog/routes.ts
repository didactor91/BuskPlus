/**
 * T-103 · catalog routes (TDD §8): `GET /api/v1/stores` and
 * `GET /api/v1/facilities/:id` — authenticated reads with a strong
 * content-based ETag (`If-None-Match` → 304) and `Cache-Control: private`
 * with a short max-age, because every response is user-scoped.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Sql } from 'postgres';

import { authGuard, requireUser } from '../auth';

import { catalogEtag, ifNoneMatchMatches } from './etag';
import { createCatalogService } from './service';

/** User-scoped responses must never be shared-cache cacheable. */
const CATALOG_CACHE_CONTROL = 'private, max-age=60';

export interface CatalogRoutesOptions {
  readonly sql: Sql;
}

/** Serializes the body, stamps the revalidation headers and answers 304 on a matching `If-None-Match`. */
function sendCatalogJson(request: FastifyRequest, reply: FastifyReply, body: string): FastifyReply {
  const etag = catalogEtag(body);
  reply.header('etag', etag);
  reply.header('cache-control', CATALOG_CACHE_CONTROL);
  if (ifNoneMatchMatches(request.headers['if-none-match'], etag)) {
    return reply.status(304).send();
  }
  return reply.type('application/json').send(body);
}

export function registerCatalog(app: FastifyInstance, options: CatalogRoutesOptions): void {
  const { sql } = options;
  const service = createCatalogService(sql);
  const authenticated = authGuard(sql);

  app.get('/api/v1/stores', { preHandler: authenticated }, async (request, reply) => {
    const user = requireUser(request);
    const stores = await service.listStoresForUser(user);
    return sendCatalogJson(request, reply, JSON.stringify(stores));
  });

  app.get<{ Params: { id: string } }>(
    '/api/v1/facilities/:id',
    { preHandler: authenticated },
    async (request, reply) => {
      const user = requireUser(request);
      const facility = await service.getFacilityForUser(user, request.params.id);
      return sendCatalogJson(request, reply, JSON.stringify(facility));
    },
  );
}
