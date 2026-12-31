import { getSql, isAuthorized, jsonResponse } from '../_db.js';

export async function OPTIONS() {
  return jsonResponse({ ok: true });
}

export async function DELETE(req: Request) {
  const sql = getSql();
  if (!sql) return jsonResponse({ error: 'DATABASE_URL not configured' }, 503);
  if (!isAuthorized(req)) return jsonResponse({ error: 'Unauthorized' }, 401);

  const url = new URL(req.url);
  const id = url.pathname.split('/').pop();
  if (!id) return jsonResponse({ error: 'Missing place ID' }, 400);

  await sql`DELETE FROM places WHERE id = ${id}`;
  return jsonResponse({ ok: true, id });
}
