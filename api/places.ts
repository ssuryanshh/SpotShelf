import { getSql, isAuthorized, jsonResponse, rowToPlace, type PlaceRow } from './_db.js';

export async function OPTIONS() {
  return jsonResponse({ ok: true });
}

export async function GET(req: Request) {
  const sql = getSql();
  if (!sql) return jsonResponse({ error: 'DATABASE_URL not configured' }, 503);
  if (!isAuthorized(req)) return jsonResponse({ error: 'Unauthorized' }, 401);

  const rows = (await sql`SELECT * FROM places ORDER BY created_at DESC`) as PlaceRow[];
  return jsonResponse({ places: rows.map(rowToPlace) });
}

export async function POST(req: Request) {
  const sql = getSql();
  if (!sql) return jsonResponse({ error: 'DATABASE_URL not configured' }, 503);
  if (!isAuthorized(req)) return jsonResponse({ error: 'Unauthorized' }, 401);

  const p = (await req.json()) as Record<string, unknown>;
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
      updated_at = EXCLUDED.updated_at,
      place_name = EXCLUDED.place_name,
      category = EXCLUDED.category,
      distance_bucket = EXCLUDED.distance_bucket,
      area = EXCLUDED.area,
      city = EXCLUDED.city,
      estimated_distance_km = EXCLUDED.estimated_distance_km,
      lat = EXCLUDED.lat,
      lng = EXCLUDED.lng,
      instagram_handle = EXCLUDED.instagram_handle,
      must_try = EXCLUDED.must_try,
      notes = EXCLUDED.notes,
      price_tier = EXCLUDED.price_tier,
      best_time = EXCLUDED.best_time,
      tags = EXCLUDED.tags,
      closed_days = EXCLUDED.closed_days,
      open_window = EXCLUDED.open_window,
      verdict = EXCLUDED.verdict,
      status = EXCLUDED.status,
      favorite = EXCLUDED.favorite,
      rating = EXCLUDED.rating,
      needs_review = EXCLUDED.needs_review,
      is_not_a_place = EXCLUDED.is_not_a_place,
      confidence = EXCLUDED.confidence,
      review_reason = EXCLUDED.review_reason,
      has_image = EXCLUDED.has_image,
      image_url = COALESCE(EXCLUDED.image_url, places.image_url),
      source_type = EXCLUDED.source_type,
      merged_count = EXCLUDED.merged_count,
      source_filenames = EXCLUDED.source_filenames,
      scan_status = EXCLUDED.scan_status,
      scan_error = EXCLUDED.scan_error,
      scanned_at = EXCLUDED.scanned_at,
      is_demo = EXCLUDED.is_demo
  `;

  return jsonResponse({ ok: true, id: p.id });
}
