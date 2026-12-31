import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Heart,
  Loader2,
  MapPin,
  RefreshCw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  DISTANCE_BUCKETS,
  VERDICT_OPTIONS,
  WEEKDAYS,
  type AppSettings,
  type Category,
  type DistanceBucket,
  type PlaceRecord,
  type PriceTier,
  type VisitVerdict,
} from '../types';
import { getPlaceImage } from '../lib/db';
import { buildGoogleMapsUrl, geocodePlace } from '../lib/geocode';

interface PlaceModalProps {
  place: PlaceRecord;
  settings: AppSettings;
  onClose: () => void;
  onSave: (updated: PlaceRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRescan: (place: PlaceRecord) => Promise<void>;
  isScanning?: boolean;
}

export function PlaceModal({
  place,
  settings,
  onClose,
  onSave,
  onDelete,
  onRescan,
  isScanning = false,
}: PlaceModalProps) {
  const [draft, setDraft] = useState<PlaceRecord>(place);
  const [tagInput, setTagInput] = useState(place.tags.join(', '));
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [showSourceImage, setShowSourceImage] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(place);
    setTagInput(place.tags.join(', '));
    setGalleryIndex(0);
    setShowSourceImage(false);
  }, [place]);

  useEffect(() => {
    const createdUrls: string[] = [];
    const candidateIds: string[] = [];
    if (place.hasImage) candidateIds.push(place.id);
    if (place.sourceImageId && !candidateIds.includes(place.sourceImageId)) {
      candidateIds.push(place.sourceImageId);
    }
    for (const extraId of place.extraImageIds ?? []) {
      if (!candidateIds.includes(extraId)) candidateIds.push(extraId);
    }

    if (candidateIds.length === 0) {
      setGalleryUrls([]);
      return;
    }

    Promise.all(candidateIds.map((id) => getPlaceImage(id))).then((imgs) => {
      const urls: string[] = [];
      for (const img of imgs) {
        if (img) {
          const u = URL.createObjectURL(img.previewBlob);
          createdUrls.push(u);
          urls.push(u);
        }
      }
      setGalleryUrls(urls);
    });

    return () => {
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, [place.id, place.hasImage, place.sourceImageId, place.extraImageIds]);

  const imageUrl = galleryUrls[galleryIndex] ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomed) setZoomed(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, zoomed]);

  const handleSave = async () => {
    setSaving(true);
    const parsedTags = tagInput
      .split(',')
      .map((t) => t.trim().toLowerCase().replace(/^#/, ''))
      .filter(Boolean)
      .slice(0, 8);
    await onSave({
      ...draft,
      tags: parsedTags,
      needsReview: false,
      reviewReason: '',
      updatedAt: Date.now(),
    });
    setSaving(false);
    onClose();
  };

  const handleGeocode = async () => {
    setGeocoding(true);
    setGeoMessage('');
    const hit = await geocodePlace(draft, settings);
    if (hit) {
      setDraft((prev) => ({
        ...prev,
        lat: hit.lat,
        lng: hit.lng,
        estimatedDistanceKm: hit.distanceKm,
        distanceBucket: hit.distanceBucket,
      }));
      setGeoMessage(`Pinned ~${hit.distanceKm} km from ${settings.homeCity}`);
    } else {
      setGeoMessage('Could not auto-find coordinates. Try refining area/name.');
    }
    setGeocoding(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={draft.placeName || 'Place details'}
        className={`animate-modal-in relative flex h-full w-full flex-col overflow-hidden bg-[#FFFDF9] shadow-2xl sm:h-[90vh] sm:max-h-[840px] sm:rounded-3xl sm:border-2 sm:border-[#0B0D17] ${
          showSourceImage && imageUrl ? 'max-w-5xl lg:flex-row' : 'max-w-2xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Optional collapsible source screenshot panel (hidden by default so cards stay clean!) */}
        {showSourceImage && imageUrl && (
          <div className="relative flex min-h-[260px] flex-shrink-0 items-center justify-center bg-[#0B0D17] lg:w-[46%] lg:min-h-0">
            <img
              src={imageUrl}
              alt={draft.placeName}
              onClick={() => setZoomed((z) => !z)}
              className={`max-h-[38vh] w-full object-contain transition-transform duration-200 cursor-zoom-in lg:max-h-full lg:h-full ${
                zoomed ? 'scale-150 cursor-zoom-out' : ''
              }`}
            />
            <div className="absolute bottom-3 left-3 right-3 flex flex-col gap-2">
              {galleryUrls.length > 1 && (
                <div className="flex items-center justify-center gap-1.5">
                  {galleryUrls.map((u, idx) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        setGalleryIndex(idx);
                        setZoomed(false);
                      }}
                      className={`h-2 rounded-full transition-all ${
                        idx === galleryIndex
                          ? 'w-6 bg-[#B8FF3B] shadow'
                          : 'w-2 bg-white/45 hover:bg-white/75'
                      }`}
                      aria-label={`View screenshot ${idx + 1}`}
                    />
                  ))}
                  <span className="ml-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {galleryIndex + 1}/{galleryUrls.length}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="truncate rounded-full bg-black/60 px-3 py-1 text-[11px] font-medium text-white/90">
                  {draft.originalFilename}
                </span>
                <button
                  type="button"
                  onClick={() => setShowSourceImage(false)}
                  className="shrink-0 rounded-full bg-white px-3 py-1 text-[11px] font-extrabold text-[#0B0D17]"
                >
                  Hide
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Right: Edit form */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#E8E0D3] px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, favorite: !d.favorite }))}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  draft.favorite
                    ? 'border-[#C8553D] bg-[#F9EAE5] text-[#C8553D]'
                    : 'border-[#E8E0D3] text-[#6B6358] hover:bg-[#F3EDE2]'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${draft.favorite ? 'fill-[#C8553D]' : ''}`} />
                {draft.favorite ? 'Saved' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    status: d.status === 'visited' ? 'want' : 'visited',
                  }))
                }
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  draft.status === 'visited'
                    ? 'border-[#2D5A43] bg-[#E6F0EA] text-[#2D5A43]'
                    : 'border-[#E8E0D3] text-[#6B6358] hover:bg-[#F3EDE2]'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {draft.status === 'visited' ? 'Visited' : 'Want to go'}
              </button>
              {galleryUrls.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSourceImage((s) => !s)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E8E0D3] bg-[#F3EDE2] px-3 py-1 text-xs font-semibold text-[#1E1B16] hover:bg-[#e4e6ff]"
                >
                  {showSourceImage ? 'Hide Screenshot' : `Source Screenshot${galleryUrls.length > 1 ? ` (${galleryUrls.length})` : ''}`}
                </button>
              )}
              {draft.hasImage && (
                <button
                  type="button"
                  onClick={() => onRescan(draft)}
                  disabled={isScanning}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E8E0D3] bg-white px-2.5 py-1 text-xs font-semibold text-[#5B3DF5] hover:bg-[#ECE8FF] disabled:opacity-60"
                >
                  {isScanning ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  Re-scan
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#6B6358] hover:bg-[#F3EDE2] hover:text-[#1E1B16]"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Scrollable fields */}
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {draft.reviewReason && draft.needsReview && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                Needs review: {draft.reviewReason}
              </div>
            )}

            {draft.scanError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                Last scan error: {draft.scanError}
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Place Name
              </label>
              <input
                type="text"
                value={draft.placeName}
                onChange={(e) => setDraft({ ...draft, placeName: e.target.value })}
                className="font-display w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3.5 py-2 text-lg font-semibold text-[#1E1B16] outline-none focus:border-[#C8553D] focus:bg-white"
              />
            </div>

            {/* Category pills */}
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Category
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((c) => {
                  const active = draft.category === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setDraft({ ...draft, category: c.id as Category })}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'border-transparent shadow-sm'
                          : 'border-[#E8E0D3] bg-white text-[#6B6358] hover:bg-[#F3EDE2]'
                      }`}
                      style={
                        active ? { backgroundColor: c.color, color: '#fff' } : undefined
                      }
                    >
                      <span>{c.emoji}</span>
                      <span>{c.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Distance buckets */}
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                How far from {settings.homeCity}?
              </label>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {DISTANCE_BUCKETS.map((b) => {
                  const active = draft.distanceBucket === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() =>
                        setDraft({ ...draft, distanceBucket: b.id as DistanceBucket })
                      }
                      className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                        active
                          ? 'border-transparent text-white shadow-sm'
                          : 'border-[#E8E0D3] bg-white text-[#6B6358] hover:bg-[#F3EDE2]'
                      }`}
                      style={active ? { backgroundColor: b.color } : undefined}
                    >
                      {b.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Area / City / Distance */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Area / Locality
                </label>
                <input
                  type="text"
                  value={draft.area}
                  onChange={(e) => setDraft({ ...draft, area: e.target.value })}
                  placeholder="e.g. Indiranagar"
                  className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  City
                </label>
                <input
                  type="text"
                  value={draft.city}
                  onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                  placeholder="e.g. Bengaluru"
                  className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Distance (km)
                </label>
                <input
                  type="number"
                  value={draft.estimatedDistanceKm ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      estimatedDistanceKm: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="Optional"
                  className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
                />
              </div>
            </div>

            {/* Map pin row */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3.5 py-2.5 text-xs">
              <MapPin className="h-4 w-4 text-[#C8553D]" />
              {draft.lat !== null && draft.lng !== null ? (
                <span className="font-medium text-[#1E1B16]">
                  Pinned: {draft.lat.toFixed(4)}, {draft.lng.toFixed(4)}
                </span>
              ) : (
                <span className="text-[#6B6358]">No map pin yet</span>
              )}
              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleGeocode}
                  disabled={geocoding}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-[#1E1B16] shadow-sm ring-1 ring-[#E8E0D3] hover:bg-[#F3EDE2] disabled:opacity-60"
                >
                  {geocoding ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Compass className="h-3.5 w-3.5 text-[#2D5A43]" />
                  )}
                  Find Pin
                </button>
                <a
                  href={buildGoogleMapsUrl(draft)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#C8553D] px-2.5 py-1 font-semibold text-white hover:bg-[#A6402B]"
                >
                  Maps <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              {geoMessage && (
                <p className="w-full pt-1 text-[11px] font-medium text-[#2D5A43]">
                  {geoMessage}
                </p>
              )}
            </div>

            {/* Must try & details */}
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Must Try / Highlights
              </label>
              <textarea
                rows={2}
                value={draft.mustTry}
                onChange={(e) => setDraft({ ...draft, mustTry: e.target.value })}
                placeholder="Dishes, attractions, vibe..."
                className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Price Tier
                </label>
                <div className="flex gap-1.5">
                  {(['', '₹', '₹₹', '₹₹₹'] as PriceTier[]).map((p) => (
                    <button
                      key={p || 'none'}
                      type="button"
                      onClick={() => setDraft({ ...draft, priceTier: p })}
                      className={`flex-1 rounded-xl border py-2 text-xs font-semibold transition ${
                        draft.priceTier === p
                          ? 'border-[#1E1B16] bg-[#1E1B16] text-white'
                          : 'border-[#E8E0D3] bg-white text-[#6B6358]'
                      }`}
                    >
                      {p || '—'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Best Time
                </label>
                <input
                  type="text"
                  value={draft.bestTime}
                  onChange={(e) => setDraft({ ...draft, bestTime: e.target.value })}
                  placeholder="e.g. Sunrise"
                  className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Instagram Handle
                </label>
                <input
                  type="text"
                  value={draft.instagramHandle}
                  onChange={(e) => setDraft({ ...draft, instagramHandle: e.target.value })}
                  placeholder="@creator"
                  className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  placeholder="rooftop, date-spot, veg"
                  className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Your Rating
                </label>
                <div className="flex items-center gap-1 py-1.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() =>
                        setDraft({ ...draft, rating: draft.rating === n ? 0 : n })
                      }
                      className="p-0.5"
                      aria-label={`Rate ${n} stars`}
                    >
                      <Star
                        className={`h-5 w-5 transition ${
                          n <= draft.rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-[#D8CCB8] hover:text-amber-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Budget / Travel Time / Contact (from reel posters & decision matrices) */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Budget / Price
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={draft.budgetNote ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        budgetNote: e.target.value,
                        isFree: e.target.value.trim().toUpperCase() === 'FREE',
                      })
                    }
                    placeholder="FREE / ₹299–699"
                    className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-xs outline-none focus:border-[#C8553D]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        isFree: !d.isFree,
                        budgetNote: !d.isFree ? 'FREE' : d.budgetNote === 'FREE' ? '' : d.budgetNote,
                      }))
                    }
                    className={`shrink-0 rounded-xl border px-2 py-2 text-[10.5px] font-extrabold ${
                      draft.isFree
                        ? 'border-[#0B0D17] bg-[#00D67D] text-[#0B0D17]'
                        : 'border-[#E8E0D3] bg-white text-[#6B6358]'
                    }`}
                  >
                    FREE
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Travel Time
                </label>
                <input
                  type="text"
                  value={draft.travelTime ?? ''}
                  onChange={(e) => setDraft({ ...draft, travelTime: e.target.value })}
                  placeholder="e.g. 4–5 hrs"
                  className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-xs outline-none focus:border-[#C8553D]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Phone / Booking
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="tel"
                    value={draft.contactPhone ?? ''}
                    onChange={(e) => setDraft({ ...draft, contactPhone: e.target.value })}
                    placeholder="Optional number"
                    className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-xs outline-none focus:border-[#C8553D]"
                  />
                  {draft.contactPhone && (
                    <a
                      href={`tel:${draft.contactPhone.replace(/[^0-9+]/g, '')}`}
                      className="shrink-0 rounded-xl bg-[#5B3DF5] px-2.5 py-2 text-[10.5px] font-extrabold text-white"
                    >
                      Call
                    </a>
                  )}
                </div>
              </div>
            </div>

            {/* "Don't waste a trip" alerts */}
            <div className="space-y-2.5 rounded-2xl border border-[#F0EAE0] bg-[#FFF8EE]/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-[#9E3823]">
                  Closed Days (Don’t waste a trip!)
                </label>
                {draft.closedDays && draft.closedDays.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, closedDays: [] })}
                    className="text-[11px] font-semibold text-[#6B6358] hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((day) => {
                  const selected = (draft.closedDays ?? []).includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => {
                        const current = draft.closedDays ?? [];
                        const next = selected
                          ? current.filter((d) => d !== day)
                          : [...current, day];
                        setDraft({ ...draft, closedDays: next });
                      }}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                        selected
                          ? 'border-red-500 bg-red-600 text-white'
                          : 'border-[#E8E0D3] bg-white text-[#6B6358] hover:bg-[#F3EDE2]'
                      }`}
                    >
                      {day.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-[#9A9082]">
                    Open Window / Hours Alert
                  </label>
                  <input
                    type="text"
                    value={draft.openWindow ?? ''}
                    onChange={(e) => setDraft({ ...draft, openWindow: e.target.value })}
                    placeholder="e.g. 6:30–11:00 AM only"
                    className="w-full rounded-xl border border-[#E8E0D3] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#C8553D]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-[#9A9082]">
                    Post-Visit Verdict
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {VERDICT_OPTIONS.map((v) => {
                      const active = (draft.verdict ?? '') === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              verdict: (active ? '' : v.id) as VisitVerdict,
                            })
                          }
                          className={`rounded-full border px-2 py-1 text-[10.5px] font-semibold transition ${
                            active
                              ? 'border-transparent shadow-sm'
                              : 'border-[#E8E0D3] bg-white text-[#6B6358]'
                          }`}
                          style={
                            active
                              ? { backgroundColor: v.color, color: '#fff' }
                              : undefined
                          }
                        >
                          {v.emoji} {v.label.split(' ')[0]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Personal Notes
              </label>
              <textarea
                rows={2}
                value={draft.notes}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                placeholder="Go with friends, book table ahead, parking note..."
                className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="flex items-center justify-between border-t border-[#E8E0D3] bg-[#FBF8F3] px-5 py-3">
            <button
              type="button"
              onClick={async () => {
                await onDelete(draft.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-4 py-2 text-sm font-semibold text-[#6B6358] hover:bg-[#EFECE6]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="rounded-xl bg-[#1E1B16] px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#353028] disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
