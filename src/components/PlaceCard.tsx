import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Heart,
  Loader2,
  MapPin,
  Navigation,
  Sparkles,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  DISTANCE_MAP,
  VERDICT_OPTIONS,
  getDistanceLabel,
  isClosedToday,
  type PlaceRecord,
} from '../types';
import { buildGoogleMapsUrl } from '../lib/geocode';

interface PlaceCardProps {
  place: PlaceRecord;
  thumbUrl?: string;
  homeCity: string;
  liveDistanceKm?: number | null;
  selected?: boolean;
  selectMode?: boolean;
  onToggleSelect?: (id: string) => void;
  onOpen: (place: PlaceRecord) => void;
  onToggleFavorite: (id: string) => void;
  onToggleVisited: (id: string) => void;
}

export function PlaceCard({
  place,
  homeCity,
  liveDistanceKm = null,
  selected = false,
  selectMode = false,
  onToggleSelect,
  onOpen,
  onToggleFavorite,
  onToggleVisited,
}: PlaceCardProps) {
  const cat = CATEGORY_MAP[place.category] ?? CATEGORY_MAP.other;
  const dist = DISTANCE_MAP[place.distanceBucket] ?? DISTANCE_MAP.unknown;
  const distLabel = getDistanceLabel(place.distanceBucket, homeCity);
  const closedToday = isClosedToday(place);
  const verdictMeta = place.verdict
    ? VERDICT_OPTIONS.find((v) => v.id === place.verdict)
    : undefined;
  const locationLine = [place.area, place.city && place.city !== homeCity ? place.city : '']
    .filter(Boolean)
    .join(', ');

  return (
    <article
      onClick={() => (selectMode ? onToggleSelect?.(place.id) : onOpen(place))}
      className={`group relative flex flex-col overflow-hidden rounded-3xl border-2 bg-[#FFFDF9] transition-all duration-150 cursor-pointer ${
        selected
          ? 'border-[#5B3DF5] ring-2 ring-[#5B3DF5]/35 street-shadow'
          : 'border-[#0B0D17] dark:border-[#2E3756] street-shadow street-shadow-hover'
      }`}
    >
      {/* Bold color-coded top strip */}
      <div
        className="h-2.5 w-full"
        style={{ backgroundColor: cat.color }}
      />

      <div className="flex flex-1 flex-col p-3.5 sm:p-4">
        {/* Top row: Category icon/pill + select/favorite */}
        <div className="mb-2 flex items-start justify-between gap-2 sm:mb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {selectMode ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect?.(place.id);
                }}
                className={`flex h-6 w-6 items-center justify-center rounded-lg border-2 transition ${
                  selected
                    ? 'border-[#5B3DF5] bg-[#5B3DF5] text-white'
                    : 'border-[#0B0D17] bg-white text-transparent'
                }`}
                aria-label="Select place"
              >
                <Check className="h-3.5 w-3.5 stroke-[3]" />
              </button>
            ) : (
              <span
                className="inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-tight"
                style={{ backgroundColor: cat.softBg, color: cat.textColor }}
              >
                <span>{cat.emoji}</span>
                <span>{cat.label}</span>
              </span>
            )}

            {place.isFree && (
              <span className="sticker-stamp inline-flex items-center rounded-full bg-[#00D67D] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#0B0D17]">
                FREE
              </span>
            )}
            {place.status === 'visited' && (
              <span className="sticker-stamp inline-flex items-center gap-1 rounded-full bg-[#B8FF3B] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#0B0D17]">
                <CheckCircle2 className="h-2.5 w-2.5 stroke-[2.5]" /> Visited
              </span>
            )}
            {closedToday && (
              <span className="sticker-stamp inline-flex items-center gap-1 rounded-full bg-[#FF4D6D] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
                <Ban className="h-2.5 w-2.5" /> Closed today
              </span>
            )}
          </div>

          {!selectMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(place.id);
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[#E8E0D3] bg-[#FBF8F3] text-[#6B6358] transition hover:scale-105 hover:border-[#FF4D6D]"
              aria-label={place.favorite ? 'Remove from favorites' : 'Add to favorites'}
            >
              <Heart
                className={`h-4 w-4 transition ${
                  place.favorite ? 'fill-[#FF4D6D] text-[#FF4D6D]' : ''
                }`}
              />
            </button>
          )}
        </div>

        {/* Title + price tier / reels count */}
        <div className="mb-2 flex items-start justify-between gap-2">
          <h3 className="font-display line-clamp-2 text-[16.5px] font-extrabold leading-tight text-[#1E1B16] sm:text-[19px]">
            {place.placeName || 'Untitled Spot'}
          </h3>
          {place.priceTier && !place.isFree && (
            <span className="shrink-0 rounded-lg border border-[#0B0D17]/20 bg-[#F3EDE2] px-1.5 py-0.5 text-[11px] font-extrabold text-[#1E1B16]">
              {place.priceTier}
            </span>
          )}
        </div>

        {/* Location & distance badges */}
        <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[#6B6358]">
          <span
            title={
              place.estimatedDistanceKm !== null
                ? `Approximate distance from ${homeCity} center`
                : undefined
            }
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold"
            style={{ backgroundColor: dist.softBg, color: dist.color }}
          >
            {distLabel}
            {place.estimatedDistanceKm !== null && place.distanceBucket !== 'unknown' && (
              <span>· {place.estimatedDistanceKm} km</span>
            )}
          </span>
          {liveDistanceKm !== null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#00C2FF] px-2 py-0.5 text-[10.5px] font-extrabold text-[#0B0D17]">
              <Navigation className="h-2.5 w-2.5" /> {liveDistanceKm.toFixed(1)} km from you
            </span>
          )}
          {locationLine && (
            <span className="inline-flex items-center gap-0.5 truncate font-medium">
              <MapPin className="h-3 w-3 shrink-0 text-[#9A9082]" />
              <span className="truncate">{locationLine}</span>
            </span>
          )}
        </div>

        {/* Status / Budget / Travel time / Verdict pills */}
        {(place.scanStatus !== 'done' ||
          place.needsReview ||
          (place.mergedCount ?? 1) > 1 ||
          place.budgetNote ||
          place.travelTime ||
          place.openWindow ||
          verdictMeta) && (
          <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
            {place.scanStatus === 'pending' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#1E1B16] px-2 py-0.5 text-[10.5px] font-bold text-white">
                <Clock className="h-3 w-3" /> Queued
              </span>
            )}
            {place.scanStatus === 'scanning' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#5B3DF5] px-2 py-0.5 text-[10.5px] font-bold text-white">
                <Loader2 className="h-3 w-3 animate-spin" /> Sorting…
              </span>
            )}
            {place.scanStatus === 'error' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FF4D6D] px-2 py-0.5 text-[10.5px] font-bold text-white">
                <AlertCircle className="h-3 w-3" /> Failed
              </span>
            )}
            {place.scanStatus === 'done' && place.needsReview && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#0B0D17] bg-[#FFD426] px-2 py-0.5 text-[10.5px] font-extrabold text-[#0B0D17]">
                <Sparkles className="h-3 w-3" /> Review
              </span>
            )}
            {(place.mergedCount ?? 1) > 1 && (
              <span className="inline-flex items-center rounded-full border border-[#0B0D17] bg-[#0B0D17] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#B8FF3B]">
                {place.mergedCount} reels
              </span>
            )}
            {place.budgetNote && !place.isFree && (
              <span className="inline-flex items-center rounded-md bg-[#ECE8FF] px-1.5 py-0.5 text-[10.5px] font-extrabold text-[#3A1FC4]">
                {place.budgetNote}
              </span>
            )}
            {place.travelTime && (
              <span className="inline-flex items-center rounded-md bg-[#D9F4FF] px-1.5 py-0.5 text-[10.5px] font-bold text-[#00668F]">
                🚗 {place.travelTime}
              </span>
            )}
            {place.openWindow && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#FFF6C2] px-1.5 py-0.5 text-[10.5px] font-bold text-[#8F6200]">
                <Clock className="h-2.5 w-2.5" /> {place.openWindow}
              </span>
            )}
            {verdictMeta && (
              <span
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold"
                style={{ backgroundColor: verdictMeta.bg, color: verdictMeta.color }}
              >
                {verdictMeta.emoji} {verdictMeta.label}
              </span>
            )}
          </div>
        )}

        {/* Highlights */}
        {place.mustTry && (
          <p className="mb-3 line-clamp-3 text-[12.5px] leading-relaxed text-[#6B6358]">
            {place.mustTry}
          </p>
        )}

        {/* Footer actions */}
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#F0EAE0] pt-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleVisited(place.id);
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-bold transition ${
              place.status === 'visited'
                ? 'bg-[#E6F0EA] text-[#2D5A43] hover:bg-[#d7e8de]'
                : 'text-[#6B6358] hover:bg-[#F3EDE2] hover:text-[#1E1B16]'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {place.status === 'visited' ? 'Visited' : 'Mark visited'}
          </button>

          <a
            href={buildGoogleMapsUrl(place)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-extrabold text-[#C8553D] transition hover:bg-[#F9EAE5]"
          >
            Maps <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </article>
  );
}
