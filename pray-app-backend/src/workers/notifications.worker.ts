import { pool } from '../lib/db.js';
import { processNotificationsBatch } from './notifications.processor.js';

async function main() {
  const result = await processNotificationsBatch();
  // eslint-disable-next-line no-console
  console.log(`[notifications.worker] ${JSON.stringify(result)}`);
  await pool.end();
}

main().catch(async (error) => {
  // eslint-disable-next-line no-console
  console.error('[notifications.worker] fatal error', error);
  await pool.end();
  process.exit(1);
});
