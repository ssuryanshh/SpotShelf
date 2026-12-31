import type {
  AppSettings,
  Category,
  ConfidenceLevel,
  DistanceBucket,
  PriceTier,
  ScreenshotKind,
} from '../types';
import { blobToBase64, haversineKm } from './imageUtils';
import { getNeonAccessToken } from './neonAuth';
import { callServerGemini } from './neonSync';

export interface GeminiPlaceExtraction {
  placeName: string;
  category: Category;
  distanceBucket: DistanceBucket;
  area: string;
  city: string;
  estimatedDistanceKm: number | null;
  lat: number | null;
  lng: number | null;
  instagramHandle: string;
  mustTry: string;
  priceTier: PriceTier;
  bestTime: string;
  closedDays: string[];
  openWindow: string;
  isFree: boolean;
  budgetNote: string;
  travelTime: string;
  contactPhone: string;
  tags: string[];
  confidence: ConfidenceLevel;
  isNotAPlace: boolean;
  reviewReason: string;
  screenshotKind?: ScreenshotKind;
}

export interface GeminiMultiExtractionResult {
  screenshotKind: ScreenshotKind;
  instagramHandle: string;
  summaryTitle: string;
  places: GeminiPlaceExtraction[];
}

const VALID_CATEGORIES = new Set<Category>([
  'restaurant',
  'cafe',
  'market',
  'temple',
  'playzone',
  'activity',
  'nature',
  'nightlife',
  'shopping',
  'other',
]);

const VALID_SCREENSHOT_KINDS = new Set<ScreenshotKind>([
  'single_place',
  'list_post',
  'map_infographic',
  'decision_matrix',
  'not_a_place',
]);

const VALID_BUCKETS = new Set<DistanceBucket>(['local', 'nearby', 'far', 'unknown']);

const VALID_CONFIDENCE = new Set<ConfidenceLevel>(['high', 'medium', 'low']);

const PLACE_ITEM_SCHEMA = {
  type: 'OBJECT',
  properties: {
    placeName: {
      type: 'STRING',
      description: 'Official or clear name of this place/destination/activity.',
    },
    category: {
      type: 'STRING',
      enum: [
        'restaurant',
        'cafe',
        'market',
        'temple',
        'playzone',
        'activity',
        'nature',
        'nightlife',
        'shopping',
        'other',
      ],
    },
    area: {
      type: 'STRING',
      description: 'Neighborhood, locality, district, or road if shown. Empty string if unknown.',
    },
    city: {
      type: 'STRING',
      description: 'City or town name (e.g., Bengaluru, Mysuru, Munnar, Pondicherry, Varkala).',
    },
    distanceBucket: {
      type: 'STRING',
      enum: ['local', 'nearby', 'far', 'unknown'],
    },
    estimatedDistanceKm: {
      type: 'NUMBER',
      nullable: true,
      description: 'Exact distance in km from home city if shown (e.g., "60-65 km" -> 62), or approximate if known.',
    },
    lat: {
      type: 'NUMBER',
      nullable: true,
      description: 'Approximate latitude if confident about this place, otherwise null.',
    },
    lng: {
      type: 'NUMBER',
      nullable: true,
      description: 'Approximate longitude if confident about this place, otherwise null.',
    },
    mustTry: {
      type: 'STRING',
      description: 'Highlights, dishes, activities, pricing breakdown, escape style, or note (max 220 chars).',
    },
    priceTier: {
      type: 'STRING',
      nullable: true,
      enum: ['₹', '₹₹', '₹₹₹'],
      description: 'Budget estimate if known (₹, ₹₹, or ₹₹₹), otherwise null.',
    },
    isFree: {
      type: 'BOOLEAN',
      description: 'True if explicitly marked FREE / ₹0 / free entry.',
    },
    budgetNote: {
      type: 'STRING',
      description: 'Exact price/budget string if shown (e.g., "FREE", "₹299–₹699", "₹12,000"). Empty string otherwise.',
    },
    travelTime: {
      type: 'STRING',
      description: 'Travel time if shown (e.g., "4–5 hrs", "10 hrs", "6–7 hrs"). Empty string otherwise.',
    },
    contactPhone: {
      type: 'STRING',
      description: 'Phone/WhatsApp number if shown on a single-place reel/ad. Empty string otherwise.',
    },
    bestTime: {
      type: 'STRING',
      description: 'Best time to visit if mentioned (e.g., Sunrise, 6 AM, Saturday morning, Monsoon).',
    },
    closedDays: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: 'Closed weekdays if mentioned (e.g., ["Monday"]).',
    },
    openWindow: {
      type: 'STRING',
      description: 'Specific operating/free window if mentioned (e.g., "Free every Tuesday", "5:30–11 AM", "Weekdays only").',
    },
    tags: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description: 'Up to 4 short lowercase tags (e.g., free, trek, sunrise, karting, heritage, budget, solo).',
    },
    confidence: {
      type: 'STRING',
      enum: ['high', 'medium', 'low'],
    },
    reviewReason: {
      type: 'STRING',
    },
  },
  required: ['placeName', 'category', 'area', 'city', 'distanceBucket', 'mustTry', 'isFree', 'tags', 'confidence'],
};

const MULTI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    screenshotKind: {
      type: 'STRING',
      enum: ['single_place', 'list_post', 'map_infographic', 'decision_matrix', 'not_a_place'],
      description: 'Type of Instagram screenshot.',
    },
    instagramHandle: {
      type: 'STRING',
      description: 'Creator or venue @handle visible in the screenshot (with @), or empty string.',
    },
    summaryTitle: {
      type: 'STRING',
      description: 'Short title describing the post (e.g., "20 One-Day Trips from Bengaluru", "Velocity Go-Karting").',
    },
    places: {
      type: 'ARRAY',
      description: 'ALL distinct places/destinations/named experiences visible in the screenshot (up to 30 items!). Empty array only if not_a_place.',
      items: PLACE_ITEM_SCHEMA,
    },
  },
  required: ['screenshotKind', 'instagramHandle', 'summaryTitle', 'places'],
};

function buildMultiPrompt(settings: AppSettings): string {
  return `You are analyzing a screenshot from Instagram (Reel, carousel poster, caption dump, map infographic, or comparison table) to extract EVERY place, destination, or experience to visit.

User's home city: ${settings.homeCity} (lat ${settings.homeLat}, lng ${settings.homeLng}).
Distance classification relative to ${settings.homeCity}:
- "local": Inside ${settings.homeCity} city/metro (within ${settings.localMaxKm} km, e.g., Cubbon Park, Indiranagar, KR Market, Bannerghatta, Turahalli, Hoskote, Blossoms, Sankey Tank).
- "nearby": One-day trip / short drive (${settings.localMaxKm + 1}–${settings.nearbyMaxKm} km, e.g., Nandi Hills 60 km, Savandurga 60 km, Skandagiri 60 km, Shivanasamudra 125 km, Lepakshi 120 km, Devarayanadurga 70 km, Ramanagara 50 km, Bheemeshwari 100 km).
- "far": Weekend getaway or longer travel (over ${settings.nearbyMaxKm} km, e.g., Munnar, Pondicherry, Varkala, Chikmagalur, Gokarna, Coorg, Goa, Shettihalli 200 km).
- "unknown": Cannot tell location or distance.

FIRST, classify screenshotKind:
- "single_place": One specific venue/reel/ad (e.g., a go-karting track, café, restaurant, temple). Extract its FULL pricing tiers into budgetNote & mustTry, address into area, and phone number into contactPhone!
- "list_post": A numbered poster, caption dump, or "things to do" checklist (e.g., "20 One-Day Trips", "25 FREE experiences", "Top 15 things to do"). EXTRACT EVERY SINGLE ITEM (up to 30!) — do NOT stop at the first one!
- "map_infographic": An illustrated radial map with pin labels & distance rings (e.g., "Weekend escapes within 150 km"). Read EVERY pinned label and its km distance!
- "decision_matrix": A comparison table with Style, Destination, Budget, Travel Time (e.g., "Munnar | ₹12,000 | 10 Hours"). Put Budget into budgetNote, Travel Time into travelTime, and Escape Style into mustTry/tags!
- "not_a_place": Memes, quotes, or purely generic tips with zero real places.

Categories:
- "restaurant": Dining, street food, biryani, dosa, darshini, food streets, thalis.
- "cafe": Coffee shops, filter coffee spots, matcha, dessert cafés, café hopping.
- "market": Street markets, flower markets (KR Market), flea markets, bazaars.
- "temple": Temples, churches (St. Mary's Basilica, Shettihalli), shrines, spiritual sites.
- "playzone": Go-karting, bowling, Wonderla, arcade, board games, trampoline, adventure parks.
- "activity": Museums (MAP, NGMA, NIMHANS), libraries, bookstores (Blossoms), planetarium, art galleries, pottery/workshops, heritage walks, open mics, reading meetups (Cubbon Reads), cultural centers (BIC, Alliance Française, Goethe-Institut, Atta Galatta).
- "nature": Forests, hills, treks, lakes (Sankey Tank, Ulsoor), waterfalls (Chunchi, Bharachukki, Shivanasamudra), parks (Cubbon, Lalbagh), dams, beaches, national parks, forts, weekend trips.
- "nightlife": Pubs, microbreweries, rooftop bars, pub crawls, clubs.
- "shopping": Street shopping (MG Road, Commercial Street, Jayanagar 4th Block, Chickpete, Avenue Road), thrift stores, malls.
- "other": Anything else interesting (like T2 Hanging Gardens, Jakkur Aerodrome perimeter view).

IMPORTANT RULES:
1. For list screenshots with 10, 15, 20, or 25 numbered items, return ALL concrete places/named experiences in the \`places\` array (up to 30). Skip purely abstract lines like "write a letter" or "say yes to a plan" that aren't visitable places or specific experiences.
2. Parse EXACT distances from text (e.g., "60-65 km" → 62, "20 km" → 20, "Around 135 km" → 135).
3. If an item says "FREE", "0 rupees", or "free entry", set isFree: true and budgetNote: "FREE" (and mention any condition like "Free every Tuesday" in openWindow!).
4. Do NOT invent coordinates if you are unsure; return null. Well-known Karnataka/South India landmarks can have approximate lat/lng.
5. Keep each mustTry concise and genuinely useful (dishes, vibe, pricing tiers, or why to visit).
Return valid JSON matching the schema.`;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        },
        { once: true }
      );
    }
  });
}

function sanitizeExtraction(
  raw: Record<string, unknown>,
  settings: AppSettings
): GeminiPlaceExtraction {
  const categoryRaw = String(raw.category ?? 'other').toLowerCase() as Category;
  const category: Category = VALID_CATEGORIES.has(categoryRaw) ? categoryRaw : 'other';

  const lat =
    typeof raw.lat === 'number' && Number.isFinite(raw.lat) && raw.lat >= -90 && raw.lat <= 90
      ? raw.lat
      : null;
  const lng =
    typeof raw.lng === 'number' && Number.isFinite(raw.lng) && raw.lng >= -180 && raw.lng <= 180
      ? raw.lng
      : null;

  let estimatedDistanceKm: number | null =
    typeof raw.estimatedDistanceKm === 'number' &&
    Number.isFinite(raw.estimatedDistanceKm) &&
    raw.estimatedDistanceKm >= 0
      ? Math.round(raw.estimatedDistanceKm)
      : null;

  if (lat !== null && lng !== null && estimatedDistanceKm === null) {
    estimatedDistanceKm = haversineKm(settings.homeLat, settings.homeLng, lat, lng);
  }

  let distanceBucket: DistanceBucket = VALID_BUCKETS.has(raw.distanceBucket as DistanceBucket)
    ? (raw.distanceBucket as DistanceBucket)
    : 'unknown';

  // Always classify consistently from exact km distance when present
  if (estimatedDistanceKm !== null) {
    if (estimatedDistanceKm <= settings.localMaxKm) distanceBucket = 'local';
    else if (estimatedDistanceKm <= settings.nearbyMaxKm) distanceBucket = 'nearby';
    else distanceBucket = 'far';
  }

  const confidenceRaw = String(raw.confidence ?? 'medium').toLowerCase() as ConfidenceLevel;
  const confidence: ConfidenceLevel = VALID_CONFIDENCE.has(confidenceRaw)
    ? confidenceRaw
    : 'medium';

  const priceRaw = String(raw.priceTier ?? '');
  const priceTier: PriceTier =
    priceRaw === '₹' || priceRaw === '₹₹' || priceRaw === '₹₹₹' ? priceRaw : '';

  const tags = Array.isArray(raw.tags)
    ? raw.tags
        .map((t) => String(t).trim().toLowerCase().replace(/^#/, ''))
        .filter(Boolean)
        .slice(0, 5)
    : [];

  let instagramHandle = String(raw.instagramHandle ?? '').trim();
  if (instagramHandle && !instagramHandle.startsWith('@')) {
    instagramHandle = `@${instagramHandle}`;
  }

  const isFree = Boolean(raw.isFree) || String(raw.budgetNote ?? '').toUpperCase() === 'FREE';
  const budgetNote = String(raw.budgetNote ?? '').trim() || (isFree ? 'FREE' : '');
  const travelTime = String(raw.travelTime ?? '').trim();
  const contactPhone = String(raw.contactPhone ?? '').trim();
  const placeName = String(raw.placeName ?? '').trim() || 'Unknown Place';
  const area = String(raw.area ?? '').trim();
  const city = String(raw.city ?? '').trim();
  const isNotAPlace = Boolean(raw.isNotAPlace);

  let reviewReason = String(raw.reviewReason ?? '').trim();
  if (!reviewReason) {
    if (isNotAPlace) reviewReason = 'Might not be a place to visit';
    else if (confidence === 'low') reviewReason = 'Low AI confidence — please double-check';
    else if (distanceBucket === 'unknown') reviewReason = 'Location/distance could not be determined';
  }

  return {
    placeName,
    category,
    distanceBucket,
    area,
    city,
    estimatedDistanceKm,
    lat,
    lng,
    instagramHandle,
    mustTry: String(raw.mustTry ?? '').trim().slice(0, 260),
    priceTier,
    bestTime: String(raw.bestTime ?? '').trim().slice(0, 60),
    closedDays: Array.isArray(raw.closedDays)
      ? raw.closedDays.map((d) => String(d).trim()).filter(Boolean).slice(0, 4)
      : [],
    openWindow: String(raw.openWindow ?? '').trim().slice(0, 80),
    isFree,
    budgetNote,
    travelTime,
    contactPhone,
    tags: isFree && !tags.includes('free') ? ['free', ...tags].slice(0, 5) : tags,
    confidence,
    isNotAPlace,
    reviewReason,
  };
}

export class GeminiApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/**
 * Multi-place Vision extractor: handles single reels/ads, 20-item posters,
 * radial map infographics, decision matrices, and free-things caption dumps!
 */
export async function analyzeScreenshotMultiWithGemini(
  imageBlob: Blob,
  mimeType: string,
  settings: AppSettings,
  signal?: AbortSignal
): Promise<GeminiMultiExtractionResult> {
  const apiKey = settings.geminiApiKey.trim();
  const model = settings.geminiModel.trim() || 'gemini-3.8-flash';
  const base64 = await blobToBase64(imageBlob);

  const body = {
    contents: [
      {
        parts: [
          { text: buildMultiPrompt(settings) },
          {
            inline_data: {
              mime_type: mimeType || 'image/jpeg',
              data: base64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
      responseSchema: MULTI_RESPONSE_SCHEMA,
      maxOutputTokens: 8192,
    },
  };

  const parseMulti = (rawText: string): GeminiMultiExtractionResult => {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const rawKind = String(parsed.screenshotKind ?? 'single_place').toLowerCase() as ScreenshotKind;
    const screenshotKind: ScreenshotKind = VALID_SCREENSHOT_KINDS.has(rawKind)
      ? rawKind
      : 'single_place';
    let igHandle = String(parsed.instagramHandle ?? '').trim();
    if (igHandle && !igHandle.startsWith('@')) igHandle = `@${igHandle}`;
    const summaryTitle = String(parsed.summaryTitle ?? '').trim();
    const rawList = Array.isArray(parsed.places) ? parsed.places : [];
    const places = rawList
      .map((item) => {
        const sanitized = sanitizeExtraction(
          { ...(item as Record<string, unknown>), instagramHandle: igHandle },
          settings
        );
        return { ...sanitized, screenshotKind };
      })
      .filter((p) => p.placeName && p.placeName !== 'Unknown Place');

    return { screenshotKind, instagramHandle: igHandle, summaryTitle, places };
  };

  // Prefer secure server-side proxy when no custom browser key is provided
  if (!apiKey) {
    const token = await getNeonAccessToken();
    if (!token) {
      throw new GeminiApiError('Sign in under Account & Settings to unlock SpotShelf AI.', 401);
    }
    const proxied = await callServerGemini(model, body, signal);
    if (!proxied.ok || !proxied.data) {
      throw new GeminiApiError(proxied.error || 'AI service temporarily unavailable.', proxied.status);
    }
    const candidates = proxied.data.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
    const textPart = candidates?.[0]?.content?.parts?.[0]?.text;
    if (!textPart) throw new GeminiApiError('Empty AI response.', 502);
    return parseMulti(textPart);
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const maxAttempts = 4;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal,
      });

      if (res.status === 429 || res.status === 503 || res.status === 500) {
        const delayMs = Math.min(20000, 1500 * Math.pow(2, attempt) + Math.random() * 500);
        if (attempt < maxAttempts - 1) {
          await sleep(delayMs, signal);
          continue;
        }
        throw new GeminiApiError('AI service is busy right now. Please try again.', res.status);
      }

      if (!res.ok) {
        let msg = `AI error (${res.status})`;
        try {
          const errJson = await res.json();
          if (errJson?.error?.message) msg = errJson.error.message;
        } catch {
          // ignore
        }
        throw new GeminiApiError(msg, res.status);
      }

      const data = await res.json();
      const textPart: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!textPart) throw new GeminiApiError('Model returned an empty response', 502);
      return parseMulti(textPart);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      if (err instanceof GeminiApiError && err.status !== 429 && err.status < 500) throw err;
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxAttempts - 1) await sleep(1500 * Math.pow(2, attempt), signal);
    }
  }
  throw lastError ?? new Error('Failed to analyze screenshot');
}

export async function analyzeScreenshotWithGemini(
  imageBlob: Blob,
  mimeType: string,
  settings: AppSettings,
  signal?: AbortSignal
): Promise<GeminiPlaceExtraction> {
  const result = await analyzeScreenshotMultiWithGemini(imageBlob, mimeType, settings, signal);
  if (result.places.length > 0) return result.places[0];
  return sanitizeExtraction(
    {
      placeName: result.summaryTitle || 'Not a Place',
      isNotAPlace: result.screenshotKind === 'not_a_place',
      confidence: 'low',
      reviewReason: 'No concrete place detected in this screenshot.',
    },
    settings
  );
}

export interface GeminiModelOption {
  id: string;
  displayName: string;
}

export async function fetchAvailableGeminiModels(
  apiKey: string
): Promise<GeminiModelOption[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return [];
  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
    {
      headers: { 'x-goog-api-key': cleanKey },
    }
  );
  if (!res.ok) {
    throw new Error(`Could not list models (${res.status}). Check your API key.`);
  }
  const data = await res.json();
  const models: GeminiModelOption[] = [];
  for (const m of data?.models ?? []) {
    const methods: string[] = m?.supportedGenerationMethods ?? [];
    if (!methods.includes('generateContent')) continue;
    const rawName: string = m?.name ?? '';
    const id = rawName.replace(/^models\//, '');
    if (!id.includes('gemini')) continue;
    // Skip embedding/aqa/imagen/tts/live-only variants
    if (/(embedding|aqa|tts|imagen|veo|audio|robotics)/i.test(id)) continue;
    models.push({
      id,
      displayName: m?.displayName || id,
    });
  }
  // Prefer flash models near the top
  return models.sort((a, b) => {
    const score = (id: string) =>
      id === 'gemini-3.8-flash'
        ? 0
        : id.includes('flash') && !id.includes('lite')
        ? 1
        : id.includes('flash')
        ? 2
        : id.includes('pro')
        ? 3
        : 4;
    return score(a.id) - score(b.id) || b.id.localeCompare(a.id);
  });
}

export async function testGeminiConnection(
  apiKey: string,
  model: string
): Promise<{ ok: boolean; message: string }> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return { ok: false, message: 'Enter an API key first.' };
  const targetModel = model.trim() || 'gemini-3.8-flash';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      targetModel
    )}:generateContent`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'Reply with just: OK' }] }],
        generationConfig: { maxOutputTokens: 10 },
      }),
    }
  );
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const json = await res.json();
      if (json?.error?.message) msg = json.error.message;
    } catch {
      // ignore
    }
    return { ok: false, message: msg };
  }
  return { ok: true, message: `Connected to ${targetModel}!` };
}
