import { createRealtimeClient, type SealedLiveQuery } from '@neon/realtime/client';
import type { Category, DistanceBucket, PlaceRecord, PriceTier, VisitVerdict } from '../types';

export const NEON_REALTIME_URL =
  (import.meta.env.VITE_NEON_REALTIME_URL as string | undefined)?.trim() || '';

let sharedClient: ReturnType<typeof createRealtimeClient> | null = null;

export function getRealtimeClient() {
  if (!NEON_REALTIME_URL) return null;
  if (!sharedClient) {
    sharedClient = createRealtimeClient({ url: NEON_REALTIME_URL });
  }
  return sharedClient;
}

export function dbRowToPlace(r: Record<string, unknown>): PlaceRecord {
  return {
    id: String(r.id),
    fileHash: String(r.file_hash ?? r.id),
    originalFilename: String(r.original_filename ?? ''),
    createdAt: Number(r.created_at ?? Date.now()),
    updatedAt: Number(r.updated_at ?? Date.now()),
    placeName: String(r.place_name ?? ''),
    category: (r.category as Category) || 'other',
    distanceBucket: (r.distance_bucket as DistanceBucket) || 'unknown',
    area: String(r.area ?? ''),
    city: String(r.city ?? ''),
    estimatedDistanceKm:
      r.estimated_distance_km === null || r.estimated_distance_km === undefined
        ? null
        : Number(r.estimated_distance_km),
    lat: r.lat === null || r.lat === undefined ? null : Number(r.lat),
    lng: r.lng === null || r.lng === undefined ? null : Number(r.lng),
    instagramHandle: String(r.instagram_handle ?? ''),
    mustTry: String(r.must_try ?? ''),
    notes: String(r.notes ?? ''),
    priceTier: (r.price_tier as PriceTier) || '',
    bestTime: String(r.best_time ?? ''),
    tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
    closedDays: Array.isArray(r.closed_days) ? r.closed_days.map(String) : [],
    openWindow: String(r.open_window ?? ''),
    verdict: (r.verdict as VisitVerdict) || '',
    isFree: Boolean(r.is_free),
    budgetNote: String(r.budget_note ?? ''),
    travelTime: String(r.travel_time ?? ''),
    contactPhone: String(r.contact_phone ?? ''),
    screenshotKind: (r.screenshot_kind as PlaceRecord['screenshotKind']) || 'single_place',
    status: r.status === 'visited' ? 'visited' : 'want',
    favorite: Boolean(r.favorite),
    rating: Number(r.rating ?? 0),
    needsReview: Boolean(r.needs_review),
    isNotAPlace: Boolean(r.is_not_a_place),
    confidence: (r.confidence as PlaceRecord['confidence']) || 'high',
    reviewReason: String(r.review_reason ?? ''),
    hasImage: Boolean(r.has_image),
    imageUrl: r.image_url ? String(r.image_url) : undefined,
    sourceType: (r.source_type as PlaceRecord['sourceType']) || 'screenshot',
    mergedCount: Number(r.merged_count ?? 1),
    sourceFilenames: Array.isArray(r.source_filenames) ? r.source_filenames.map(String) : [],
    scanStatus: (r.scan_status as PlaceRecord['scanStatus']) || 'done',
    scanError: String(r.scan_error ?? ''),
    scannedAt: r.scanned_at ? Number(r.scanned_at) : null,
    isDemo: Boolean(r.is_demo),
  };
}

export function subscribeToLivePlaces(
  sealed: SealedLiveQuery<Record<string, unknown>>,
  onRows: (places: PlaceRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const client = getRealtimeClient();
  if (!client) return () => {};

  const sub = client.subscribe(sealed);
  const offChange = sub.onChange(() => {
    const snap = sub.getSnapshot();
    if (Array.isArray(snap)) {
      onRows(snap.map((row) => dbRowToPlace(row as Record<string, unknown>)));
    }
  });
  const offState = sub.onStateChange((state: { status?: string; error?: Error }) => {
    if (state?.status === 'error' && state.error) {
      onError?.(state.error);
    }
  });

  return () => {
    offChange();
    offState();
    sub.unsubscribe?.();
  };
}
