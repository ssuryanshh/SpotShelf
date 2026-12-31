import { getSql, jsonResponse } from '../_db.js';

export async function OPTIONS() {
  return jsonResponse({ ok: true });
}

/**
 * Public read-only endpoint so friends opening a shared trip link
 * can view the curated list even without signing in.
 */
export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return jsonResponse({ error: 'DATABASE_URL not configured' }, 503);

  const url = new URL(req.url);
  const slug = url.pathname.split('/').pop();
  if (!slug) return jsonResponse({ error: 'Missing slug' }, 400);

  const rows = await sql`SELECT * FROM trip_lists WHERE slug = ${slug} LIMIT 1`;
  if (rows.length === 0) return jsonResponse({ error: 'List not found' }, 404);

  const list = rows[0];
  return jsonResponse({
    id: list.id,
    slug: list.slug,
    title: list.title,
    description: list.description,
    emoji: list.emoji,
    placeIds: list.place_ids ?? [],
    snapshot: list.snapshot_json ?? [],
    createdAt: Number(list.created_at),
    updatedAt: Number(list.updated_at),
  });
}
