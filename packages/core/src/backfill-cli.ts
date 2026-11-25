// `pnpm es:backfill [--recreate]`: rebuilds the Elasticsearch index from Postgres. Safe to run while the system is live.
import { loadConfigOrExit } from './config.js';
import { createDb } from './db.js';
import { createEs } from './es.js';
import { createLogger } from './logger.js';
import { backfill } from './search.js';

const recreate = process.argv.includes('--recreate');
const config = loadConfigOrExit();
const logger = createLogger(config, 'backfill');
const { pool, db } = createDb(config, logger, 2);
const es = createEs({ ...config, ES_REQUEST_TIMEOUT_MS: 60_000 }); // bulk pages take longer than a live call

let failed: boolean;
try {
  console.log(`backfilling index "${config.ES_INDEX}"${recreate ? ' (recreating it first)' : ''}`);
  const { indexed, errors } = await backfill({ db, es, index: config.ES_INDEX, logger }, { recreate, force: true });
  console.log(`indexed ${indexed} document(s), ${errors} error(s)`);
  failed = errors > 0;
} catch (err) {
  console.error(`backfill failed: ${(err as Error).message}`);
  failed = true;
} finally {
  await pool.end();
  await es.close();
}
process.exit(failed ? 1 : 0);
