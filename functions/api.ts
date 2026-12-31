import { Pool } from 'pg';
import { attachDatabasePool } from '@neon/functions';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createRealtime, rawSql } from '@neon/realtime/server';

// Reuse a single small pg pool across requests on this isolate (Neon Functions best practice)
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
});
attachDatabasePool(pool);

const BUCKET = 'uploads';

const s3 = new S3Client({
  forcePathStyle: true, // Required for Neon Object Storage
  region: process.env.AWS_REGION || 'us-east-1',
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  credentials:
    process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
      ? {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        }
      : undefined,
});

function getDatabaseName(): string {
  try {
    const raw = process.env.DATABASE_URL;
    if (!raw) return 'neondb';
    const u = new URL(raw);
    return u.pathname.replace(/^\//, '') || 'neondb';
  } catch {
    return 'neondb';
  }
}

const realtime = process.env.NEON_REALTIME_SECRET
  ? createRealtime({
      secret: process.env.NEON_REALTIME_SECRET,
      db: getDatabaseName(),
    })
  : null;

const authJwks = process.env.NEON_AUTH_JWKS_URL
  ? createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL))
  : null;

const authOrigin = (() => {
  try {
    return process.env.NEON_AUTH_BASE_URL
      ? new URL(process.env.NEON_AUTH_BASE_URL).origin
      : undefined;
  } catch {
    return undefined;
  }
})();

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(req: Request, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(req),
    },
  });
}

async function requireUser(req: Request): Promise<{ id: string; email?: string } | null> {
  const header = req.headers.get('authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token || !authJwks || !authOrigin) return null;
  try {
    const { payload } = await jwtVerify(token, authJwks, {
      issuer: authOrigin,
      audience: authOrigin,
    });
    if (!payload.sub) return null;
    return {
      id: String(payload.sub),
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
  } catch {
    return null;
  }
}

export interface PlaceDbRow {
  id: string;
  user_id: string;
  file_hash: string;
  original_filename: string;
  created_at: string | number;
  updated_at: string | number;
  place_name: string;
  category: string;
  distance_bucket: string;
  area: string;
  city: string;
  estimated_distance_km: number | null;
  lat: number | null;
  lng: number | null;
  instagram_handle: string;
  must_try: string;
  notes: string;
  price_tier: string;
  best_time: string;
  tags: string[];
  closed_days: string[];
  open_window: string;
  verdict: string;
  is_free: boolean;
  budget_note: string;
  travel_time: string;
  contact_phone: string;
  screenshot_kind: string;
  status: string;
  favorite: boolean;
  rating: number;
  needs_review: boolean;
  is_not_a_place: boolean;
  confidence: string;
  review_reason: string;
  has_image: boolean;
  image_key: string | null;
  image_url: string | null;
  source_type: string;
  merged_count: number;
  source_filenames: string[];
  scan_status: string;
  scan_error: string;
  scanned_at: string | number | null;
  is_demo: boolean;
}

function rowToPlace(r: PlaceDbRow) {
  return {
    id: r.id,
    fileHash: r.file_hash,
    originalFilename: r.original_filename,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    placeName: r.place_name,
    category: r.category,
    distanceBucket: r.distance_bucket,
    area: r.area,
    city: r.city,
    estimatedDistanceKm: r.estimated_distance_km,
    lat: r.lat,
    lng: r.lng,
    instagramHandle: r.instagram_handle,
    mustTry: r.must_try,
    notes: r.notes,
    priceTier: r.price_tier,
    bestTime: r.best_time,
    tags: r.tags ?? [],
    closedDays: r.closed_days ?? [],
    openWindow: r.open_window ?? '',
    verdict: r.verdict ?? '',
    isFree: Boolean(r.is_free),
    budgetNote: r.budget_note ?? '',
    travelTime: r.travel_time ?? '',
    contactPhone: r.contact_phone ?? '',
    screenshotKind: r.screenshot_kind ?? 'single_place',
    status: r.status,
    favorite: Boolean(r.favorite),
    rating: Number(r.rating ?? 0),
    needsReview: Boolean(r.needs_review),
    isNotAPlace: Boolean(r.is_not_a_place),
    confidence: r.confidence,
    reviewReason: r.review_reason,
    hasImage: Boolean(r.has_image),
    imageKey: r.image_key ?? undefined,
    imageUrl: r.image_url ?? undefined,
    sourceType: r.source_type,
    mergedCount: Number(r.merged_count ?? 1),
    sourceFilenames: r.source_filenames ?? [],
    scanStatus: r.scan_status,
    scanError: r.scan_error,
    scannedAt: r.scanned_at ? Number(r.scanned_at) : null,
    isDemo: Boolean(r.is_demo),
  };
}

async function upsertPlaceRow(userId: string, p: Record<string, unknown>) {
  const res = await pool.query(
    `
    INSERT INTO places (
      id, user_id, file_hash, original_filename, created_at, updated_at,
      place_name, category, distance_bucket, area, city,
      estimated_distance_km, lat, lng, instagram_handle, must_try,
      notes, price_tier, best_time, tags,
      closed_days, open_window, verdict,
      is_free, budget_note, travel_time, contact_phone, screenshot_kind,
      status, favorite, rating, needs_review, is_not_a_place,
      confidence, review_reason, has_image, image_key, image_url,
      source_type, merged_count, source_filenames,
      scan_status, scan_error, scanned_at, is_demo
    ) VALUES (
      $1,$2,$3,$4,$5,$6,
      $7,$8,$9,$10,$11,
      $12,$13,$14,$15,$16,
      $17,$18,$19,$20,
      $21,$22,$23,
      $41,$42,$43,$44,$45,
      $24,$25,$26,$27,$28,
      $29,$30,$31,$32,$33,
      $34,$35,$36,
      $37,$38,$39,$40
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
      is_free = (places.is_free OR EXCLUDED.is_free),
      budget_note = COALESCE(NULLIF(EXCLUDED.budget_note, ''), places.budget_note),
      travel_time = COALESCE(NULLIF(EXCLUDED.travel_time, ''), places.travel_time),
      contact_phone = COALESCE(NULLIF(EXCLUDED.contact_phone, ''), places.contact_phone),
      screenshot_kind = COALESCE(NULLIF(EXCLUDED.screenshot_kind, ''), places.screenshot_kind),
      status = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.status ELSE places.status END,
      favorite = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.favorite ELSE places.favorite END,
      rating = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.rating ELSE places.rating END,
      needs_review = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.needs_review ELSE places.needs_review END,
      is_not_a_place = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.is_not_a_place ELSE places.is_not_a_place END,
      confidence = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.confidence ELSE places.confidence END,
      review_reason = CASE WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.review_reason ELSE places.review_reason END,
      scan_status = CASE
        WHEN EXCLUDED.scan_status = 'done' AND places.scan_status <> 'done' THEN 'done'
        WHEN places.scan_status = 'done' AND EXCLUDED.scan_status IN ('pending', 'scanning') THEN 'done'
        WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.scan_status
        ELSE places.scan_status
      END,
      scan_error = CASE
        WHEN EXCLUDED.scan_status = 'done' THEN ''
        WHEN places.scan_status = 'done' AND EXCLUDED.scan_status IN ('pending', 'scanning') THEN ''
        WHEN EXCLUDED.updated_at >= places.updated_at THEN EXCLUDED.scan_error
        ELSE places.scan_error
      END,
      scanned_at = CASE
        WHEN EXCLUDED.scan_status = 'done' AND EXCLUDED.scanned_at IS NOT NULL THEN EXCLUDED.scanned_at
        ELSE places.scanned_at
      END,
      image_key = COALESCE(EXCLUDED.image_key, places.image_key),
      image_url = COALESCE(EXCLUDED.image_url, places.image_url),
      merged_count = GREATEST(places.merged_count, EXCLUDED.merged_count)
    WHERE places.user_id = $2
    RETURNING pg_current_xact_id()::text AS txid
    `,
    [
      String(p.id),
      userId,
      String(p.fileHash ?? p.id),
      String(p.originalFilename ?? ''),
      Number(p.createdAt ?? Date.now()),
      Number(p.updatedAt ?? Date.now()),
      String(p.placeName ?? ''),
      String(p.category ?? 'other'),
      String(p.distanceBucket ?? 'unknown'),
      String(p.area ?? ''),
      String(p.city ?? ''),
      p.estimatedDistanceKm === null || p.estimatedDistanceKm === undefined ? null : Number(p.estimatedDistanceKm),
      p.lat === null || p.lat === undefined ? null : Number(p.lat),
      p.lng === null || p.lng === undefined ? null : Number(p.lng),
      String(p.instagramHandle ?? ''),
      String(p.mustTry ?? ''),
      String(p.notes ?? ''),
      String(p.priceTier ?? ''),
      String(p.bestTime ?? ''),
      Array.isArray(p.tags) ? p.tags : [],
      Array.isArray(p.closedDays) ? p.closedDays : [],
      String(p.openWindow ?? ''),
      String(p.verdict ?? ''),
      String(p.status ?? 'want'),
      Boolean(p.favorite),
      Number(p.rating ?? 0),
      Boolean(p.needsReview),
      Boolean(p.isNotAPlace),
      String(p.confidence ?? 'high'),
      String(p.reviewReason ?? ''),
      Boolean(p.hasImage),
      p.imageKey ? String(p.imageKey) : null,
      p.imageUrl ? String(p.imageUrl) : null,
      String(p.sourceType ?? 'screenshot'),
      Number(p.mergedCount ?? 1),
      Array.isArray(p.sourceFilenames) ? p.sourceFilenames : [],
      String(p.scanStatus ?? 'done'),
      String(p.scanError ?? ''),
      p.scannedAt ? Number(p.scannedAt) : null,
      Boolean(p.isDemo),
      Boolean(p.isFree),
      String(p.budgetNote ?? ''),
      String(p.travelTime ?? ''),
      String(p.contactPhone ?? ''),
      String(p.screenshotKind ?? 'single_place'),
    ]
  );
  return res.rows[0]?.txid as string | undefined;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }

  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  try {
    // Public health check (reports Postgres + REAL storage bytes vs 1 GB free quota)
    if (path === '/health' && req.method === 'GET') {
      const counts = await pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM places) AS place_count,
          (SELECT COUNT(*)::int FROM trip_lists) AS list_count,
          (pg_total_relation_size('places') + pg_total_relation_size('trip_lists'))::bigint AS db_bytes
      `);
      return json(req, {
        ok: true,
        connected: true,
        services: {
          postgres: true,
          auth: Boolean(authJwks && authOrigin),
          objectStorage: Boolean(process.env.AWS_ENDPOINT_URL_S3),
          realtime: Boolean(realtime),
          geminiProxy: Boolean(process.env.GEMINI_API_KEY),
        },
        placeCount: counts.rows[0]?.place_count ?? 0,
        listCount: counts.rows[0]?.list_count ?? 0,
        dbBytes: Number(counts.rows[0]?.db_bytes ?? 0),
        quotaBytes: 1024 * 1024 * 1024, // 1 GB Neon free tier cap
      });
    }

    // Public read-only shared trip list
    if (path.startsWith('/lists/public/') && req.method === 'GET') {
      const slug = path.slice('/lists/public/'.length);
      if (!slug) return json(req, { error: 'Missing slug' }, 400);
      const res = await pool.query(`SELECT * FROM trip_lists WHERE slug = $1 LIMIT 1`, [slug]);
      if (res.rows.length === 0) return json(req, { error: 'List not found' }, 404);
      const r = res.rows[0];
      return json(req, {
        id: r.id,
        slug: r.slug,
        title: r.title,
        description: r.description,
        emoji: r.emoji,
        snapshot: r.snapshot_json ?? [],
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      });
    }

    // All routes below require a verified Neon Auth JWT
    const user = await requireUser(req);
    if (!user) {
      return json(req, { error: 'Authentication required' }, 401);
    }

    // Server-side Gemini proxy (keeps GEMINI_API_KEY hidden on Neon Functions)
    // Automatically falls back across Flash models during temporary 503/429 spikes!
    if (path === '/ai/generate' && req.method === 'POST') {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return json(req, { error: 'GEMINI_API_KEY not configured on server' }, 503);
      }
      const body = (await req.json()) as {
        model?: string;
        payload?: Record<string, unknown>;
      };
      if (!body?.payload) {
        return json(req, { error: 'Missing Gemini payload' }, 400);
      }

      const preferred = body.model?.trim() || process.env.GEMINI_MODEL || 'gemini-3.8-flash';
      const candidates = Array.from(
        new Set([preferred, 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-flash-lite-latest'])
      );

      let lastStatus = 502;
      let lastError = 'All Gemini models unavailable';

      for (const model of candidates) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(body.payload),
          }
        );
        if (res.ok) {
          const data = await res.json();
          return json(req, { ok: true, model, data });
        }
        lastStatus = res.status;
        lastError = await res.text();
        // Only fall back on transient demand/quota/model-not-found errors
        if (res.status !== 503 && res.status !== 429 && res.status !== 404 && res.status !== 500) {
          break;
        }
      }
      return json(req, { error: lastError.slice(0, 300) }, lastStatus);
    }

    // Neon Realtime: seal a per-user live query over `places`
    if (path === '/realtime/places' && req.method === 'POST') {
      if (!realtime) {
        return json(req, { error: 'Realtime secret not configured on this Function' }, 503);
      }
      const query = rawSql<PlaceDbRow>(
        `SELECT id, user_id, file_hash, original_filename, created_at, updated_at,
                place_name, category, distance_bucket, area, city,
                estimated_distance_km, lat, lng, instagram_handle, must_try,
                notes, price_tier, best_time, tags,
                closed_days, open_window, verdict,
                is_free, budget_note, travel_time, contact_phone, screenshot_kind,
                status, favorite, rating, needs_review, is_not_a_place,
                confidence, review_reason, has_image, image_key, image_url,
                source_type, merged_count, source_filenames,
                scan_status, scan_error, scanned_at, is_demo
         FROM places
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [user.id]
      );
      const sealed = await realtime.seal({ query });
      return json(req, sealed);
    }

    // Places: list
    if (path === '/places' && req.method === 'GET') {
      const res = await pool.query(
        `SELECT * FROM places WHERE user_id = $1 ORDER BY created_at DESC`,
        [user.id]
      );
      return json(req, { places: (res.rows as PlaceDbRow[]).map(rowToPlace) });
    }

    // Places: upsert single
    if (path === '/places' && req.method === 'POST') {
      const body = (await req.json()) as Record<string, unknown>;
      if (!body?.id) return json(req, { error: 'Missing place id' }, 400);
      const txid = await upsertPlaceRow(user.id, body);
      return json(req, { ok: true, id: body.id, txid });
    }

    // Places: delete single (records tiny tombstone so other devices won't resurrect it!)
    if (path.startsWith('/places/') && req.method === 'DELETE') {
      const id = decodeURIComponent(path.slice('/places/'.length));
      await pool.query(
        `INSERT INTO deleted_ids (id, user_id, deleted_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, id) DO UPDATE SET deleted_at = EXCLUDED.deleted_at`,
        [id, user.id, Date.now()]
      );
      const res = await pool.query(
        `DELETE FROM places WHERE id = $1 AND user_id = $2 RETURNING pg_current_xact_id()::text AS txid`,
        [id, user.id]
      );
      return json(req, { ok: true, id, txid: res.rows[0]?.txid });
    }

    // Bulk sync (respects deletion tombstones & never syncs unfinished local queue rows!)
    if (path === '/sync' && req.method === 'POST') {
      const body = (await req.json()) as {
        places?: Record<string, unknown>[];
        deletedIds?: string[];
      };
      const incoming = Array.isArray(body.places) ? body.places : [];
      const incomingDeletes = Array.isArray(body.deletedIds) ? body.deletedIds : [];

      if (incomingDeletes.length > 0) {
        const now = Date.now();
        for (const delId of incomingDeletes) {
          if (!delId) continue;
          const idStr = String(delId);
          await pool.query(
            `INSERT INTO deleted_ids (id, user_id, deleted_at)
             VALUES ($1, $2, $3)
             ON CONFLICT (user_id, id) DO UPDATE SET deleted_at = EXCLUDED.deleted_at`,
            [idStr, user.id, now]
          );
          await pool.query(`DELETE FROM places WHERE id = $1 AND user_id = $2`, [
            idStr,
            user.id,
          ]);
        }
      }

      const tombRes = await pool.query(
        `SELECT id FROM deleted_ids WHERE user_id = $1`,
        [user.id]
      );
      const deletedSet = new Set<string>(
        (tombRes.rows as { id: string }[]).map((r) => r.id)
      );

      let upserted = 0;
      let lastTxid: string | undefined;
      for (const p of incoming) {
        if (!p?.id) continue;
        const idStr = String(p.id);
        // Never resurrect a place deleted on another device!
        if (deletedSet.has(idStr)) continue;
        // Never upload unfinished local screenshot queue rows (other devices lack the image blob!)
        const status = String(p.scanStatus ?? 'done');
        if (status === 'pending' || status === 'scanning') continue;
        lastTxid = await upsertPlaceRow(user.id, p);
        upserted++;
      }
      const res = await pool.query(
        `SELECT * FROM places WHERE user_id = $1 ORDER BY created_at DESC`,
        [user.id]
      );
      return json(req, {
        ok: true,
        upserted,
        txid: lastTxid,
        deletedIds: Array.from(deletedSet),
        places: (res.rows as PlaceDbRow[]).map(rowToPlace),
      });
    }

    // Trip Lists: list & upsert
    if (path === '/lists' && req.method === 'GET') {
      const res = await pool.query(
        `SELECT * FROM trip_lists WHERE user_id = $1 ORDER BY updated_at DESC`,
        [user.id]
      );
      return json(req, {
        lists: res.rows.map((r) => ({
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

    if (path === '/lists' && req.method === 'POST') {
      const b = (await req.json()) as Record<string, unknown>;
      const id = String(b.id ?? crypto.randomUUID());
      const slug = String(b.slug ?? id.slice(0, 8));
      const now = Date.now();
      await pool.query(
        `INSERT INTO trip_lists (id, user_id, slug, title, description, emoji, place_ids, snapshot_json, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           description = EXCLUDED.description,
           emoji = EXCLUDED.emoji,
           place_ids = EXCLUDED.place_ids,
           snapshot_json = EXCLUDED.snapshot_json,
           updated_at = EXCLUDED.updated_at
         WHERE trip_lists.user_id = $2`,
        [
          id,
          user.id,
          slug,
          String(b.title ?? 'Trip List'),
          String(b.description ?? ''),
          String(b.emoji ?? '🗺️'),
          Array.isArray(b.placeIds) ? b.placeIds : [],
          JSON.stringify(b.snapshot ?? []),
          Number(b.createdAt ?? now),
          now,
        ]
      );
      return json(req, { ok: true, id, slug });
    }

    // Neon Object Storage: presigned direct browser upload URL
    // Guardrail for 1 GB free tier: max 150 KB per compressed thumbnail!
    if (path === '/uploads/presign' && req.method === 'POST') {
      const body = (await req.json()) as {
        placeId?: string;
        contentType?: string;
        byteSize?: number;
      };
      const maxBytes = 150 * 1024;
      if (typeof body.byteSize === 'number' && body.byteSize > maxBytes) {
        return json(
          req,
          { error: `Thumbnail exceeds 150 KB free-tier guardrail (${Math.round(body.byteSize / 1024)} KB). Compress before uploading.` },
          413
        );
      }
      const placeId = String(body.placeId || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, '');
      const contentType = String(body.contentType || 'image/jpeg');
      const key = `screenshots/${user.id}/${placeId}.jpg`;
      const uploadUrl = await getSignedUrl(
        s3,
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: key,
          ContentType: contentType,
        }),
        { expiresIn: 900 }
      );
      return json(req, { ok: true, key, uploadUrl, maxBytes });
    }

    // Neon Object Storage: presigned download URL for user's own screenshot
    if (path === '/uploads/url' && req.method === 'GET') {
      const key = url.searchParams.get('key') || '';
      if (!key.startsWith(`screenshots/${user.id}/`)) {
        return json(req, { error: 'Forbidden object key' }, 403);
      }
      const downloadUrl = await getSignedUrl(
        s3,
        new GetObjectCommand({ Bucket: BUCKET, Key: key }),
        { expiresIn: 3600 }
      );
      return json(req, { ok: true, url: downloadUrl });
    }

    // Movies & Books shelf CRUD (tiny text rows; covers are free external URLs)
    if (path === '/media' && req.method === 'GET') {
      const res = await pool.query(
        `SELECT * FROM media_items WHERE user_id = $1 ORDER BY created_at DESC`,
        [user.id]
      );
      return json(req, {
        items: res.rows.map((r) => ({
          id: r.id,
          shelf: r.shelf,
          fileHash: r.file_hash,
          originalFilename: r.original_filename,
          createdAt: Number(r.created_at),
          updatedAt: Number(r.updated_at),
          title: r.title,
          creator: r.creator,
          format: r.format,
          genre: r.genre,
          year: r.year,
          lengthLabel: r.length_label,
          platform: r.platform,
          language: r.language,
          hook: r.hook,
          coverUrl: r.cover_url,
          status: r.status,
          favorite: Boolean(r.favorite),
          rating: Number(r.rating ?? 0),
          publicRating: r.public_rating === null || r.public_rating === undefined ? null : Number(r.public_rating),
          ratingSource: r.rating_source ?? '',
          imdbId: r.imdb_id ?? '',
          verdict: r.verdict ?? '',
          notes: r.notes,
          tags: r.tags ?? [],
          mergedCount: Number(r.merged_count ?? 1),
          instagramHandle: r.instagram_handle ?? '',
          scanStatus: r.scan_status,
          scanError: r.scan_error,
          scannedAt: r.scanned_at ? Number(r.scanned_at) : null,
        })),
      });
    }

    if (path === '/media' && req.method === 'POST') {
      const m = (await req.json()) as Record<string, unknown>;
      if (!m?.id) return json(req, { error: 'Missing id' }, 400);
      await pool.query(
        `INSERT INTO media_items (
           id, user_id, shelf, file_hash, original_filename, created_at, updated_at,
           title, creator, format, genre, year, length_label, platform, language, hook, cover_url,
           status, favorite, rating, verdict, notes, tags, merged_count, instagram_handle,
           scan_status, scan_error, scanned_at, public_rating, rating_source, imdb_id
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,
           $8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
           $18,$19,$20,$21,$22,$23,$24,$25,
           $26,$27,$28,$29,$30,$31
         )
         ON CONFLICT (id) DO UPDATE SET
           updated_at = GREATEST(media_items.updated_at, EXCLUDED.updated_at),
           title = EXCLUDED.title,
           creator = EXCLUDED.creator,
           format = EXCLUDED.format,
           genre = EXCLUDED.genre,
           year = EXCLUDED.year,
           length_label = EXCLUDED.length_label,
           platform = EXCLUDED.platform,
           language = EXCLUDED.language,
           hook = EXCLUDED.hook,
           cover_url = COALESCE(NULLIF(EXCLUDED.cover_url, ''), media_items.cover_url),
           status = EXCLUDED.status,
           favorite = EXCLUDED.favorite,
           rating = EXCLUDED.rating,
           verdict = EXCLUDED.verdict,
           notes = EXCLUDED.notes,
           tags = EXCLUDED.tags,
           merged_count = GREATEST(media_items.merged_count, EXCLUDED.merged_count),
           public_rating = COALESCE(EXCLUDED.public_rating, media_items.public_rating),
           rating_source = COALESCE(NULLIF(EXCLUDED.rating_source, ''), media_items.rating_source),
           imdb_id = COALESCE(NULLIF(EXCLUDED.imdb_id, ''), media_items.imdb_id)
         WHERE media_items.user_id = $2`,
        [
          String(m.id),
          user.id,
          String(m.shelf ?? 'movies'),
          String(m.fileHash ?? m.id),
          String(m.originalFilename ?? ''),
          Number(m.createdAt ?? Date.now()),
          Number(m.updatedAt ?? Date.now()),
          String(m.title ?? ''),
          String(m.creator ?? ''),
          String(m.format ?? 'other'),
          String(m.genre ?? ''),
          m.year === null || m.year === undefined ? null : Number(m.year),
          String(m.lengthLabel ?? ''),
          String(m.platform ?? ''),
          String(m.language ?? ''),
          String(m.hook ?? ''),
          String(m.coverUrl ?? ''),
          String(m.status ?? 'queue'),
          Boolean(m.favorite),
          Number(m.rating ?? 0),
          String(m.verdict ?? ''),
          String(m.notes ?? ''),
          Array.isArray(m.tags) ? m.tags : [],
          Number(m.mergedCount ?? 1),
          String(m.instagramHandle ?? ''),
          String(m.scanStatus ?? 'done'),
          String(m.scanError ?? ''),
          m.scannedAt ? Number(m.scannedAt) : null,
          m.publicRating === null || m.publicRating === undefined ? null : Number(m.publicRating),
          String(m.ratingSource ?? ''),
          String(m.imdbId ?? ''),
        ]
      );
      return json(req, { ok: true, id: m.id });
    }

    if (path.startsWith('/media/') && req.method === 'DELETE') {
      const id = decodeURIComponent(path.slice('/media/'.length));
      await pool.query(`DELETE FROM media_items WHERE id = $1 AND user_id = $2`, [id, user.id]);
      return json(req, { ok: true, id });
    }

    return json(req, { error: 'Not found', path }, 404);
  } catch (err) {
    console.error('SpotShelf API error:', err);
    return json(
      req,
      { error: err instanceof Error ? err.message : 'Internal server error' },
      500
    );
  }
}
