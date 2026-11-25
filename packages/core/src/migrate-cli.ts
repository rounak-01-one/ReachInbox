import { createDb } from './db.js';
import { loadConfigOrExit } from './config.js';
import { createLogger } from './logger.js';
import { runMigrations } from './migrate.js';

const config = loadConfigOrExit();
const logger = createLogger(config, 'migrate');
const { pool } = createDb(config, logger);
try {
  await runMigrations(pool);
  logger.info('migrations applied');
} catch (err) {
  logger.fatal({ err: (err as Error).message }, 'migration failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
