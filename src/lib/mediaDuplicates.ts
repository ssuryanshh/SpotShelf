import type { MediaItem, MediaStatus } from '../types';

export interface MediaDuplicatePair {
  key: string;
  primary: MediaItem;
  duplicate: MediaItem;
  reason: string;
  score: number;
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'by',
  'and',
  'movie',
  'film',
  'series',
  'season',
  'part',
  'book',
  'novel',
]);

export function normalizeMediaTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ') // strip "(2014)", "[Hindi]"
    .replace(/\bby\s+[a-z\s]+$/i, ' ') // strip "by James Clear"
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleTokens(title: string): string[] {
  return normalizeMediaTitle(title)
    .split(' ')
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const c = bigrams.get(bg) ?? 0;
    if (c > 0) {
      hits++;
      bigrams.set(bg, c - 1);
    }
  }
  return (2 * hits) / (a.length - 1 + (b.length - 1));
}

function richnessScore(item: MediaItem): number {
  let s = 0;
  if (item.coverUrl) s += 4;
  if (item.creator) s += 2;
  if (item.genre) s += 1;
  if (item.year) s += 1;
  if (item.lengthLabel) s += 1;
  if (item.platform) s += 1;
  if (item.hook) s += 1;
  if (item.notes) s += 2;
  if (item.rating > 0) s += 2;
  if (item.favorite) s += 1;
  if (item.status === 'done') s += 3;
  else if (item.status === 'active') s += 2;
  return s;
}

export function findMediaDuplicatePairs(
  items: MediaItem[],
  dismissedKeys: string[] = []
): MediaDuplicatePair[] {
  const dismissed = new Set(dismissedKeys);
  const doneItems = items.filter((i) => i.scanStatus === 'done' && i.title.trim().length > 0);
  const pairs: MediaDuplicatePair[] = [];

  for (let i = 0; i < doneItems.length; i++) {
    for (let j = i + 1; j < doneItems.length; j++) {
      const a = doneItems[i];
      const b = doneItems[j];
      if (a.shelf !== b.shelf) continue;

      const key = [a.id, b.id].sort().join('::');
      if (dismissed.has(key)) continue;

      const normA = normalizeMediaTitle(a.title);
      const normB = normalizeMediaTitle(b.title);
      if (!normA || !normB) continue;

      let reason = '';
      let score = 0;

      if (normA === normB) {
        reason = 'Same title';
        score = 1;
      } else {
        const sim = diceSimilarity(normA.replace(/\s+/g, ''), normB.replace(/\s+/g, ''));
        const tokA = new Set(titleTokens(a.title));
        const tokB = new Set(titleTokens(b.title));
        let overlap = 0;
        for (const t of tokA) if (tokB.has(t)) overlap++;
        const jaccard = tokA.size + tokB.size > 0 ? overlap / (tokA.size + tokB.size - overlap) : 0;

        if (sim >= 0.86 || (jaccard >= 0.8 && Math.min(tokA.size, tokB.size) >= 2)) {
          reason = 'Very similar title';
          score = Math.max(sim, jaccard);
        } else if (
          a.creator &&
          b.creator &&
          normalizeMediaTitle(a.creator) === normalizeMediaTitle(b.creator) &&
          (sim >= 0.65 || jaccard >= 0.5)
        ) {
          reason = `Same ${a.shelf === 'books' ? 'author' : 'creator'} & similar title`;
          score = Math.max(sim, 0.8);
        }
      }

      if (score > 0) {
        const aScore = richnessScore(a);
        const bScore = richnessScore(b);
        const [primary, duplicate] = aScore >= bScore ? [a, b] : [b, a];
        pairs.push({ key, primary, duplicate, reason, score });
      }
    }
  }

  return pairs.sort((x, y) => y.score - x.score);
}

const STATUS_RANK: Record<MediaStatus, number> = {
  queue: 0,
  active: 1,
  done: 2,
};

export function mergeMediaItems(primary: MediaItem, duplicate: MediaItem): MediaItem {
  const bestStatus: MediaStatus =
    STATUS_RANK[duplicate.status] > STATUS_RANK[primary.status]
      ? duplicate.status
      : primary.status;

  const notes = [primary.notes.trim(), duplicate.notes.trim()]
    .filter((n, idx, arr) => n && arr.indexOf(n) === idx)
    .join('\n');

  return {
    ...primary,
    creator: primary.creator || duplicate.creator,
    genre: primary.genre || duplicate.genre,
    year: primary.year ?? duplicate.year,
    lengthLabel: primary.lengthLabel || duplicate.lengthLabel,
    platform: primary.platform || duplicate.platform,
    language: primary.language || duplicate.language,
    hook: primary.hook || duplicate.hook,
    coverUrl: primary.coverUrl || duplicate.coverUrl,
    status: bestStatus,
    favorite: primary.favorite || duplicate.favorite,
    rating: Math.max(primary.rating ?? 0, duplicate.rating ?? 0),
    verdict: primary.verdict || duplicate.verdict,
    notes,
    tags: Array.from(new Set([...primary.tags, ...duplicate.tags])).slice(0, 8),
    mergedCount: (primary.mergedCount ?? 1) + (duplicate.mergedCount ?? 1),
    instagramHandle: primary.instagramHandle || duplicate.instagramHandle,
    updatedAt: Date.now(),
  };
}
