import { lazy } from 'react';

const RELOAD_GUARD_KEY = 'cobb_chunk_reload_ts';

export function isChunkLoadError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror')
  );
}

/**
 * Wraps React.lazy with an automatic retry and safe one-time reload on stale chunk hashes.
 */
export function lazyWithRetry(importer) {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstErr) {
      // Retry once after a short backoff in case of transient network blip
      await new Promise((resolve) => setTimeout(resolve, 400));
      try {
        return await importer();
      } catch (secondErr) {
        if (typeof window !== 'undefined' && isChunkLoadError(secondErr)) {
          const lastReload = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0);
          if (Date.now() - lastReload > 15000) {
            sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
            window.location.reload();
            return new Promise(() => {});
          }
        }
        throw secondErr;
      }
    }
  });
}
