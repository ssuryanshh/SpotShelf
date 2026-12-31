import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  GitMerge,
  PartyPopper,
  Trash2,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_MAP,
  DISTANCE_BUCKETS,
  DISTANCE_MAP,
  type AppSettings,
  type Category,
  type DistanceBucket,
  type PlaceRecord,
} from '../types';
import { getPlaceImage } from '../lib/db';
import type { DuplicatePair } from '../lib/duplicates';

interface ReviewQueueViewProps {
  items: PlaceRecord[];
  duplicates: DuplicatePair[];
  thumbs: Map<string, string>;
  settings: AppSettings;
  initialMode?: 'review' | 'duplicates';
  onApprove: (updated: PlaceRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onMergeDuplicate: (pair: DuplicatePair) => Promise<void>;
  onDismissDuplicate: (pairKey: string) => Promise<void>;
  onGoExplore: () => void;
}

export function ReviewQueueView({
  items,
  duplicates,
  thumbs,
  settings,
  initialMode,
  onApprove,
  onDelete,
  onMergeDuplicate,
  onDismissDuplicate,
  onGoExplore,
}: ReviewQueueViewProps) {
  const [mode, setMode] = useState<'review' | 'duplicates'>(
    initialMode ?? (duplicates.length > 0 && items.length === 0 ? 'duplicates' : 'review')
  );

  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode]);
  const [index, setIndex] = useState(0);
  const safeIndex = items.length > 0 ? Math.min(index, items.length - 1) : 0;
  const current = items[safeIndex] ?? null;

  const [draft, setDraft] = useState<PlaceRecord | null>(current);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDraft(current);
  }, [current?.id]);

  useEffect(() => {
    let url: string | null = null;
    if (current?.hasImage) {
      getPlaceImage(current.id).then((img) => {
        if (img) {
          url = URL.createObjectURL(img.previewBlob);
          setImageUrl(url);
        }
      });
    } else {
      setImageUrl(null);
    }
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [current?.id, current?.hasImage]);

  const handleApprove = async () => {
    if (!draft || busy) return;
    setBusy(true);
    await onApprove({
      ...draft,
      needsReview: false,
      isNotAPlace: false,
      reviewReason: '',
      updatedAt: Date.now(),
    });
    setBusy(false);
    setIndex((i) => Math.max(0, Math.min(i, items.length - 2)));
  };

  const handleDelete = async () => {
    if (!draft || busy) return;
    setBusy(true);
    await onDelete(draft.id);
    setBusy(false);
    setIndex((i) => Math.max(0, Math.min(i, items.length - 2)));
  };

  useEffect(() => {
    if (mode !== 'review') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (inInput) {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          handleApprove();
        }
        return;
      }
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(items.length - 1, i + 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
      else if (e.key === 'Enter') {
        e.preventDefault();
        handleApprove();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Sub-mode switcher: Review vs Duplicates */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-full border border-[#E8E0D3] bg-[#FFFDF9] p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setMode('review')}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              mode === 'review'
                ? 'bg-[#1E1B16] text-white'
                : 'text-[#6B6358] hover:bg-[#F3EDE2]'
            }`}
          >
            Needs Review ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setMode('duplicates')}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              mode === 'duplicates'
                ? 'bg-[#C8553D] text-white'
                : 'text-[#6B6358] hover:bg-[#F3EDE2]'
            }`}
          >
            <GitMerge className="h-3.5 w-3.5" />
            Duplicates ({duplicates.length})
          </button>
        </div>

        {mode === 'review' && items.length > 0 && (
          <div className="flex items-center gap-2 rounded-full border border-[#E8E0D3] bg-[#FFFDF9] px-2 py-1 shadow-sm">
            <button
              type="button"
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              disabled={safeIndex === 0}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#1E1B16] hover:bg-[#F3EDE2] disabled:opacity-30"
              aria-label="Previous"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[64px] text-center text-xs font-bold text-[#1E1B16]">
              {safeIndex + 1} of {items.length}
            </span>
            <button
              type="button"
              onClick={() => setIndex((i) => Math.min(items.length - 1, i + 1))}
              disabled={safeIndex >= items.length - 1}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#1E1B16] hover:bg-[#F3EDE2] disabled:opacity-30"
              aria-label="Next"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {mode === 'duplicates' ? (
        duplicates.length === 0 ? (
          <div className="mx-auto flex max-w-lg flex-col items-center justify-center rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] px-8 py-16 text-center shadow-sm">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E6F0EA] text-[#2D5A43]">
              <PartyPopper className="h-8 w-8" />
            </div>
            <h2 className="font-display text-2xl font-semibold text-[#1E1B16]">
              No duplicate places found!
            </h2>
            <p className="mt-2 text-sm text-[#6B6358]">
              Whenever two screenshots mention the same café, restaurant, or trip, they’ll
              appear here so you can merge them while keeping all screenshots attached.
            </p>
            <button
              type="button"
              onClick={onGoExplore}
              className="mt-6 rounded-full bg-[#1E1B16] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#353028]"
            >
              Back to Explore
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-[#6B6358]">
              Merging keeps <strong>every screenshot</strong> in a swipeable gallery on
              one card and combines highlights, tags, and IG handles automatically.
            </p>
            {duplicates.map((pair) => {
              const catA = CATEGORY_MAP[pair.primary.category];
              const catB = CATEGORY_MAP[pair.duplicate.category];
              const thumbA = thumbs.get(pair.primary.id);
              const thumbB = thumbs.get(pair.duplicate.id);
              return (
                <div
                  key={pair.key}
                  className="overflow-hidden rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-4 shadow-sm sm:p-5"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F9EAE5] px-3 py-1 text-[11px] font-bold text-[#9E3823]">
                      <GitMerge className="h-3.5 w-3.5" />
                      {Math.round(pair.score * 100)}% match · {pair.reason}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onDismissDuplicate(pair.key)}
                        className="rounded-full border border-[#E8E0D3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#6B6358] hover:bg-[#F3EDE2]"
                      >
                        Keep Both
                      </button>
                      <button
                        type="button"
                        onClick={() => onMergeDuplicate(pair)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#2D5A43] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-[#234935]"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                        Merge into 1
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    {[
                      { rec: pair.primary, cat: catA, thumb: thumbA, label: 'Keep' },
                      { rec: pair.duplicate, cat: catB, thumb: thumbB, label: 'Merge in' },
                    ].map(({ rec, cat, thumb, label }) => (
                      <div
                        key={rec.id}
                        className="flex items-center gap-3 rounded-2xl border border-[#F0EAE0] bg-[#FBF8F3] p-3"
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt=""
                            className="h-16 w-16 shrink-0 rounded-xl object-cover"
                          />
                        ) : (
                          <div
                            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl text-2xl"
                            style={{ backgroundColor: cat.softBg }}
                          >
                            {cat.emoji}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A9082]">
                            {label} · {cat.label} · {DISTANCE_MAP[rec.distanceBucket].shortLabel}
                          </span>
                          <h4 className="font-display truncate text-sm font-semibold text-[#1E1B16]">
                            {rec.placeName}
                          </h4>
                          <p className="truncate text-[11.5px] text-[#6B6358]">
                            {rec.area || rec.city || 'No area'}
                            {rec.mustTry ? ` · ${rec.mustTry}` : ''}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : !current || !draft ? (
        <div className="mx-auto flex max-w-lg flex-col items-center justify-center rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] px-8 py-16 text-center shadow-sm">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E6F0EA] text-[#2D5A43]">
            <PartyPopper className="h-8 w-8" />
          </div>
          <h2 className="font-display text-2xl font-semibold text-[#1E1B16]">
            All caught up!
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#6B6358]">
            Every scanned screenshot has been reviewed and neatly sorted. No
            low-confidence items left in your queue.
          </p>
          <button
            type="button"
            onClick={onGoExplore}
            className="mt-6 rounded-full bg-[#1E1B16] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#353028]"
          >
            Back to Explore
          </button>
        </div>
      ) : (
        <>
          <p className="text-sm text-[#6B6358]">
            Confirm or delete uncertain screenshots — press{' '}
            <kbd className="rounded border border-[#D8CCB8] bg-white px-1.5 py-0.5 text-[11px] font-semibold">
              Enter
            </kbd>{' '}
            to approve &amp; jump to next.
          </p>

          {/* Main side-by-side triage card */}
          <div className="grid overflow-hidden rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] shadow-sm md:grid-cols-12">
            {/* Screenshot preview */}
            <div className="flex items-center justify-center bg-[#1E1B16] p-4 md:col-span-5">
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt={draft.placeName}
                  className="max-h-[440px] w-full rounded-xl object-contain"
                />
              ) : (
                <div className="flex h-64 flex-col items-center justify-center gap-2 text-[#D8CCB8]">
                  <span className="text-6xl">
                    {CATEGORIES.find((c) => c.id === draft.category)?.emoji ?? '📍'}
                  </span>
                  <span className="text-xs font-medium">{draft.originalFilename}</span>
                </div>
              )}
            </div>

            {/* Fast edit controls */}
            <div className="flex flex-col justify-between p-5 sm:p-6 md:col-span-7">
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-bold">
                      {draft.isNotAPlace
                        ? 'Looks like this might NOT be a place'
                        : 'Flagged for quick check'}
                    </p>
                    <p className="mt-0.5 opacity-90">
                      {draft.reviewReason || 'Confirm name, category, and distance.'}
                    </p>
                  </div>
                </div>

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

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                      Area
                    </label>
                    <input
                      type="text"
                      value={draft.area}
                      onChange={(e) => setDraft({ ...draft, area: e.target.value })}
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
                      value={draft.city}
                      onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                      placeholder="Bengaluru, Coorg..."
                      className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D] focus:bg-white"
                    />
                  </div>
                </div>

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

                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                    Distance from {settings.homeCity}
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

                {draft.mustTry && (
                  <p className="rounded-xl bg-[#FBF8F3] px-3 py-2 text-xs text-[#6B6358]">
                    <span className="font-semibold text-[#1E1B16]">Detected highlights:</span>{' '}
                    {draft.mustTry}
                  </p>
                )}
              </div>

              {/* Actions */}
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E8E0D3] pt-4">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-600 transition hover:bg-red-100 disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete Screenshot
                </button>

                <button
                  type="button"
                  onClick={handleApprove}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#2D5A43] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#234935] disabled:opacity-60"
                >
                  <Check className="h-4 w-4 stroke-[2.5]" />
                  Approve &amp; Next
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
