export const PUNDRI_STORE_ID = 'DEMO_STORE_001';
export const NIGDHU_STORE_ID = 'STORE_NIGDHU_002';
export const HQ_STORE_ID = 'ALL';

export const PUNDRI_PHONE_LINK = 'https://cobb-store.web.app';
export const NIGDHU_PHONE_LINK = 'https://cobb-nigdhu.web.app';
export const HQ_PHONE_LINK = 'https://cobb-hq.web.app';

export const STORE_METADATA = {
  [PUNDRI_STORE_ID]: {
    id: PUNDRI_STORE_ID,
    name: 'Goyal - House Of Fashion (Pundri Flagship)',
    shortName: 'Cobb Pundri',
    receiptName: 'COBB PUNDRI',
    brand: 'Goyal - House Of Fashion',
    code: 'GHOF-01',
    branch: 'Pundri Flagship',
    city: 'Pundri',
    location: 'Fatehpur Road, Pundri',
    address: 'Fatehpur Road, Pundri, Haryana',
    phone: '+91 91381 22820',
    phoneLink: PUNDRI_PHONE_LINK,
    mapsLink: 'https://maps.app.goo.gl/HxgE1M25h32oWY2H9?g_st=ac',
    googleReviewLink: 'https://search.google.com/local/writereview?placeid=ChIJHfCBR58ZDjkRpBbB9EV-Zew',
    targetDaily: 75000,
    coordinates: { lat: 29.7562, lng: 76.5619 },
  },
  [NIGDHU_STORE_ID]: {
    id: NIGDHU_STORE_ID,
    name: 'Cobb Nigdhu',
    shortName: 'Cobb Nigdhu',
    receiptName: 'COBB NIGDHU',
    brand: 'Cobb',
    code: 'NIGDHU',
    branch: 'Nigdhu Branch',
    city: 'Nigdhu',
    location: 'Opp Gurudwara, Nigdhu',
    address: 'Opp Gurudwara, Nigdhu, Haryana',
    phone: '+91 91381 22820',
    phoneLink: NIGDHU_PHONE_LINK,
    mapsLink: 'https://maps.google.com/?q=Cobb+Apparels+Opp+Gurudwara+Nigdhu',
    googleReviewLink: '',
    targetDaily: 50000,
    coordinates: { lat: 29.8500, lng: 76.9200 },
  },
};

export function getStoreMeta(storeId) {
  return STORE_METADATA[storeId] || STORE_METADATA[PUNDRI_STORE_ID];
}

/**
 * Resolves the locked/unlocked store target from runtime hostname or Vite environment config.
 * - `cobb-hq.web.app` -> Executive HQ (`ALL`), unlocked so Owners can switch ALL / Pundri / Nigdhu
 * - `cobb-store.web.app` -> locked to Pundri (`DEMO_STORE_001`)
 * - `cobb-nigdhu.web.app` -> locked to Nigdhu (`STORE_NIGDHU_002`)
 * - Local POS / Electron -> uses `VITE_LOCKED_STORE_ID` or `VITE_DEFAULT_STORE_ID` (`DEMO_STORE_001` default)
 */
export function resolveStoreTarget(options = {}) {
  const env = options.env || (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {});
  const rawHost =
    options.hostname !== undefined
      ? options.hostname
      : typeof window !== 'undefined' && window.location
        ? window.location.hostname
        : '';
  const host = String(rawHost || '').trim().toLowerCase();

  const envLocked = String(env.VITE_LOCKED_STORE_ID || '').trim();
  if (envLocked) {
    return { storeId: envLocked, isLocked: true, source: 'env-locked', isHq: envLocked === HQ_STORE_ID };
  }

  // Dedicated Executive HQ site (multi-store unlocked)
  if (host === 'cobb-hq.web.app' || host === 'cobb-hq.firebaseapp.com' || host.startsWith('cobb-hq.') || host.includes('cobb-hq')) {
    return { storeId: HQ_STORE_ID, isLocked: false, source: 'host-hq', isHq: true };
  }

  // Dedicated Cobb Nigdhu Phone Link domain
  if (host.includes('nigdhu')) {
    return { storeId: NIGDHU_STORE_ID, isLocked: true, source: 'host-nigdhu', isHq: false };
  }

  // Dedicated Cobb Pundri Phone Link domain
  if (host === 'cobb-store.web.app' || host === 'cobb-store.firebaseapp.com' || host.startsWith('cobb-store.')) {
    return { storeId: PUNDRI_STORE_ID, isLocked: true, source: 'host-pundri', isHq: false };
  }

  const defaultStore = String(env.VITE_DEFAULT_STORE_ID || '').trim() || PUNDRI_STORE_ID;
  const explicitlyLocked = String(env.VITE_ALLOW_STORE_SWITCH || '').toLowerCase() === 'false';
  return {
    storeId: defaultStore,
    isLocked: explicitlyLocked,
    source: 'default',
    isHq: defaultStore === HQ_STORE_ID,
  };
}

/** Returns the default/locked store ID for the current origin/config. */
export function getLockedStoreId(options = {}) {
  return resolveStoreTarget(options).storeId;
}

/** Returns whether cross-store toggling is disabled for this origin/config. */
export function isStoreSiteLocked(options = {}) {
  return resolveStoreTarget(options).isLocked;
}

/** Returns whether the app is running on the dedicated HQ origin. */
export function isHqOrigin(options = {}) {
  return resolveStoreTarget(options).isHq;
}

/**
 * Resolves a concrete Firestore store doc ID for single-store actions (pending tags, defects, alterations, stock fallback).
 */
export function resolveStoreDocId(activeStore, options = {}) {
  const target = resolveStoreTarget(options);
  if (target.source === 'host-pundri' || target.source === 'host-nigdhu') {
    return target.storeId;
  }
  if (activeStore && activeStore !== HQ_STORE_ID) {
    if (activeStore === 'STORE_01') return PUNDRI_STORE_ID;
    if (activeStore === 'STORE_02') return NIGDHU_STORE_ID;
    return activeStore;
  }
  const env = options.env || (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {});
  return String(env.VITE_DEFAULT_STORE_ID || '').trim() || (target.storeId === HQ_STORE_ID ? PUNDRI_STORE_ID : target.storeId);
}

/** Returns the canonical Phone Link base URL for a store or HQ. */
export function getPhoneLinkUrl(storeId, options = {}) {
  const resolved = storeId || getLockedStoreId(options);
  if (resolved === HQ_STORE_ID) return HQ_PHONE_LINK;
  if (resolved === NIGDHU_STORE_ID) return NIGDHU_PHONE_LINK;
  return PUNDRI_PHONE_LINK;
}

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
