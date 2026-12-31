import type { AppSettings, MediaFormat, MediaItem } from '../types';
import { blobToBase64 } from './imageUtils';
import { getNeonAccessToken } from './neonAuth';
import { callServerGemini } from './neonSync';

export interface ExtractedMediaItem {
  title: string;
  creator: string;
  format: MediaFormat;
  genre: string;
  year: number | null;
  lengthLabel: string;
  platform: string;
  language: string;
  hook: string;
  tags: string[];
  publicRating: number | null;
  ratingSource: string;
}

export interface MediaExtractionResult {
  instagramHandle: string;
  summaryTitle: string;
  items: ExtractedMediaItem[];
}

const VALID_FORMATS = new Set<MediaFormat>([
  'movie',
  'series',
  'anime',
  'documentary',
  'fiction',
  'non-fiction',
  'self-help',
  'biography',
  'business',
  'sci-fi',
  'other',
]);

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    instagramHandle: { type: 'STRING' },
    summaryTitle: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          creator: {
            type: 'STRING',
            description: 'Director (movies/shows) or Author (books). Empty string if unknown.',
          },
          format: {
            type: 'STRING',
            enum: [
              'movie',
              'series',
              'anime',
              'documentary',
              'fiction',
              'non-fiction',
              'self-help',
              'biography',
              'business',
              'sci-fi',
              'other',
            ],
          },
          genre: { type: 'STRING', description: 'Short genre (e.g. Thriller, Sci-Fi, Romance, Psychology).' },
          year: { type: 'NUMBER', nullable: true },
          lengthLabel: {
            type: 'STRING',
            description: 'Runtime (e.g. "2h 12m"), seasons ("2 seasons"), or pages ("320 pages") if known.',
          },
          platform: {
            type: 'STRING',
            description: 'Streaming platform (Netflix, Prime Video, Hotstar, etc.) if shown/known.',
          },
          language: { type: 'STRING', description: 'Primary language (English, Hindi, Malayalam, Korean, etc.).' },
          hook: { type: 'STRING', description: 'Short 1-sentence reason to watch/read from the screenshot.' },
          tags: { type: 'ARRAY', items: { type: 'STRING' } },
          publicRating: {
            type: 'NUMBER',
            nullable: true,
            description:
              'Genuine public audience score if widely known (e.g. IMDb rating out of 10 like 8.7 for movies/shows, or reader rating out of 5 like 4.2 for books). Use null if unsure — never guess.',
          },
          ratingSource: {
            type: 'STRING',
            description: 'Short source name: "IMDb" for movies/shows, "Readers" for books, or empty string if null.',
          },
        },
        required: ['title', 'creator', 'format', 'genre', 'hook', 'tags'],
      },
    },
  },
  required: ['instagramHandle', 'summaryTitle', 'items'],
};

async function invokeGemini(
  payload: Record<string, unknown>,
  settings: AppSettings,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const apiKey = settings.geminiApiKey.trim();
  const model = settings.geminiModel.trim() || 'gemini-3.8-flash';

  if (!apiKey) {
    const token = await getNeonAccessToken();
    if (!token) {
      throw new Error('Sign in under Account & Settings to unlock SpotShelf AI.');
    }
    const res = await callServerGemini(model, payload, signal);
    if (!res.ok || !res.data) {
      throw new Error(res.error || 'AI service temporarily unavailable.');
    }
    return res.data;
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal,
    }
  );
  if (!res.ok) throw new Error(`AI error (${res.status})`);
  return (await res.json()) as Record<string, unknown>;
}

function sanitizeItems(
  rawText: string,
  shelf: 'movies' | 'books'
): MediaExtractionResult {
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  const rawList = Array.isArray(parsed.items) ? parsed.items : [];
  let handle = String(parsed.instagramHandle ?? '').trim();
  if (handle && !handle.startsWith('@')) handle = `@${handle}`;

  const items: ExtractedMediaItem[] = rawList
    .map((entry) => {
      const r = entry as Record<string, unknown>;
      const fmtRaw = String(r.format ?? (shelf === 'movies' ? 'movie' : 'non-fiction')).toLowerCase() as MediaFormat;
      const format: MediaFormat = VALID_FORMATS.has(fmtRaw)
        ? fmtRaw
        : shelf === 'movies'
        ? 'movie'
        : 'non-fiction';
      return {
        title: String(r.title ?? '').trim(),
        creator: String(r.creator ?? '').trim(),
        format,
        genre: String(r.genre ?? '').trim(),
        year: typeof r.year === 'number' && Number.isFinite(r.year) ? Math.round(r.year) : null,
        lengthLabel: String(r.lengthLabel ?? '').trim(),
        platform: String(r.platform ?? '').trim(),
        language: String(r.language ?? '').trim(),
        hook: String(r.hook ?? '').trim().slice(0, 220),
        tags: Array.isArray(r.tags)
          ? r.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 4)
          : [],
        publicRating:
          typeof r.publicRating === 'number' && Number.isFinite(r.publicRating) && r.publicRating > 0
            ? Number(r.publicRating.toFixed(1))
            : null,
        ratingSource: String(r.ratingSource ?? '').trim(),
      };
    })
    .filter((i) => i.title.length > 0);

  return {
    instagramHandle: handle,
    summaryTitle: String(parsed.summaryTitle ?? '').trim(),
    items,
  };
}

export async function extractMediaFromScreenshot(
  blob: Blob,
  mimeType: string,
  shelf: 'movies' | 'books',
  settings: AppSettings,
  signal?: AbortSignal
): Promise<MediaExtractionResult> {
  const b64 = await blobToBase64(blob);
  const label = shelf === 'movies' ? 'movies, web series, anime, or documentaries' : 'books';

  const prompt = `Extract ALL ${label} shown in this Instagram screenshot (single reel, numbered list poster, caption dump, Letterboxd/Goodreads list, Netflix recommendation, etc.).
- Return up to 30 distinct ${label} in the "items" array. Do NOT stop at the first one!
- Fill creator (director or author), genre, year, lengthLabel (runtime/seasons or pages), platform (Netflix/Prime/Hotstar/Kindle etc.), language, and a concise 1-sentence hook from the screenshot (or well-known facts if confident).
- Use format enum values accurately: ${
    shelf === 'movies'
      ? 'movie, series, anime, documentary, other'
      : 'fiction, non-fiction, self-help, biography, business, sci-fi, other'
  }.
Return valid JSON matching the schema.`;

  const payload = {
    contents: [
      {
        parts: [
          { text: prompt },
          { inline_data: { mime_type: mimeType || 'image/jpeg', data: b64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
      responseSchema: SCHEMA,
      maxOutputTokens: 8192,
    },
  };

  const data = await invokeGemini(payload, settings, signal);
  const candidates = data.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
  const text = candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty AI response.');
  return sanitizeItems(text, shelf);
}

export async function lookupMediaByText(
  query: string,
  shelf: 'movies' | 'books',
  settings: AppSettings,
  signal?: AbortSignal
): Promise<ExtractedMediaItem | null> {
  const label = shelf === 'movies' ? 'movie / series / anime' : 'book';
  const payload = {
    contents: [
      {
        parts: [
          {
            text: `Identify this ${label}: "${query.trim()}". Return JSON matching the schema with 1 item inside "items".`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
      responseSchema: SCHEMA,
    },
  };
  const data = await invokeGemini(payload, settings, signal);
  const candidates = data.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
  const text = candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) return null;
  const res = sanitizeItems(text, shelf);
  return res.items[0] ?? null;
}

export async function recommendMediaByMood(
  moodQuery: string,
  shelf: 'movies' | 'books',
  items: MediaItem[],
  settings: AppSettings
): Promise<{ reply: string; itemIds: string[] }> {
  const pool = items.filter((i) => i.status !== 'done');
  const source = pool.length > 0 ? pool : items;
  if (source.length === 0) {
    return {
      reply: `Your ${shelf === 'movies' ? 'watchlist' : 'reading list'} is empty! Drop a few screenshots or add a title first.`,
      itemIds: [],
    };
  }

  const localFallback = () => {
    const q = moodQuery.toLowerCase();
    const ranked = source
      .map((item) => {
        let s = item.status === 'queue' ? 2 : 1;
        if (item.favorite) s += 1;
        const hay = `${item.title} ${item.genre} ${item.format} ${item.language} ${item.hook} ${item.tags.join(' ')}`.toLowerCase();
        for (const tok of q.split(/\s+/).filter((t) => t.length > 2)) {
          if (hay.includes(tok)) s += 3;
        }
        return { item, s };
      })
      .sort((a, b) => b.s - a.s)
      .slice(0, 3);
    return {
      reply: `Here are the best picks from your ${shelf === 'movies' ? 'Movies & Shows' : 'Books'} shelf right now:`,
      itemIds: ranked.map((r) => r.item.id),
    };
  };

  try {
    const compact = source.slice(0, 120).map((i) => ({
      id: i.id,
      title: i.title,
      creator: i.creator,
      fmt: i.format,
      genre: i.genre,
      len: i.lengthLabel,
      lang: i.language,
      hook: i.hook.slice(0, 80),
      tags: i.tags,
    }));

    const payload = {
      contents: [
        {
          parts: [
            {
              text: `You are a punchy, tasteful ${shelf === 'movies' ? 'movie & show' : 'book'} concierge.
Pick the BEST 2–3 items from the user's saved shelf JSON for this mood/request: "${moodQuery}".
Reply briefly explaining why each fits. Return JSON { "reply": string, "itemIds": string[] } using ONLY exact IDs from the JSON below:\n${JSON.stringify(compact)}`,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.45,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            reply: { type: 'STRING' },
            itemIds: { type: 'ARRAY', items: { type: 'STRING' } },
          },
          required: ['reply', 'itemIds'],
        },
      },
    };

    const data = await invokeGemini(payload, settings);
    const candidates = data.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
    const text = candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return localFallback();
    const parsed = JSON.parse(text) as { reply?: string; itemIds?: string[] };
    const validIds = new Set(source.map((x) => x.id));
    return {
      reply: parsed.reply || 'Here are my top picks!',
      itemIds: (parsed.itemIds ?? []).filter((id) => validIds.has(id)),
    };
  } catch {
    return localFallback();
  }
}
