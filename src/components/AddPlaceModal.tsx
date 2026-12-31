import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Compass,
  Loader2,
  MapPin,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  DISTANCE_BUCKETS,
  type AppSettings,
  type Category,
  type DistanceBucket,
  type PlaceRecord,
  type PriceTier,
} from '../types';
import { lookupPlaceByTextWithGemini, parsePlaceQueryInput } from '../lib/geminiChat';
import { geocodePlace } from '../lib/geocode';
import { findMatchesForCandidate } from '../lib/duplicates';

interface AddPlaceModalProps {
  settings: AppSettings;
  hasAiAccess?: boolean;
  existingPlaces: PlaceRecord[];
  initialQuery?: string;
  onClose: () => void;
  onAdd: (place: PlaceRecord) => Promise<void>;
  onOpenExisting: (place: PlaceRecord) => void;
  onOpenSettings: () => void;
}

export function AddPlaceModal({
  settings,
  hasAiAccess,
  existingPlaces,
  initialQuery = '',
  onClose,
  onAdd,
  onOpenExisting,
  onOpenSettings,
}: AddPlaceModalProps) {
  const [quickInput, setQuickInput] = useState(initialQuery);
  const [placeName, setPlaceName] = useState('');
  const [category, setCategory] = useState<Category>('cafe');
  const [distanceBucket, setDistanceBucket] = useState<DistanceBucket>('local');
  const [area, setArea] = useState('');
  const [city, setCity] = useState(settings.homeCity);
  const [estimatedDistanceKm, setEstimatedDistanceKm] = useState<number | null>(null);
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [mustTry, setMustTry] = useState('');
  const [priceTier, setPriceTier] = useState<PriceTier>('');
  const [bestTime, setBestTime] = useState('');
  const [closedDays, setClosedDays] = useState<string[]>([]);
  const [openWindow, setOpenWindow] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');

  const [aiLoading, setAiLoading] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const potentialDuplicates = useMemo(() => {
    if (placeName.trim().length < 3) return [];
    return findMatchesForCandidate(
      { placeName, area, city, category, lat, lng },
      existingPlaces
    );
  }, [placeName, area, city, category, lat, lng, existingPlaces]);

  const hasKey = hasAiAccess ?? settings.geminiApiKey.trim().length > 0;

  const handleAiFill = async () => {
    const query = (quickInput || placeName).trim();
    if (!query) return;
    if (!hasKey) {
      setStatusMsg({
        type: 'err',
        text: 'Sign in under Account & Settings to use AI Auto-Fill (or tap Find Pin for instant lookup).',
      });
      return;
    }
    setAiLoading(true);
    setStatusMsg(null);
    try {
      const info = await lookupPlaceByTextWithGemini(query, settings);
      setPlaceName(info.placeName);
      setCategory(info.category);
      setDistanceBucket(info.distanceBucket === 'unknown' ? 'local' : info.distanceBucket);
      setArea(info.area);
      setCity(info.city || settings.homeCity);
      setEstimatedDistanceKm(info.estimatedDistanceKm);
      setLat(info.lat);
      setLng(info.lng);
      setMustTry(info.mustTry);
      setPriceTier(info.priceTier);
      setBestTime(info.bestTime);
      setClosedDays(info.closedDays ?? []);
      setOpenWindow(info.openWindow ?? '');
      setTagsText(info.tags.join(', '));
      setStatusMsg({
        type: 'ok',
        text: `Auto-filled details for ${info.placeName}! Check and hit Save.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'AI auto-fill failed.',
      });
    }
    setAiLoading(false);
  };

  const handleFindPin = async () => {
    const targetName = parsePlaceQueryInput(placeName || quickInput);
    if (!targetName) return;
    setGeoLoading(true);
    setStatusMsg(null);
    const hit = await geocodePlace(
      { placeName: targetName, area, city },
      settings
    );
    if (hit) {
      if (!placeName) setPlaceName(targetName);
      setLat(hit.lat);
      setLng(hit.lng);
      setEstimatedDistanceKm(hit.distanceKm);
      setDistanceBucket(hit.distanceBucket);
      setStatusMsg({
        type: 'ok',
        text: `Located ~${hit.distanceKm} km from ${settings.homeCity}!`,
      });
    } else {
      setStatusMsg({
        type: 'err',
        text: 'Could not find this location automatically. You can still save it manually.',
      });
    }
    setGeoLoading(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = placeName.trim() || parsePlaceQueryInput(quickInput);
    if (!finalName) return;
    setSaving(true);
    const now = Date.now();
    const record: PlaceRecord = {
      id: crypto.randomUUID(),
      fileHash: `text-${now}-${finalName.toLowerCase().replace(/\s+/g, '-')}`,
      originalFilename: 'Added by text',
      createdAt: now,
      updatedAt: now,
      placeName: finalName,
      category,
      distanceBucket,
      area: area.trim(),
      city: city.trim() || settings.homeCity,
      estimatedDistanceKm,
      lat,
      lng,
      instagramHandle: '',
      mustTry: mustTry.trim(),
      notes: notes.trim(),
      priceTier,
      bestTime: bestTime.trim(),
      closedDays,
      openWindow: openWindow.trim(),
      tags: tagsText
        .split(',')
        .map((t) => t.trim().toLowerCase().replace(/^#/, ''))
        .filter(Boolean)
        .slice(0, 6),
      status: 'want',
      favorite: false,
      rating: 0,
      needsReview: false,
      isNotAPlace: false,
      confidence: 'high',
      reviewReason: '',
      hasImage: false,
      sourceType: 'text',
      mergedCount: 1,
      scanStatus: 'done',
      scanError: '',
      scannedAt: now,
    };
    await onAdd(record);
    setSaving(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 backdrop-blur-sm sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add a place"
        className="animate-modal-in flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E8E0D3] bg-[#FBF8F3] px-5 py-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1E1B16]">
              Add a Place
            </h2>
            <p className="text-xs text-[#6B6358]">
              Type a name, neighborhood, or paste a Google Maps link — no screenshot needed.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#6B6358] hover:bg-[#EFECE6]"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Quick smart lookup bar */}
          <div className="rounded-2xl border border-[#E8E0D3] bg-gradient-to-br from-[#FFF8EE] to-[#FBF3EA] p-3.5">
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9E3823]">
              <Sparkles className="h-3.5 w-3.5" />
              Smart Quick Lookup
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                placeholder='e.g. "Vidyarthi Bhavan Gandhi Bazaar" or Maps link'
                className="flex-1 rounded-xl border border-[#E8E0D3] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#C8553D]"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleAiFill}
                  disabled={aiLoading || !(quickInput.trim() || placeName.trim())}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#C8553D] px-3.5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#A6402B] disabled:opacity-45 sm:flex-none"
                >
                  {aiLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  AI Fill
                </button>
                <button
                  type="button"
                  onClick={handleFindPin}
                  disabled={geoLoading || !(quickInput.trim() || placeName.trim())}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#D8CCB8] bg-white px-3 py-2.5 text-xs font-semibold text-[#1E1B16] hover:bg-[#F3EDE2] disabled:opacity-45 sm:flex-none"
                >
                  {geoLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Compass className="h-3.5 w-3.5 text-[#2D5A43]" />
                  )}
                  Find Pin
                </button>
              </div>
            </div>
            {statusMsg && (
              <div
                className={`mt-2 flex items-center justify-between gap-2 text-xs font-medium ${
                  statusMsg.type === 'ok' ? 'text-[#2D5A43]' : 'text-red-700'
                }`}
              >
                <span>{statusMsg.text}</span>
                {!hasKey && statusMsg.type === 'err' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSettings();
                    }}
                    className="shrink-0 underline font-semibold"
                  >
                    Open Settings
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Live duplicate detection banner */}
          {potentialDuplicates.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Looks like you already saved something similar:
              </div>
              <div className="mt-2 space-y-1.5">
                {potentialDuplicates.map((match) => (
                  <div
                    key={match.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs shadow-sm"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-[#1E1B16]">
                        {match.placeName}
                      </span>
                      <span className="ml-1.5 text-[#6B6358]">
                        {match.area || match.city}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenExisting(match);
                      }}
                      className="shrink-0 rounded-lg bg-amber-100 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-200"
                    >
                      Open existing
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Main fields */}
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              Place Name *
            </label>
            <input
              type="text"
              required={!quickInput.trim()}
              value={placeName}
              onChange={(e) => setPlaceName(e.target.value)}
              placeholder="e.g. Toit Brewpub"
              className="font-display w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3.5 py-2 text-base font-semibold outline-none focus:border-[#C8553D] focus:bg-white"
            />
          </div>

          {/* Category */}
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              Category
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((c) => {
                const active = category === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                      active
                        ? 'border-transparent text-white shadow-sm'
                        : 'border-[#E8E0D3] bg-white text-[#6B6358] hover:bg-[#F3EDE2]'
                    }`}
                    style={active ? { backgroundColor: c.color } : undefined}
                  >
                    <span>{c.emoji}</span>
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Distance */}
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              Distance from {settings.homeCity}
            </label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {DISTANCE_BUCKETS.map((b) => {
                const active = distanceBucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setDistanceBucket(b.id)}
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

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Area / Locality
              </label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="Indiranagar, HSR..."
                className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                City
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Price Tier
              </label>
              <div className="flex gap-1">
                {(['', '₹', '₹₹', '₹₹₹'] as PriceTier[]).map((p) => (
                  <button
                    key={p || 'none'}
                    type="button"
                    onClick={() => setPriceTier(p)}
                    className={`flex-1 rounded-xl border py-2 text-xs font-semibold ${
                      priceTier === p
                        ? 'border-[#1E1B16] bg-[#1E1B16] text-white'
                        : 'border-[#E8E0D3] bg-white text-[#6B6358]'
                    }`}
                  >
                    {p || '—'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {lat !== null && lng !== null && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E6F0EA] px-3 py-1 text-xs font-semibold text-[#2D5A43]">
              <MapPin className="h-3.5 w-3.5" />
              Pinned ({lat.toFixed(4)}, {lng.toFixed(4)})
              {estimatedDistanceKm !== null ? ` · ~${estimatedDistanceKm} km` : ''}
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              Must Try / Highlights
            </label>
            <textarea
              rows={2}
              value={mustTry}
              onChange={(e) => setMustTry(e.target.value)}
              placeholder="Dishes, vibe, why you want to go..."
              className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Best Time
              </label>
              <input
                type="text"
                value={bestTime}
                onChange={(e) => setBestTime(e.target.value)}
                placeholder="e.g. Morning, Sunset"
                className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Tags (comma-separated)
              </label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="aesthetic, coffee, rooftop"
                className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              Personal Notes
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Recommended by a friend, go on Saturday..."
              className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#E8E0D3] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full px-4 py-2 text-xs font-semibold text-[#6B6358] hover:bg-[#EFECE6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !(placeName.trim() || quickInput.trim())}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1B16] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#353028] disabled:opacity-45"
            >
              <Plus className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save to Shelf'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
