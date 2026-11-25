import { Client } from '@elastic/elasticsearch';
import type { Config } from './config.js';

/** Every call gets a hard timeout and no hidden retries: search answers 503 fast, the index queue does the retrying. */
export function createEs(config: Pick<Config, 'ELASTICSEARCH_URL' | 'ES_REQUEST_TIMEOUT_MS'>): Client {
  return new Client({ node: config.ELASTICSEARCH_URL, requestTimeout: config.ES_REQUEST_TIMEOUT_MS, maxRetries: 0 });
}

export type EsClient = ReturnType<typeof createEs>;
