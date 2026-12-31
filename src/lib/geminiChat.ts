import type {
  AppSettings,
  Category,
  ChatMessage,
  DistanceBucket,
  ItineraryPlan,
  PlaceRecord,
  PriceTier,
  SuggestedNewPlace,
} from '../types';
import { CATEGORY_MAP } from '../types';
import type { GeminiPlaceExtraction } from './gemini';
import { GeminiApiError } from './gemini';
import { haversineKm } from './imageUtils';
import { getNeonAccessToken } from './neonAuth';
import { callServerGemini } from './neonSync';
import { getTimeContext, type LiveWeather } from './weather';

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
const VALID_BUCKETS = new Set<DistanceBucket>(['local', 'nearby', 'far', 'unknown']);

/**
 * Extracts a clean search name from a pasted Google Maps link if possible.
 */
export function parsePlaceQueryInput(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const placeMatch = url.pathname.match(/\/maps\/place\/([^/]+)/i);
    if (placeMatch?.[1]) {
      return decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
    }
    const q = url.searchParams.get('query') || url.searchParams.get('q');
    if (q) return decodeURIComponent(q.replace(/\+/g, ' '));
  } catch {
    // keep raw
  }
  return trimmed;
}

export async function lookupPlaceByTextWithGemini(
  input: string,
  settings: AppSettings
): Promise<GeminiPlaceExtraction> {
  const apiKey = settings.geminiApiKey.trim();
  const cleanQuery = parsePlaceQueryInput(input);
  const model = settings.geminiModel.trim() || 'gemini-3.8-flash';

  const prompt = `Identify this place from the user's text or link and return structured JSON.
Input: "${cleanQuery}"
User home city: ${settings.homeCity} (lat ${settings.homeLat}, lng ${settings.homeLng}).
Distance buckets from ${settings.homeCity}:
- "local": within ${settings.localMaxKm} km (inside city)
- "nearby": ${settings.localMaxKm + 1}–${settings.nearbyMaxKm} km (day trip)
- "far": over ${settings.nearbyMaxKm} km (weekend / travel trip)
- "unknown": unsure

Categories: restaurant, cafe, market, temple, playzone, nature, nightlife, shopping, other.
Fill lat/lng ONLY if you are confident about the coordinates; otherwise return null.`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          placeName: { type: 'STRING' },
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
          area: { type: 'STRING' },
          city: { type: 'STRING' },
          distanceBucket: {
            type: 'STRING',
            enum: ['local', 'nearby', 'far', 'unknown'],
          },
          estimatedDistanceKm: { type: 'NUMBER', nullable: true },
          lat: { type: 'NUMBER', nullable: true },
          lng: { type: 'NUMBER', nullable: true },
          mustTry: { type: 'STRING' },
          priceTier: { type: 'STRING', nullable: true, enum: ['₹', '₹₹', '₹₹₹'] },
          bestTime: { type: 'STRING' },
          closedDays: { type: 'ARRAY', items: { type: 'STRING' } },
          openWindow: { type: 'STRING' },
          tags: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['placeName', 'category', 'area', 'city', 'distanceBucket', 'mustTry', 'tags'],
      },
    },
  };

  let data: Record<string, unknown>;
  if (!apiKey) {
    const proxied = await callServerGemini(model, payload);
    if (!proxied.ok || !proxied.data) {
      throw new GeminiApiError(proxied.error || 'Sign in under Account & Settings to use AI Auto-Fill.', proxied.status);
    }
    data = proxied.data;
  } else {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let msg = `AI error (${res.status})`;
      try {
        const json = await res.json();
        if (json?.error?.message) msg = json.error.message;
      } catch {
        // ignore
      }
      throw new GeminiApiError(msg, res.status);
    }
    data = (await res.json()) as Record<string, unknown>;
  }

  const candidates = data?.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
  const text = candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Model returned an empty response.');
  const raw = JSON.parse(text) as Record<string, unknown>;

  const lat =
    typeof raw.lat === 'number' && Number.isFinite(raw.lat) ? raw.lat : null;
  const lng =
    typeof raw.lng === 'number' && Number.isFinite(raw.lng) ? raw.lng : null;
  let estimatedDistanceKm =
    typeof raw.estimatedDistanceKm === 'number' && Number.isFinite(raw.estimatedDistanceKm)
      ? Math.round(raw.estimatedDistanceKm)
      : null;
  if (lat !== null && lng !== null && estimatedDistanceKm === null) {
    estimatedDistanceKm = haversineKm(settings.homeLat, settings.homeLng, lat, lng);
  }

  const catRaw = String(raw.category ?? 'other').toLowerCase() as Category;
  const distRaw = String(raw.distanceBucket ?? 'unknown').toLowerCase() as DistanceBucket;
  const priceRaw = String(raw.priceTier ?? '');

  return {
    placeName: String(raw.placeName ?? cleanQuery).trim() || cleanQuery,
    category: VALID_CATEGORIES.has(catRaw) ? catRaw : 'other',
    distanceBucket: VALID_BUCKETS.has(distRaw) ? distRaw : 'unknown',
    area: String(raw.area ?? '').trim(),
    city: String(raw.city ?? settings.homeCity).trim(),
    estimatedDistanceKm,
    lat,
    lng,
    instagramHandle: '',
    mustTry: String(raw.mustTry ?? '').trim().slice(0, 260),
    priceTier:
      priceRaw === '₹' || priceRaw === '₹₹' || priceRaw === '₹₹₹'
        ? (priceRaw as PriceTier)
        : '',
    bestTime: String(raw.bestTime ?? '').trim().slice(0, 60),
    closedDays: Array.isArray(raw.closedDays)
      ? raw.closedDays.map((d) => String(d).trim()).filter(Boolean).slice(0, 4)
      : [],
    openWindow: String(raw.openWindow ?? '').trim().slice(0, 80),
    isFree: Boolean(raw.isFree),
    budgetNote: String(raw.budgetNote ?? '').trim(),
    travelTime: String(raw.travelTime ?? '').trim(),
    contactPhone: String(raw.contactPhone ?? '').trim(),
    tags: Array.isArray(raw.tags)
      ? raw.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 5)
      : [],
    confidence: 'high',
    isNotAPlace: false,
    reviewReason: '',
  };
}

export interface ConciergeReply {
  text: string;
  recommendedPlaceIds: string[];
  newSuggestions: SuggestedNewPlace[];
  isLocalFallback?: boolean;
}

/**
 * Smart offline / no-API-key fallback so the mood & weather assistant still
 * recommends real spots from the user's shelf immediately.
 */
export function localMoodRecommend(
  query: string,
  places: PlaceRecord[],
  weather: LiveWeather | null
): ConciergeReply {
  const q = query.toLowerCase();
  const valid = places.filter((p) => !p.isNotAPlace);
  if (valid.length === 0) {
    return {
      text: "Your shelf is empty right now! Add a few screenshots or click **+ Add Place** — or load the demo spots to test mood recommendations.",
      recommendedPlaceIds: [],
      newSuggestions: [],
      isLocalFallback: true,
    };
  }

  const scored = valid.map((p) => {
    let score = 0;
    if (p.status === 'want') score += 1.5;
    if (p.favorite) score += 1.2;
    const hay = [p.placeName, p.category, p.area, p.city, p.mustTry, p.bestTime, ...p.tags]
      .join(' ')
      .toLowerCase();

    // Weather-aware boost
    if (weather?.isRainy) {
      if (p.category === 'cafe' || p.category === 'restaurant' || p.category === 'playzone')
        score += 3;
      if (p.category === 'nature') score -= 1.5;
    } else if (weather?.isHot) {
      if (p.category === 'cafe' || p.category === 'playzone' || p.category === 'shopping')
        score += 2;
    } else if (weather && !weather.isRainy && !weather.isHot) {
      if (p.category === 'nature' || p.category === 'market' || p.category === 'temple')
        score += 1.5;
    }

    // Mood keyword matching
    const boosts: [string[], (pl: PlaceRecord) => number][] = [
      [['rain', 'cozy', 'chai', 'coffee', 'work', 'quiet', 'read'], (pl) => (pl.category === 'cafe' ? 5 : hay.includes('coffee') ? 3 : 0)],
      [['hungry', 'food', 'eat', 'dinner', 'lunch', 'brunch', 'craving', 'dosa', 'biryani'], (pl) => (pl.category === 'restaurant' ? 5 : pl.category === 'cafe' ? 2 : 0)],
      [['peace', 'temple', 'calm', 'spiritual', 'morning', 'prayer'], (pl) => (pl.category === 'temple' ? 6 : pl.category === 'nature' ? 2 : 0)],
      [['fun', 'friends', 'gang', 'game', 'bowling', 'arcade', 'play'], (pl) => (pl.category === 'playzone' ? 6 : pl.category === 'nightlife' ? 3 : 0)],
      [['trip', 'weekend', 'escape', 'drive', 'sunset', 'sunrise', 'nature', 'trek', 'beach', 'hills'], (pl) => (pl.category === 'nature' ? 5 : pl.distanceBucket !== 'local' ? 3 : 0)],
      [['near', 'close', 'blr', 'bangalore', 'quick'], (pl) => (pl.distanceBucket === 'local' ? 3 : -2)],
      [['far', 'getaway', 'vacation', 'long'], (pl) => (pl.distanceBucket === 'far' ? 5 : pl.distanceBucket === 'nearby' ? 2 : -1)],
      [['market', 'shop', 'street', 'thrift', 'flower', 'bazaar'], (pl) => (pl.category === 'market' || pl.category === 'shopping' ? 5 : 0)],
      [['party', 'night', 'drink', 'pub', 'brewery', 'date'], (pl) => (pl.category === 'nightlife' ? 5 : pl.category === 'cafe' ? 2 : 0)],
      [['budget', 'cheap', 'affordable'], (pl) => (pl.priceTier === '₹' ? 4 : pl.priceTier === '₹₹' ? 1 : -1)],
    ];
    for (const [words, fn] of boosts) {
      if (words.some((w) => q.includes(w))) score += fn(p);
    }

    // Direct word hits
    for (const token of q.split(/\s+/).filter((t) => t.length > 2)) {
      if (hay.includes(token)) score += 2.5;
    }

    return { place: p, score };
  });

  const picks = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => s.place);

  const weatherNote = weather
    ? `With ${weather.tempC}°C (${weather.condition.toLowerCase()}) in ${weather.locationLabel}, `
    : '';

  const intro = picks.length > 0
    ? `${weatherNote}here are my top quick picks from your saved shelf based on your vibe:`
    : 'I could not find a strong match on your shelf yet.';

  return {
    text: `${intro}\n\n*(Smart local match — add your Gemini API key in Settings for full conversational advice, itineraries, and fresh spot ideas!)*`,
    recommendedPlaceIds: picks.map((p) => p.id),
    newSuggestions: [],
    isLocalFallback: true,
  };
}

export async function askPlaceConcierge(
  question: string,
  places: PlaceRecord[],
  weather: LiveWeather | null,
  history: ChatMessage[],
  settings: AppSettings
): Promise<ConciergeReply> {
  const apiKey = settings.geminiApiKey.trim();
  const token = !apiKey ? await getNeonAccessToken() : null;
  if (!apiKey && !token) {
    return localMoodRecommend(question, places, weather);
  }

  const validPlaces = places.filter((p) => !p.isNotAPlace);
  const shelfSummary = validPlaces.slice(0, 180).map((p) => ({
    id: p.id,
    name: p.placeName,
    cat: CATEGORY_MAP[p.category]?.label ?? p.category,
    dist: p.distanceBucket,
    km: p.estimatedDistanceKm,
    area: p.area,
    city: p.city,
    try: p.mustTry.slice(0, 90),
    tags: p.tags,
    price: p.priceTier,
    best: p.bestTime,
    visited: p.status === 'visited',
    fav: p.favorite,
  }));

  const recentTurns = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
    .join('\n');

  const weatherContext = weather
    ? `${weather.tempC}°C (feels like ${weather.apparentC}°C), ${weather.condition}, wind ${weather.windKmh} km/h in ${weather.locationLabel}`
    : `Live weather unavailable; assume typical weather for ${settings.homeCity}`;

  const systemPrompt = `You are SpotShelf Concierge — a warm, witty, street-smart local hangout & travel buddy for someone based in ${settings.homeCity}.
Current time: ${getTimeContext()}
Live weather: ${weatherContext}

The user has saved the following places from Instagram reels on their shelf (JSON):
${JSON.stringify(shelfSummary)}

Your job:
1. Recommend the BEST 2–4 spots from their saved shelf matching their mood, weather, time of day, budget, group, or location.
   - Always prefer unvisited spots unless they specifically ask to revisit or ask about favorites.
   - Explain briefly *why* each spot fits right now (weather, vibe, timing, dishes).
   - Put the exact "id" values of every shelf spot you recommend inside "recommendedPlaceIds".
2. If their shelf has few or no great matches for what they asked (or they ask for fresh ideas), include 1–2 genuinely great real-world suggestions in ${settings.homeCity} (or nearby/far as appropriate) inside "newSuggestions" so they can save them with 1 click!
3. Keep your reply concise, friendly, practical, and easy to scan (short paragraphs or bullet points, no giant walls of text). Mention weather/time naturally when relevant.
4. Never hallucinate IDs — only use exact "id" values present in the saved shelf JSON above.

Recent conversation:
${recentTurns || '(Start of chat)'}

User now asks: "${question}"`;

  const model = settings.geminiModel.trim() || 'gemini-3.8-flash';
  const payload = {
    contents: [{ parts: [{ text: systemPrompt }] }],
    generationConfig: {
      temperature: 0.55,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          reply: {
            type: 'STRING',
            description: 'Friendly, concise conversational recommendation text.',
          },
          recommendedPlaceIds: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: 'Exact IDs from the user saved shelf JSON.',
          },
          newSuggestions: {
            type: 'ARRAY',
            description: '0 to 2 fresh real-world places NOT already on the user shelf.',
            items: {
              type: 'OBJECT',
              properties: {
                placeName: { type: 'STRING' },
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
                distanceBucket: {
                  type: 'STRING',
                  enum: ['local', 'nearby', 'far', 'unknown'],
                },
                area: { type: 'STRING' },
                city: { type: 'STRING' },
                mustTry: { type: 'STRING' },
                priceTier: { type: 'STRING', nullable: true, enum: ['₹', '₹₹', '₹₹₹'] },
                bestTime: { type: 'STRING' },
                tags: { type: 'ARRAY', items: { type: 'STRING' } },
              },
              required: ['placeName', 'category', 'distanceBucket', 'area', 'city', 'mustTry'],
            },
          },
        },
        required: ['reply', 'recommendedPlaceIds', 'newSuggestions'],
      },
    },
  };

  let data: Record<string, unknown>;
  if (!apiKey) {
    const proxied = await callServerGemini(model, payload);
    if (!proxied.ok || !proxied.data) {
      return localMoodRecommend(question, places, weather);
    }
    data = proxied.data;
  } else {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let msg = `AI error (${res.status})`;
      try {
        const json = await res.json();
        if (json?.error?.message) msg = json.error.message;
      } catch {
        // ignore
      }
      throw new GeminiApiError(msg, res.status);
    }
    data = (await res.json()) as Record<string, unknown>;
  }

  const candidates = data?.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
  const textPart = candidates?.[0]?.content?.parts?.[0]?.text;
  if (!textPart) throw new Error('Model returned an empty response.');
  const parsed = JSON.parse(textPart) as {
    reply?: string;
    recommendedPlaceIds?: string[];
    newSuggestions?: SuggestedNewPlace[];
  };

  const validIds = new Set(validPlaces.map((p) => p.id));
  const recommendedPlaceIds = (parsed.recommendedPlaceIds ?? []).filter((id) =>
    validIds.has(id)
  );

  const newSuggestions: SuggestedNewPlace[] = (parsed.newSuggestions ?? [])
    .slice(0, 3)
    .map((s) => ({
      placeName: String(s.placeName ?? '').trim(),
      category: VALID_CATEGORIES.has(s.category) ? s.category : 'other',
      distanceBucket: VALID_BUCKETS.has(s.distanceBucket) ? s.distanceBucket : 'local',
      area: String(s.area ?? '').trim(),
      city: String(s.city ?? settings.homeCity).trim(),
      mustTry: String(s.mustTry ?? '').trim(),
      priceTier: (
        s.priceTier === '₹' || s.priceTier === '₹₹' || s.priceTier === '₹₹₹'
          ? s.priceTier
          : ''
      ) as PriceTier,
      bestTime: String(s.bestTime ?? '').trim(),
      tags: Array.isArray(s.tags) ? s.tags.slice(0, 4) : [],
    }))
    .filter((s) => s.placeName.length > 0);

  return {
    text: String(parsed.reply ?? '').trim() || 'Here are a few picks for you!',
    recommendedPlaceIds,
    newSuggestions,
  };
}

/**
 * Smart Day-Trip / Route Planner (#2):
 * Groups saved spots by proximity & vibe into a timed multi-stop itinerary.
 */
export async function generateDayItinerary(
  vibe: string,
  scope: 'local' | 'nearby' | 'far' | 'any',
  stopCount: number,
  places: PlaceRecord[],
  weather: LiveWeather | null,
  settings: AppSettings
): Promise<ItineraryPlan> {
  const pool = places.filter((p) => {
    if (p.isNotAPlace) return false;
    if (scope !== 'any' && p.distanceBucket !== scope) return false;
    return true;
  });

  if (pool.length === 0) {
    return {
      title: 'No matching spots yet',
      summary: 'Try picking "Any distance" or add a few more places in this range.',
      totalEstimate: '—',
      stops: [],
      isLocalFallback: true,
    };
  }

  const buildLocalPlan = (): ItineraryPlan => {
    const scored = pool
      .map((p) => {
        let s = p.status === 'want' ? 2 : 0;
        if (p.favorite) s += 1;
        const v = vibe.toLowerCase();
        if (v.includes('food') && (p.category === 'restaurant' || p.category === 'cafe')) s += 4;
        if (v.includes('chill') && (p.category === 'cafe' || p.category === 'nature')) s += 4;
        if (v.includes('friend') && (p.category === 'playzone' || p.category === 'nightlife' || p.category === 'restaurant')) s += 4;
        if (v.includes('temple') && (p.category === 'temple' || p.category === 'market' || p.category === 'restaurant')) s += 4;
        if (v.includes('weekend') && (p.category === 'nature' || p.distanceBucket !== 'local')) s += 4;
        return { p, s };
      })
      .sort((a, b) => b.s - a.s);

    // Order chosen stops by nearest neighbor when coordinates exist
    const picked: PlaceRecord[] = [scored[0].p];
    const remaining = scored.slice(1).map((x) => x.p);
    while (picked.length < Math.min(stopCount, pool.length) && remaining.length > 0) {
      const last = picked[picked.length - 1];
      let bestIdx = 0;
      if (last.lat !== null && last.lng !== null) {
        let bestDist = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const cand = remaining[i];
          if (cand.lat !== null && cand.lng !== null) {
            const d = haversineKm(last.lat, last.lng, cand.lat, cand.lng);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = i;
            }
          }
        }
      }
      picked.push(remaining.splice(bestIdx, 1)[0]);
    }

    const slots = ['8:30 AM', '11:00 AM', '1:30 PM', '4:30 PM', '7:30 PM'];
    return {
      title: `${vibe} Route`,
      summary: `A ${picked.length}-stop route ordered to minimize travel time from your saved ${
        scope === 'any' ? 'shelf' : scope === 'local' ? settings.homeCity : scope
      } spots.`,
      totalEstimate: picked.length <= 2 ? 'Half day' : picked.length === 3 ? '~5–6 hrs' : 'Full day',
      stops: picked.map((p, idx) => ({
        timeSlot: slots[idx] ?? `Stop ${idx + 1}`,
        placeId: p.id,
        note: p.mustTry || `Enjoy ${CATEGORY_MAP[p.category].label.toLowerCase()} vibes here.`,
        travelTip:
          idx === 0
            ? p.bestTime
              ? `Best time: ${p.bestTime}`
              : 'Great starting stop!'
            : (() => {
                const prev = picked[idx - 1];
                if (
                  prev.lat !== null &&
                  prev.lng !== null &&
                  p.lat !== null &&
                  p.lng !== null
                ) {
                  const km = haversineKm(prev.lat, prev.lng, p.lat, p.lng);
                  return `~${km} km from ${prev.placeName}`;
                }
                return p.area ? `Head to ${p.area}` : 'Next stop on your route';
              })(),
      })),
      isLocalFallback: true,
    };
  };

  const apiKey = settings.geminiApiKey.trim();
  const model = settings.geminiModel.trim() || 'gemini-3.8-flash';

  try {
    const compact = pool.slice(0, 120).map((p) => ({
      id: p.id,
      name: p.placeName,
      cat: p.category,
      area: p.area,
      city: p.city,
      dist: p.distanceBucket,
      lat: p.lat,
      lng: p.lng,
      try: p.mustTry.slice(0, 80),
      best: p.bestTime,
      closed: p.closedDays ?? [],
      open: p.openWindow ?? '',
    }));

    const prompt = `Build a smart, realistic ${stopCount}-stop day itinerary for "${vibe}" in ${settings.homeCity} (scope: ${scope}).
Current weather: ${weather ? `${weather.tempC}°C, ${weather.condition}` : 'Unknown'}.
Choose ONLY exact IDs from this saved shelf JSON and order them geographically + logically by time of day (avoiding any place closed today if noted):
${JSON.stringify(compact)}`;

    const payload = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            summary: { type: 'STRING' },
            totalEstimate: { type: 'STRING' },
            stops: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  timeSlot: { type: 'STRING' },
                  placeId: { type: 'STRING' },
                  note: { type: 'STRING' },
                  travelTip: { type: 'STRING' },
                },
                required: ['timeSlot', 'placeId', 'note', 'travelTip'],
              },
            },
          },
          required: ['title', 'summary', 'totalEstimate', 'stops'],
        },
      },
    };

    let data: Record<string, unknown>;
    if (!apiKey) {
      const proxied = await callServerGemini(model, payload);
      if (!proxied.ok || !proxied.data) return buildLocalPlan();
      data = proxied.data;
    } else {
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
        }
      );
      if (!res.ok) return buildLocalPlan();
      data = (await res.json()) as Record<string, unknown>;
    }
    const candidates = data?.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
    const text = candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return buildLocalPlan();
    const parsed = JSON.parse(text) as ItineraryPlan;
    const validIds = new Set(pool.map((p) => p.id));
    const filteredStops = (parsed.stops ?? []).filter((s) => validIds.has(s.placeId));
    if (filteredStops.length === 0) return buildLocalPlan();
    return {
      title: parsed.title || `${vibe} Route`,
      summary: parsed.summary || '',
      totalEstimate: parsed.totalEstimate || 'Half day',
      stops: filteredStops,
    };
  } catch {
    return buildLocalPlan();
  }
}
