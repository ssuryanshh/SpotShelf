import { getSql, isAuthorized, jsonResponse, rowToPlace, type PlaceRow } from './_db.js';

export async function OPTIONS() {
  return jsonResponse({ ok: true });
}

/**
 * Bulk upsert local places into NeonDB and return the merged cloud state.
 * Latest `updatedAt` wins per place ID.
 */
export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return jsonResponse({ error: 'DATABASE_URL not configured' }, 503);
  if (!isAuthorized(req)) return jsonResponse({ error: 'Unauthorized' }, 401);

  const body = (await req.json()) as { places?: Record<string, unknown>[] };
  const incoming = Array.isArray(body.places) ? body.places : [];
  let upserted = 0;

  for (const p of incoming) {
    if (!p?.id) continue;
    await sql`
      INSERT INTO places (
        id, file_hash, original_filename, created_at, updated_at,
        place_name, category, distance_bucket, area, city,
        estimated_distance_km, lat, lng, instagram_handle, must_try,
        notes, price_tier, best_time, tags,
        closed_days, open_window, verdict,
        status, favorite, rating, needs_review, is_not_a_place,
        confidence, review_reason, has_image, image_url,
        source_type, merged_count, source_filenames,
        scan_status, scan_error, scanned_at, is_demo
      ) VALUES (
        ${String(p.id)},
        ${String(p.fileHash ?? p.id)},
        ${String(p.originalFilename ?? '')},
        ${Number(p.createdAt ?? Date.now())},
        ${Number(p.updatedAt ?? Date.now())},
        ${String(p.placeName ?? '')},
        ${String(p.category ?? 'other')},
        ${String(p.distanceBucket ?? 'unknown')},
        ${String(p.area ?? '')},
        ${String(p.city ?? '')},
        ${p.estimatedDistanceKm === null || p.estimatedDistanceKm === undefined ? null : Number(p.estimatedDistanceKm)},
        ${p.lat === null || p.lat === undefined ? null : Number(p.lat)},
        ${p.lng === null || p.lng === undefined ? null : Number(p.lng)},
        ${String(p.instagramHandle ?? '')},
        ${String(p.mustTry ?? '')},
        ${String(p.notes ?? '')},
        ${String(p.priceTier ?? '')},
        ${String(p.bestTime ?? '')},
        ${Array.isArray(p.tags) ? p.tags : []},
        ${Array.isArray(p.closedDays) ? p.closedDays : []},
        ${String(p.openWindow ?? '')},
        ${String(p.verdict ?? '')},
        ${String(p.status ?? 'want')},
        ${Boolean(p.favorite)},
        ${Number(p.rating ?? 0)},
        ${Boolean(p.needsReview)},
        ${Boolean(p.isNotAPlace)},
        ${String(p.confidence ?? 'high')},
        ${String(p.reviewReason ?? '')},
        ${Boolean(p.hasImage)},
        ${p.imageUrl ? String(p.imageUrl) : null},
        ${String(p.sourceType ?? 'screenshot')},
        ${Number(p.mergedCount ?? 1)},
        ${Array.isArray(p.sourceFilenames) ? p.sourceFilenames : []},
        ${String(p.scanStatus ?? 'done')},
        ${String(p.scanError ?? '')},
        ${p.scannedAt ? Number(p.scannedAt) : null},
        ${Boolean(p.isDemo)}
      )
      ON CONFLICT (id) DO UPDATE SET
        updated_at = GREATEST(places.updated_at, EXCLUDED.updated_at),
        place_name = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.place_name ELSE places.place_name END,
        category = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.category ELSE places.category END,
        distance_bucket = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.distance_bucket ELSE places.distance_bucket END,
        area = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.area ELSE places.area END,
        city = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.city ELSE places.city END,
        estimated_distance_km = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.estimated_distance_km ELSE places.estimated_distance_km END,
        lat = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.lat ELSE places.lat END,
        lng = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.lng ELSE places.lng END,
        instagram_handle = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.instagram_handle ELSE places.instagram_handle END,
        must_try = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.must_try ELSE places.must_try END,
        notes = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.notes ELSE places.notes END,
        price_tier = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.price_tier ELSE places.price_tier END,
        best_time = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.best_time ELSE places.best_time END,
        tags = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.tags ELSE places.tags END,
        closed_days = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.closed_days ELSE places.closed_days END,
        open_window = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.open_window ELSE places.open_window END,
        verdict = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.verdict ELSE places.verdict END,
        status = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.status ELSE places.status END,
        favorite = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.favorite ELSE places.favorite END,
        rating = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.rating ELSE places.rating END,
        needs_review = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.needs_review ELSE places.needs_review END,
        merged_count = GREATEST(places.merged_count, EXCLUDED.merged_count),
        image_url = COALESCE(EXCLUDED.image_url, places.image_url)
    `;
    upserted++;
  }

  const rows = (await sql`SELECT * FROM places ORDER BY created_at DESC`) as PlaceRow[];
  return jsonResponse({
    ok: true,
    upserted,
    places: rows.map(rowToPlace),
  });
}
