import type { Logger } from 'pino';

const FORCE_EXIT_MS = 10_000;

/** On SIGINT/SIGTERM run the closers in order, then exit 0. Hard-exits 1 if cleanup exceeds 10s. */
export function registerShutdown(logger: Logger, closers: Array<() => Promise<unknown>>): void {
  let shuttingDown = false;
  const run = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    setTimeout(() => {
      logger.error('shutdown timed out, forcing exit');
      process.exit(1);
    }, FORCE_EXIT_MS).unref();
    let code = 0;
    for (const close of closers) {
      try {
        await close();
      } catch (err) {
        code = 1;
        logger.error({ err }, 'error during shutdown');
      }
    }
    process.exit(code);
  };
  process.on('SIGINT', () => void run('SIGINT'));
  process.on('SIGTERM', () => void run('SIGTERM'));
}
