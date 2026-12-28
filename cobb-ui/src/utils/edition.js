export const LITE_ALLOWED_TABS = ['dashboard', 'live', 'automation'];

export function getRuntimeConfig() {
  if (typeof window !== 'undefined' && window.__COBB_RUNTIME_CONFIG__ && typeof window.__COBB_RUNTIME_CONFIG__ === 'object') {
    return window.__COBB_RUNTIME_CONFIG__;
  }
  return {};
}

export function getAppEdition() {
  const runtimeEdition = String(getRuntimeConfig().appEdition || '').trim().toLowerCase();
  if (runtimeEdition) return runtimeEdition;
  const envEdition =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_APP_EDITION || '').trim().toLowerCase()
      : '';
  return envEdition || 'full';
}

export function isLiteEdition() {
  return getAppEdition() === 'whatsapp_lite';
}

export function isTabAllowedInEdition(tabId) {
  if (!isLiteEdition()) return true;
  return LITE_ALLOWED_TABS.includes(tabId);
}
