import pino, { type Logger } from 'pino';
import type { Config } from './config.js';

export type { Logger };

export function createLogger(
  config: Pick<Config, 'NODE_ENV' | 'LOG_LEVEL'>,
  name: string,
): Logger {
  const { NODE_ENV, LOG_LEVEL } = config;
  return pino({
    name,
    level: LOG_LEVEL ?? (NODE_ENV === 'test' ? 'silent' : 'info'),
    // Never let credentials reach the logs, even by accident.
    redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    ...(NODE_ENV === 'development' && { transport: { target: 'pino-pretty' } }),
  });
}
