import { getRuntimeConfig, isLiteEdition } from './edition';

export const PUNDRI_STORE_ID = 'DEMO_STORE_001';
export const NIGDHU_STORE_ID = 'STORE_NIGDHU_002';
export const HQ_STORE_ID = 'ALL';

export const PUNDRI_PHONE_LINK = 'https://cobb-store.web.app';
export const NIGDHU_PHONE_LINK = 'https://cobb-nigdhu.web.app';
export const HQ_PHONE_LINK = 'https://cobb-hq.web.app';

export const STORE_METADATA = {
  [PUNDRI_STORE_ID]: {
    id: PUNDRI_STORE_ID,
    name: 'Cobb Pundri',
    shortName: 'Cobb Pundri',
    code: 'GHOF01',
    city: 'Pundri',
    phoneLink: PUNDRI_PHONE_LINK,
  },
  [NIGDHU_STORE_ID]: {
    id: NIGDHU_STORE_ID,
    name: 'Cobb Nigdhu',
    shortName: 'Cobb Nigdhu',
    code: 'CNIG02',
    city: 'Nigdhu',
    phoneLink: NIGDHU_PHONE_LINK,
  },
};

export function getStoreMeta(storeId) {
  const rc = getRuntimeConfig();
  const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {};
  const lite = isLiteEdition();
  const configuredId = String(rc.storeId || env.VITE_LOCKED_STORE_ID || env.VITE_DEFAULT_STORE_ID || '').trim();
  if (lite || (configuredId && (!storeId || storeId === configuredId))) {
    const id = storeId || configuredId || 'STORE_001';
    const name = String(rc.storeName || env.VITE_STORE_NAME || '').trim() || (lite ? 'Partner Store' : STORE_METADATA[id]?.name || 'Store');
    const shortName = String(rc.shortName || env.VITE_STORE_SHORT_NAME || '').trim() || name;
    return {
      id,
      name,
      shortName,
      code: String(rc.code || env.VITE_STORE_CODE || 'STORE01').trim(),
      city: String(rc.city || rc.location || env.VITE_STORE_LOCATION || '').trim(),
      phoneLink: String(rc.phoneLink || env.VITE_PHONE_LINK_URL || '').trim(),
    };
  }
  return STORE_METADATA[storeId] || STORE_METADATA[PUNDRI_STORE_ID];
}

/**
 * Resolves the locked store target from runtime config, hostname, or Vite environment config.
 * - `runtime-config.js` (`window.__COBB_RUNTIME_CONFIG__`) -> strictly locked when `storeId` is set
 * - `cobb-store.web.app` / `cobb-store.firebaseapp.com` -> strictly locked to Pundri (`DEMO_STORE_001`)
 * - `cobb-nigdhu.web.app` / `cobb-nigdhu.firebaseapp.com` (or any `*nigdhu*` host) -> strictly locked to Nigdhu (`STORE_NIGDHU_002`)
 * - Local POS counter / Electron -> uses `VITE_LOCKED_STORE_ID` / `VITE_DEFAULT_STORE_ID`, locked by default
 */
export function resolveStoreTarget(options = {}) {
  const rc = options.runtimeConfig || getRuntimeConfig();
  const env = options.env || (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {});
  const lite = isLiteEdition();

  const runtimeStoreId = String(rc.storeId || '').trim();
  if (runtimeStoreId) {
    return { storeId: runtimeStoreId, isLocked: true, source: 'runtime-config' };
  }

  const rawHost =
    options.hostname !== undefined
      ? options.hostname
      : typeof window !== 'undefined' && window.location
        ? window.location.hostname
        : '';
  const host = String(rawHost || '').trim().toLowerCase();

  // Explicit env lock takes top precedence (e.g. store-specific builds or overrides)
  const envLocked = String(env.VITE_LOCKED_STORE_ID || '').trim();
  if (envLocked) {
    return { storeId: envLocked, isLocked: true, source: 'env-locked' };
  }

  if (lite) {
    const liteStore = String(env.VITE_DEFAULT_STORE_ID || '').trim() || 'STORE_001';
    return { storeId: liteStore, isLocked: true, source: 'lite-default' };
  }

  // Dedicated Cobb Headquarters domain (Both branches brief view)
  if (host === 'cobb-hq.web.app' || host === 'cobb-hq.firebaseapp.com' || host.startsWith('cobb-hq.')) {
    return { storeId: 'ALL', isLocked: false, source: 'host-hq' };
  }

  // Dedicated Cobb Nigdhu Phone Link domain
  if (host.includes('nigdhu')) {
    return { storeId: NIGDHU_STORE_ID, isLocked: true, source: 'host-nigdhu' };
  }

  // Dedicated Cobb Pundri Phone Link domain
  if (host === 'cobb-store.web.app' || host === 'cobb-store.firebaseapp.com' || host.startsWith('cobb-store.')) {
    return { storeId: PUNDRI_STORE_ID, isLocked: true, source: 'host-pundri' };
  }

  const defaultStore = String(env.VITE_DEFAULT_STORE_ID || '').trim() || PUNDRI_STORE_ID;
  const allowSwitch = String(env.VITE_ALLOW_STORE_SWITCH || '').toLowerCase() === 'true';
  return {
    storeId: defaultStore,
    isLocked: !allowSwitch,
    source: 'default',
  };
}

/** Returns the locked store ID for the current origin/config. */
export function getLockedStoreId(options = {}) {
  return resolveStoreTarget(options).storeId;
}

/** Returns whether cross-store toggling is disabled for this origin/config. */
export function isStoreSiteLocked(options = {}) {
  return resolveStoreTarget(options).isLocked;
}

/**
 * Resolves the target Firestore store doc ID from `activeStore` without leaking legacy Pundri fallbacks.
 * Dedicated `.web.app` domains (`cobb-store` vs `cobb-nigdhu`) always enforce their own store.
 */
export function resolveStoreDocId(activeStore, options = {}) {
  const target = resolveStoreTarget(options);
  if (target.source === 'host-pundri' || target.source === 'host-nigdhu' || target.source === 'runtime-config' || isLiteEdition()) {
    return target.storeId;
  }
  if (!activeStore || activeStore === 'ALL') return target.storeId;
  if (activeStore === 'STORE_01') return PUNDRI_STORE_ID;
  return activeStore;
}

/** Returns the canonical Phone Link base URL (e.g. `https://cobb-nigdhu.web.app`) for a store. */
export function getPhoneLinkUrl(storeId, options = {}) {
  const rc = options.runtimeConfig || getRuntimeConfig();
  if (rc.phoneLink) return String(rc.phoneLink).replace(/\/+$/, '');
  const resolved = storeId || getLockedStoreId(options);
  if (isLiteEdition()) {
    return getStoreMeta(resolved).phoneLink || (typeof window !== 'undefined' && window.location ? window.location.origin : '');
  }
  return resolved === PUNDRI_STORE_ID ? PUNDRI_PHONE_LINK : NIGDHU_PHONE_LINK;
}

/** Returns the hostname portion (`cobb-nigdhu.web.app` or `cobb-store.web.app`) for display labels. */
export function getPhoneLinkHost(storeId, options = {}) {
  return getPhoneLinkUrl(storeId, options).replace(/^https?:\/\//i, '');
}

/**
 * Extracts non-negative numeric stock across backend SQL, Cloud Sync (`CurrentStock`),
 * and inbound transit field conventions.
 */
export function extractItemStock(item, defaultStock = 0) {
  if (!item || typeof item !== 'object') return Math.max(0, Number(defaultStock) || 0);
  const raw =
    item.CurrentStock ??
    item.StockQty ??
    item.Stock ??
    item.Qty ??
    item.ClosingStock ??
    item.InStock ??
    item.stock ??
    item.quantity ??
    item.qty ??
    defaultStock;
  return Math.max(0, Number(raw) || 0);
}
