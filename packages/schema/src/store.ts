/**
 * Store aggregate (TDD §7 `stores`, RFC FR-D1): the shop catalog served by
 * `GET /api/v1/stores` and reused by the web client.
 *
 * `shopCode` is the catalog identifier used by the trip text grammar
 * (03-DOMAIN-PLANNER-SPEC §3): 1 or 2 alphanumeric characters ("9" = "09").
 */
import { z } from 'zod';

export const shopCodeSchema = z.string().regex(/^[0-9A-Za-z]{1,2}$/);
export type ShopCode = z.infer<typeof shopCodeSchema>;

export const storeSchema = z.object({
  id: z.uuid(),
  clientId: z.uuid(),
  shopCode: shopCodeSchema,
  name: z.string().min(1),
  address: z.string().min(1).nullable(),
  city: z.string().min(1).nullable(),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  phone: z.string().min(1).nullable(),
  opening: z.string().min(1).nullable(),
  hasWifi: z.boolean().default(false),
  active: z.boolean().default(true),
});
export type Store = z.infer<typeof storeSchema>;
