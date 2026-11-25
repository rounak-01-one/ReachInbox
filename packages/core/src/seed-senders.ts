// `pnpm seed:senders [count=3]`: creates Ethereal accounts (needs internet) and stores them encrypted.
// Re-running tops up to `count`. The web-login credentials are printed once, here, and never stored in clear.
import { count as countRows } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import { loadConfigOrExit } from './config.js';
import { encrypt } from './crypto.js';
import { createDb } from './db.js';
import { createLogger } from './logger.js';
import { senders } from './schema.js';

process.env.ETHEREAL_CACHE = 'no'; // nodemailer otherwise returns the same account for every call in this process
const target = Number(process.argv[2] ?? 3);
if (!Number.isInteger(target) || target < 1 || target > 20) {
  console.error('usage: pnpm seed:senders [count 1..20]');
  process.exit(1);
}

const config = loadConfigOrExit();
const { pool, db } = createDb(config, createLogger(config, 'seed'), 2);
try {
  const existing = (await db.select({ n: countRows() }).from(senders))[0]!.n;
  console.log(`${existing} sender(s) exist, target ${target}`);
  for (let i = existing; i < target; i++) {
    const acct = await nodemailer.createTestAccount();
    await db.insert(senders).values({
      label: `Ethereal ${i + 1}`,
      email: acct.user,
      smtpHost: acct.smtp.host,
      smtpPort: acct.smtp.port,
      smtpUser: acct.user,
      smtpPassEnc: encrypt(acct.pass, config.ENCRYPTION_KEY),
    });
    console.log(`created ${acct.user}  (view mail at ${acct.web}/login, password: ${acct.pass})`);
  }
} finally {
  await pool.end();
}
