import type { AppSettings, DistanceBucket, PlaceRecord } from '../types';
import { haversineKm } from './imageUtils';

export interface GeocodeResult {
  lat: number;
  lng: number;
  distanceKm: number;
  distanceBucket: DistanceBucket;
  displayName: string;
}

/**
 * Uses free OpenStreetMap Nominatim search to locate a place on the map
 * when the AI screenshot scan did not return coordinates.
 */
export async function geocodePlace(
  place: Pick<PlaceRecord, 'placeName' | 'area' | 'city'>,
  settings: AppSettings
): Promise<GeocodeResult | null> {
  const queries: string[] = [];
  const cityHint = place.city || settings.homeCity;

  if (place.placeName && place.area) {
    queries.push(`${place.placeName}, ${place.area}, ${cityHint}, India`);
  }
  if (place.placeName && place.city) {
    queries.push(`${place.placeName}, ${place.city}, India`);
  }
  if (place.placeName) {
    queries.push(`${place.placeName}, ${settings.homeCity}, India`);
  }
  if (place.area) {
    queries.push(`${place.area}, ${cityHint}, India`);
  }

  for (const q of queries) {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(
      q
    )}`;
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
        },
      });
      if (!res.ok) continue;
      const results = await res.json();
      if (Array.isArray(results) && results.length > 0) {
        const hit = results[0];
        const lat = Number(hit.lat);
        const lng = Number(hit.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const distanceKm = haversineKm(
            settings.homeLat,
            settings.homeLng,
            lat,
            lng
          );
          let distanceBucket: DistanceBucket = 'far';
          if (distanceKm <= settings.localMaxKm) distanceBucket = 'local';
          else if (distanceKm <= settings.nearbyMaxKm) distanceBucket = 'nearby';
          return {
            lat,
            lng,
            distanceKm,
            distanceBucket,
            displayName: String(hit.display_name ?? ''),
          };
        }
      }
    } catch {
      // Try next fallback query
    }
    // Polite spacing between fallback queries
    await new Promise((r) => setTimeout(r, 350));
  }

  return null;
}

export function buildGoogleMapsUrl(place: PlaceRecord): string {
  if (place.lat !== null && place.lng !== null) {
    const label = [place.placeName, place.area].filter(Boolean).join(' ');
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      label || `${place.lat},${place.lng}`
    )}&query_place_id=&center=${place.lat},${place.lng}`;
  }
  const query = [place.placeName, place.area, place.city].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Generates a single Google Maps multi-stop driving/walking route URL
 * for all stops in a Day-Trip itinerary!
 */
export function buildMultiStopRouteUrl(stops: PlaceRecord[]): string {
  if (stops.length === 0) return 'https://www.google.com/maps';
  const toParam = (p: PlaceRecord) =>
    p.lat !== null && p.lng !== null
      ? `${p.lat},${p.lng}`
      : [p.placeName, p.area, p.city].filter(Boolean).join(', ');

  if (stops.length === 1) return buildGoogleMapsUrl(stops[0]);
  const origin = encodeURIComponent(toParam(stops[0]));
  const destination = encodeURIComponent(toParam(stops[stops.length - 1]));
  const waypoints = stops
    .slice(1, -1)
    .map((s) => encodeURIComponent(toParam(s)))
    .join('%7C');
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}${
    waypoints ? `&waypoints=${waypoints}` : ''
  }&travelmode=driving`;
}
