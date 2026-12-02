if (!globalThis.localStorage || typeof globalThis.localStorage.clear !== 'function') {
  let store = {};
  globalThis.localStorage = {
    getItem: (key) => (store[key] !== undefined ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; },
    key: (i) => Object.keys(store)[i] || null,
    get length() { return Object.keys(store).length; }
  };
}
if (typeof window !== 'undefined' && (!window.localStorage || typeof window.localStorage.clear !== 'function')) {
  window.localStorage = globalThis.localStorage;
}
