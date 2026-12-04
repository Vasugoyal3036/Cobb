const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveStoreIdentity, PUNDRI_STORE_ID, NIGDHU_STORE_ID } = require('./store_identity');

test('defaults cleanly to Pundri DEMO_STORE_001 when env and storeId are unset without Nigdhu markers', () => {
  const id = resolveStoreIdentity({
    env: {},
    config: { storeProfile: { storeName: 'Urban Threads', branch: 'Pundri' } },
  });
  assert.equal(id.storeId, PUNDRI_STORE_ID);
  assert.equal(id.phoneLinkUrl, 'https://cobb-store.web.app');
  assert.equal(id.isNigdhu, false);
});

test('uses explicit env STORE_ID and PHONE_LINK_URL overrides', () => {
  const id = resolveStoreIdentity({
    env: {
      STORE_ID: NIGDHU_STORE_ID,
      STORE_NAME: 'Cobb Nigdhu',
      STORE_LOCATION: 'Opp Gurudwara, Nigdhu',
    },
    config: { storeProfile: { storeName: 'Urban Threads', branch: 'Pundri' } },
  });
  assert.equal(id.storeId, NIGDHU_STORE_ID);
  assert.equal(id.storeName, 'Cobb Nigdhu');
  assert.equal(id.phoneLinkUrl, 'https://cobb-nigdhu.web.app');
  assert.equal(id.isNigdhu, true);
});

test('infers STORE_NIGDHU_002 from store_config branch/city when env STORE_ID is omitted', () => {
  const id = resolveStoreIdentity({
    env: {},
    config: { storeProfile: { storeName: 'Cobb Nigdhu', city: 'Nigdhu' } },
  });
  assert.equal(id.storeId, NIGDHU_STORE_ID);
  assert.equal(id.phoneLinkUrl, 'https://cobb-nigdhu.web.app');
  assert.equal(id.isNigdhu, true);
});
