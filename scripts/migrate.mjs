import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

function loadEnvFile(filename) {
  const full = path.resolve(process.cwd(), filename);
  if (!fs.existsSync(full)) return;
  const content = fs.readFileSync(full, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile('.env.local');
loadEnvFile('.env');

// Always use direct/unpooled connection for schema migrations per Neon best practices
const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Missing DATABASE_URL_UNPOOLED / DATABASE_URL in .env.local');
  process.exit(1);
}

const schemaSql = fs.readFileSync(path.resolve(process.cwd(), 'db/schema.sql'), 'utf8');
const pool = new Pool({ connectionString });

try {
  await pool.query(schemaSql);
  const res = await pool.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('places', 'trip_lists', 'media_items', 'deleted_ids')
    ORDER BY table_name
  `);
  console.log('Migration applied cleanly! Tables:', res.rows.map((r) => r.table_name).join(', '));
} finally {
  await pool.end();
}
