import type { MediaItem, PlaceRecord, SharedListSnapshot, TripList } from '../types';
import { getNeonAccessToken } from './neonAuth';

export const NEON_API_URL = (
  (import.meta.env.VITE_NEON_API_URL as string | undefined)?.trim() || ''
).replace(/\/+$/, '');

export interface NeonHealthStatus {
  connected: boolean;
  placeCount?: number;
  listCount?: number;
  dbBytes?: number;
  quotaBytes?: number;
  services?: {
    postgres: boolean;
    auth: boolean;
    objectStorage: boolean;
    realtime: boolean;
    geminiProxy?: boolean;
  };
  reason?: string;
}

function apiUrl(path: string): string {
  return NEON_API_URL ? `${NEON_API_URL}${path}` : `/api${path}`;
}

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extra ?? {}),
  };
  const token = await getNeonAccessToken();
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

export async function checkNeonHealth(): Promise<NeonHealthStatus> {
  try {
    const res = await fetch(apiUrl('/health'));
    if (!res.ok) {
      return {
        connected: false,
        reason: `Neon API responded with HTTP ${res.status}`,
      };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        connected: false,
        reason: 'Neon API endpoint not reachable in this context.',
      };
    }
    return (await res.json()) as NeonHealthStatus;
  } catch {
    return {
      connected: false,
      reason: 'Could not reach Neon Functions API.',
    };
  }
}

export async function syncPlacesWithNeon(
  localPlaces: PlaceRecord[],
  deletedIds: string[] = []
): Promise<{
  ok: boolean;
  places: PlaceRecord[];
  deletedIds?: string[];
  upserted: number;
  error?: string;
}> {
  try {
    // Only send finished/sorted places — never pollute other devices with local pending/scanning rows
    const readyPlaces = localPlaces.filter(
      (p) => p.scanStatus !== 'pending' && p.scanStatus !== 'scanning'
    );
    const res = await fetch(apiUrl('/sync'), {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ places: readyPlaces, deletedIds }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return {
        ok: false,
        places: localPlaces,
        upserted: 0,
        error: err?.error || (res.status === 401 ? 'Sign in to Neon Auth first.' : `Sync failed (${res.status})`),
      };
    }
    const data = (await res.json()) as {
      places: PlaceRecord[];
      deletedIds?: string[];
      upserted: number;
    };
    return {
      ok: true,
      places: data.places,
      deletedIds: data.deletedIds,
      upserted: data.upserted,
    };
  } catch (err) {
    return {
      ok: false,
      places: localPlaces,
      upserted: 0,
      error: err instanceof Error ? err.message : 'Network error during sync',
    };
  }
}

export async function upsertPlaceInNeon(place: PlaceRecord): Promise<boolean> {
  try {
    const res = await fetch(apiUrl('/places'), {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(place),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deletePlaceInNeon(id: string): Promise<boolean> {
  try {
    const res = await fetch(apiUrl(`/places/${encodeURIComponent(id)}`), {
      method: 'DELETE',
      headers: await authHeaders(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function callServerGemini(
  model: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<{ ok: boolean; data?: Record<string, unknown>; status: number; error?: string }> {
  const token = await getNeonAccessToken();
  if (!token) {
    return { ok: false, status: 401, error: 'Sign in under Account & Settings to use SpotShelf AI.' };
  }
  const res = await fetch(apiUrl('/ai/generate'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ model, payload }),
    signal,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return {
      ok: false,
      status: res.status,
      error: (err as { error?: string })?.error || `AI request failed (${res.status})`,
    };
  }
  const json = (await res.json()) as { data?: Record<string, unknown> };
  return { ok: true, status: 200, data: json.data };
}

export async function fetchSealedPlacesQuery(): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(apiUrl('/realtime/places'), {
      method: 'POST',
      headers: await authHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function uploadScreenshotToNeonStorage(
  placeId: string,
  blob: Blob
): Promise<{ ok: boolean; key?: string; error?: string }> {
  try {
    // 1 GB free-tier guardrail: keep optional cloud thumbnails <= 150 KB
    if (blob.size > 150 * 1024) {
      return {
        ok: false,
        error: `Thumbnail too large (${Math.round(blob.size / 1024)} KB > 150 KB free-tier cap). Kept locally in IndexedDB.`,
      };
    }
    const presignRes = await fetch(apiUrl('/uploads/presign'), {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({
        placeId,
        contentType: blob.type || 'image/jpeg',
        byteSize: blob.size,
      }),
    });
    if (!presignRes.ok) {
      return { ok: false, error: `Presign failed (${presignRes.status})` };
    }
    const { key, uploadUrl } = (await presignRes.json()) as {
      key: string;
      uploadUrl: string;
    };
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': blob.type || 'image/jpeg' },
      body: blob,
    });
    if (!putRes.ok) {
      return { ok: false, error: `Upload failed (${putRes.status})` };
    }
    return { ok: true, key };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Upload failed' };
  }
}

export async function getNeonStorageSignedUrl(key: string): Promise<string | null> {
  try {
    const res = await fetch(apiUrl(`/uploads/url?key=${encodeURIComponent(key)}`), {
      headers: await authHeaders(),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { url?: string };
    return data.url ?? null;
  } catch {
    return null;
  }
}

export async function publishTripListToNeon(
  list: TripList,
  snapshot: SharedListSnapshot
): Promise<{ ok: boolean; slug?: string }> {
  try {
    const res = await fetch(apiUrl('/lists'), {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ ...list, snapshot: snapshot.places }),
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as { slug?: string };
    return { ok: true, slug: data.slug ?? list.slug };
  } catch {
    return { ok: false };
  }
}

export async function fetchSharedListFromNeon(
  slug: string
): Promise<SharedListSnapshot | null> {
  try {
    const res = await fetch(apiUrl(`/lists/public/${encodeURIComponent(slug)}`));
    if (!res.ok) return null;
    const data = await res.json();
    return {
      title: data.title,
      description: data.description || '',
      emoji: data.emoji || '🗺️',
      places: Array.isArray(data.snapshot) ? data.snapshot : [],
    };
  } catch {
    return null;
  }
}

export async function upsertMediaInNeon(item: MediaItem): Promise<boolean> {
  try {
    const res = await fetch(apiUrl('/media'), {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify(item),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteMediaInNeon(id: string): Promise<boolean> {
  try {
    const res = await fetch(apiUrl(`/media/${encodeURIComponent(id)}`), {
      method: 'DELETE',
      headers: await authHeaders(),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchMediaFromNeon(): Promise<MediaItem[] | null> {
  try {
    const res = await fetch(apiUrl('/media'), { headers: await authHeaders() });
    if (!res.ok) return null;
    const data = (await res.json()) as { items?: MediaItem[] };
    return data.items ?? [];
  } catch {
    return null;
  }
}

export function encodeShareSnapshot(snapshot: SharedListSnapshot): string {
  const json = JSON.stringify(snapshot);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShareSnapshot(encoded: string): SharedListSnapshot | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as SharedListSnapshot;
    if (!parsed?.title || !Array.isArray(parsed.places)) return null;
    return parsed;
  } catch {
    return null;
  }
}
