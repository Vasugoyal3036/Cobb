import { describe, it, expect } from 'vitest';
import {
  PUNDRI_STORE_ID,
  NIGDHU_STORE_ID,
  PUNDRI_PHONE_LINK,
  NIGDHU_PHONE_LINK,
  resolveStoreTarget,
  resolveStoreDocId,
  getPhoneLinkUrl,
  getPhoneLinkHost
} from './storeTarget';

describe('storeTarget (Dual Phone Link Store Isolation)', () => {
  it('strictly locks cobb-store.web.app and cobb-store.firebaseapp.com to Pundri', () => {
    expect(resolveStoreTarget({ hostname: 'cobb-store.web.app', env: { VITE_DEFAULT_STORE_ID: NIGDHU_STORE_ID } })).toEqual({
      storeId: PUNDRI_STORE_ID,
      isLocked: true,
      source: 'host-pundri'
    });
    expect(resolveStoreTarget({ hostname: 'cobb-store.firebaseapp.com', env: {} })).toEqual({
      storeId: PUNDRI_STORE_ID,
      isLocked: true,
      source: 'host-pundri'
    });
  });

  it('strictly locks cobb-nigdhu.web.app and cobb-nigdhu.firebaseapp.com to Nigdhu', () => {
    expect(resolveStoreTarget({ hostname: 'cobb-nigdhu.web.app', env: { VITE_DEFAULT_STORE_ID: PUNDRI_STORE_ID } })).toEqual({
      storeId: NIGDHU_STORE_ID,
      isLocked: true,
      source: 'host-nigdhu'
    });
    expect(resolveStoreTarget({ hostname: 'cobb-nigdhu.firebaseapp.com', env: {} })).toEqual({
      storeId: NIGDHU_STORE_ID,
      isLocked: true,
      source: 'host-nigdhu'
    });
  });

  it('falls back to VITE_DEFAULT_STORE_ID on localhost and honors VITE_LOCKED_STORE_ID', () => {
    expect(resolveStoreTarget({ hostname: 'localhost', env: { VITE_DEFAULT_STORE_ID: NIGDHU_STORE_ID } })).toEqual({
      storeId: NIGDHU_STORE_ID,
      isLocked: true,
      source: 'default'
    });
    expect(resolveStoreTarget({ hostname: 'cobb-store.web.app', env: { VITE_LOCKED_STORE_ID: NIGDHU_STORE_ID } })).toEqual({
      storeId: NIGDHU_STORE_ID,
      isLocked: true,
      source: 'env-locked'
    });
  });

  it('returns store-specific Phone Link URLs and hostnames', () => {
    expect(getPhoneLinkUrl(PUNDRI_STORE_ID)).toBe(PUNDRI_PHONE_LINK);
    expect(getPhoneLinkUrl(NIGDHU_STORE_ID)).toBe(NIGDHU_PHONE_LINK);
    expect(getPhoneLinkHost(NIGDHU_STORE_ID)).toBe('cobb-nigdhu.web.app');
    expect(getPhoneLinkHost(PUNDRI_STORE_ID)).toBe('cobb-store.web.app');
  });

  it('resolves store doc ID cleanly without leaking Pundri on Nigdhu domain or empty/ALL state', () => {
    expect(resolveStoreDocId('', { hostname: 'localhost', env: {} })).toBe(NIGDHU_STORE_ID);
    expect(resolveStoreDocId('ALL', { hostname: 'localhost', env: {} })).toBe(NIGDHU_STORE_ID);
    expect(resolveStoreDocId('DEMO_STORE_001', { hostname: 'localhost', env: {} })).toBe(PUNDRI_STORE_ID);
    expect(resolveStoreDocId(PUNDRI_STORE_ID, { hostname: 'cobb-nigdhu.web.app', env: {} })).toBe(NIGDHU_STORE_ID);
    expect(resolveStoreDocId(NIGDHU_STORE_ID, { hostname: 'cobb-store.web.app', env: {} })).toBe(PUNDRI_STORE_ID);
  });
});
