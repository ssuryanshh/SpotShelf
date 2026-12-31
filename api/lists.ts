import { getSql, isAuthorized, jsonResponse } from './_db.js';

export async function OPTIONS() {
  return jsonResponse({ ok: true });
}

export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return jsonResponse({ error: 'DATABASE_URL not configured' }, 503);
  if (!isAuthorized(req)) return jsonResponse({ error: 'Unauthorized' }, 401);

  const rows = await sql`SELECT * FROM trip_lists ORDER BY updated_at DESC`;
  return jsonResponse({
    lists: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      description: r.description,
      emoji: r.emoji,
      placeIds: r.place_ids ?? [],
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    })),
  });
}

export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return jsonResponse({ error: 'DATABASE_URL not configured' }, 503);
  if (!isAuthorized(req)) return jsonResponse({ error: 'Unauthorized' }, 401);

  const body = (await req.json()) as Record<string, unknown>;
  const id = String(body.id ?? crypto.randomUUID());
  const slug = String(body.slug ?? id.slice(0, 8));
  const title = String(body.title ?? 'My Trip List');
  const description = String(body.description ?? '');
  const emoji = String(body.emoji ?? '🗺️');
  const placeIds = Array.isArray(body.placeIds) ? body.placeIds : [];
  const snapshotJson = body.snapshot ?? null;
  const now = Date.now();

  await sql`
    INSERT INTO trip_lists (id, slug, title, description, emoji, place_ids, snapshot_json, created_at, updated_at)
    VALUES (${id}, ${slug}, ${title}, ${description}, ${emoji}, ${placeIds}, ${JSON.stringify(snapshotJson)}::jsonb, ${Number(body.createdAt ?? now)}, ${now})
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      emoji = EXCLUDED.emoji,
      place_ids = EXCLUDED.place_ids,
      snapshot_json = EXCLUDED.snapshot_json,
      updated_at = EXCLUDED.updated_at
  `;

  return jsonResponse({ ok: true, id, slug });
}
