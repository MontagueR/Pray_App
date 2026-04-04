import pg from 'pg';
import fs from 'node:fs';
import { env } from '../config/env.js';

const { Pool } = pg;
const databaseUrl = new URL(env.DATABASE_URL);
const sslMode = databaseUrl.searchParams.get('sslmode');
const useSsl = sslMode !== null && sslMode !== 'disable';
const ca =
  env.DATABASE_SSL_CA_FILE
    ? fs.readFileSync(env.DATABASE_SSL_CA_FILE, 'utf8')
    : env.DATABASE_SSL_CA_BASE64
      ? Buffer.from(env.DATABASE_SSL_CA_BASE64, 'base64').toString('utf8')
      : undefined;
if (useSsl) {
  databaseUrl.searchParams.delete('sslmode');
}

export const pool = new Pool({
  connectionString: databaseUrl.toString(),
  ...(useSsl
    ? {
        ssl: {
          rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED,
          ...(ca
            ? {
                ca
              }
            : {})
        }
      }
    : {})
});
