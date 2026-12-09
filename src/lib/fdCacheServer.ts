import { migrationPendingLabel } from './data-state';
import { hasDatabaseConfigured, isMissingRelationError, queryDb } from './db';
import { createMemoryFdCache, FdCacheAdapter } from './poissonModel';

const FALLBACK_CACHE = createMemoryFdCache();

export function createPostgresFdCache(): FdCacheAdapter {
  return {
    label: 'postgres',
    async get(key: string) {
      if (!hasDatabaseConfigured()) return FALLBACK_CACHE.get(key);
      try {
        const res = await queryDb<{ payload: unknown; expires_at: string }>(
          'SELECT payload, expires_at FROM fd_cache WHERE cache_key = $1 LIMIT 1',
          [key]
        );
        if (res.rows.length === 0) return null;
        const row = res.rows[0];
        return {
          payload: row.payload,
          expired: new Date(row.expires_at).getTime() <= Date.now(),
        };
      } catch (err) {
        if (isMissingRelationError(err)) {
          throw new Error(migrationPendingLabel('010_fd_cache.sql'));
        }
        throw err;
      }
    },
    async set(key: string, payload: unknown, ttlSeconds: number) {
      if (!hasDatabaseConfigured()) {
        return FALLBACK_CACHE.set(key, payload, ttlSeconds);
      }
      try {
        await queryDb(
          `INSERT INTO fd_cache (cache_key, payload, fetched_at, expires_at)
           VALUES ($1, $2::jsonb, NOW(), NOW() + ($3 || ' seconds')::interval)
           ON CONFLICT (cache_key)
           DO UPDATE SET payload = EXCLUDED.payload, fetched_at = NOW(), expires_at = EXCLUDED.expires_at`,
          [key, JSON.stringify(payload), String(Math.max(60, Math.round(ttlSeconds)))]
        );
      } catch (err) {
        if (isMissingRelationError(err)) {
          throw new Error(migrationPendingLabel('010_fd_cache.sql'));
        }
        throw err;
      }
    },
  };
}

export function getServerFdCache(): FdCacheAdapter {
  return hasDatabaseConfigured() ? createPostgresFdCache() : FALLBACK_CACHE;
}
