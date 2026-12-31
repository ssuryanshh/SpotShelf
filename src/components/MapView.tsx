import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Compass, Globe, Loader2, Map as MapIcon, MapPin } from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_MAP,
  DISTANCE_BUCKETS,
  type AppSettings,
  type Category,
  type DistanceBucket,
  type PlaceRecord,
} from '../types';
import { buildGoogleMapsUrl, geocodePlace } from '../lib/geocode';

const Globe3DView = lazy(() => import('./Globe3DView'));

interface MapViewProps {
  places: PlaceRecord[];
  thumbs: Map<string, string>;
  settings: AppSettings;
  isDark?: boolean;
  onOpenPlace: (place: PlaceRecord) => void;
  onUpdatePlace: (place: PlaceRecord) => Promise<void>;
}

export function MapView({
  places,
  thumbs,
  settings,
  isDark = false,
  onOpenPlace,
  onUpdatePlace,
}: MapViewProps) {
  const [viewMode, setViewMode] = useState<'street' | 'globe'>('street');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<Category | 'all'>('all');
  const [distanceFilter, setDistanceFilter] = useState<DistanceBucket | 'all'>('all');
  const [geocodingBatch, setGeocodingBatch] = useState(false);
  const [geoProgress, setGeoProgress] = useState({ done: 0, total: 0, found: 0 });
  const stopRef = useRef(false);

  const filtered = useMemo(
    () =>
      places.filter((p) => {
        if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
        if (distanceFilter !== 'all' && p.distanceBucket !== distanceFilter) return false;
        return true;
      }),
    [places, categoryFilter, distanceFilter]
  );

  const pinned = useMemo(
    () => filtered.filter((p) => p.lat !== null && p.lng !== null),
    [filtered]
  );

  const unpinnedAll = useMemo(
    () =>
      places.filter(
        (p) =>
          (p.lat === null || p.lng === null) &&
          p.placeName &&
          p.placeName !== 'Unknown Place' &&
          !p.isNotAPlace
      ),
    [places]
  );

  // Initialize Leaflet map once when in street view
  useEffect(() => {
    if (viewMode !== 'street') return;
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [settings.homeLat, settings.homeLng],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, [viewMode]);

  // Re-render markers whenever filtered list changes
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    // Home marker
    const homeIcon = L.divIcon({
      className: 'spotshelf-marker',
      html: `<div style="width:20px;height:20px;border-radius:9999px;background:#1E1B16;border:3px solid #FFFDF9;box-shadow:0 2px 8px rgba(0,0,0,0.3);"></div>`,
      iconSize: [20, 20],
      iconAnchor: [10, 10],
    });
    L.marker([settings.homeLat, settings.homeLng], { icon: homeIcon })
      .bindTooltip(`${settings.homeCity} Center`, { direction: 'top', offset: [0, -8] })
      .addTo(layer);

    const bounds: L.LatLngExpression[] = [];

    for (const p of pinned) {
      if (p.lat === null || p.lng === null) continue;
      const cat = CATEGORY_MAP[p.category] ?? CATEGORY_MAP.other;
      const icon = L.divIcon({
        className: 'spotshelf-marker',
        html: `<div class="spotshelf-pin" style="background:${cat.color}"><span class="spotshelf-pin-inner">${cat.emoji}</span></div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 32],
        popupAnchor: [0, -30],
      });

      const thumb = thumbs.get(p.id);
      const locationStr = [p.area, p.city !== settings.homeCity ? p.city : '']
        .filter(Boolean)
        .join(', ');

      const popupNode = document.createElement('div');
      popupNode.innerHTML = `
        <div>
          <div style="height:6px;width:100%;background:${cat.color};"></div>
          <div style="padding:12px;">
            <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;color:${cat.textColor};margin-bottom:3px;">
              ${cat.emoji} ${cat.label}${p.estimatedDistanceKm !== null ? ` · ${p.estimatedDistanceKm} km` : ''}${p.isFree ? ' · FREE' : ''}
            </div>
            <div style="font-family:'Bricolage Grotesque',Inter,sans-serif;font-weight:800;font-size:15px;color:#0B0D17;line-height:1.2;">
              ${escapeHtml(p.placeName)}
            </div>
            ${
              locationStr
                ? `<div style="font-size:11.5px;color:#4B5568;margin-top:3px;">${escapeHtml(locationStr)}</div>`
                : ''
            }
            ${
              p.mustTry
                ? `<div style="font-size:11px;color:#64748B;margin-top:4px;line-height:1.35;">${escapeHtml(p.mustTry.slice(0, 90))}</div>`
                : ''
            }
            <div style="display:flex;gap:6px;margin-top:10px;">
              <button data-open-id="${p.id}" style="flex:1;background:#0B0D17;color:#B8FF3B;border:2px solid #0B0D17;border-radius:10px;padding:6px 8px;font-size:11.5px;font-weight:800;cursor:pointer;">
                Details
              </button>
              <a href="${buildGoogleMapsUrl(p)}" target="_blank" rel="noopener noreferrer" style="flex:1;text-align:center;text-decoration:none;background:#5B3DF5;color:#fff;border:2px solid #0B0D17;border-radius:10px;padding:6px 8px;font-size:11.5px;font-weight:800;">
                Directions
              </a>
            </div>
          </div>
        </div>
      `;

      const openBtn = popupNode.querySelector(`[data-open-id="${p.id}"]`);
      openBtn?.addEventListener('click', () => onOpenPlace(p));

      const marker = L.marker([p.lat, p.lng], { icon }).bindPopup(popupNode);
      marker.addTo(layer);
      bounds.push([p.lat, p.lng]);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [48, 48], maxZoom: 14 });
    } else {
      map.setView([settings.homeLat, settings.homeLng], 12);
    }
  }, [pinned, thumbs, settings.homeLat, settings.homeLng, settings.homeCity, viewMode]);

  const handleBatchGeocode = async () => {
    if (geocodingBatch) {
      stopRef.current = true;
      return;
    }
    stopRef.current = false;
    setGeocodingBatch(true);
    let found = 0;
    const queue = [...unpinnedAll];
    setGeoProgress({ done: 0, total: queue.length, found: 0 });

    for (let i = 0; i < queue.length; i++) {
      if (stopRef.current) break;
      const item = queue[i];
      const hit = await geocodePlace(item, settings);
      if (hit) {
        found++;
        await onUpdatePlace({
          ...item,
          lat: hit.lat,
          lng: hit.lng,
          estimatedDistanceKm: item.estimatedDistanceKm ?? hit.distanceKm,
          distanceBucket:
            item.distanceBucket === 'unknown' ? hit.distanceBucket : item.distanceBucket,
          updatedAt: Date.now(),
        });
      }
      setGeoProgress({ done: i + 1, total: queue.length, found });
      // Polite rate limit for free Nominatim service (~1 req/sec)
      await new Promise((r) => setTimeout(r, 1100));
    }
    setGeocodingBatch(false);
  };

  return (
    <div className="space-y-3">
      {/* Filter & status bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E0D3] bg-[#FFFDF9] p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDistanceFilter('all')}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              distanceFilter === 'all'
                ? 'bg-[#1E1B16] text-white'
                : 'bg-[#F3EDE2] text-[#6B6358] hover:text-[#1E1B16]'
            }`}
          >
            All distances
          </button>
          {DISTANCE_BUCKETS.filter((b) => b.id !== 'unknown').map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() =>
                setDistanceFilter((cur) => (cur === b.id ? 'all' : b.id))
              }
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                distanceFilter === b.id
                  ? 'text-white shadow-sm'
                  : 'bg-[#F3EDE2] text-[#6B6358] hover:text-[#1E1B16]'
              }`}
              style={distanceFilter === b.id ? { backgroundColor: b.color } : undefined}
            >
              {b.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Street Map | 3D Globe toggle */}
          <div className="inline-flex rounded-full border border-[#E8E0D3] bg-[#FBF8F3] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('street')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-semibold transition ${
                viewMode === 'street'
                  ? 'bg-[#1E1B16] text-white shadow-sm'
                  : 'text-[#6B6358] hover:text-[#1E1B16]'
              }`}
            >
              <MapIcon className="h-3 w-3" /> Street
            </button>
            <button
              type="button"
              onClick={() => setViewMode('globe')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-semibold transition ${
                viewMode === 'globe'
                  ? 'bg-[#C8553D] text-white shadow-sm'
                  : 'text-[#6B6358] hover:text-[#1E1B16]'
              }`}
            >
              <Globe className="h-3 w-3" /> 3D Globe
            </button>
          </div>

          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6358]">
            <MapPin className="h-3.5 w-3.5 text-[#C8553D]" />
            {pinned.length}/{filtered.length}
          </span>
          {unpinnedAll.length > 0 && (
            <button
              type="button"
              onClick={handleBatchGeocode}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                geocodingBatch
                  ? 'bg-red-50 text-red-600 ring-1 ring-red-200'
                  : 'bg-[#2D5A43] text-white hover:bg-[#234935]'
              }`}
            >
              {geocodingBatch ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Stop ({geoProgress.done}/{geoProgress.total} · {geoProgress.found} found)
                </>
              ) : (
                <>
                  <Compass className="h-3.5 w-3.5" />
                  Find {unpinnedAll.length} missing pins
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Category pills */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition ${
            categoryFilter === 'all'
              ? 'border-[#1E1B16] bg-[#1E1B16] text-white'
              : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358]'
          }`}
        >
          All spots
        </button>
        {CATEGORIES.map((c) => {
          const active = categoryFilter === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategoryFilter((cur) => (cur === c.id ? 'all' : c.id))}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                active
                  ? 'border-transparent text-white shadow-sm'
                  : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358] hover:bg-[#F3EDE2]'
              }`}
              style={active ? { backgroundColor: c.color } : undefined}
            >
              <span>{c.emoji}</span>
              <span>{c.label}</span>
            </button>
          );
        })}
      </div>

      {/* Map canvas or lazy-loaded Three.js 3D Trip Arcs Globe */}
      {viewMode === 'globe' ? (
        <Suspense
          fallback={
            <div className="flex h-[62vh] min-h-[440px] items-center justify-center rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] text-sm font-medium text-[#6B6358]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#C8553D]" />
              Loading 3D Trip Globe…
            </div>
          }
        >
          <Globe3DView
            places={filtered}
            settings={settings}
            isDark={isDark}
            onOpenPlace={onOpenPlace}
          />
        </Suspense>
      ) : (
        <div className="relative overflow-hidden rounded-3xl border border-[#E8E0D3] shadow-sm">
          <div ref={containerRef} className="h-[62vh] min-h-[420px] w-full" />
          {pinned.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#FBF8F3]/60 backdrop-blur-[1px]">
              <div className="rounded-2xl border border-[#E8E0D3] bg-[#FFFDF9] px-5 py-4 text-center shadow-lg">
                <p className="font-display text-base font-semibold text-[#1E1B16]">
                  No pinned places match this filter
                </p>
                <p className="mt-1 text-xs text-[#6B6358]">
                  Click “Find missing pins” above or adjust your filters.
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
