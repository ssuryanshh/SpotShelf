import fs from 'node:fs';
import { Pool } from 'pg';

for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const eq = t.indexOf('=');
  if (eq === -1) continue;
  const k = t.slice(0, eq).trim();
  let v = t.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (!process.env[k]) process.env[k] = v;
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const del = await pool.query(`DELETE FROM places WHERE is_demo = true RETURNING id`);
  const counts = await pool.query(`SELECT COUNT(*)::int AS total FROM places`);
  console.log(`Deleted ${del.rowCount ?? 0} demo row(s) from Neon Postgres. Remaining real rows: ${counts.rows[0]?.total ?? 0}`);
} finally {
  await pool.end();
}
