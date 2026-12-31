import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  ListPlus,
  Loader2,
  LocateFixed,
  MapPin,
  MessageCircleHeart,
  Plus,
  Route,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  DISTANCE_MAP,
  type AppSettings,
  type ChatMessage,
  type ItineraryPlan,
  type PlaceRecord,
  type SuggestedNewPlace,
} from '../types';
import { askPlaceConcierge, generateDayItinerary } from '../lib/geminiChat';
import { buildGoogleMapsUrl, buildMultiStopRouteUrl } from '../lib/geocode';
import { fetchLiveWeather, getTimeContext, type LiveWeather } from '../lib/weather';

interface ConciergeChatViewProps {
  places: PlaceRecord[];
  thumbs: Map<string, string>;
  settings: AppSettings;
  hasAiAccess?: boolean;
  messages: ChatMessage[];
  onMessagesChange: (msgs: ChatMessage[]) => void;
  onOpenPlace: (place: PlaceRecord) => void;
  onSaveSuggestion: (s: SuggestedNewPlace) => Promise<void>;
  onSaveItineraryAsList: (title: string, placeIds: string[]) => Promise<void>;
  onOpenSettings: () => void;
}

const ROUTE_VIBES = [
  'Food Crawl',
  'Chill & Aesthetic',
  'Friends Fun Day',
  'Temple + Breakfast',
  'Full Weekend Trip',
];

const MOOD_CHIPS = [
  { label: 'Best pick right now', prompt: 'What is the best spot from my shelf to visit right now given the current weather and time?' },
  { label: 'Rainy / cozy vibe', prompt: 'Suggest cozy indoor spots or cafés for rainy weather' },
  { label: 'Hungry & iconic', prompt: 'I am hungry! Recommend the best food spot or café from my list' },
  { label: 'With friends', prompt: 'Where should I go with a group of friends for fun?' },
  { label: 'Peaceful break', prompt: 'I want somewhere calm and peaceful to unwind' },
  { label: 'Weekend getaway', prompt: 'Suggest a nearby day trip or faraway weekend getaway from my shelf' },
  { label: 'Budget outing', prompt: 'Give me great affordable / budget-friendly spots on my list' },
];

export function ConciergeChatView({
  places,
  thumbs,
  settings,
  hasAiAccess,
  messages,
  onMessagesChange,
  onOpenPlace,
  onSaveSuggestion,
  onSaveItineraryAsList,
  onOpenSettings,
}: ConciergeChatViewProps) {
  const [subMode, setSubMode] = useState<'chat' | 'route'>('chat');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [weather, setWeather] = useState<LiveWeather | null>(null);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [savedNames, setSavedNames] = useState<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement | null>(null);

  // Day-Trip Route Planner state
  const [routeVibe, setRouteVibe] = useState('Food Crawl');
  const [routeScope, setRouteScope] = useState<'local' | 'nearby' | 'far' | 'any'>('local');
  const [stopCount, setStopCount] = useState(3);
  const [planningRoute, setPlanningRoute] = useState(false);
  const [plan, setPlan] = useState<ItineraryPlan | null>(null);

  const handlePlanRoute = async () => {
    setPlanningRoute(true);
    const result = await generateDayItinerary(
      routeVibe,
      routeScope,
      stopCount,
      places,
      weather,
      settings
    );
    setPlan(result);
    setPlanningRoute(false);
  };

  const hasKey = hasAiAccess ?? settings.geminiApiKey.trim().length > 0;

  useEffect(() => {
    let cancelled = false;
    setLoadingWeather(true);
    fetchLiveWeather(settings.homeLat, settings.homeLng, settings.homeCity).then(
      (w) => {
        if (!cancelled) {
          setWeather(w);
          setLoadingWeather(false);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [settings.homeLat, settings.homeLng, settings.homeCity]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) return;
    setLoadingWeather(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const w = await fetchLiveWeather(
          pos.coords.latitude,
          pos.coords.longitude,
          'Your location'
        );
        if (w) setWeather(w);
        setLoadingWeather(false);
      },
      () => setLoadingWeather(false),
      { timeout: 7000 }
    );
  };

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || sending) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text: clean,
      createdAt: Date.now(),
    };
    const nextHistory = [...messages, userMsg];
    onMessagesChange(nextHistory);
    setInput('');
    setSending(true);

    try {
      const reply = await askPlaceConcierge(
        clean,
        places,
        weather,
        messages,
        settings
      );
      const aiMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        text: reply.text,
        recommendedPlaceIds: reply.recommendedPlaceIds,
        newSuggestions: reply.newSuggestions,
        createdAt: Date.now(),
        isLocalFallback: reply.isLocalFallback,
      };
      onMessagesChange([...nextHistory, aiMsg]);
    } catch (err) {
      const errMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        text: `Oops — ${
          err instanceof Error ? err.message : 'could not reach Gemini right now.'
        } Double-check your API key in Settings or try again.`,
        createdAt: Date.now(),
      };
      onMessagesChange([...nextHistory, errMsg]);
    }
    setSending(false);
  };

  const handleSaveNew = async (s: SuggestedNewPlace) => {
    await onSaveSuggestion(s);
    setSavedNames((prev) => new Set(prev).add(s.placeName.toLowerCase()));
  };

  const placesById = new Map(places.map((p) => [p.id, p]));

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      {/* Live weather & mood header card */}
      <div className="relative overflow-hidden rounded-3xl border border-[#E8E0D3] bg-gradient-to-br from-[#1E1B16] via-[#2A241D] to-[#3B2E24] p-5 text-white shadow-md sm:p-6">
        <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[#C8553D]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-10 left-10 h-32 w-32 rounded-full bg-[#2D5A43]/30 blur-2xl" />

        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-[#F9EAE5] backdrop-blur-sm">
              <Sparkles className="h-3.5 w-3.5 text-[#F2A68D]" />
              Smart Spot Concierge · {getTimeContext()}
            </div>
            <h2 className="font-display mt-2.5 text-2xl font-semibold tracking-tight sm:text-3xl">
              Where should you go right now?
            </h2>
            <p className="mt-1 max-w-lg text-xs leading-relaxed text-white/75 sm:text-sm">
              Tell me your mood, company, budget, or craving — I’ll pick the best spots
              from your {places.length} saved place{places.length === 1 ? '' : 's'} using
              live weather.
            </p>
          </div>

          {/* Live Weather pill */}
          <div className="flex items-center gap-2.5 rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5 backdrop-blur-md">
            {loadingWeather ? (
              <Loader2 className="h-5 w-5 animate-spin text-white/80" />
            ) : weather ? (
              <>
                <span className="text-3xl leading-none">{weather.emoji}</span>
                <div>
                  <div className="text-lg font-bold leading-none">
                    {weather.tempC}°C
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/80">
                    {weather.condition} · {weather.locationLabel}
                  </div>
                </div>
              </>
            ) : (
              <span className="text-xs text-white/70">Weather unavailable</span>
            )}
            <button
              type="button"
              onClick={handleUseMyLocation}
              title="Use current GPS location for weather"
              className="ml-1 flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white"
            >
              <LocateFixed className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mode switcher + quick mood chips */}
        <div className="relative mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-full border border-white/15 bg-black/25 p-1 backdrop-blur-sm">
            <button
              type="button"
              onClick={() => setSubMode('chat')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                subMode === 'chat'
                  ? 'bg-white text-[#1E1B16] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <MessageCircleHeart className="h-3.5 w-3.5" /> Mood Chat
            </button>
            <button
              type="button"
              onClick={() => setSubMode('route')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                subMode === 'route'
                  ? 'bg-white text-[#1E1B16] shadow-sm'
                  : 'text-white/80 hover:text-white'
              }`}
            >
              <Route className="h-3.5 w-3.5" /> Day Route Planner
            </button>
          </div>

          {subMode === 'chat' && (
            <div className="flex flex-wrap gap-1.5">
              {MOOD_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => sendMessage(chip.prompt)}
                  disabled={sending}
                  className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white/95 backdrop-blur-sm transition hover:bg-white/20 disabled:opacity-50"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {subMode === 'route' ? (
        <div className="space-y-4">
          {/* Route builder controls */}
          <div className="rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-5 shadow-sm space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Pick a Vibe
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ROUTE_VIBES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setRouteVibe(v)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        routeVibe === v
                          ? 'border-[#C8553D] bg-[#C8553D] text-white shadow-sm'
                          : 'border-[#E8E0D3] bg-[#FBF8F3] text-[#6B6358] hover:bg-[#F3EDE2]'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Stops ({stopCount})
                </label>
                <div className="flex gap-1.5">
                  {[2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setStopCount(n)}
                      className={`flex-1 rounded-xl border py-1.5 text-xs font-bold transition ${
                        stopCount === n
                          ? 'border-[#1E1B16] bg-[#1E1B16] text-white'
                          : 'border-[#E8E0D3] bg-white text-[#6B6358]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F0EAE0] pt-4">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['local', `In ${settings.homeCity.includes('Bengaluru') ? 'BLR' : settings.homeCity}`],
                    ['nearby', 'Nearby'],
                    ['far', 'Far Away'],
                    ['any', 'Any distance'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setRouteScope(val)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      routeScope === val
                        ? 'bg-[#2D5A43] text-white'
                        : 'bg-[#F3EDE2] text-[#6B6358]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handlePlanRoute}
                disabled={planningRoute || places.length === 0}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#C8553D] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#A6402B] disabled:opacity-45"
              >
                {planningRoute ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Building route…
                  </>
                ) : (
                  <>
                    <Route className="h-3.5 w-3.5" /> Generate Route
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Generated itinerary timeline */}
          {plan && (
            <div className="rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-5 shadow-sm sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="rounded-full bg-[#E6F0EA] px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-[#2D5A43]">
                    {plan.totalEstimate}
                  </span>
                  <h3 className="font-display mt-1.5 text-2xl font-semibold text-[#1E1B16]">
                    {plan.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#6B6358]">{plan.summary}</p>
                </div>

                {plan.stops.length > 0 && (() => {
                  const stopPlaces = plan.stops
                    .map((s) => placesById.get(s.placeId))
                    .filter((p): p is PlaceRecord => Boolean(p));
                  return (
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={buildMultiStopRouteUrl(stopPlaces)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1B16] px-4 py-2 text-xs font-semibold text-white hover:bg-[#353028]"
                      >
                        Open Route in Maps <ExternalLink className="h-3 w-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          onSaveItineraryAsList(
                            plan.title,
                            stopPlaces.map((p) => p.id)
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#D8CCB8] bg-white px-4 py-2 text-xs font-semibold text-[#1E1B16] hover:bg-[#F3EDE2]"
                      >
                        <ListPlus className="h-3.5 w-3.5 text-[#C8553D]" /> Save as Trip List
                      </button>
                    </div>
                  );
                })()}
              </div>

              {plan.stops.length > 0 && (
                <div className="relative space-y-3 pl-5 before:absolute before:bottom-4 before:left-[9px] before:top-4 before:w-0.5 before:bg-[#E8E0D3]">
                  {plan.stops.map((stop, idx) => {
                    const p = placesById.get(stop.placeId);
                    if (!p) return null;
                    const cat = CATEGORY_MAP[p.category];
                    return (
                      <div key={`${stop.placeId}-${idx}`} className="relative">
                        <span className="absolute -left-5 top-4 flex h-5 w-5 items-center justify-center rounded-full bg-[#C8553D] text-[10px] font-bold text-white shadow-sm ring-4 ring-[#FFFDF9]">
                          {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenPlace(p)}
                          className="flex w-full flex-col gap-1 rounded-2xl border border-[#F0EAE0] bg-[#FBF8F3] p-4 text-left transition hover:border-[#D8CCB8] hover:bg-white sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                              <span className="rounded-md bg-white px-2 py-0.5 text-[#C8553D] ring-1 ring-[#F0CFC4]">
                                {stop.timeSlot}
                              </span>
                              <span style={{ color: cat.textColor }}>
                                {cat.emoji} {cat.label}
                              </span>
                              {p.area && (
                                <span className="font-medium text-[#6B6358]">
                                  · {p.area}
                                </span>
                              )}
                            </div>
                            <h4 className="font-display mt-1 text-base font-semibold text-[#1E1B16]">
                              {p.placeName}
                            </h4>
                            <p className="mt-0.5 text-xs text-[#6B6358]">{stop.note}</p>
                          </div>
                          <span className="shrink-0 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#2D5A43] ring-1 ring-[#E8E0D3]">
                            {stop.travelTip}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <>

      {/* Subtle sign-in tip instead of API key warning */}
      {!hasKey && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#E8E0D3] bg-[#F3F0FF] px-4 py-2.5 text-xs text-[#1E1B16]">
          <span>
            Showing smart quick picks from your shelf — sign in for full conversational AI itineraries &amp; fresh spot ideas.
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-full bg-[#5B3DF5] px-3 py-1 font-bold text-white hover:bg-[#4A2CE0]"
          >
            Sign In
          </button>
        </div>
      )}

      {/* Conversation panel */}
      <div className="flex min-h-[380px] flex-col overflow-hidden rounded-3xl border-2 border-[#E8E0D3] bg-[#FFFDF9] shadow-sm">
        {/* Top subtle bar */}
        <div className="flex items-center justify-between border-b border-[#F0EAE0] px-5 py-2.5 text-xs text-[#6B6358]">
          <span className="font-semibold text-[#1E1B16]">
            SpotShelf AI Concierge
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => onMessagesChange([])}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-semibold text-[#6B6358] hover:bg-[#F3EDE2] hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear chat
            </button>
          )}
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {messages.length === 0 ? (
            <div className="flex h-60 flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F9EAE5] text-[#C8553D]">
                <Sparkles className="h-6 w-6" />
              </div>
              <p className="font-display text-lg font-semibold text-[#1E1B16]">
                Ask me anything about your saved places
              </p>
              <p className="mt-1 max-w-md text-xs text-[#6B6358]">
                Try: “I have 3 free hours near Indiranagar”, “Cozy spot for this weather”,
                or “Plan a Saturday with a temple, lunch, and a playzone”.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const recPlaces = (msg.recommendedPlaceIds ?? [])
                .map((id) => placesById.get(id))
                .filter((p): p is PlaceRecord => Boolean(p));

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[85%] ${
                      isUser
                        ? 'rounded-3xl rounded-br-md bg-[#1E1B16] px-4 py-3 text-sm text-white shadow-sm'
                        : 'w-full space-y-3'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                    ) : (
                      <>
                        <div className="rounded-3xl rounded-bl-md border border-[#E8E0D3] bg-[#FBF8F3] px-4 py-3.5 text-sm leading-relaxed text-[#1E1B16]">
                          <p className="whitespace-pre-wrap">
                            {msg.text.replace(/\*\*/g, '').replace(/\*/g, '')}
                          </p>
                        </div>

                        {/* Clickable cards from YOUR shelf */}
                        {recPlaces.length > 0 && (
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {recPlaces.map((p) => {
                              const cat = CATEGORY_MAP[p.category];
                              const dist = DISTANCE_MAP[p.distanceBucket];
                              const thumb = thumbs.get(p.id);
                              return (
                                <div
                                  key={p.id}
                                  className="group flex overflow-hidden rounded-2xl border border-[#E8E0D3] bg-white shadow-sm transition hover:border-[#C8553D]/50 hover:shadow-md"
                                >
                                  <button
                                    type="button"
                                    onClick={() => onOpenPlace(p)}
                                    className="flex flex-1 items-center gap-3 p-2.5 text-left"
                                  >
                                    <div
                                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-[#0B0D17] text-2xl"
                                      style={{ backgroundColor: cat.softBg }}
                                    >
                                      {cat.emoji}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wide" style={{ color: cat.textColor }}>
                                        <span>{cat.label}</span>
                                        <span className="text-[#D8CCB8]">•</span>
                                        <span style={{ color: dist.color }}>{dist.shortLabel}</span>
                                      </div>
                                      <div className="font-display truncate text-sm font-semibold text-[#1E1B16]">
                                        {p.placeName}
                                      </div>
                                      <div className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] text-[#6B6358]">
                                        <MapPin className="h-3 w-3 shrink-0" />
                                        <span className="truncate">
                                          {p.area || p.city || 'Saved spot'}
                                        </span>
                                      </div>
                                    </div>
                                  </button>
                                  <a
                                    href={buildGoogleMapsUrl(p)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Open in Google Maps"
                                    className="flex w-10 shrink-0 items-center justify-center border-l border-[#F0EAE0] text-[#C8553D] transition hover:bg-[#F9EAE5]"
                                  >
                                    <ExternalLink className="h-4 w-4" />
                                  </a>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Fresh AI suggestions with 1-click Save */}
                        {msg.newSuggestions && msg.newSuggestions.length > 0 && (
                          <div className="space-y-2 rounded-2xl border border-dashed border-[#D8CCB8] bg-[#FFF8EE]/70 p-3">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-[#9E3823]">
                              Fresh ideas not on your shelf yet
                            </p>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {msg.newSuggestions.map((s) => {
                                const cat = CATEGORY_MAP[s.category];
                                const isSaved =
                                  savedNames.has(s.placeName.toLowerCase()) ||
                                  places.some(
                                    (p) =>
                                      p.placeName.toLowerCase() ===
                                      s.placeName.toLowerCase()
                                  );
                                return (
                                  <div
                                    key={s.placeName}
                                    className="flex items-start justify-between gap-2 rounded-xl bg-white p-3 shadow-sm ring-1 ring-[#E8E0D3]"
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-semibold" style={{ color: cat.textColor }}>
                                        {cat.emoji} {cat.label} · {s.area || s.city}
                                      </div>
                                      <div className="font-display text-sm font-semibold text-[#1E1B16]">
                                        {s.placeName}
                                      </div>
                                      <p className="mt-0.5 line-clamp-2 text-[11px] text-[#6B6358]">
                                        {s.mustTry}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={isSaved}
                                      onClick={() => handleSaveNew(s)}
                                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                                        isSaved
                                          ? 'bg-[#E6F0EA] text-[#2D5A43]'
                                          : 'bg-[#1E1B16] text-white hover:bg-[#353028]'
                                      }`}
                                    >
                                      {isSaved ? (
                                        <>
                                          <Check className="h-3 w-3" /> Saved
                                        </>
                                      ) : (
                                        <>
                                          <Plus className="h-3 w-3" /> Save
                                        </>
                                      )}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#E8E0D3] bg-[#FBF8F3] px-4 py-3 text-xs font-medium text-[#6B6358] w-fit">
              <Loader2 className="h-4 w-4 animate-spin text-[#C8553D]" />
              Thinking with your shelf &amp; live weather…
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-[#E8E0D3] bg-[#FBF8F3] p-3 sm:p-4"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask by mood, weather, area, budget… (e.g. 'Cozy café near Indiranagar')"
            className="flex-1 rounded-full border border-[#E8E0D3] bg-white px-4 py-2.5 text-sm outline-none focus:border-[#C8553D]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#C8553D] text-white shadow-sm transition hover:bg-[#A6402B] disabled:opacity-45 sm:w-auto sm:gap-1.5 sm:px-5"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
            <span className="hidden text-xs font-semibold sm:inline">Ask</span>
          </button>
        </form>
      </div>
        </>
      )}
    </div>
  );
}
