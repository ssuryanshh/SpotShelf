import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  MapPin,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  DISTANCE_MAP,
  type AppSettings,
  type PlaceRecord,
  type SharedListSnapshot,
  type TripList,
} from '../types';
import { buildGoogleMapsUrl, buildMultiStopRouteUrl } from '../lib/geocode';
import {
  encodeShareSnapshot,
  publishTripListToNeon,
} from '../lib/neonSync';

interface TripListsViewProps {
  lists: TripList[];
  places: PlaceRecord[];
  thumbs: Map<string, string>;
  settings: AppSettings;
  neonConnected: boolean;
  onSaveList: (list: TripList) => Promise<void>;
  onDeleteList: (id: string) => Promise<void>;
  onOpenPlace: (place: PlaceRecord) => void;
  onNotify: (msg: string) => void;
}

const LIST_EMOJIS = ['🗺️', '☕', '🍽️', '🌅', '🎮', '🛕', '🎒', '❤️'];

export function TripListsView({
  lists,
  places,
  thumbs,
  settings,
  neonConnected,
  onSaveList,
  onDeleteList,
  onOpenPlace,
  onNotify,
}: TripListsViewProps) {
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('🗺️');
  const [activeListId, setActiveListId] = useState<string | null>(lists[0]?.id ?? null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeList = useMemo(
    () => lists.find((l) => l.id === activeListId) ?? lists[0] ?? null,
    [lists, activeListId]
  );

  const placesById = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const now = Date.now();
    const id = crypto.randomUUID();
    const slug = `${title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 28)}-${id.slice(0, 5)}`;
    const newList: TripList = {
      id,
      slug,
      title: title.trim(),
      description: description.trim(),
      emoji,
      placeIds: [],
      createdAt: now,
      updatedAt: now,
    };
    await onSaveList(newList);
    setActiveListId(newList.id);
    setTitle('');
    setDescription('');
    setCreating(false);
    onNotify(`Created list "${newList.title}"!`);
  };

  const togglePlaceInList = async (list: TripList, placeId: string) => {
    const exists = list.placeIds.includes(placeId);
    const nextIds = exists
      ? list.placeIds.filter((id) => id !== placeId)
      : [...list.placeIds, placeId];
    await onSaveList({
      ...list,
      placeIds: nextIds,
      updatedAt: Date.now(),
    });
  };

  const buildSnapshot = (list: TripList): SharedListSnapshot => ({
    title: list.title,
    description: list.description,
    emoji: list.emoji,
    places: list.placeIds
      .map((id) => placesById.get(id))
      .filter((p): p is PlaceRecord => Boolean(p))
      .map((p) => ({
        placeName: p.placeName,
        category: p.category,
        distanceBucket: p.distanceBucket,
        area: p.area,
        city: p.city,
        mustTry: p.mustTry,
        priceTier: p.priceTier,
        bestTime: p.bestTime,
        lat: p.lat,
        lng: p.lng,
      })),
  });

  const handleCopyShareLink = async (list: TripList) => {
    setSharingId(list.id);
    const snapshot = buildSnapshot(list);
    let shareUrl = `${window.location.origin}/#shared=${encodeShareSnapshot(snapshot)}`;

    if (neonConnected) {
      const res = await publishTripListToNeon(list, snapshot);
      if (res.ok && res.slug) {
        shareUrl = `${window.location.origin}/?list=${encodeURIComponent(res.slug)}`;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(list.id);
      setTimeout(() => setCopiedId(null), 2200);
      onNotify(
        neonConnected
          ? 'Share link copied!'
          : 'Shareable read-only link copied! Send it on WhatsApp.'
      );
    } catch {
      window.prompt('Copy this shareable link:', shareUrl);
    }
    setSharingId(null);
  };

  const handleShareWhatsApp = (list: TripList) => {
    const items = list.placeIds
      .map((id) => placesById.get(id))
      .filter((p): p is PlaceRecord => Boolean(p));
    const lines = [
      `${list.emoji} *${list.title}*`,
      list.description ? list.description : '',
      '',
      ...items.map((p, idx) => {
        const area = p.area || p.city;
        return `${idx + 1}. *${p.placeName}*${area ? ` (${area})` : ''} — ${buildGoogleMapsUrl(p)}`;
      }),
    ].filter((l) => l !== undefined);
    const url = `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const addablePlaces = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return places.filter((p) => {
      if (p.isNotAPlace) return false;
      if (q) {
        const hay = `${p.placeName} ${p.area} ${p.city} ${p.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [places, pickerSearch]);

  const activePlaces = activeList
    ? activeList.placeIds
        .map((id) => placesById.get(id))
        .filter((p): p is PlaceRecord => Boolean(p))
    : [];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#1E1B16] sm:text-3xl">
            Shareable Trip Lists
          </h2>
          <p className="mt-1 text-sm text-[#6B6358]">
            Bundle spots for a weekend trip or neighborhood crawl and send a clean
            read-only link or WhatsApp list to friends.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((c) => !c)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#C8553D] px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#A6402B]"
        >
          <Plus className="h-4 w-4" />
          New Trip List
        </button>
      </div>

      {/* Create form */}
      {creating && (
        <form
          onSubmit={handleCreate}
          className="rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-5 shadow-sm space-y-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            {LIST_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setEmoji(em)}
                className={`flex h-9 w-9 items-center justify-center rounded-xl text-lg transition ${
                  emoji === em
                    ? 'bg-[#F9EAE5] ring-2 ring-[#C8553D]'
                    : 'bg-[#FBF8F3] hover:bg-[#F3EDE2]'
                }`}
              >
                {em}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder='e.g. "Indiranagar Café Hop" or "Gokarna Weekend"'
              className="rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3.5 py-2.5 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short note for friends (optional)"
              className="rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3.5 py-2.5 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-full px-4 py-1.5 text-xs font-semibold text-[#6B6358] hover:bg-[#EFECE6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-full bg-[#1E1B16] px-5 py-2 text-xs font-semibold text-white hover:bg-[#353028]"
            >
              Create List
            </button>
          </div>
        </form>
      )}

      {lists.length === 0 ? (
        <div className="rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] px-6 py-16 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F9EAE5] text-3xl">
            🗺️
          </div>
          <h3 className="font-display text-xl font-semibold text-[#1E1B16]">
            No trip lists yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#6B6358]">
            Create a list like “Best BLR Breakfasts” or “Coorg Trip”, tap the spots you
            want inside, and share one clean link with friends.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: list selector */}
          <div className="space-y-2.5 lg:col-span-4">
            {lists.map((l) => {
              const active = activeList?.id === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setActiveListId(l.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                    active
                      ? 'border-[#1E1B16] bg-[#1E1B16] text-white shadow-md'
                      : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#1E1B16] hover:border-[#D8CCB8]'
                  }`}
                >
                  <span className="text-2xl">{l.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-display truncate text-base font-semibold">
                      {l.title}
                    </div>
                    <div
                      className={`text-[11.5px] ${
                        active ? 'text-white/75 dark:text-[#161310]/70' : 'text-[#6B6358]'
                      }`}
                    >
                      {l.placeIds.length} spot{l.placeIds.length === 1 ? '' : 's'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: active list builder & share */}
          {activeList && (
            <div className="space-y-4 rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-5 shadow-sm lg:col-span-8">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F0EAE0] pb-4">
                <div>
                  <h3 className="font-display text-2xl font-semibold text-[#1E1B16]">
                    {activeList.emoji} {activeList.title}
                  </h3>
                  {activeList.description && (
                    <p className="mt-0.5 text-xs text-[#6B6358]">
                      {activeList.description}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={activePlaces.length === 0 || sharingId === activeList.id}
                    onClick={() => handleCopyShareLink(activeList)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1B16] px-4 py-2 text-xs font-semibold text-white hover:bg-[#353028] disabled:opacity-45"
                  >
                    {copiedId === activeList.id ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Link Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy Share Link
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={activePlaces.length === 0}
                    onClick={() => handleShareWhatsApp(activeList)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#2D5A43] px-4 py-2 text-xs font-semibold text-white hover:bg-[#234935] disabled:opacity-45"
                  >
                    <Share2 className="h-3.5 w-3.5" /> WhatsApp
                  </button>
                  {activePlaces.length > 1 && (
                    <a
                      href={buildMultiStopRouteUrl(activePlaces)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-[#D8CCB8] bg-white px-3 py-2 text-xs font-semibold text-[#C8553D] hover:bg-[#F9EAE5]"
                    >
                      Route <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteList(activeList.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-red-500 hover:bg-red-50"
                    title="Delete list"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Spots currently in list */}
              {activePlaces.length > 0 ? (
                <div className="space-y-2">
                  {activePlaces.map((p, i) => {
                    const cat = CATEGORY_MAP[p.category];
                    const thumb = thumbs.get(p.id);
                    return (
                      <div
                        key={p.id}
                        className="flex items-center gap-3 rounded-2xl border border-[#F0EAE0] bg-[#FBF8F3] p-2.5"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1E1B16] text-[11px] font-bold text-white">
                          {i + 1}
                        </span>
                        <div
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#0B0D17] text-xl"
                          style={{ backgroundColor: cat.softBg }}
                        >
                          {cat.emoji}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenPlace(p)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="font-display truncate text-sm font-semibold text-[#1E1B16]">
                            {p.placeName}
                          </div>
                          <div className="flex items-center gap-1 text-[11.5px] text-[#6B6358]">
                            <MapPin className="h-3 w-3" />
                            <span>{p.area || p.city}</span>
                            <span>·</span>
                            <span>{DISTANCE_MAP[p.distanceBucket].shortLabel}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => togglePlaceInList(activeList, p.id)}
                          className="rounded-lg p-1.5 text-[#9A9082] hover:bg-red-50 hover:text-red-600"
                          title="Remove from list"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-2xl bg-[#FBF8F3] px-4 py-6 text-center text-xs text-[#6B6358]">
                  Tap spots below to add them to <strong>{activeList.title}</strong>.
                </p>
              )}

              {/* Quick spot picker */}
              <div className="border-t border-[#F0EAE0] pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                    Add / Remove from Your Shelf
                  </span>
                  <input
                    type="search"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder="Filter spots…"
                    className="w-44 rounded-full border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-1 text-xs outline-none focus:border-[#C8553D]"
                  />
                </div>
                <div className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto pr-1">
                  {addablePlaces.map((p) => {
                    const included = activeList.placeIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => togglePlaceInList(activeList, p.id)}
                        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                          included
                            ? 'border-[#2D5A43] bg-[#E6F0EA] text-[#2D5A43]'
                            : 'border-[#E8E0D3] bg-white text-[#6B6358] hover:bg-[#F3EDE2]'
                        }`}
                      >
                        <span>{CATEGORY_MAP[p.category].emoji}</span>
                        <span className="max-w-[160px] truncate">{p.placeName}</span>
                        {included ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Clean read-only view shown when a friend opens a shared trip link (`#shared=...` or `?list=...`).
 */
export function SharedListPublicView({
  snapshot,
  onSaveAll,
  onClose,
}: {
  snapshot: SharedListSnapshot;
  onSaveAll: (snapshot: SharedListSnapshot) => Promise<void>;
  onClose: () => void;
}) {
  const [saved, setSaved] = useState(false);

  return (
    <div className="min-h-screen bg-[#FBF8F3] px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-3xl border border-[#E8E0D3] bg-gradient-to-br from-[#1E1B16] to-[#3A2E24] p-6 text-white shadow-lg">
          <div className="text-[11px] font-bold uppercase tracking-wider text-white/65">
            Shared via SpotShelf
          </div>
          <h1 className="font-display mt-1 text-3xl font-semibold">
            {snapshot.emoji} {snapshot.title}
          </h1>
          {snapshot.description && (
            <p className="mt-1.5 text-sm text-white/80">{snapshot.description}</p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saved}
              onClick={async () => {
                await onSaveAll(snapshot);
                setSaved(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#C8553D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#A6402B] disabled:bg-[#2D5A43]"
            >
              {saved ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Saved to my shelf!
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" /> Save all {snapshot.places.length} spots
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25"
            >
              Open My SpotShelf
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {snapshot.places.map((p, idx) => {
            const cat = CATEGORY_MAP[p.category] ?? CATEGORY_MAP.other;
            const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              [p.placeName, p.area, p.city].filter(Boolean).join(', ')
            )}`;
            return (
              <div
                key={`${p.placeName}-${idx}`}
                className="flex items-start justify-between gap-3 rounded-2xl border border-[#E8E0D3] bg-[#FFFDF9] p-4 shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-2xl"
                    style={{ backgroundColor: cat.softBg }}
                  >
                    {cat.emoji}
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: cat.textColor }}>
                      {cat.label} · {p.area || p.city}
                      {p.priceTier ? ` · ${p.priceTier}` : ''}
                    </div>
                    <h3 className="font-display text-lg font-semibold text-[#1E1B16]">
                      {p.placeName}
                    </h3>
                    {p.mustTry && (
                      <p className="mt-1 text-xs text-[#6B6358]">{p.mustTry}</p>
                    )}
                    {p.bestTime && (
                      <p className="mt-1 text-[11px] font-semibold text-[#2D5A43]">
                        Best time: {p.bestTime}
                      </p>
                    )}
                  </div>
                </div>
                <a
                  href={mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F9EAE5] px-3 py-1.5 text-xs font-semibold text-[#C8553D] hover:bg-[#f2d8d0]"
                >
                  Maps <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
