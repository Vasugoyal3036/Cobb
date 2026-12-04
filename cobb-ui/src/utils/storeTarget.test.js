import { describe, it, expect } from 'vitest';
import {
  PUNDRI_STORE_ID,
  NIGDHU_STORE_ID,
  HQ_STORE_ID,
  resolveStoreTarget,
  resolveStoreDocId,
  getPhoneLinkUrl,
} from './storeTarget';

describe('storeTarget', () => {
  it('locks cobb-store.web.app to Pundri', () => {
    const res = resolveStoreTarget({ hostname: 'cobb-store.web.app', env: {} });
    expect(res).toEqual({
      storeId: PUNDRI_STORE_ID,
      isLocked: true,
      source: 'host-pundri',
      isHq: false,
    });
  });

  it('locks cobb-nigdhu.web.app to Nigdhu', () => {
    const res = resolveStoreTarget({ hostname: 'cobb-nigdhu.web.app', env: {} });
    expect(res).toEqual({
      storeId: NIGDHU_STORE_ID,
      isLocked: true,
      source: 'host-nigdhu',
      isHq: false,
    });
  });

  it('opens cobb-hq.web.app in unlocked ALL chain HQ mode', () => {
    const res = resolveStoreTarget({ hostname: 'cobb-hq.web.app', env: {} });
    expect(res).toEqual({
      storeId: HQ_STORE_ID,
      isLocked: false,
      source: 'host-hq',
      isHq: true,
    });
  });

  it('defaults localhost safely to Pundri unless VITE_DEFAULT_STORE_ID overrides', () => {
    expect(resolveStoreTarget({ hostname: 'localhost', env: {} }).storeId).toBe(PUNDRI_STORE_ID);
    expect(
      resolveStoreTarget({ hostname: 'localhost', env: { VITE_DEFAULT_STORE_ID: NIGDHU_STORE_ID } }).storeId
    ).toBe(NIGDHU_STORE_ID);
  });

  it('resolves concrete store doc ID without leaking across locked domains', () => {
    expect(resolveStoreDocId(NIGDHU_STORE_ID, { hostname: 'cobb-store.web.app', env: {} })).toBe(PUNDRI_STORE_ID);
    expect(resolveStoreDocId(PUNDRI_STORE_ID, { hostname: 'cobb-nigdhu.web.app', env: {} })).toBe(NIGDHU_STORE_ID);
    expect(resolveStoreDocId(NIGDHU_STORE_ID, { hostname: 'cobb-hq.web.app', env: {} })).toBe(NIGDHU_STORE_ID);
    expect(resolveStoreDocId(HQ_STORE_ID, { hostname: 'cobb-hq.web.app', env: {} })).toBe(PUNDRI_STORE_ID);
  });

  it('maps Phone Link URLs for Pundri, Nigdhu, and HQ', () => {
    expect(getPhoneLinkUrl(PUNDRI_STORE_ID)).toBe('https://cobb-store.web.app');
    expect(getPhoneLinkUrl(NIGDHU_STORE_ID)).toBe('https://cobb-nigdhu.web.app');
    expect(getPhoneLinkUrl(HQ_STORE_ID)).toBe('https://cobb-hq.web.app');
  });
});
