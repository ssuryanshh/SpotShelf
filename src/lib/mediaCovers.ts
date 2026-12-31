import type { MediaItem } from '../types';

export interface CoverLookupResult {
  coverUrl: string;
  creator?: string;
  year?: number | null;
  lengthLabel?: string;
  genre?: string;
  platform?: string;
  language?: string;
  publicRating?: number | null;
  ratingSource?: string;
  imdbId?: string;
}

async function fetchWithTimeout(url: string, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function parseWikiDescription(desc: string): { year: number | null; creator?: string } {
  const yearMatch = desc.match(/\b(19\d{2}|20\d{2})\b/);
  const byMatch = desc.match(/\bby\s+([^,.;(]+)/i);
  return {
    year: yearMatch ? Number(yearMatch[1]) : null,
    creator: byMatch ? byMatch[1].trim() : undefined,
  };
}

async function fetchImdbIdFromWikidata(qid?: string): Promise<string | undefined> {
  if (!qid) return undefined;
  try {
    const res = await fetchWithTimeout(
      `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${encodeURIComponent(
        qid
      )}&property=P345&format=json&origin=*`,
      4000
    );
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      claims?: { P345?: { mainsnak?: { datavalue?: { value?: string } } }[] };
    };
    const val = data?.claims?.P345?.[0]?.mainsnak?.datavalue?.value;
    return typeof val === 'string' && /^tt\d+$/.test(val) ? val : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Fetches FREE real posters & basic metadata from Wikipedia (handles Hollywood,
 * Indian cinema, documentaries, and books — zero API key, zero Neon storage!).
 */
async function fetchWikipediaCover(
  query: string,
  hintSuffix: string
): Promise<CoverLookupResult | null> {
  const trySummary = async (pageTitle: string): Promise<CoverLookupResult | null> => {
    try {
      const res = await fetchWithTimeout(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          pageTitle.replace(/\s+/g, '_')
        )}`,
        5000
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        type?: string;
        description?: string;
        wikibase_item?: string;
        thumbnail?: { source?: string };
      };
      if (data.type === 'disambiguation' || !data.thumbnail?.source) return null;
      const parsed = parseWikiDescription(data.description || '');
      const imdbId =
        hintSuffix.includes('film') || hintSuffix.includes('series')
          ? await fetchImdbIdFromWikidata(data.wikibase_item)
          : undefined;
      return {
        coverUrl: data.thumbnail.source,
        creator: parsed.creator,
        year: parsed.year,
        imdbId,
      };
    } catch {
      return null;
    }
  };

  // First try Wikipedia search so ambiguous titles like "Interstellar" pick "Interstellar (film)"
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      `${query.trim()} ${hintSuffix}`.trim()
    )}&srlimit=3&format=json&origin=*`;
    const res = await fetchWithTimeout(searchUrl, 5000);
    if (res.ok) {
      const json = (await res.json()) as {
        query?: { search?: { title?: string }[] };
      };
      const titles = (json.query?.search ?? [])
        .map((s) => s.title)
        .filter((t): t is string => Boolean(t));
      for (const t of titles) {
        if (/soundtrack|accolades|list of/i.test(t)) continue;
        const hit = await trySummary(t);
        if (hit?.coverUrl) return hit;
      }
    }
  } catch {
    // Fallback below
  }

  return trySummary(query.trim());
}

/**
 * Fetches FREE crisp portrait posters + metadata for TV shows & anime via TVMaze.
 */
async function fetchTvMazePoster(title: string): Promise<CoverLookupResult | null> {
  try {
    const res = await fetchWithTimeout(
      `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title.trim())}`,
      5000
    );
    if (!res.ok) return null;
    const show = (await res.json()) as {
      language?: string;
      genres?: string[];
      averageRuntime?: number | null;
      premiered?: string | null;
      rating?: { average?: number | null } | null;
      externals?: { imdb?: string | null } | null;
      network?: { name?: string } | null;
      webChannel?: { name?: string } | null;
      image?: { medium?: string; original?: string } | null;
    };
    const poster = show.image?.medium || show.image?.original || '';
    if (!poster) return null;
    const yr = show.premiered ? Number(show.premiered.slice(0, 4)) : null;
    const avg = show.rating?.average;
    return {
      coverUrl: poster,
      year: Number.isFinite(yr) ? yr : null,
      genre: show.genres?.[0] || undefined,
      platform: show.webChannel?.name || show.network?.name || undefined,
      language: show.language || undefined,
      lengthLabel: show.averageRuntime ? `${show.averageRuntime}m/ep` : undefined,
      publicRating: typeof avg === 'number' && Number.isFinite(avg) ? Number(avg.toFixed(1)) : null,
      ratingSource: typeof avg === 'number' ? 'TVMaze' : undefined,
      imdbId: show.externals?.imdb || undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches FREE real book covers + metadata from Open Library (zero API key, zero Neon storage!).
 */
export async function fetchBookCover(
  title: string,
  author = ''
): Promise<CoverLookupResult | null> {
  const params = new URLSearchParams({
    title: title.trim(),
    limit: '3',
  });
  if (author.trim()) params.set('author', author.trim());

  try {
    const res = await fetchWithTimeout(
      `https://openlibrary.org/search.json?${params.toString()}`,
      5000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      docs?: {
        cover_i?: number;
        author_name?: string[];
        first_publish_year?: number;
        number_of_pages_median?: number;
        ratings_average?: number;
      }[];
    };
    const docs = data?.docs ?? [];
    const hit = docs.find((d) => d.cover_i) ?? docs[0];
    if (!hit) return null;
    const readerScore =
      typeof hit.ratings_average === 'number' && Number.isFinite(hit.ratings_average)
        ? Number(hit.ratings_average.toFixed(1))
        : null;
    return {
      coverUrl: hit.cover_i
        ? `https://covers.openlibrary.org/b/id/${hit.cover_i}-M.jpg`
        : '',
      creator: hit.author_name?.[0] || undefined,
      year: typeof hit.first_publish_year === 'number' ? hit.first_publish_year : null,
      lengthLabel:
        typeof hit.number_of_pages_median === 'number'
          ? `${hit.number_of_pages_median} pages`
          : undefined,
      publicRating: readerScore,
      ratingSource: readerScore !== null ? 'Readers' : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Fetches FREE real movie/series poster artwork (zero API key, zero Neon storage!).
 * Uses Wikipedia Search + Summary (fast, great for global & Indian cinema),
 * TVMaze (crisp portrait posters for series/anime), and iTunes as fallback.
 */
export async function fetchMoviePoster(
  title: string,
  format: MediaItem['format'] = 'movie',
  year?: number | null
): Promise<CoverLookupResult | null> {
  const isShow = format === 'series' || format === 'anime';

  // 1. For shows/anime, TVMaze gives ultra-crisp portrait posters + Netflix/network info
  if (isShow) {
    const tvHit = await fetchTvMazePoster(title);
    if (tvHit?.coverUrl) return tvHit;
  }

  // 2. Wikipedia Search + Summary (beats iTunes for movies like Interstellar & Indian cinema!)
  const wikiHit = await fetchWikipediaCover(
    `${title.trim()}${year ? ` ${year}` : ''}`,
    isShow ? 'TV series' : 'film'
  );
  if (wikiHit?.coverUrl) return wikiHit;

  // 3. Fallback: iTunes Search API (600x600 artwork)
  const media = isShow ? 'tvShow' : 'movie';
  try {
    const res = await fetchWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        `${title.trim()}${year ? ` ${year}` : ''}`
      )}&media=${media}&limit=3`,
      5000
    );
    if (res.ok) {
      const data = (await res.json()) as {
        results?: {
          artworkUrl100?: string;
          artistName?: string;
          releaseDate?: string;
          trackTimeMillis?: number;
        }[];
      };
      const hit = data?.results?.find((r) => r.artworkUrl100);
      if (hit?.artworkUrl100) {
        const poster = hit.artworkUrl100.replace(/100x100bb/i, '600x600bb');
        const yr = hit.releaseDate ? Number(hit.releaseDate.slice(0, 4)) : null;
        let len: string | undefined;
        if (hit.trackTimeMillis && hit.trackTimeMillis > 0) {
          const mins = Math.round(hit.trackTimeMillis / 60000);
          len = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
        }
        return {
          coverUrl: poster,
          creator: hit.artistName || undefined,
          year: Number.isFinite(yr) ? yr : null,
          lengthLabel: len,
        };
      }
    }
  } catch {
    // Fallback below
  }

  // 4. Last fallback: TVMaze even if format defaulted to movie (e.g. user typed "Dark" or "Panchayat")
  if (!isShow) {
    return fetchTvMazePoster(title);
  }
  return null;
}

export async function fetchCoverForMedia(
  item: Pick<MediaItem, 'shelf' | 'title' | 'creator' | 'format' | 'year'>
): Promise<CoverLookupResult | null> {
  if (!item.title.trim()) return null;
  if (item.shelf === 'books') {
    const hit = await fetchBookCover(item.title, item.creator);
    if (hit?.coverUrl) return hit;
    const wiki = await fetchWikipediaCover(item.title, 'book');
    return wiki ?? hit;
  }
  return fetchMoviePoster(item.title, item.format, item.year);
}
