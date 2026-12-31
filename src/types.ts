export type ShelfKind = 'places' | 'movies' | 'books';

export type MediaStatus = 'queue' | 'active' | 'done';

export type MediaFormat =
  | 'movie'
  | 'series'
  | 'anime'
  | 'documentary'
  | 'fiction'
  | 'non-fiction'
  | 'self-help'
  | 'biography'
  | 'business'
  | 'sci-fi'
  | 'other';

export interface MediaItem {
  id: string;
  shelf: 'movies' | 'books';
  fileHash: string;
  originalFilename: string;
  createdAt: number;
  updatedAt: number;

  title: string;
  creator: string; // Director (movies) or Author (books)
  format: MediaFormat;
  genre: string;
  year: number | null;
  lengthLabel: string; // "2h 28m", "3 seasons", "320 pages"
  platform: string; // "Netflix", "Prime", "Hotstar", "Kindle", etc.
  language: string; // "English", "Hindi", "Malayalam", "Korean"
  hook: string; // Why watch/read it
  coverUrl: string; // Free external URL (0 bytes in Neon!)

  status: MediaStatus;
  favorite: boolean;
  rating: number;
  /** Genuine public audience score (e.g. 8.7 for IMDb/TVMaze out of 10, or 4.0 for Open Library out of 5) */
  publicRating?: number | null;
  ratingSource?: string;
  imdbId?: string;
  verdict?: VisitVerdict;
  notes: string;
  tags: string[];

  mergedCount?: number;
  instagramHandle?: string;
  hasImage?: boolean;
  sourceImageId?: string;
  scanStatus: ScanStatus;
  scanError: string;
  scannedAt: number | null;
}

export type Category =
  | 'restaurant'
  | 'cafe'
  | 'market'
  | 'temple'
  | 'playzone'
  | 'activity'
  | 'nature'
  | 'nightlife'
  | 'shopping'
  | 'other';

export type ScreenshotKind =
  | 'single_place'
  | 'list_post'
  | 'map_infographic'
  | 'decision_matrix'
  | 'not_a_place';

export type DistanceBucket = 'local' | 'nearby' | 'far' | 'unknown';

export type ScanStatus = 'pending' | 'scanning' | 'done' | 'error';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type PlaceStatus = 'want' | 'visited';

export type PriceTier = '₹' | '₹₹' | '₹₹₹' | '';

export type VisitVerdict = '' | 'worth' | 'one-time' | 'skip';

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export const VERDICT_OPTIONS: { id: VisitVerdict; label: string; emoji: string; color: string; bg: string }[] = [
  { id: 'worth', label: 'Worth the hype', emoji: '🔥', color: '#2D5A43', bg: '#E6F0EA' },
  { id: 'one-time', label: 'Good once', emoji: '👍', color: '#82560E', bg: '#FBF2DE' },
  { id: 'skip', label: 'Skip / Overhyped', emoji: '🫤', color: '#9E3823', bg: '#FBECE8' },
];

export interface PlaceRecord {
  id: string;
  /** SHA-256 hash of original screenshot for deduping */
  fileHash: string;
  originalFilename: string;
  createdAt: number;
  updatedAt: number;

  /** Extracted or user-edited fields */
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
  notes: string;
  priceTier: PriceTier;
  bestTime: string;
  tags: string[];

  /** "Don't waste a trip" alerts, budget, travel time & contact */
  closedDays?: string[];
  openWindow?: string;
  verdict?: VisitVerdict;
  isFree?: boolean;
  budgetNote?: string;
  travelTime?: string;
  contactPhone?: string;
  screenshotKind?: ScreenshotKind;
  /** Shared image blob ID when multiple places were extracted from 1 list screenshot */
  sourceImageId?: string;

  /** Organization & triage */
  status: PlaceStatus;
  favorite: boolean;
  rating: number;
  needsReview: boolean;
  isNotAPlace: boolean;
  confidence: ConfidenceLevel;
  reviewReason: string;
  hasImage: boolean;
  imageUrl?: string;
  extraImageIds?: string[];
  sourceFilenames?: string[];
  sourceType?: 'screenshot' | 'text' | 'ai-chat' | 'demo' | 'share';
  mergedCount?: number;

  /** AI Scan queue state */
  scanStatus: ScanStatus;
  scanError: string;
  scannedAt: number | null;
  isDemo?: boolean;
}

export interface PlaceImageRecord {
  id: string;
  thumbBlob: Blob;
  previewBlob: Blob;
  mimeType: string;
  width: number;
  height: number;
}

export interface AppSettings {
  id: 'default';
  geminiApiKey: string;
  geminiModel: string;
  homeCity: string;
  homeLat: number;
  homeLng: number;
  concurrency: number;
  autoScanOnImport: boolean;
  nearbyMaxKm: number;
  localMaxKm: number;
  dismissedDuplicates?: string[];
  dismissedMediaDuplicates?: string[];
  syncToken?: string;
  autoSyncNeon?: boolean;
  lastSyncedAt?: number | null;
}

export type ActiveTab = 'explore' | 'chat' | 'map' | 'lists' | 'review' | 'import' | 'settings';

export interface TripList {
  id: string;
  slug: string;
  title: string;
  description: string;
  emoji: string;
  placeIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface SharedListSnapshot {
  title: string;
  description: string;
  emoji: string;
  places: {
    placeName: string;
    category: Category;
    distanceBucket: DistanceBucket;
    area: string;
    city: string;
    mustTry: string;
    priceTier: PriceTier;
    bestTime: string;
    lat: number | null;
    lng: number | null;
  }[];
}

export interface ItineraryStop {
  timeSlot: string;
  placeId: string;
  note: string;
  travelTip: string;
}

export interface ItineraryPlan {
  title: string;
  summary: string;
  totalEstimate: string;
  stops: ItineraryStop[];
  isLocalFallback?: boolean;
}

export function isClosedToday(place: Pick<PlaceRecord, 'closedDays'>): boolean {
  if (!place.closedDays || place.closedDays.length === 0) return false;
  const today = new Date()
    .toLocaleDateString('en-US', { weekday: 'long' })
    .toLowerCase();
  return place.closedDays.some((d) => d.trim().toLowerCase() === today);
}

export interface SuggestedNewPlace {
  placeName: string;
  category: Category;
  distanceBucket: DistanceBucket;
  area: string;
  city: string;
  mustTry: string;
  priceTier: PriceTier;
  bestTime: string;
  tags: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  recommendedPlaceIds?: string[];
  newSuggestions?: SuggestedNewPlace[];
  createdAt: number;
  isLocalFallback?: boolean;
}

export type SortOption = 'newest' | 'most-saved' | 'distance' | 'name' | 'category' | 'favorites';

export interface FilterState {
  search: string;
  distance: DistanceBucket | 'all';
  category: Category | 'all';
  area: string;
  status: 'all' | 'want' | 'visited' | 'favorite' | 'free' | 'pending' | 'review';
  sort: SortOption;
}

export interface CategoryMeta {
  id: Category;
  label: string;
  emoji: string;
  color: string;
  softBg: string;
  textColor: string;
}

export const CATEGORIES: CategoryMeta[] = [
  { id: 'restaurant', label: 'Restaurant', emoji: '🍽️', color: '#FF4D6D', softBg: '#FFE5EB', textColor: '#B8143A' },
  { id: 'cafe', label: 'Café', emoji: '☕', color: '#FF8A00', softBg: '#FFF0D6', textColor: '#A85200' },
  { id: 'market', label: 'Market', emoji: '🛍️', color: '#FFD426', softBg: '#FFF8CC', textColor: '#7A5B00' },
  { id: 'temple', label: 'Temple', emoji: '🛕', color: '#FF5E1F', softBg: '#FFE8DC', textColor: '#B03400' },
  { id: 'playzone', label: 'Playzone', emoji: '🎮', color: '#5B3DF5', softBg: '#ECE8FF', textColor: '#3A1FC4' },
  { id: 'activity', label: 'Culture & Fun', emoji: '🎨', color: '#7C3AED', softBg: '#F3E8FF', textColor: '#5B21B6' },
  { id: 'nature', label: 'Nature & Trip', emoji: '🌿', color: '#00B86B', softBg: '#D8FBEB', textColor: '#006B3E' },
  { id: 'nightlife', label: 'Nightlife', emoji: '🍹', color: '#E11D84', softBg: '#FCE2F0', textColor: '#9E0E5B' },
  { id: 'shopping', label: 'Shopping', emoji: '✨', color: '#00AEEF', softBg: '#D9F4FF', textColor: '#00668F' },
  { id: 'other', label: 'Other', emoji: '📍', color: '#475569', softBg: '#E8ECF2', textColor: '#1E293B' },
];

export const CATEGORY_MAP: Record<Category, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
) as Record<Category, CategoryMeta>;

export const DISTANCE_BUCKETS: {
  id: DistanceBucket;
  label: string;
  shortLabel: string;
  description: string;
  color: string;
  softBg: string;
}[] = [
  { id: 'local', label: 'In BLR', shortLabel: 'BLR', description: 'Inside city limits', color: '#00A862', softBg: '#D8FBEB' },
  { id: 'nearby', label: 'Nearby', shortLabel: 'Nearby', description: 'Day trip / short drive', color: '#B07D00', softBg: '#FFF5BF' },
  { id: 'far', label: 'Far Away', shortLabel: 'Far', description: 'Weekend / travel trip', color: '#E62E57', softBg: '#FFE0E7' },
  { id: 'unknown', label: 'Unsorted', shortLabel: 'Unsorted', description: 'Distance unknown yet', color: '#475569', softBg: '#E8ECF2' },
];

export const DISTANCE_MAP = Object.fromEntries(
  DISTANCE_BUCKETS.map((d) => [d.id, d])
) as Record<DistanceBucket, (typeof DISTANCE_BUCKETS)[number]>;

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  geminiApiKey: '',
  geminiModel: 'gemini-3.8-flash',
  homeCity: 'Bengaluru',
  homeLat: 12.9716,
  homeLng: 77.5946,
  concurrency: 2,
  autoScanOnImport: true,
  autoSyncNeon: true,
  localMaxKm: 30,
  nearbyMaxKm: 150,
};

export function getDistanceLabel(bucket: DistanceBucket, homeCity = 'BLR'): string {
  if (bucket === 'local') {
    const short = homeCity.toLowerCase().includes('bengaluru') || homeCity.toLowerCase().includes('bangalore')
      ? 'BLR'
      : homeCity;
    return `In ${short}`;
  }
  return DISTANCE_MAP[bucket].label;
}
