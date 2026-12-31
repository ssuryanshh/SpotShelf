import { neon } from '@neondatabase/serverless';

export function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return neon(url);
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-spotshelf-token',
    },
  });
}

export function isAuthorized(req: Request): boolean {
  const required = process.env.SPOTSHELF_SYNC_TOKEN?.trim();
  if (!required) return true;
  const provided = req.headers.get('x-spotshelf-token')?.trim();
  return provided === required;
}

export interface PlaceRow {
  id: string;
  file_hash: string;
  original_filename: string;
  created_at: number | string;
  updated_at: number | string;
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
  status: string;
  favorite: boolean;
  rating: number;
  needs_review: boolean;
  is_not_a_place: boolean;
  confidence: string;
  review_reason: string;
  has_image: boolean;
  image_url: string | null;
  source_type: string;
  merged_count: number;
  source_filenames: string[];
  scan_status: string;
  scan_error: string;
  scanned_at: number | string | null;
  is_demo: boolean;
}

export function rowToPlace(r: PlaceRow) {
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
    status: r.status,
    favorite: Boolean(r.favorite),
    rating: Number(r.rating ?? 0),
    needsReview: Boolean(r.needs_review),
    isNotAPlace: Boolean(r.is_not_a_place),
    confidence: r.confidence,
    reviewReason: r.review_reason,
    hasImage: Boolean(r.has_image),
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
