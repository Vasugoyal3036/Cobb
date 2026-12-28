const fs = require('fs');
const path = require('path');

const PUNDRI_STORE_ID = 'DEMO_STORE_001';
const NIGDHU_STORE_ID = 'STORE_NIGDHU_002';
const PUNDRI_PHONE_LINK = 'https://cobb-store.web.app';
const NIGDHU_PHONE_LINK = 'https://cobb-nigdhu.web.app';
const PUNDRI_GOOGLE_REVIEW_LINK = 'https://search.google.com/local/writereview?placeid=ChIJHfCBR58ZDjkRpBbB9EV-Zew';

function readLocalStoreConfig(configPath = path.join(__dirname, 'store_config.json')) {
  try {
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
  } catch (e) {
    // Ignore malformed/missing local config and fall back cleanly
  }
  return {};
}

/**
 * Resolves store identity cleanly from environment variables and store_config.json,
 * defaulting safely to DEMO_STORE_001 unless Nigdhu markers are explicitly configured.
 */
function resolveStoreIdentity(options = {}) {
  const env = options.env || process.env;
  const config = options.config !== undefined ? options.config : readLocalStoreConfig(options.configPath);
  const profile = (config && config.storeProfile) || {};
  const isLite = String(env.APP_EDITION || '').trim().toLowerCase() === 'whatsapp_lite';

  const explicitEnvId = String(env.STORE_ID || '').trim();
  const explicitCfgId = String(profile.storeId || '').trim();
  const branchHints = [
    env.STORE_CODE,
    env.STORE_NAME,
    env.STORE_LOCATION,
    profile.branch,
    profile.city,
    profile.storeName,
    profile.code,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  let storeId = explicitEnvId || explicitCfgId;
  if (!storeId) {
    if (isLite) {
      storeId = 'STORE_001';
    } else {
      storeId = branchHints.includes('nigdhu') ? NIGDHU_STORE_ID : PUNDRI_STORE_ID;
    }
  }

  const isNigdhu = !isLite && (storeId === NIGDHU_STORE_ID || branchHints.includes('nigdhu'));

  const storeName =
    String(env.STORE_NAME || '').trim() ||
    String(profile.storeName || '').trim() ||
    (isLite ? 'Partner Store' : isNigdhu ? 'Cobb Nigdhu' : 'Goyal - House Of Fashion (Pundri Flagship)');

  const storeLocation =
    String(env.STORE_LOCATION || '').trim() ||
    String(profile.location || profile.address || '').trim() ||
    (isLite ? '' : isNigdhu ? 'Opp Gurudwara, Nigdhu' : 'Opp DAV School, Habri Rd, Pundri');

  const storeCode =
    String(env.STORE_CODE || '').trim() ||
    String(profile.code || '').trim() ||
    (isLite ? 'STORE01' : isNigdhu ? 'NIGDHU' : 'GHOF01');

  const firmBrand =
    String(env.FIRM_BRAND || '').trim() ||
    String(profile.firmBrand || config?.firmBrand || '').trim() ||
    (isLite ? storeName : isNigdhu ? 'Cobb' : 'Goyal - House Of Fashion');

  const phoneLinkUrl = String(
    env.PHONE_LINK_URL || (isLite ? '' : storeId === NIGDHU_STORE_ID ? NIGDHU_PHONE_LINK : PUNDRI_PHONE_LINK)
  )
    .trim()
    .replace(/\/+$/, '');

  const managerName =
    String(env.MANAGER_NAME || '').trim() ||
    String(profile.managerName || '').trim() ||
    (isLite ? `${storeName} Team` : storeId === PUNDRI_STORE_ID ? 'Parbhat Goyal' : 'Cobb Nigdhu Management');

  const storeHelpline =
    String(env.STORE_HELPLINE || '').trim() ||
    String(profile.helpline || profile.phone || '').trim() ||
    (isLite ? '' : '+91 91381 22820');

  const showroomHeader =
    String(env.SHOWROOM_HEADER || '').trim() ||
    String(profile.showroomHeader || '').trim() ||
    (isLite ? storeName.toUpperCase() : isNigdhu ? 'COBB APPARELS — NIGDHU SHOWROOM' : 'COBB PUNDRI');

  const googleReviewLink =
    String(env.GOOGLE_REVIEW_LINK || '').trim() ||
    (!isLite && storeId === PUNDRI_STORE_ID ? PUNDRI_GOOGLE_REVIEW_LINK : '');

  return {
    storeId,
    storeName,
    storeLocation,
    storeCode,
    firmBrand,
    phoneLinkUrl,
    managerName,
    storeHelpline,
    showroomHeader,
    googleReviewLink,
    isNigdhu,
    isLite,
  };
}

module.exports = {
  PUNDRI_STORE_ID,
  NIGDHU_STORE_ID,
  PUNDRI_PHONE_LINK,
  NIGDHU_PHONE_LINK,
  PUNDRI_GOOGLE_REVIEW_LINK,
  readLocalStoreConfig,
  resolveStoreIdentity,
};
