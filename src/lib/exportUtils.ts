import type { PlaceRecord } from '../types';
import { CATEGORY_MAP, DISTANCE_MAP } from '../types';
import { getPlaceImage, savePlace, savePlaceWithImage } from './db';
import { blobToDataUrl, dataUrlToBlob } from './imageUtils';
import { buildGoogleMapsUrl } from './geocode';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvEscape(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportPlacesToCsv(places: PlaceRecord[]) {
  const headers = [
    'Place Name',
    'Category',
    'Distance Bucket',
    'Area',
    'City',
    'Distance (km)',
    'Status',
    'Favorite',
    'Rating',
    'Price',
    'Best Time',
    'Must Try / Highlights',
    'Instagram Handle',
    'Tags',
    'Notes',
    'Google Maps Link',
    'Latitude',
    'Longitude',
    'Original File',
  ];

  const rows = places.map((p) => [
    p.placeName,
    CATEGORY_MAP[p.category]?.label ?? p.category,
    DISTANCE_MAP[p.distanceBucket]?.label ?? p.distanceBucket,
    p.area,
    p.city,
    p.estimatedDistanceKm ?? '',
    p.status === 'visited' ? 'Visited' : 'Want to Go',
    p.favorite ? 'Yes' : 'No',
    p.rating || '',
    p.priceTier,
    p.bestTime,
    p.mustTry,
    p.instagramHandle,
    p.tags.join('; '),
    p.notes,
    buildGoogleMapsUrl(p),
    p.lat ?? '',
    p.lng ?? '',
    p.originalFilename,
  ]);

  const csv = [
    headers.map(csvEscape).join(','),
    ...rows.map((r) => r.map(csvEscape).join(',')),
  ].join('\r\n');

  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(
    new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' }),
    `spotshelf-places-${stamp}.csv`
  );
}

interface BackupPayload {
  app: 'spotshelf';
  version: 1;
  exportedAt: string;
  includeImages: boolean;
  places: PlaceRecord[];
  images?: Record<
    string,
    {
      thumbDataUrl: string;
      previewDataUrl: string;
      mimeType: string;
      width: number;
      height: number;
    }
  >;
}

export async function exportBackupJson(
  places: PlaceRecord[],
  includeImages: boolean,
  onProgress?: (current: number, total: number) => void
) {
  const payload: BackupPayload = {
    app: 'spotshelf',
    version: 1,
    exportedAt: new Date().toISOString(),
    includeImages,
    places,
  };

  if (includeImages) {
    payload.images = {};
    let done = 0;
    for (const p of places) {
      if (p.hasImage) {
        const img = await getPlaceImage(p.id);
        if (img) {
          const [thumbDataUrl, previewDataUrl] = await Promise.all([
            blobToDataUrl(img.thumbBlob),
            blobToDataUrl(img.previewBlob),
          ]);
          payload.images[p.id] = {
            thumbDataUrl,
            previewDataUrl,
            mimeType: img.mimeType,
            width: img.width,
            height: img.height,
          };
        }
      }
      done++;
      onProgress?.(done, places.length);
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const suffix = includeImages ? 'full' : 'metadata';
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  triggerDownload(blob, `spotshelf-backup-${suffix}-${stamp}.json`);
}

export async function importBackupJson(
  file: File,
  existingHashes: Set<string>
): Promise<{ imported: number; skipped: number }> {
  const text = await file.text();
  const payload = JSON.parse(text) as BackupPayload;
  if (payload?.app !== 'spotshelf' || !Array.isArray(payload.places)) {
    throw new Error('This file does not look like a valid SpotShelf backup.');
  }

  let imported = 0;
  let skipped = 0;

  for (const place of payload.places) {
    if (place.fileHash && existingHashes.has(place.fileHash) && !place.isDemo) {
      skipped++;
      continue;
    }

    const imgEntry = payload.images?.[place.id];
    if (imgEntry) {
      const [thumbBlob, previewBlob] = await Promise.all([
        dataUrlToBlob(imgEntry.thumbDataUrl),
        dataUrlToBlob(imgEntry.previewDataUrl),
      ]);
      await savePlaceWithImage(place, {
        id: place.id,
        thumbBlob,
        previewBlob,
        mimeType: imgEntry.mimeType || 'image/jpeg',
        width: imgEntry.width || 0,
        height: imgEntry.height || 0,
      });
    } else {
      await savePlace({ ...place, hasImage: false });
    }

    if (place.fileHash) existingHashes.add(place.fileHash);
    imported++;
  }

  return { imported, skipped };
}
