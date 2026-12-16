/**
 * Where the Mi Ruta store catalog comes from. T-022 reads the static catalog
 * copied from legacy v11; the typed API client (T-106) will replace this
 * single module without touching the route feature.
 */
import { STORES, type StaticStore } from '../stores/stores-data.js';

export type StoreCategory = StaticStore;

export const storeCatalog = (): readonly StoreCategory[] => STORES;
