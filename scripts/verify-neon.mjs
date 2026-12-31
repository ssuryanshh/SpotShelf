import fs from 'node:fs';
import { Pool } from 'pg';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { createRealtime, rawSql } from '@neon/realtime/server';

const envPath = '.env.local';
for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const eq = t.indexOf('=');
  if (eq === -1) continue;
  const k = t.slice(0, eq).trim();
  let v = t.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (!process.env[k]) process.env[k] = v;
}

// 1. Postgres round-trip test (insert -> select -> delete)
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const testId = `e2e-test-${Date.now()}`;
try {
  await pool.query(
    `INSERT INTO places (id, user_id, file_hash, created_at, updated_at, place_name, category, distance_bucket)
     VALUES ($1, 'e2e-user', $1, $2, $2, 'E2E Smoke Test Spot', 'cafe', 'local')`,
    [testId, Date.now()]
  );
  const read = await pool.query(`SELECT place_name, category FROM places WHERE id = $1`, [testId]);
  await pool.query(`DELETE FROM places WHERE id = $1`, [testId]);
  console.log('1. Postgres E2E:', read.rows[0]?.place_name === 'E2E Smoke Test Spot' ? 'PASS (insert/read/delete)' : 'FAIL');
} finally {
  await pool.end();
}

// 2. Object Storage S3 test (put -> get -> delete in private `uploads` bucket)
const s3 = new S3Client({
  forcePathStyle: true,
  region: process.env.AWS_REGION || 'us-east-1',
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});
const objKey = `e2e/smoke-${Date.now()}.txt`;
await s3.send(new PutObjectCommand({ Bucket: 'uploads', Key: objKey, Body: 'spotshelf-ok', ContentType: 'text/plain' }));
const got = await s3.send(new GetObjectCommand({ Bucket: 'uploads', Key: objKey }));
const gotText = await got.Body.transformToString();
await s3.send(new DeleteObjectCommand({ Bucket: 'uploads', Key: objKey }));
console.log('2. Object Storage E2E:', gotText === 'spotshelf-ok' ? 'PASS (put/get/delete private bucket `uploads`)' : 'FAIL');

// 3. Realtime query sealing test
const dbName = new URL(process.env.DATABASE_URL).pathname.replace(/^\//, '') || 'neondb';
const rt = createRealtime({ secret: process.env.NEON_REALTIME_SECRET, db: dbName });
const sealed = await rt.seal({
  query: rawSql(`SELECT id, place_name FROM places WHERE user_id = $1 ORDER BY created_at DESC`, ['e2e-user']),
});
console.log('3. Realtime E2E:', sealed && typeof sealed === 'object' ? 'PASS (sealed live query generated)' : 'FAIL');

// 4. Neon Auth JWKS endpoint test
const jwksRes = await fetch(process.env.NEON_AUTH_JWKS_URL);
const jwks = await jwksRes.json();
console.log('4. Neon Auth E2E:', jwksRes.ok && Array.isArray(jwks.keys) ? `PASS (JWKS reachable, ${jwks.keys.length} key(s))` : `FAIL (HTTP ${jwksRes.status})`);

// 5. Deployed Neon Functions test (`hello` + `api/health` + auth guard)
const helloRes = await fetch('https://br-summer-bar-blj1f8ag-hello.compute.c-17.us-east-1.aws.neon.tech/');
const healthRes = await fetch('https://br-summer-bar-blj1f8ag-api.compute.c-17.us-east-1.aws.neon.tech/health');
const unauthRes = await fetch('https://br-summer-bar-blj1f8ag-api.compute.c-17.us-east-1.aws.neon.tech/places');
const healthJson = await healthRes.json();
console.log(
  '5. Neon Functions E2E:',
  helloRes.ok && healthRes.ok && healthJson.connected && unauthRes.status === 401
    ? `PASS (hello=200, api/health=200, api/places unauth=401)`
    : `FAIL (hello=${helloRes.status}, health=${healthRes.status}, unauth=${unauthRes.status})`
);
