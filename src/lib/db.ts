import { Pool, QueryResult, QueryResultRow } from 'pg';
import { migrationPendingLabel } from './data-state';

const globalForPg = globalThis as unknown as {
  __lottobetPgPool?: Pool;
};

export function hasDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

export function getDbPool(): Pool {
  if (!hasDatabaseConfigured()) {
    throw new Error('DATABASE_URL is not configured');
  }
  if (!globalForPg.__lottobetPgPool) {
    globalForPg.__lottobetPgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 8_000,
    });
  }
  return globalForPg.__lottobetPgPool;
}

export async function queryDb<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const pool = getDbPool();
  return pool.query<T>(sql, params);
}

export function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: string }).code;
  const msg = String((err as { message?: string }).message || '');
  return (
    code === '42P01' || // undefined_table
    code === '42703' || // undefined_column
    /relation .* does not exist/i.test(msg) ||
    /column .* does not exist/i.test(msg)
  );
}

export function formatDbError(err: unknown, defaultMigrationFile?: string): string {
  if (!hasDatabaseConfigured()) {
    return 'Database not configured';
  }
  if (defaultMigrationFile && isMissingRelationError(err)) {
    return migrationPendingLabel(defaultMigrationFile);
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

export function isAuthorizedAdminOrCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET || process.env.ADMIN_SECRET || '';
  if (!secret) return false;
  const auth = req.headers.get('authorization') || '';
  if (auth === `Bearer ${secret}`) return true;
  const xCron = req.headers.get('x-cron-secret') || '';
  if (xCron === secret) return true;
  try {
    const url = new URL(req.url);
    if (url.searchParams.get('secret') === secret) return true;
  } catch {
    // ignore URL parse error
  }
  return false;
}
