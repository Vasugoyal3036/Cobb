import { describe, it, expect, afterEach } from 'vitest';
import { getAppEdition, isLiteEdition, isTabAllowedInEdition, LITE_ALLOWED_TABS } from './edition';
import { resolveStoreTarget, getStoreMeta, resolveStoreDocId, getPhoneLinkUrl } from './storeTarget';

describe('edition & whatsapp_lite isolation', () => {
  afterEach(() => {
    delete window.__COBB_RUNTIME_CONFIG__;
  });

  it('defaults to full edition when no runtime config or env flag is set', () => {
    expect(getAppEdition()).toBe('full');
    expect(isLiteEdition()).toBe(false);
    expect(isTabAllowedInEdition('pnl')).toBe(true);
    expect(isTabAllowedInEdition('owner_hub')).toBe(true);
  });

  it('restricts tabs and isolates store metadata in whatsapp_lite runtime mode', () => {
    window.__COBB_RUNTIME_CONFIG__ = {
      appEdition: 'whatsapp_lite',
      storeId: 'PARTNER_007',
      storeName: 'Royal Menswear',
      shortName: 'Royal',
      code: 'RM07',
      city: 'Karnal',
      phoneLink: 'https://royal-menswear.web.app',
    };

    expect(getAppEdition()).toBe('whatsapp_lite');
    expect(isLiteEdition()).toBe(true);
    expect(LITE_ALLOWED_TABS).toEqual(['dashboard', 'live', 'automation']);
    expect(isTabAllowedInEdition('dashboard')).toBe(true);
    expect(isTabAllowedInEdition('live')).toBe(true);
    expect(isTabAllowedInEdition('automation')).toBe(true);
    expect(isTabAllowedInEdition('pnl')).toBe(false);
    expect(isTabAllowedInEdition('inventory')).toBe(false);
    expect(isTabAllowedInEdition('broadcast')).toBe(false);

    const target = resolveStoreTarget();
    expect(target).toEqual({ storeId: 'PARTNER_007', isLocked: true, source: 'runtime-config' });
    expect(resolveStoreDocId('ALL')).toBe('PARTNER_007');
    expect(getStoreMeta('PARTNER_007').name).toBe('Royal Menswear');
    expect(getPhoneLinkUrl('PARTNER_007')).toBe('https://royal-menswear.web.app');
  });
});
