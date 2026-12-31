import type { PlaceRecord } from '../types';
import { haversineKm } from './imageUtils';

export interface DuplicatePair {
  key: string;
  primary: PlaceRecord;
  duplicate: PlaceRecord;
  score: number;
  reason: string;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'of',
  'in',
  'at',
  'by',
  'near',
  'cafe',
  'coffee',
  'restaurant',
  'kitchen',
  'bistro',
  'eatery',
  'bar',
  'pub',
  'brewery',
  'temple',
  'market',
  'bengaluru',
  'bangalore',
  'blr',
  'india',
  'road',
  'rd',
  'street',
  'st',
]);

export function makePairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
}

export function normalizePlaceName(name: string): string {
  return name
    .toLowerCase()
    .replace(/—|–|-/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getCoreTokens(name: string): string[] {
  const norm = normalizePlaceName(name);
  if (!norm) return [];
  const tokens = norm.split(' ').filter((t) => t.length > 1 && !STOP_WORDS.has(t));
  // Fallback if everything was a stop word (e.g., "The Coffee")
  return tokens.length > 0 ? tokens : norm.split(' ').filter((t) => t.length > 1);
}

function tokenJaccard(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union > 0 ? overlap / union : 0;
}

function comparePlacePair(
  a: PlaceRecord,
  b: PlaceRecord
): { score: number; reason: string } | null {
  const nameA = normalizePlaceName(a.placeName);
  const nameB = normalizePlaceName(b.placeName);
  if (!nameA || !nameB) return null;
  if (
    nameA === 'unknown place' ||
    nameB === 'unknown place' ||
    nameA === 'untitled screenshot' ||
    nameB === 'untitled screenshot'
  ) {
    return null;
  }

  // Never flag two places clearly in totally different cities unless names are identical
  const areaA = normalizePlaceName(a.area);
  const areaB = normalizePlaceName(b.area);
  const sameArea = Boolean(areaA && areaB && (areaA.includes(areaB) || areaB.includes(areaA)));

  let geoKm: number | null = null;
  if (a.lat !== null && a.lng !== null && b.lat !== null && b.lng !== null) {
    geoKm = haversineKm(a.lat, a.lng, b.lat, b.lng);
  }

  // 1. Exact normalized name match
  if (nameA === nameB) {
    if (sameArea || (geoKm !== null && geoKm <= 1) || !areaA || !areaB) {
      return { score: 0.99, reason: 'Exact same place name' };
    }
    return {
      score: 0.82,
      reason: 'Same name (possibly another branch — verify area)',
    };
  }

  // 2. One name cleanly contains the other (e.g., "Third Wave Coffee" vs "Third Wave Coffee Indiranagar")
  const tokensA = getCoreTokens(a.placeName);
  const tokensB = getCoreTokens(b.placeName);
  const jaccard = tokenJaccard(tokensA, tokensB);

  const shorter = nameA.length <= nameB.length ? nameA : nameB;
  const longer = nameA.length <= nameB.length ? nameB : nameA;
  const containsMatch =
    shorter.length >= 6 &&
    longer.includes(shorter) &&
    (sameArea || (geoKm !== null && geoKm <= 1.5) || jaccard >= 0.5);

  if (containsMatch) {
    return {
      score: 0.9,
      reason: sameArea
        ? 'Matching name in same area'
        : 'Very similar name (likely same spot)',
    };
  }

  // 3. Strong token overlap
  if (jaccard >= 0.72) {
    if (sameArea || (geoKm !== null && geoKm <= 1)) {
      return { score: 0.88, reason: 'Similar name in the same neighborhood' };
    }
    if (tokensA.length >= 2 && tokensB.length >= 2) {
      return { score: 0.78, reason: 'Very similar place names' };
    }
  }

  // 4. Very close coordinates + same category + modest name overlap
  if (geoKm !== null && geoKm <= 0.25 && a.category === b.category && jaccard >= 0.4) {
    return { score: 0.8, reason: 'Same map pin & category' };
  }

  return null;
}

export function findDuplicatePairs(
  places: PlaceRecord[],
  dismissedKeys: string[] = []
): DuplicatePair[] {
  const dismissed = new Set(dismissedKeys);
  const eligible = places.filter(
    (p) => !p.isNotAPlace && p.scanStatus !== 'pending' && p.scanStatus !== 'scanning'
  );
  const pairs: DuplicatePair[] = [];

  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const a = eligible[i];
      const b = eligible[j];
      const key = makePairKey(a.id, b.id);
      if (dismissed.has(key)) continue;

      const match = comparePlacePair(a, b);
      if (!match) continue;

      // Pick richer / earlier record as primary
      const richness = (p: PlaceRecord) =>
        (p.hasImage ? 2 : 0) +
        (p.area ? 2 : 0) +
        (p.lat !== null ? 2 : 0) +
        (p.mustTry.length > 0 ? 1 : 0) +
        (p.favorite ? 1 : 0) +
        (p.status === 'visited' ? 1 : 0) +
        (p.extraImageIds?.length ?? 0);

      const primary = richness(a) >= richness(b) ? a : b;
      const duplicate = primary.id === a.id ? b : a;
      pairs.push({ key, primary, duplicate, score: match.score, reason: match.reason });
    }
  }

  return pairs.sort((a, b) => b.score - a.score);
}

export function findMatchesForCandidate(
  candidate: Pick<PlaceRecord, 'placeName' | 'area' | 'city' | 'category' | 'lat' | 'lng'>,
  existing: PlaceRecord[]
): PlaceRecord[] {
  const temp = {
    ...candidate,
    id: '__temp__',
  } as PlaceRecord;

  const hits: { place: PlaceRecord; score: number }[] = [];
  for (const p of existing) {
    if (p.isNotAPlace) continue;
    const match = comparePlacePair(temp, p);
    if (match && match.score >= 0.78) {
      hits.push({ place: p, score: match.score });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 3).map((h) => h.place);
}

/**
 * Merges `secondary` into `primary`, preserving ALL attached screenshots,
 * combining highlights, tags, handles, notes, rating, and best metadata.
 */
export function mergePlaceRecords(
  primary: PlaceRecord,
  secondary: PlaceRecord
): PlaceRecord {
  const extraImageIds = new Set<string>(primary.extraImageIds ?? []);
  let hasImage = primary.hasImage;
  const primaryId = primary.id;

  // Preserve secondary's screenshot(s)
  if (secondary.hasImage) {
    if (hasImage) {
      extraImageIds.add(secondary.id);
    } else {
      // If primary had no image, attach secondary's image id as extra (handled cleanly in gallery)
      extraImageIds.add(secondary.id);
      hasImage = true;
    }
  }
  for (const id of secondary.extraImageIds ?? []) {
    if (id !== primaryId) extraImageIds.add(id);
  }

  const combinedFiles = Array.from(
    new Set([
      ...(primary.sourceFilenames ?? [primary.originalFilename]),
      ...(secondary.sourceFilenames ?? [secondary.originalFilename]),
    ].filter(Boolean))
  );

  const combineText = (a: string, b: string, sep = ' • ') => {
    const cleanA = a.trim();
    const cleanB = b.trim();
    if (!cleanA) return cleanB;
    if (!cleanB) return cleanA;
    if (cleanA.toLowerCase().includes(cleanB.toLowerCase())) return cleanA;
    if (cleanB.toLowerCase().includes(cleanA.toLowerCase())) return cleanB;
    return `${cleanA}${sep}${cleanB}`;
  };

  const mergedTags = Array.from(new Set([...primary.tags, ...secondary.tags])).slice(0, 8);
  const mergedCount =
    (primary.mergedCount ?? 1) + (secondary.mergedCount ?? 1);

  return {
    ...primary,
    placeName:
      primary.placeName.length >= secondary.placeName.length
        ? primary.placeName
        : secondary.placeName,
    category: primary.category !== 'other' ? primary.category : secondary.category,
    distanceBucket:
      primary.distanceBucket !== 'unknown'
        ? primary.distanceBucket
        : secondary.distanceBucket,
    area: primary.area || secondary.area,
    city: primary.city || secondary.city,
    estimatedDistanceKm: primary.estimatedDistanceKm ?? secondary.estimatedDistanceKm,
    lat: primary.lat ?? secondary.lat,
    lng: primary.lng ?? secondary.lng,
    instagramHandle: combineText(primary.instagramHandle, secondary.instagramHandle, ', '),
    mustTry: combineText(primary.mustTry, secondary.mustTry, ' · ').slice(0, 420),
    notes: combineText(primary.notes, secondary.notes, '\n'),
    priceTier: primary.priceTier || secondary.priceTier,
    bestTime: primary.bestTime || secondary.bestTime,
    closedDays: Array.from(new Set([...(primary.closedDays ?? []), ...(secondary.closedDays ?? [])])),
    openWindow: primary.openWindow || secondary.openWindow,
    isFree: Boolean(primary.isFree || secondary.isFree),
    budgetNote: primary.budgetNote || secondary.budgetNote,
    travelTime: primary.travelTime || secondary.travelTime,
    contactPhone: primary.contactPhone || secondary.contactPhone,
    tags: mergedTags,
    status: primary.status === 'visited' || secondary.status === 'visited' ? 'visited' : 'want',
    favorite: primary.favorite || secondary.favorite,
    rating: Math.max(primary.rating, secondary.rating),
    hasImage,
    extraImageIds: Array.from(extraImageIds),
    sourceFilenames: combinedFiles,
    mergedCount,
    needsReview: false,
    reviewReason: '',
    updatedAt: Date.now(),
  };
}
