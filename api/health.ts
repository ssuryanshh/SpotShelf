import { getSql, isAuthorized, jsonResponse } from './_db.js';

export async function OPTIONS() {
  return jsonResponse({ ok: true });
}

export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) {
    return jsonResponse({
      connected: false,
      reason: 'DATABASE_URL environment variable is not set.',
    });
  }
  if (!isAuthorized(req)) {
    return jsonResponse({ connected: false, reason: 'Invalid sync token.' }, 401);
  }
  try {
    const countRows = await sql`SELECT COUNT(*)::int AS count FROM places`;
    const listRows = await sql`SELECT COUNT(*)::int AS count FROM trip_lists`;
    return jsonResponse({
      connected: true,
      placeCount: countRows[0]?.count ?? 0,
      listCount: listRows[0]?.count ?? 0,
      authRequired: Boolean(process.env.SPOTSHELF_SYNC_TOKEN?.trim()),
    });
  } catch (err) {
    return jsonResponse(
      {
        connected: false,
        reason: err instanceof Error ? err.message : 'Database connection failed.',
      },
      500
    );
  }
}
