import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { Logger } from 'pino';
import type { Config } from './config.js';

export function createDb(config: Pick<Config, 'DATABASE_URL'>, logger: Logger, max = 10) {
  const pool = new pg.Pool({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 5000, max });
  // An error on an idle client would otherwise crash the process.
  pool.on('error', (err) => logger.warn({ err: err.message }, 'pg pool error'));
  return { pool, db: drizzle(pool) };
}

export type Db = ReturnType<typeof createDb>['db'];
