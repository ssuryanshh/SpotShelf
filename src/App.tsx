import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Bookmark,
  CheckSquare,
  Cloud,
  Command,
  Compass,
  Download,
  GitMerge,
  Heart,
  Layers,
  Map as MapIcon,
  MessageCircleHeart,
  Navigation,
  Plus,
  Search,
  Settings,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_MAP,
  DEFAULT_SETTINGS,
  DISTANCE_BUCKETS,
  getDistanceLabel,
  type ActiveTab,
  type AppSettings,
  type Category,
  type ChatMessage,
  type DistanceBucket,
  type FilterState,
  type MediaItem,
  type PlaceRecord,
  type SharedListSnapshot,
  type ShelfKind,
  type SortOption,
  type SuggestedNewPlace,
  type TripList,
} from './types';
import {
  clearAllData,
  deleteMediaItem,
  deletePlace,
  deletePlaceRecordOnly,
  deletePlacesBulk,
  deleteTripList,
  getAllMediaItems,
  getAllPlaces,
  getAllThumbs,
  getAllTripLists,
  getPlaceImage,
  getSettings,
  saveMediaItem,
  savePlace,
  savePlaceWithImage,
  saveSettings,
  saveTripList,
} from './lib/db';
import {
  compressScreenshot,
  formatPlaceNameFallback,
  hashFile,
  haversineKm,
} from './lib/imageUtils';
import {
  analyzeScreenshotMultiWithGemini,
  analyzeScreenshotWithGemini,
  GeminiApiError,
} from './lib/gemini';
import {
  findDuplicatePairs,
  findMatchesForCandidate,
  mergePlaceRecords,
  type DuplicatePair,
} from './lib/duplicates';
import {
  checkNeonHealth,
  decodeShareSnapshot,
  deleteMediaInNeon,
  deletePlaceInNeon,
  fetchMediaFromNeon,
  fetchSealedPlacesQuery,
  fetchSharedListFromNeon,
  syncPlacesWithNeon,
  upsertMediaInNeon,
  upsertPlaceInNeon,
  type NeonHealthStatus,
} from './lib/neonSync';
import { getNeonCurrentUser, type NeonSessionUser } from './lib/neonAuth';
import { subscribeToLivePlaces } from './lib/neonRealtime';
import type { SealedLiveQuery } from '@neon/realtime/client';
import { createDemoPlaces } from './lib/demoData';
import { PlaceCard } from './components/PlaceCard';
import { PlaceModal } from './components/PlaceModal';
import { AddPlaceModal } from './components/AddPlaceModal';
import { ConciergeChatView } from './components/ConciergeChatView';
import { ReviewQueueView } from './components/ReviewQueueView';
import { MapView } from './components/MapView';
import { ImportView } from './components/ImportView';
import { SettingsView } from './components/SettingsView';
import { ScanProgressBar } from './components/ScanProgressBar';
import { SharedListPublicView, TripListsView } from './components/TripListsView';
import { ThemeToggle, runDarkModeWipe } from './components/ThemeToggle';
import { CommandPalette } from './components/CommandPalette';
import { ShuffleOverlay } from './components/ShuffleOverlay';
import { MediaShelfView, type MediaTab } from './components/MediaShelfView';
import { findMediaDuplicatePairs } from './lib/mediaDuplicates';
import { fetchLiveWeather, type LiveWeather } from './lib/weather';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const INITIAL_FILTERS: FilterState = {
  search: '',
  distance: 'all',
  category: 'all',
  area: 'all',
  status: 'all',
  sort: 'newest',
};

export function App() {
  const [shelf, setShelf] = useState<ShelfKind>(() => {
    try {
      const s = new URLSearchParams(window.location.search).get('shelf');
      if (s === 'movies' || s === 'books') return s;
    } catch {
      // ignore
    }
    return 'places';
  });
  const [tab, setTab] = useState<ActiveTab>('explore');
  const [mediaTab, setMediaTab] = useState<MediaTab>('explore');
  const [showAddMedia, setShowAddMedia] = useState(false);
  const [places, setPlaces] = useState<PlaceRecord[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [thumbs, setThumbs] = useState<Map<string, string>>(new Map());
  const thumbsRef = useRef<Map<string, string>>(new Map());
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);
  const [activePlace, setActivePlace] = useState<PlaceRecord | null>(null);
  const [showAddPlace, setShowAddPlace] = useState(false);
  const [sharePrefillQuery, setSharePrefillQuery] = useState('');
  const [triageMode, setTriageMode] = useState<'review' | 'duplicates'>('review');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [tripLists, setTripLists] = useState<TripList[]>([]);
  const [sharedView, setSharedView] = useState<SharedListSnapshot | null>(null);

  // Near Me Radar state (#1)
  const [nearMeActive, setNearMeActive] = useState(false);
  const [nearMeRadiusKm, setNearMeRadiusKm] = useState(5);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number; label: string } | null>(null);

  // NeonDB sync, Auth & Realtime state
  const [neonHealth, setNeonHealth] = useState<NeonHealthStatus | null>(null);
  const [neonUser, setNeonUser] = useState<NeonSessionUser | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [syncingNeon, setSyncingNeon] = useState(false);

  // Dark mode + Command Palette + GSAP Shuffle + Bento live weather
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('spotshelf-theme');
      if (saved === 'dark') {
        document.documentElement.classList.add('dark');
        return true;
      }
      document.documentElement.classList.remove('dark');
      return false;
    } catch {
      return false;
    }
  });
  const [cmdOpen, setCmdOpen] = useState(false);
  const [shufflePool, setShufflePool] = useState<PlaceRecord[] | null>(null);
  const [bentoWeather, setBentoWeather] = useState<LiveWeather | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const bentoRef = useRef<HTMLDivElement | null>(null);

  const applyThemeImmediate = useCallback((dark: boolean) => {
    setIsDark(dark);
    if (dark) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
    try {
      localStorage.setItem('spotshelf-theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage restrictions
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', dark ? '#090B12' : '#F4F5FB');
  }, []);

  const handleThemeToggle = useCallback(
    (nextDark: boolean, origin: { x: number; y: number }) => {
      runDarkModeWipe(nextDark, origin, applyThemeImmediate);
    },
    [applyThemeImmediate]
  );

  // Global Ctrl+K / Cmd+K shortcut for Command Palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Fetch subtle live weather for the Bento dashboard tile
  useEffect(() => {
    fetchLiveWeather(settings.homeLat, settings.homeLng, settings.homeCity).then(
      (w) => {
        if (w) setBentoWeather(w);
      }
    );
  }, [settings.homeLat, settings.homeLng, settings.homeCity]);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Import state
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState({
    done: 0,
    total: 0,
    added: 0,
    skipped: 0,
  });

  // Scanning queue state
  const [isScanning, setIsScanning] = useState(false);
  const [lastScanError, setLastScanError] = useState('');
  const [singleScanningId, setSingleScanningId] = useState<string | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanningFlagRef = useRef(false);
  const placesRef = useRef<PlaceRecord[]>([]);
  const mediaItemsRef = useRef<MediaItem[]>([]);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);

  // Toast & PWA install prompt
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    placesRef.current = places;
  }, [places]);

  useEffect(() => {
    mediaItemsRef.current = mediaItems;
  }, [mediaItems]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshData = useCallback(async () => {
    const [allPlaces, thumbBlobs, allLists, allMedia] = await Promise.all([
      getAllPlaces(),
      getAllThumbs(),
      getAllTripLists(),
      getAllMediaItems(),
    ]);
    // Rebuild thumb URLs cleanly
    for (const url of thumbsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    const nextThumbs = new Map<string, string>();
    for (const [id, blob] of thumbBlobs.entries()) {
      nextThumbs.set(id, URL.createObjectURL(blob));
    }
    thumbsRef.current = nextThumbs;
    setThumbs(nextThumbs);
    setPlaces(allPlaces);
    setTripLists(allLists);
    setMediaItems(allMedia);
  }, []);

  const handleCheckNeon = useCallback(async () => {
    const status = await checkNeonHealth();
    setNeonHealth(status);
  }, []);

  useEffect(() => {
    (async () => {
      const savedSettings = await getSettings();
      setSettings(savedSettings);
      await refreshData();
      setLoading(false);

      // Check Neon Functions + Auth session silently
      checkNeonHealth().then(setNeonHealth);
      getNeonCurrentUser().then((u) => {
        if (u) setNeonUser(u);
      });

      // Handle PWA Share Target (#3): /?share_title=...&share_text=...&share_url=...
      const params = new URLSearchParams(window.location.search);
      const sharedText = [
        params.get('share_title'),
        params.get('share_text'),
        params.get('share_url'),
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (sharedText) {
        setSharePrefillQuery(sharedText);
        setShowAddPlace(true);
        window.history.replaceState({}, '', window.location.pathname);
      }

      // Handle Shareable Trip List links (#6): ?list=slug OR #shared=encoded
      const listSlug = params.get('list');
      if (listSlug) {
        fetchSharedListFromNeon(listSlug).then((snap) => {
          if (snap) setSharedView(snap);
        });
      } else if (window.location.hash.startsWith('#shared=')) {
        const encoded = window.location.hash.slice('#shared='.length);
        const snap = decodeShareSnapshot(encoded);
        if (snap) setSharedView(snap);
      }
    })();

    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onInstall);

    return () => {
      window.removeEventListener('beforeinstallprompt', onInstall);
      for (const url of thumbsRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      scanAbortRef.current?.abort();
    };
  }, [refreshData]);

  const existingHashes = useMemo(
    () => new Set(places.map((p) => p.fileHash).filter(Boolean)),
    [places]
  );

  const switchTab = useCallback((nextTab: ActiveTab) => {
    setShelf('places');
    setTab(nextTab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const switchShelf = useCallback((nextShelf: ShelfKind) => {
    setShelf(nextShelf);
    if (nextShelf === 'places') setTab('explore');
    else {
      setMediaTab('explore');
      setShowAddMedia(false);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
    try {
      const url = new URL(window.location.href);
      if (nextShelf === 'places') url.searchParams.delete('shelf');
      else url.searchParams.set('shelf', nextShelf);
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore
    }
  }, []);

  const currentMediaBadges = useMemo(() => {
    if (shelf === 'places') return { triage: 0, importCount: 0 };
    const scoped = mediaItems.filter((i) => i.shelf === shelf);
    const done = scoped.filter((i) => i.scanStatus === 'done');
    const queued = scoped.filter((i) => i.scanStatus === 'pending' || i.scanStatus === 'scanning');
    const failed = scoped.filter((i) => i.scanStatus === 'error');
    const dupes = findMediaDuplicatePairs(done, settings.dismissedMediaDuplicates ?? []);
    return { triage: dupes.length, importCount: queued.length + failed.length };
  }, [mediaItems, shelf, settings.dismissedMediaDuplicates]);

  const movieCount = useMemo(
    () => mediaItems.filter((i) => i.shelf === 'movies').length,
    [mediaItems]
  );

  const bookCount = useMemo(
    () => mediaItems.filter((i) => i.shelf === 'books').length,
    [mediaItems]
  );

  // Derived scan, review, and duplicate counts
  const reviewItems = useMemo(
    () => places.filter((p) => p.needsReview && p.scanStatus === 'done'),
    [places]
  );

  const duplicatePairs = useMemo(
    () => findDuplicatePairs(places, settings.dismissedDuplicates ?? []),
    [places, settings.dismissedDuplicates]
  );

  const totalTriageCount = reviewItems.length + duplicatePairs.length;

  const scanStats = useMemo(() => {
    let done = 0;
    let pending = 0;
    let failed = 0;
    let totalWithImage = 0;
    for (const p of places) {
      if (p.hasImage) totalWithImage++;
      if (p.isDemo) continue;
      if (p.scanStatus === 'done') done++;
      else if (p.scanStatus === 'pending' || p.scanStatus === 'scanning') pending++;
      else if (p.scanStatus === 'error') failed++;
    }
    return { done, pending, failed, review: reviewItems.length, totalWithImage };
  }, [places, reviewItems.length]);

  // Connect live Neon Realtime subscription when user signs in
  useEffect(() => {
    if (!neonUser) {
      setRealtimeConnected(false);
      return;
    }
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    fetchSealedPlacesQuery().then((sealed) => {
      if (cancelled || !sealed) return;
      setRealtimeConnected(true);
      cleanup = subscribeToLivePlaces(
        sealed as unknown as SealedLiveQuery<Record<string, unknown>>,
        (cloudPlaces) => {
          if (cloudPlaces.length > 0) {
            setPlaces((prev) => {
              const map = new Map(prev.map((p) => [p.id, p]));
              for (const cp of cloudPlaces) {
                const existing = map.get(cp.id);
                if (!existing || cp.updatedAt >= existing.updatedAt) {
                  map.set(cp.id, cp);
                }
              }
              return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
            });
          }
        },
        () => setRealtimeConnected(false)
      );
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [neonUser]);

  const updatePlaceInStateAndDb = useCallback(async (updated: PlaceRecord) => {
    await savePlace(updated);
    setPlaces((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setActivePlace((cur) => (cur?.id === updated.id ? updated : cur));
    if (
      neonHealth?.connected &&
      neonUser &&
      updated.scanStatus !== 'pending' &&
      updated.scanStatus !== 'scanning'
    ) {
      upsertPlaceInNeon(updated).catch(() => {});
    }
  }, [neonHealth?.connected, neonUser]);

  const handleSaveMediaItem = useCallback(
    async (item: MediaItem) => {
      await saveMediaItem(item);
      setMediaItems((prev) => {
        const exists = prev.some((x) => x.id === item.id);
        const next = exists
          ? prev.map((x) => (x.id === item.id ? item : x))
          : [item, ...prev];
        return next.sort((a, b) => b.createdAt - a.createdAt);
      });
      // Keep unfinished screenshot queue/error rows strictly local until sorted!
      if (neonHealth?.connected && neonUser && item.scanStatus === 'done') {
        upsertMediaInNeon(item).catch(() => {});
      }
    },
    [neonHealth?.connected, neonUser]
  );

  const handleDeleteMediaItem = useCallback(
    async (id: string) => {
      await deleteMediaItem(id);
      setMediaItems((prev) => prev.filter((x) => x.id !== id));
      if (neonHealth?.connected && neonUser) {
        deleteMediaInNeon(id).catch(() => {});
      }
    },
    [neonHealth?.connected, neonUser]
  );

  // Pull cloud media items quietly once signed in
  useEffect(() => {
    if (!neonUser) return;
    let cancelled = false;
    fetchMediaFromNeon().then(async (cloud) => {
      if (cancelled || !cloud) return;
      const map = new Map(mediaItemsRef.current.map((m) => [m.id, m]));
      let changed = false;
      for (const cm of cloud) {
        const local = map.get(cm.id);
        if (!local || cm.updatedAt > local.updatedAt) {
          map.set(cm.id, cm);
          await saveMediaItem(cm);
          changed = true;
        }
      }
      if (!cancelled && changed) {
        setMediaItems(Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [neonUser]);

  const syncRunningRef = useRef(false);
  const lastAutoSyncRef = useRef(0);

  const handleSyncNeon = useCallback(async (opts?: { silent?: boolean }) => {
    if (syncRunningRef.current) return;
    syncRunningRef.current = true;
    setSyncingNeon(true);
    try {
      const res = await syncPlacesWithNeon(placesRef.current);
      if (res.ok) {
        // Remove any local places that were deleted on another device (prevents zombie resurrection!)
        const deletedSet = new Set(res.deletedIds ?? []);
        if (deletedSet.size > 0) {
          const localToPurge = placesRef.current
            .filter((p) => deletedSet.has(p.id))
            .map((p) => p.id);
          if (localToPurge.length > 0) {
            await deletePlacesBulk(localToPurge);
            const nextThumbs = new Map(thumbsRef.current);
            for (const id of localToPurge) {
              const url = nextThumbs.get(id);
              if (url) URL.revokeObjectURL(url);
              nextThumbs.delete(id);
            }
            thumbsRef.current = nextThumbs;
            setThumbs(nextThumbs);
          }
        }

        // Preserve genuinely local pending/scanning screenshots that still have an image blob on THIS device
        const cloudIdSet = new Set(res.places.map((p) => p.id));
        const localUnsorted = placesRef.current.filter(
          (p) =>
            (p.scanStatus === 'pending' || p.scanStatus === 'scanning') &&
            !deletedSet.has(p.id) &&
            !cloudIdSet.has(p.id) &&
            thumbsRef.current.has(p.id)
        );

        for (const p of res.places) {
          await savePlace(p);
        }
        const mergedPlaces = [...localUnsorted, ...res.places].sort(
          (a, b) => b.createdAt - a.createdAt
        );
        setPlaces(mergedPlaces);

        // Also sync Movies & Books shelf items
        let mediaCount = 0;
        const cloudMedia = await fetchMediaFromNeon();
        if (cloudMedia) {
          const map = new Map<string, MediaItem>();
          for (const lm of mediaItemsRef.current) map.set(lm.id, lm);
          for (const cm of cloudMedia) {
            const ex = map.get(cm.id);
            if (!ex || cm.updatedAt > ex.updatedAt) {
              map.set(cm.id, cm);
              await saveMediaItem(cm);
            }
          }
          for (const lm of mediaItemsRef.current) {
            if (lm.scanStatus !== 'done') continue;
            const cm = cloudMedia.find((x) => x.id === lm.id);
            if (!cm || lm.updatedAt > cm.updatedAt) {
              await upsertMediaInNeon(lm);
            }
          }
          const mergedMedia = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
          setMediaItems(mergedMedia);
          mediaCount = mergedMedia.length;
        }

        lastAutoSyncRef.current = Date.now();
        const nextSettings: AppSettings = {
          ...settingsRef.current,
          lastSyncedAt: lastAutoSyncRef.current,
        };
        setSettings(nextSettings);
        await saveSettings(nextSettings);
        await handleCheckNeon();
        if (!opts?.silent) {
          notify(
            mediaCount > 0
              ? `Synced ${res.places.length} places & ${mediaCount} movies/books!`
              : `Synced ${res.places.length} places across your devices!`
          );
        }
      } else if (!opts?.silent) {
        notify(res.error || 'Sync failed — try again in a moment.');
      }
    } finally {
      syncRunningRef.current = false;
      setSyncingNeon(false);
    }
  }, [handleCheckNeon, notify]);

  // Fully automatic background sync on sign-in, tab focus, and reconnect (throttled to 30s)
  useEffect(() => {
    if (!neonUser || !neonHealth?.connected || loading) return;
    const maybeSync = () => {
      if (Date.now() - lastAutoSyncRef.current < 30_000) return;
      handleSyncNeon({ silent: true });
    };
    maybeSync();
    const onVisible = () => {
      if (document.visibilityState === 'visible') maybeSync();
    };
    const onOnline = () => maybeSync();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [neonUser, neonHealth?.connected, loading, handleSyncNeon]);

  const handleToggleNearMe = useCallback(() => {
    if (nearMeActive) {
      setNearMeActive(false);
      return;
    }
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserCoords({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            label: 'your GPS location',
          });
          setNearMeActive(true);
          notify(`Showing spots within ${nearMeRadiusKm} km of you!`);
        },
        () => {
          // Graceful fallback to configured home city center
          setUserCoords({
            lat: settingsRef.current.homeLat,
            lng: settingsRef.current.homeLng,
            label: `${settingsRef.current.homeCity} center`,
          });
          setNearMeActive(true);
          notify(
            `GPS unavailable — showing spots within ${nearMeRadiusKm} km of ${settingsRef.current.homeCity} center.`
          );
        },
        { timeout: 6000 }
      );
    } else {
      setUserCoords({
        lat: settingsRef.current.homeLat,
        lng: settingsRef.current.homeLng,
        label: `${settingsRef.current.homeCity} center`,
      });
      setNearMeActive(true);
    }
  }, [nearMeActive, nearMeRadiusKm, notify]);

  const handleSaveTripList = useCallback(async (list: TripList) => {
    await saveTripList(list);
    setTripLists((prev) => {
      const exists = prev.some((x) => x.id === list.id);
      const next = exists
        ? prev.map((x) => (x.id === list.id ? list : x))
        : [list, ...prev];
      return next.sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }, []);

  const handleDeleteTripList = useCallback(
    async (id: string) => {
      await deleteTripList(id);
      setTripLists((prev) => prev.filter((x) => x.id !== id));
      notify('Trip list deleted.');
    },
    [notify]
  );

  const handleSaveItineraryAsList = useCallback(
    async (title: string, placeIds: string[]) => {
      const now = Date.now();
      const id = crypto.randomUUID();
      const list: TripList = {
        id,
        slug: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 26)}-${id.slice(0, 5)}`,
        title,
        description: 'Created by SpotShelf Day Route Planner',
        emoji: '🧭',
        placeIds,
        createdAt: now,
        updatedAt: now,
      };
      await handleSaveTripList(list);
      setTab('lists');
      notify(`Saved "${title}" to your Trip Lists!`);
    },
    [handleSaveTripList, notify]
  );

  const handleSaveSharedSnapshot = useCallback(
    async (snapshot: SharedListSnapshot) => {
      const now = Date.now();
      for (const s of snapshot.places) {
        const rec: PlaceRecord = {
          id: crypto.randomUUID(),
          fileHash: `shared-${now}-${s.placeName.toLowerCase().replace(/\s+/g, '-')}`,
          originalFilename: `Shared list: ${snapshot.title}`,
          createdAt: now,
          updatedAt: now,
          placeName: s.placeName,
          category: s.category,
          distanceBucket: s.distanceBucket,
          area: s.area,
          city: s.city,
          estimatedDistanceKm: null,
          lat: s.lat,
          lng: s.lng,
          instagramHandle: '',
          mustTry: s.mustTry,
          notes: `Imported from shared list "${snapshot.title}"`,
          priceTier: s.priceTier,
          bestTime: s.bestTime,
          tags: [],
          status: 'want',
          favorite: false,
          rating: 0,
          needsReview: false,
          isNotAPlace: false,
          confidence: 'high',
          reviewReason: '',
          hasImage: false,
          sourceType: 'share',
          mergedCount: 1,
          scanStatus: 'done',
          scanError: '',
          scannedAt: now,
        };
        await savePlace(rec);
      }
      await refreshData();
      notify(`Saved ${snapshot.places.length} spots from "${snapshot.title}"!`);
    },
    [notify, refreshData]
  );

  const hasAiAccess = Boolean(settingsRef.current.geminiApiKey.trim()) || Boolean(neonUser);

  // Resumable concurrent Gemini batch scanner
  const startScanQueue = useCallback(async () => {
    if (scanningFlagRef.current) return;
    const currentSettings = settingsRef.current;
    if (!currentSettings.geminiApiKey.trim() && !neonUser) {
      notify('Sign in under Account & Settings to start smart sorting.');
      setTab('settings');
      return;
    }

    const queue = placesRef.current
      .filter((p) => (p.scanStatus === 'pending' || p.scanStatus === 'scanning') && p.hasImage)
      .map((p) => p.id);

    if (queue.length === 0) {
      notify('No scannable screenshots on this device — tap Clear Queue to clean stale items.');
      return;
    }

    scanningFlagRef.current = true;
    setIsScanning(true);
    setLastScanError('');
    const controller = new AbortController();
    scanAbortRef.current = controller;

    let cursor = 0;
    const workerCount = Math.max(1, Math.min(4, currentSettings.concurrency || 2));

    const runWorker = async () => {
      while (scanningFlagRef.current && !controller.signal.aborted) {
        const idx = cursor++;
        if (idx >= queue.length) break;
        const id = queue[idx];
        const target = placesRef.current.find((p) => p.id === id);
        if (!target || target.scanStatus !== 'pending') continue;

        const scanningRec: PlaceRecord = {
          ...target,
          scanStatus: 'scanning',
          scanError: '',
        };
        await updatePlaceInStateAndDb(scanningRec);

        try {
          const img = await getPlaceImage(id);
          if (!img) throw new Error('Image missing from local storage');

          const multi = await analyzeScreenshotMultiWithGemini(
            img.previewBlob,
            img.mimeType,
            settingsRef.current,
            controller.signal
          );

          // Case 1: Not a place / empty result
          if (multi.screenshotKind === 'not_a_place' || multi.places.length === 0) {
            await updatePlaceInStateAndDb({
              ...target,
              placeName: multi.summaryTitle || target.placeName,
              screenshotKind: 'not_a_place',
              isNotAPlace: true,
              needsReview: true,
              reviewReason: 'No concrete visitable place detected in this screenshot.',
              scanStatus: 'done',
              scanError: '',
              scannedAt: Date.now(),
              updatedAt: Date.now(),
            });
            continue;
          }

          // Helper: apply an extraction onto a record or auto-merge with an existing spot
          const sourceThumbUrl = thumbsRef.current.get(target.id);
          let createdCount = 0;
          let mergedCount = 0;
          let reusedTargetSlot = false;

          for (let k = 0; k < multi.places.length; k++) {
            const ext = multi.places[k];
            const needsReview =
              ext.isNotAPlace ||
              ext.confidence === 'low' ||
              (multi.places.length === 1 && ext.distanceBucket === 'unknown');

            // Check if this place already exists on the user's shelf (auto-merge across list screenshots!)
            const existingPool = placesRef.current.filter(
              (p) => p.id !== target.id && p.scanStatus === 'done' && !p.isNotAPlace
            );
            const matches = findMatchesForCandidate(
              {
                placeName: ext.placeName,
                area: ext.area,
                city: ext.city,
                category: ext.category,
                lat: ext.lat,
                lng: ext.lng,
              },
              existingPool
            );

            if (matches.length > 0 && multi.places.length > 1) {
              const incomingDraft: PlaceRecord = {
                ...target,
                id: target.id,
                placeName: ext.placeName,
                category: ext.category,
                distanceBucket: ext.distanceBucket,
                area: ext.area,
                city: ext.city,
                estimatedDistanceKm: ext.estimatedDistanceKm,
                lat: ext.lat,
                lng: ext.lng,
                instagramHandle: ext.instagramHandle,
                mustTry: ext.mustTry,
                priceTier: ext.priceTier,
                bestTime: ext.bestTime,
                closedDays: ext.closedDays,
                openWindow: ext.openWindow,
                isFree: ext.isFree,
                budgetNote: ext.budgetNote,
                travelTime: ext.travelTime,
                contactPhone: ext.contactPhone,
                screenshotKind: multi.screenshotKind,
                tags: ext.tags,
                hasImage: true,
              };
              const merged = mergePlaceRecords(matches[0], incomingDraft);
              await updatePlaceInStateAndDb(merged);
              mergedCount++;
              continue;
            }

            if (!reusedTargetSlot) {
              reusedTargetSlot = true;
              const finished: PlaceRecord = {
                ...target,
                placeName: ext.placeName,
                category: ext.category,
                distanceBucket: ext.distanceBucket,
                area: ext.area,
                city: ext.city,
                estimatedDistanceKm: ext.estimatedDistanceKm,
                lat: ext.lat,
                lng: ext.lng,
                instagramHandle: ext.instagramHandle,
                mustTry: ext.mustTry,
                priceTier: ext.priceTier,
                bestTime: ext.bestTime,
                closedDays: ext.closedDays,
                openWindow: ext.openWindow,
                isFree: ext.isFree,
                budgetNote: ext.budgetNote,
                travelTime: ext.travelTime,
                contactPhone: ext.contactPhone,
                screenshotKind: multi.screenshotKind,
                sourceImageId: target.id,
                tags: ext.tags,
                confidence: ext.confidence,
                isNotAPlace: ext.isNotAPlace,
                needsReview,
                reviewReason: ext.reviewReason,
                scanStatus: 'done',
                scanError: '',
                scannedAt: Date.now(),
                updatedAt: Date.now(),
              };
              await updatePlaceInStateAndDb(finished);
              createdCount++;
            } else {
              // Extra place from the same list screenshot — shares the SAME image blob!
              const newId = crypto.randomUUID();
              const now = Date.now();
              const extraRec: PlaceRecord = {
                id: newId,
                fileHash: `${target.fileHash}-item-${k}`,
                originalFilename: target.originalFilename,
                createdAt: now - k,
                updatedAt: now,
                placeName: ext.placeName,
                category: ext.category,
                distanceBucket: ext.distanceBucket,
                area: ext.area,
                city: ext.city,
                estimatedDistanceKm: ext.estimatedDistanceKm,
                lat: ext.lat,
                lng: ext.lng,
                instagramHandle: ext.instagramHandle,
                mustTry: ext.mustTry,
                notes: multi.summaryTitle ? `From: ${multi.summaryTitle}` : '',
                priceTier: ext.priceTier,
                bestTime: ext.bestTime,
                closedDays: ext.closedDays,
                openWindow: ext.openWindow,
                isFree: ext.isFree,
                budgetNote: ext.budgetNote,
                travelTime: ext.travelTime,
                contactPhone: ext.contactPhone,
                screenshotKind: multi.screenshotKind,
                sourceImageId: target.id,
                tags: ext.tags,
                status: 'want',
                favorite: false,
                rating: 0,
                needsReview,
                isNotAPlace: false,
                confidence: ext.confidence,
                reviewReason: ext.reviewReason,
                hasImage: false,
                mergedCount: 1,
                scanStatus: 'done',
                scanError: '',
                scannedAt: now,
              };
              await savePlace(extraRec);
              placesRef.current = [extraRec, ...placesRef.current];
              setPlaces((prev) => [extraRec, ...prev]);
              if (sourceThumbUrl) {
                const nextThumbs = new Map(thumbsRef.current);
                nextThumbs.set(newId, sourceThumbUrl);
                thumbsRef.current = nextThumbs;
                setThumbs(nextThumbs);
              }
              createdCount++;
            }
          }

          if (multi.places.length > 1) {
            notify(
              `Extracted ${multi.places.length} spots from "${multi.summaryTitle || target.originalFilename}"` +
                (mergedCount > 0 ? ` (${mergedCount} merged with existing!)` : '')
            );
          } else if (!reusedTargetSlot && mergedCount > 0) {
            notify(`Merged into an existing spot on your shelf!`);
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            await updatePlaceInStateAndDb({ ...target, scanStatus: 'pending' });
            break;
          }
          const msg = err instanceof Error ? err.message : 'Scan failed';
          setLastScanError(msg);
          await updatePlaceInStateAndDb({
            ...target,
            scanStatus: 'error',
            scanError: msg,
            updatedAt: Date.now(),
          });
          // Stop whole queue on invalid API key so we don't fail 200 items unnecessarily
          if (
            err instanceof GeminiApiError &&
            (err.status === 400 || err.status === 401 || err.status === 403)
          ) {
            scanningFlagRef.current = false;
            notify('Sorting paused — please try again in a moment.');
            break;
          }
        }

        // Small breathing room between requests on the same worker
        if (scanningFlagRef.current && !controller.signal.aborted) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    scanningFlagRef.current = false;
    setIsScanning(false);
    scanAbortRef.current = null;
  }, [notify, updatePlaceInStateAndDb]);

  const pauseScanQueue = useCallback(() => {
    scanningFlagRef.current = false;
    scanAbortRef.current?.abort();
    setIsScanning(false);
    notify('Scanning paused. Progress is saved.');
  }, [notify]);

  const handleRetryFailed = useCallback(async () => {
    const failed = placesRef.current.filter((p) => p.scanStatus === 'error');
    for (const p of failed) {
      await updatePlaceInStateAndDb({ ...p, scanStatus: 'pending', scanError: '' });
    }
    if (failed.length > 0 && (settingsRef.current.geminiApiKey.trim() || neonUser)) {
      setTimeout(() => startScanQueue(), 120);
    }
  }, [neonUser, startScanQueue, updatePlaceInStateAndDb]);

  const handleRescanSingle = useCallback(
    async (place: PlaceRecord) => {
      if (!settings.geminiApiKey.trim() && !neonUser) {
        notify('Sign in under Account & Settings to use smart re-scan.');
        return;
      }
      setSingleScanningId(place.id);
      try {
        const img = await getPlaceImage(place.id);
        if (!img) throw new Error('No screenshot attached.');
        const extraction = await analyzeScreenshotWithGemini(
          img.previewBlob,
          img.mimeType,
          settings
        );
        const updated: PlaceRecord = {
          ...place,
          placeName: extraction.placeName,
          category: extraction.category,
          distanceBucket: extraction.distanceBucket,
          area: extraction.area,
          city: extraction.city,
          estimatedDistanceKm: extraction.estimatedDistanceKm,
          lat: extraction.lat,
          lng: extraction.lng,
          instagramHandle: extraction.instagramHandle,
          mustTry: extraction.mustTry,
          priceTier: extraction.priceTier,
          bestTime: extraction.bestTime,
          tags: extraction.tags,
          confidence: extraction.confidence,
          isNotAPlace: extraction.isNotAPlace,
          needsReview: extraction.isNotAPlace || extraction.confidence !== 'high',
          reviewReason: extraction.reviewReason,
          scanStatus: 'done',
          scanError: '',
          scannedAt: Date.now(),
          updatedAt: Date.now(),
        };
        await updatePlaceInStateAndDb(updated);
        notify(`Re-scanned: ${updated.placeName}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Re-scan failed.');
      }
      setSingleScanningId(null);
    },
    [notify, settings, updatePlaceInStateAndDb]
  );

  // Import screenshots (handles 200+ smoothly with hash dedupe + compression)
  const handleImportFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setIsImporting(true);
      setImportProgress({ done: 0, total: files.length, added: 0, skipped: 0 });
      const hashes = new Set(placesRef.current.map((p) => p.fileHash));
      let added = 0;
      let skipped = 0;
      const newPlaces: PlaceRecord[] = [];
      const newThumbs = new Map(thumbsRef.current);

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
          const hash = await hashFile(file);
          if (hashes.has(hash)) {
            skipped++;
            setImportProgress({ done: i + 1, total: files.length, added, skipped });
            continue;
          }
          const compressed = await compressScreenshot(file);
          const id = crypto.randomUUID();
          const now = Date.now();
          const record: PlaceRecord = {
            id,
            fileHash: hash,
            originalFilename: file.name,
            createdAt: now - (files.length - i),
            updatedAt: now,
            placeName: formatPlaceNameFallback(file.name),
            category: 'other',
            distanceBucket: 'unknown',
            area: '',
            city: '',
            estimatedDistanceKm: null,
            lat: null,
            lng: null,
            instagramHandle: '',
            mustTry: '',
            notes: '',
            priceTier: '',
            bestTime: '',
            tags: [],
            status: 'want',
            favorite: false,
            rating: 0,
            needsReview: false,
            isNotAPlace: false,
            confidence: 'low',
            reviewReason: '',
            hasImage: true,
            scanStatus: 'pending',
            scanError: '',
            scannedAt: null,
          };

          await savePlaceWithImage(record, {
            id,
            thumbBlob: compressed.thumbBlob,
            previewBlob: compressed.previewBlob,
            mimeType: compressed.mimeType,
            width: compressed.width,
            height: compressed.height,
          });

          hashes.add(hash);
          newPlaces.push(record);
          newThumbs.set(id, URL.createObjectURL(compressed.thumbBlob));
          added++;
        } catch {
          skipped++;
        }
        setImportProgress({ done: i + 1, total: files.length, added, skipped });
      }

      thumbsRef.current = newThumbs;
      setThumbs(newThumbs);
      setPlaces((prev) => [...newPlaces, ...prev].sort((a, b) => b.createdAt - a.createdAt));
      setIsImporting(false);
      notify(
        `Imported ${added} screenshot${added === 1 ? '' : 's'}${
          skipped > 0 ? ` (${skipped} skipped)` : ''
        }.`
      );

      if (
        added > 0 &&
        settingsRef.current.autoScanOnImport &&
        settingsRef.current.geminiApiKey.trim()
      ) {
        setTimeout(() => startScanQueue(), 200);
      }
    },
    [notify, startScanQueue]
  );

  const handleDeletePlace = useCallback(
    async (id: string) => {
      await deletePlace(id);
      if (neonHealth?.connected && neonUser) {
        deletePlaceInNeon(id).catch(() => {});
      }
      const url = thumbsRef.current.get(id);
      if (url) {
        URL.revokeObjectURL(url);
        thumbsRef.current.delete(id);
        setThumbs(new Map(thumbsRef.current));
      }
      setPlaces((prev) => prev.filter((p) => p.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
    [neonHealth?.connected, neonUser]
  );

  const handleClearQueued = useCallback(async () => {
    const targets = placesRef.current.filter(
      (p) => !p.isDemo && (p.scanStatus === 'pending' || p.scanStatus === 'scanning')
    );
    if (targets.length === 0) return;
    if (
      !window.confirm(
        `Clear ${targets.length} queued item${targets.length === 1 ? '' : 's'} from this device and your synced account? Your sorted places won’t be touched.`
      )
    ) {
      return;
    }
    const ids = targets.map((p) => p.id);
    const idSet = new Set(ids);
    await deletePlacesBulk(ids);
    if (neonHealth?.connected && neonUser) {
      await Promise.allSettled(ids.map((id) => deletePlaceInNeon(id)));
    }
    const nextThumbs = new Map(thumbsRef.current);
    for (const id of ids) {
      const url = nextThumbs.get(id);
      if (url) URL.revokeObjectURL(url);
      nextThumbs.delete(id);
    }
    thumbsRef.current = nextThumbs;
    setThumbs(nextThumbs);
    setPlaces((prev) => prev.filter((p) => !idSet.has(p.id)));
    setLastScanError('');
    notify(`Cleared ${ids.length} queued item${ids.length === 1 ? '' : 's'}.`);
  }, [neonHealth?.connected, neonUser, notify]);

  const handleClearFailed = useCallback(async () => {
    const targets = placesRef.current.filter((p) => !p.isDemo && p.scanStatus === 'error');
    if (targets.length === 0) return;

    // Preserve any spots that already have a real extracted place name!
    const hasRealName = (p: PlaceRecord) =>
      p.placeName.trim().length > 0 &&
      !/^Screenshot[_\s-]/i.test(p.placeName.trim()) &&
      !/^WhatsApp[_\s-]/i.test(p.placeName.trim());

    const toKeep = targets.filter(hasRealName);
    const toDelete = targets.filter((p) => !hasRealName(p));

    const msg =
      toKeep.length > 0 && toDelete.length > 0
        ? `Clear ${targets.length} failed alert${targets.length === 1 ? '' : 's'}?\n• ${toKeep.length} already-named spot${toKeep.length === 1 ? '' : 's'} will be kept on your shelf\n• ${toDelete.length} unnamed placeholder${toDelete.length === 1 ? '' : 's'} will be deleted`
        : toKeep.length > 0
        ? `Clear red error status on ${toKeep.length} spot${toKeep.length === 1 ? '' : 's'} (${toKeep
            .slice(0, 3)
            .map((x) => x.placeName)
            .join(', ')}${toKeep.length > 3 ? '…' : ''}) and keep them on your shelf?`
        : `Remove ${toDelete.length} failed item${toDelete.length === 1 ? '' : 's'} from this device and your synced account?`;

    if (!window.confirm(msg)) return;

    const now = Date.now();
    for (const p of toKeep) {
      await updatePlaceInStateAndDb({
        ...p,
        scanStatus: 'done',
        scanError: '',
        updatedAt: now,
      });
    }

    if (toDelete.length > 0) {
      const ids = toDelete.map((p) => p.id);
      const idSet = new Set(ids);
      await deletePlacesBulk(ids);
      if (neonHealth?.connected && neonUser) {
        await Promise.allSettled(ids.map((id) => deletePlaceInNeon(id)));
      }
      const nextThumbs = new Map(thumbsRef.current);
      for (const id of ids) {
        const url = nextThumbs.get(id);
        if (url) URL.revokeObjectURL(url);
        nextThumbs.delete(id);
      }
      thumbsRef.current = nextThumbs;
      setThumbs(nextThumbs);
      setPlaces((prev) => prev.filter((p) => !idSet.has(p.id)));
    }

    setLastScanError('');
    notify(
      toKeep.length > 0
        ? `Cleared error badge on ${toKeep.length} spot${toKeep.length === 1 ? '' : 's'}${
            toDelete.length > 0 ? ` & removed ${toDelete.length} unnamed item${toDelete.length === 1 ? '' : 's'}` : ''
          }!`
        : `Cleared ${toDelete.length} failed item${toDelete.length === 1 ? '' : 's'}.`
    );
  }, [neonHealth?.connected, neonUser, notify, updatePlaceInStateAndDb]);

  const handleDismissFailedItem = useCallback(
    async (place: PlaceRecord) => {
      const hasRealName =
        place.placeName.trim().length > 0 &&
        !/^Screenshot[_\s-]/i.test(place.placeName.trim()) &&
        !/^WhatsApp[_\s-]/i.test(place.placeName.trim());

      if (hasRealName) {
        await updatePlaceInStateAndDb({
          ...place,
          scanStatus: 'done',
          scanError: '',
          updatedAt: Date.now(),
        });
        notify(`Kept "${place.placeName}" and cleared error.`);
      } else {
        await handleDeletePlace(place.id);
        notify('Removed failed item.');
      }
    },
    [handleDeletePlace, notify, updatePlaceInStateAndDb]
  );

  const handleBulkDelete = useCallback(async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!window.confirm(`Delete ${ids.length} selected item(s)?`)) return;
    await deletePlacesBulk(ids);
    if (neonHealth?.connected && neonUser) {
      await Promise.allSettled(ids.map((id) => deletePlaceInNeon(id)));
    }
    const nextThumbs = new Map(thumbsRef.current);
    for (const id of ids) {
      const url = nextThumbs.get(id);
      if (url) URL.revokeObjectURL(url);
      nextThumbs.delete(id);
    }
    thumbsRef.current = nextThumbs;
    setThumbs(nextThumbs);
    setPlaces((prev) => prev.filter((p) => !selectedIds.has(p.id)));
    setSelectedIds(new Set());
    setSelectMode(false);
    notify(`Deleted ${ids.length} item${ids.length === 1 ? '' : 's'}.`);
  }, [neonHealth?.connected, neonUser, notify, selectedIds]);

  const handleBulkCategory = useCallback(
    async (category: Category) => {
      const ids = Array.from(selectedIds);
      for (const id of ids) {
        const p = placesRef.current.find((x) => x.id === id);
        if (p) await updatePlaceInStateAndDb({ ...p, category, updatedAt: Date.now() });
      }
      setSelectedIds(new Set());
      setSelectMode(false);
      notify(`Updated ${ids.length} spot${ids.length === 1 ? '' : 's'} to ${CATEGORY_MAP[category].label}.`);
    },
    [notify, selectedIds, updatePlaceInStateAndDb]
  );

  const handleBulkDistance = useCallback(
    async (distanceBucket: DistanceBucket) => {
      const ids = Array.from(selectedIds);
      for (const id of ids) {
        const p = placesRef.current.find((x) => x.id === id);
        if (p)
          await updatePlaceInStateAndDb({ ...p, distanceBucket, updatedAt: Date.now() });
      }
      setSelectedIds(new Set());
      setSelectMode(false);
      notify(`Moved ${ids.length} spot${ids.length === 1 ? '' : 's'}.`);
    },
    [notify, selectedIds, updatePlaceInStateAndDb]
  );

  const handleLoadDemo = useCallback(async () => {
    const demo = createDemoPlaces();
    for (const p of demo) {
      await savePlace(p);
    }
    await refreshData();
    setTab('explore');
    notify('Added 10 demo Bengaluru & trip spots to preview the app!');
  }, [notify, refreshData]);

  const handleClearDemo = useCallback(async () => {
    const demoIds = places.filter((p) => p.isDemo).map((p) => p.id);
    if (demoIds.length === 0) return;
    await deletePlacesBulk(demoIds);
    setPlaces((prev) => prev.filter((p) => !p.isDemo));
    notify(`Removed ${demoIds.length} demo spots.`);
  }, [notify, places]);

  const handleClearAll = useCallback(async () => {
    pauseScanQueue();
    await clearAllData();
    for (const url of thumbsRef.current.values()) URL.revokeObjectURL(url);
    thumbsRef.current = new Map();
    setThumbs(new Map());
    setPlaces([]);
    setSelectedIds(new Set());
    setSelectMode(false);
    setChatMessages([]);
    notify('All local spots and screenshots cleared.');
  }, [notify, pauseScanQueue]);

  const handleAddTextPlace = useCallback(
    async (record: PlaceRecord) => {
      await savePlace(record);
      setPlaces((prev) => [record, ...prev]);
      if (neonHealth?.connected && neonUser) {
        upsertPlaceInNeon(record).catch(() => {});
      }
      notify(`Saved "${record.placeName}" to your shelf!`);
    },
    [neonHealth?.connected, neonUser, notify]
  );

  const handleSaveAiSuggestion = useCallback(
    async (s: SuggestedNewPlace) => {
      const now = Date.now();
      const record: PlaceRecord = {
        id: crypto.randomUUID(),
        fileHash: `ai-${now}-${s.placeName.toLowerCase().replace(/\s+/g, '-')}`,
        originalFilename: 'Suggested by SpotShelf AI',
        createdAt: now,
        updatedAt: now,
        placeName: s.placeName,
        category: s.category,
        distanceBucket: s.distanceBucket,
        area: s.area,
        city: s.city,
        estimatedDistanceKm: null,
        lat: null,
        lng: null,
        instagramHandle: '',
        mustTry: s.mustTry,
        notes: 'Added from SpotShelf AI Concierge recommendation',
        priceTier: s.priceTier,
        bestTime: s.bestTime,
        tags: s.tags,
        status: 'want',
        favorite: false,
        rating: 0,
        needsReview: false,
        isNotAPlace: false,
        confidence: 'high',
        reviewReason: '',
        hasImage: false,
        sourceType: 'ai-chat',
        mergedCount: 1,
        scanStatus: 'done',
        scanError: '',
        scannedAt: now,
      };
      await savePlace(record);
      setPlaces((prev) => [record, ...prev]);
      if (neonHealth?.connected && neonUser) {
        upsertPlaceInNeon(record).catch(() => {});
      }
      notify(`Saved "${record.placeName}" to your shelf!`);
    },
    [neonHealth?.connected, neonUser, notify]
  );

  const handleMergeDuplicate = useCallback(
    async (pair: DuplicatePair) => {
      const merged = mergePlaceRecords(pair.primary, pair.duplicate);
      await savePlace(merged);
      // Keep the duplicate's image blob alive inside IndexedDB for the merged gallery!
      await deletePlaceRecordOnly(pair.duplicate.id);
      if (neonHealth?.connected && neonUser) {
        upsertPlaceInNeon(merged).catch(() => {});
        deletePlaceInNeon(pair.duplicate.id).catch(() => {});
      }
      setPlaces((prev) =>
        prev
          .filter((p) => p.id !== pair.duplicate.id)
          .map((p) => (p.id === merged.id ? merged : p))
      );
      // Preserve thumbnail preview if primary had none
      if (!thumbsRef.current.has(merged.id) && thumbsRef.current.has(pair.duplicate.id)) {
        const nextThumbs = new Map(thumbsRef.current);
        nextThumbs.set(merged.id, nextThumbs.get(pair.duplicate.id)!);
        thumbsRef.current = nextThumbs;
        setThumbs(nextThumbs);
      }
      notify(`Merged into "${merged.placeName}" (${merged.mergedCount} reels kept)!`);
    },
    [neonHealth?.connected, neonUser, notify]
  );

  const handleDismissDuplicate = useCallback(
    async (pairKey: string) => {
      const next: AppSettings = {
        ...settingsRef.current,
        dismissedDuplicates: [
          ...(settingsRef.current.dismissedDuplicates ?? []),
          pairKey,
        ],
      };
      setSettings(next);
      await saveSettings(next);
      notify('Kept both places separate.');
    },
    [notify]
  );

  // Dynamic neighborhood chips from current places
  const availableAreas = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of places) {
      if (filters.distance !== 'all' && p.distanceBucket !== filters.distance) continue;
      if (p.area) {
        counts.set(p.area, (counts.get(p.area) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 14);
  }, [places, filters.distance]);

  // Count spots missing coordinates (so Near Me can tell you honestly!)
  const unpinnedCount = useMemo(
    () => places.filter((p) => !p.isNotAPlace && (p.lat === null || p.lng === null)).length,
    [places]
  );

  // Live distance map when Near Me Radar is active (#1)
  const liveDistances = useMemo(() => {
    const map = new Map<string, number>();
    if (!nearMeActive || !userCoords) return map;
    for (const p of places) {
      if (p.lat !== null && p.lng !== null) {
        const km = haversineKm(userCoords.lat, userCoords.lng, p.lat, p.lng);
        map.set(p.id, km);
      }
    }
    return map;
  }, [nearMeActive, userCoords, places]);

  // Filtered & sorted list for Explore
  const filteredPlaces = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const list = places.filter((p) => {
      if (nearMeActive) {
        const d = liveDistances.get(p.id);
        if (d === undefined || d > nearMeRadiusKm) return false;
      }
      if (filters.distance !== 'all' && p.distanceBucket !== filters.distance) return false;
      if (filters.category !== 'all' && p.category !== filters.category) return false;
      if (filters.area !== 'all' && p.area !== filters.area) return false;
      if (filters.status === 'want' && p.status !== 'want') return false;
      if (filters.status === 'visited' && p.status !== 'visited') return false;
      if (filters.status === 'favorite' && !p.favorite) return false;
      if (filters.status === 'free' && !p.isFree && p.budgetNote?.toUpperCase() !== 'FREE') return false;
      if (filters.status === 'pending' && p.scanStatus !== 'pending') return false;
      if (filters.status === 'review' && !(p.needsReview && p.scanStatus === 'done'))
        return false;
      if (q) {
        const haystack = [
          p.placeName,
          p.area,
          p.city,
          p.mustTry,
          p.notes,
          p.instagramHandle,
          p.originalFilename,
          ...p.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (nearMeActive) {
        return (liveDistances.get(a.id) ?? 99999) - (liveDistances.get(b.id) ?? 99999);
      }
      switch (filters.sort) {
        case 'most-saved':
          return (b.mergedCount ?? 1) - (a.mergedCount ?? 1) || b.createdAt - a.createdAt;
        case 'name':
          return a.placeName.localeCompare(b.placeName);
        case 'distance':
          return (a.estimatedDistanceKm ?? 99999) - (b.estimatedDistanceKm ?? 99999);
        case 'category':
          return a.category.localeCompare(b.category) || a.placeName.localeCompare(b.placeName);
        case 'favorites':
          return Number(b.favorite) - Number(a.favorite) || b.rating - a.rating;
        default:
          return b.createdAt - a.createdAt;
      }
    });

    return list;
  }, [places, filters, nearMeActive, nearMeRadiusKm, liveDistances]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of places) {
      if (filters.distance !== 'all' && p.distanceBucket !== filters.distance) continue;
      map.set(p.category, (map.get(p.category) ?? 0) + 1);
    }
    return map;
  }, [places, filters.distance]);

  const distanceCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of places) {
      map.set(p.distanceBucket, (map.get(p.distanceBucket) ?? 0) + 1);
    }
    return map;
  }, [places]);

  const handleRandomPick = () => {
    const pool = filteredPlaces.filter((p) => p.status !== 'visited' && !p.isNotAPlace);
    const source = pool.length > 0 ? pool : filteredPlaces;
    if (source.length === 0) return;
    setShufflePool(source);
  };

  // GSAP staggered entrance for Bento tiles & place cards
  useEffect(() => {
    if (tab !== 'explore' || loading) return;
    if (bentoRef.current) {
      gsap.fromTo(
        bentoRef.current.children,
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.42,
          stagger: 0.045,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        }
      );
    }
  }, [tab, loading, places.length === 0]);

  useEffect(() => {
    if (tab !== 'explore' || loading || !gridRef.current) return;
    const cards = Array.from(gridRef.current.children).slice(0, 12);
    if (cards.length === 0) return;
    gsap.fromTo(
      cards,
      { y: 18, opacity: 0, scale: 0.98 },
      {
        y: 0,
        opacity: 1,
        scale: 1,
        duration: 0.36,
        stagger: 0.032,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      }
    );
  }, [tab, loading, filters.distance, filters.category, filters.area, filters.status, nearMeActive]);

  const hasActiveFilters =
    filters.search !== '' ||
    filters.distance !== 'all' ||
    filters.category !== 'all' ||
    filters.area !== 'all' ||
    filters.status !== 'all';

  const navItems: {
    id: ActiveTab;
    label: string;
    icon: typeof Compass;
    badge?: number;
  }[] = [
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'chat', label: 'Ask AI', icon: MessageCircleHeart },
    { id: 'map', label: 'Map', icon: MapIcon },
    { id: 'lists', label: 'Lists', icon: Bookmark },
    {
      id: 'review',
      label: 'Triage',
      icon: Sparkles,
      badge: totalTriageCount || undefined,
    },
    {
      id: 'import',
      label: 'Import',
      icon: Download,
      badge: scanStats.pending || undefined,
    },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const visitedCount = useMemo(
    () => places.filter((p) => p.status === 'visited').length,
    [places]
  );

  if (sharedView) {
    return (
      <SharedListPublicView
        snapshot={sharedView}
        onSaveAll={handleSaveSharedSnapshot}
        onClose={() => {
          setSharedView(null);
          window.history.replaceState({}, '', window.location.pathname);
        }}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-[#FBF8F3] text-[#1E1B16]">
      {/* Sticky top header */}
      <header className="pt-safe sticky top-0 z-30 border-b border-[#E8E0D3] bg-[#FBF8F3]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => switchTab('explore')}
            className="flex items-center gap-2 text-left sm:gap-2.5"
          >
            <div className="street-shadow-sm flex h-8 w-8 items-center justify-center rounded-xl border-2 border-[#0B0D17] bg-[#5B3DF5] text-[#B8FF3B] sm:h-9 sm:w-9">
              <Layers className="h-4 w-4 stroke-[2.5] sm:h-5 sm:w-5" />
            </div>
            <div>
              <div className="font-display text-lg font-extrabold leading-none tracking-tight text-[#1E1B16] sm:text-xl">
                SpotShelf
              </div>
              <div className="mt-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#9A9082] sm:text-[10px]">
                {shelf === 'movies'
                  ? `${movieCount} saved`
                  : shelf === 'books'
                  ? `${bookCount} saved`
                  : `${places.length} saved`}
              </div>
            </div>
          </button>

          {/* Unified Desktop Nav Pill Bar (consistent across Places, Movies & Books!) */}
          <nav className="street-shadow-sm hidden items-center gap-0.5 rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] p-1 lg:flex">
            {shelf === 'places'
              ? navItems.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => switchTab(item.id)}
                      className={`relative inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1.5 text-[11px] font-semibold transition xl:gap-1.5 xl:px-3 xl:text-xs ${
                        active
                          ? 'bg-[#1E1B16] text-white shadow-sm'
                          : 'text-[#6B6358] hover:bg-[#F3EDE2] hover:text-[#1E1B16]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{item.label}</span>
                      {item.badge !== undefined && (
                        <span
                          className={`ml-0.5 rounded-full border border-[#0B0D17] px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                            item.id === 'review'
                              ? 'bg-[#FFD426] text-[#0B0D17]'
                              : 'bg-[#FF4D6D] text-white'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })
              : (
                  [
                    { id: 'explore' as const, label: 'Explore', icon: Compass },
                    { id: 'mood' as const, label: 'Ask AI', icon: MessageCircleHeart },
                    {
                      id: 'triage' as const,
                      label: 'Triage',
                      icon: Sparkles,
                      badge: currentMediaBadges.triage || undefined,
                      badgeTone: 'bg-[#FFD426] text-[#0B0D17]',
                    },
                    {
                      id: 'import' as const,
                      label: 'Import',
                      icon: Download,
                      badge: currentMediaBadges.importCount || undefined,
                      badgeTone: 'bg-[#FF4D6D] text-white',
                    },
                  ] as const
                )
                  .map((item) => {
                    const Icon = item.icon;
                    const active = mediaTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setMediaTab(item.id);
                          window.scrollTo({ top: 0, behavior: 'auto' });
                        }}
                        className={`relative inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition xl:gap-1.5 xl:px-3 xl:text-xs ${
                          active
                            ? 'bg-[#1E1B16] text-white shadow-sm'
                            : 'text-[#6B6358] hover:bg-[#F3EDE2] hover:text-[#1E1B16]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{item.label}</span>
                        {'badge' in item && item.badge !== undefined && (
                          <span
                            className={`ml-0.5 rounded-full border border-[#0B0D17] px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${item.badgeTone}`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })
                  .concat([
                    <button
                      key="settings"
                      type="button"
                      onClick={() => switchTab('settings')}
                      className="relative inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11px] font-semibold text-[#6B6358] transition hover:bg-[#F3EDE2] hover:text-[#1E1B16] xl:gap-1.5 xl:px-3 xl:text-xs"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Settings</span>
                    </button>,
                  ])}
          </nav>

          {/* Right action buttons */}
          <div className="flex items-center gap-1.5">
            {neonHealth?.connected && neonUser && (
              <span
                title="Automatically synced across devices"
                className="hidden items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-[#B8FF3B] px-2.5 py-1 text-[10.5px] font-extrabold text-[#0B0D17] xl:inline-flex"
              >
                <Cloud className="h-3.5 w-3.5" />
                {syncingNeon ? 'Syncing…' : 'Synced'}
              </span>
            )}
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              title="Quick jump (Ctrl+K)"
              className="hidden h-9 shrink-0 items-center gap-1 rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] px-2.5 text-[11px] font-semibold text-[#6B6358] shadow-sm transition hover:bg-[#F3EDE2] hover:text-[#1E1B16] sm:inline-flex"
            >
              <Command className="h-3.5 w-3.5" />
              <span>K</span>
            </button>
            <ThemeToggle isDark={isDark} onToggle={handleThemeToggle} />
            <button
              type="button"
              onClick={() => {
                setShelf('places');
                setTab('settings');
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              title="Account & Settings"
              aria-label="Account & Settings"
              className={`street-shadow-sm flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#E8E0D3] transition lg:hidden ${
                shelf === 'places' && tab === 'settings'
                  ? 'bg-[#1E1B16] text-white'
                  : 'bg-[#FFFDF9] text-[#1E1B16] hover:bg-[#F3EDE2]'
              }`}
            >
              <Settings className="h-4 w-4" />
            </button>
            {installPrompt && (
              <button
                type="button"
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
                className="hidden items-center gap-1.5 rounded-full border border-[#D8CCB8] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E1B16] hover:bg-[#F3EDE2] sm:inline-flex"
              >
                <Download className="h-3.5 w-3.5 text-[#C8553D]" />
                Install App
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (shelf === 'places') setShowAddPlace(true);
                else {
                  setMediaTab('explore');
                  setShowAddMedia(true);
                  window.scrollTo({ top: 0, behavior: 'auto' });
                }
              }}
              className="street-shadow-sm inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-2 border-[#0B0D17] bg-[#5B3DF5] px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wide text-white transition hover:-translate-y-0.5 hover:bg-[#4A2CE0] lg:gap-1.5 lg:px-4"
            >
              <Plus className="h-4 w-4 stroke-[2.5]" />
              <span className="hidden xl:inline">
                {shelf === 'places' ? 'Add Place' : shelf === 'movies' ? 'Add Title' : 'Add Book'}
              </span>
              <span className="xl:hidden">Add</span>
            </button>
          </div>
        </div>
      </header>

      {/* Live background scan progress banner */}
      <ScanProgressBar
        isRunning={isScanning}
        done={scanStats.done}
        total={scanStats.done + scanStats.pending + scanStats.failed}
        pending={scanStats.pending}
        failed={scanStats.failed}
        hasApiKey={hasAiAccess}
        onStart={startScanQueue}
        onPause={pauseScanQueue}
        onClearQueued={handleClearQueued}
        onOpenImport={() => setTab('settings')}
      />

      {/* Main content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-3 pb-20 pt-3 sm:px-6 sm:pb-24 sm:pt-4 lg:pb-10">
        {/* Unified 3-Shelf Switcher (always in the exact same place on all devices & shelves!) */}
        <div className="mb-3 flex items-center gap-1.5 sm:mb-4">
          <div className="street-shadow-sm inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-[#FFFDF9] p-1 dark:border-[#2E3756]">
            {(
              [
                ['places', '📍', 'Places', places.length, '#B8FF3B', '#0B0D17'],
                ['movies', '🎬', 'Movies', movieCount, '#FF4D6D', '#FFFFFF'],
                ['books', '📚', 'Books', bookCount, '#5B3DF5', '#FFFFFF'],
              ] as const
            ).map(([id, emoji, label, count, activeBg, activeInk]) => {
              const active = shelf === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => switchShelf(id)}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11.5px] font-extrabold transition sm:gap-1.5 sm:px-3.5 sm:text-xs ${
                    active
                      ? 'border-[#0B0D17] shadow-sm'
                      : 'border-transparent text-[#6B6358] hover:bg-[#F3EDE2] hover:text-[#1E1B16]'
                  }`}
                  style={
                    active ? { backgroundColor: activeBg, color: activeInk } : undefined
                  }
                >
                  <span className="leading-none">{emoji}</span>
                  <span>{label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                      active ? 'bg-black/15' : 'bg-[#F3EDE2] text-[#6B6358]'
                    }`}
                    style={active ? { color: activeInk } : undefined}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="flex h-64 items-center justify-center text-sm font-medium text-[#6B6358]">
            Loading your SpotShelf…
          </div>
        ) : shelf === 'movies' || shelf === 'books' ? (
          <MediaShelfView
            key={shelf}
            shelf={shelf}
            items={mediaItems}
            settings={settings}
            hasAiAccess={hasAiAccess}
            subTab={mediaTab}
            onSubTabChange={setMediaTab}
            showAdd={showAddMedia}
            onShowAddChange={setShowAddMedia}
            onSaveItem={handleSaveMediaItem}
            onDeleteItem={handleDeleteMediaItem}
            onSaveSettings={async (next) => {
              setSettings(next);
              await saveSettings(next);
            }}
            onNotify={notify}
          />
        ) : tab === 'explore' ? (
          places.length === 0 ? (
            /* Warm empty state / onboarding */
            <div className="mx-auto mt-6 max-w-2xl rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-8 text-center shadow-sm sm:p-12">
              <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F9EAE5] text-[#C8553D]">
                <Layers className="h-8 w-8" />
              </div>
              <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1E1B16] sm:text-4xl">
                Turn your messy Insta screenshots into a real bucket list.
              </h1>
              <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[#6B6358]">
                Drop in 200+ reel screenshots at once. SpotShelf AI reads them and sorts
                every café, restaurant, market, temple, playzone, and weekend trip by
                distance from {settings.homeCity}.
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setTab('import')}
                  className="inline-flex items-center gap-2 rounded-full bg-[#C8553D] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#A6402B]"
                >
                  <Download className="h-4 w-4" />
                  Import Screenshots
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddPlace(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1E1B16] px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#353028]"
                >
                  <Plus className="h-4 w-4" />
                  Add by Text / Location
                </button>
                <button
                  type="button"
                  onClick={handleLoadDemo}
                  className="inline-flex items-center gap-2 rounded-full border border-[#D8CCB8] bg-white px-6 py-3 text-sm font-semibold text-[#1E1B16] transition hover:bg-[#F3EDE2]"
                >
                  <Sparkles className="h-4 w-4 text-[#B57B1C]" />
                  Preview Demo Spots
                </button>
              </div>

              <div className="mt-8 grid gap-3 border-t border-[#F0EAE0] pt-6 text-left sm:grid-cols-3">
                <div className="rounded-2xl bg-[#FBF8F3] p-3.5">
                  <div className="text-lg">🤖</div>
                  <p className="mt-1 text-xs font-bold text-[#1E1B16]">
                    Batch AI Sorting
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#6B6358]">
                    Reads fancy reel fonts, handles &amp; areas automatically.
                  </p>
                </div>
                <div className="rounded-2xl bg-[#FBF8F3] p-3.5">
                  <div className="text-lg">🗺️</div>
                  <p className="mt-1 text-xs font-bold text-[#1E1B16]">
                    Near vs Far Map
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#6B6358]">
                    Separates BLR hangouts from day trips &amp; getaways.
                  </p>
                </div>
                <div className="rounded-2xl bg-[#FBF8F3] p-3.5">
                  <div className="text-lg">📱</div>
                  <p className="mt-1 text-xs font-bold text-[#1E1B16]">
                    Phone &amp; PC PWA
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#6B6358]">
                    100% local &amp; private with backup/export sync.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 sm:space-y-4">
              {/* Bento Dashboard Grid (compact on mobile so real cards show above the fold!) */}
              <div
                ref={bentoRef}
                className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-12"
              >
                {/* Hero Bento Tile — compact mobile height, bold electric gradient */}
                <div className="street-shadow col-span-2 flex flex-col justify-between overflow-hidden rounded-2xl border-2 border-[#0B0D17] bg-gradient-to-br from-[#B8FF3B] via-[#8BFFAE] to-[#00D4FF] p-3.5 dark:border-[#B8FF3B] dark:from-[#2E1A8F] dark:via-[#5B3DF5] dark:to-[#0F2459] sm:rounded-3xl sm:p-5 lg:col-span-5">
                  <div>
                    <div className="inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-white px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-wider text-[#0B0D17] dark:border-[#B8FF3B] dark:bg-[#0B0D17] dark:text-[#B8FF3B] sm:px-2.5 sm:text-[10.5px]">
                      <Sparkles className="h-2.5 w-2.5 sm:h-3 sm:w-3" /> {places.length} Saved · {visitedCount} Visited
                    </div>
                    <h1 className="font-display mt-1.5 text-[22px] font-extrabold leading-tight tracking-tight text-[#0B0D17] dark:text-white sm:mt-2.5 sm:text-[34px] sm:leading-none">
                      Your Shelf.
                    </h1>
                    <p className="mt-1 hidden text-xs font-semibold leading-relaxed text-[#0B0D17]/80 dark:text-white/85 sm:block">
                      Ask AI by mood &amp; live weather, or hit{' '}
                      <kbd className="rounded border-2 border-[#0B0D17] bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-[#0B0D17]">
                        Ctrl+K
                      </kbd>{' '}
                      to jump fast.
                    </p>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 sm:mt-4">
                    <button
                      type="button"
                      onClick={() => switchTab('chat')}
                      className="street-shadow-sm preserve-dark inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-[#0B0D17] px-3.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-[#B8FF3B] transition hover:-translate-y-0.5 dark:border-[#B8FF3B] sm:px-4 sm:py-2 sm:text-xs"
                    >
                      <MessageCircleHeart className="h-3.5 w-3.5" />
                      Ask AI Concierge
                    </button>
                    {duplicatePairs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setTriageMode('duplicates');
                          switchTab('review');
                        }}
                        className="street-shadow-sm inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-[#FFD426] px-3 py-1.5 text-[11px] font-extrabold text-[#0B0D17] transition hover:-translate-y-0.5 sm:px-3.5 sm:py-2 sm:text-xs"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                        Merge {duplicatePairs.length}
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Weather Bento Tile — sleek compact on mobile */}
                <button
                  type="button"
                  onClick={() => switchTab('chat')}
                  className="street-shadow preserve-dark col-span-1 flex flex-col justify-between rounded-2xl border-2 border-[#0B0D17] bg-[#0B0D17] p-3 text-left text-white transition hover:-translate-y-0.5 dark:border-[#00C2FF] dark:bg-gradient-to-br dark:from-[#0C1D36] dark:to-[#162C4E] sm:rounded-3xl sm:p-4 lg:col-span-2"
                >
                  <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#00C2FF] sm:text-[10.5px]">
                    Right Now
                  </div>
                  <div className="my-1 flex items-center gap-2 sm:my-2 sm:block">
                    <span className="text-2xl leading-none sm:text-3xl">
                      {bentoWeather ? bentoWeather.emoji : '🌤️'}
                    </span>
                    <div className="font-display text-2xl font-extrabold sm:mt-1 sm:text-3xl">
                      {bentoWeather ? `${bentoWeather.tempC}°C` : '—'}
                    </div>
                  </div>
                  <div className="truncate text-[10.5px] font-semibold text-white/80 sm:text-[11px]">
                    {bentoWeather ? bentoWeather.condition : settings.homeCity}
                  </div>
                </button>

                {/* Distance Breakdown Bento Tiles */}
                <div className="col-span-1 grid grid-rows-3 gap-1.5 sm:gap-2 lg:col-span-3">
                  {(
                    [
                      ['local', `In ${settings.homeCity.includes('Bengaluru') ? 'BLR' : settings.homeCity}`, '#00D67D', '#0B0D17'],
                      ['nearby', 'Nearby', '#FFD426', '#0B0D17'],
                      ['far', 'Far Away', '#FF4D6D', '#FFFFFF'],
                    ] as const
                  ).map(([bucket, label, fillColor, inkOnFill]) => {
                    const active = filters.distance === bucket;
                    return (
                      <button
                        key={bucket}
                        type="button"
                        onClick={() =>
                          setFilters((f) => ({
                            ...f,
                            distance: active ? 'all' : bucket,
                            area: 'all',
                          }))
                        }
                        className={`street-shadow-sm flex items-center justify-between rounded-xl border-2 border-[#0B0D17] px-2.5 py-1.5 text-left transition hover:-translate-y-0.5 dark:border-[#2E3756] sm:rounded-2xl sm:px-3.5 sm:py-2 ${
                          active ? '' : 'bg-[#FFFDF9]'
                        }`}
                        style={
                          active
                            ? { backgroundColor: fillColor, color: inkOnFill }
                            : undefined
                        }
                      >
                        <span
                          className={`text-[11px] font-extrabold uppercase tracking-tight sm:text-xs ${
                            active ? '' : 'text-[#1E1B16]'
                          }`}
                        >
                          {label}
                        </span>
                        <span
                          className="rounded-full border border-[#0B0D17] px-1.5 py-0.5 text-[10px] font-extrabold sm:px-2 sm:text-[11px]"
                          style={{ backgroundColor: fillColor, color: inkOnFill }}
                        >
                          {distanceCounts.get(bucket) ?? 0}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Near Me & Shuffle Action Bento Tiles (horizontal row on mobile saves ~60px!) */}
                <div className="col-span-2 grid grid-cols-2 gap-2 lg:col-span-2 lg:grid-cols-1">
                  <button
                    type="button"
                    onClick={handleToggleNearMe}
                    className={`street-shadow-sm flex flex-row items-center gap-2 rounded-2xl border-2 border-[#0B0D17] px-3 py-2.5 text-left transition hover:-translate-y-0.5 dark:border-[#2E3756] lg:flex-col lg:items-start lg:justify-between lg:p-3.5 ${
                      nearMeActive
                        ? 'bg-[#00C2FF] text-[#0B0D17]'
                        : 'bg-[#FFFDF9]'
                    }`}
                  >
                    <Navigation className={`h-4 w-4 shrink-0 ${nearMeActive ? 'text-[#0B0D17]' : 'text-[#00AEEF]'}`} />
                    <div className="min-w-0 lg:mt-1.5">
                      <div className={`text-[11.5px] font-extrabold uppercase tracking-tight sm:text-xs ${nearMeActive ? 'text-[#0B0D17]' : 'text-[#1E1B16]'}`}>
                        Near Me
                      </div>
                      <div className={`truncate text-[10px] font-semibold sm:text-[10.5px] ${nearMeActive ? 'text-[#0B0D17]/80' : 'text-[#6B6358]'}`}>
                        {nearMeActive ? `${nearMeRadiusKm} km` : 'GPS radar'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={handleRandomPick}
                    disabled={filteredPlaces.length === 0}
                    className="street-shadow-sm flex flex-row items-center gap-2 rounded-2xl border-2 border-[#0B0D17] bg-[#5B3DF5] px-3 py-2.5 text-left text-white transition hover:-translate-y-0.5 hover:bg-[#4A2CE0] disabled:opacity-45 dark:border-[#B8FF3B] lg:flex-col lg:items-start lg:justify-between lg:p-3.5"
                  >
                    <Shuffle className="h-4 w-4 shrink-0 text-[#B8FF3B]" />
                    <div className="min-w-0 lg:mt-1.5">
                      <div className="text-[11.5px] font-extrabold uppercase tracking-tight sm:text-xs">
                        Pick for Me
                      </div>
                      <div className="truncate text-[10px] font-semibold text-white/80 sm:text-[10.5px]">
                        Shuffle spot
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Clean single Search + Sort + Area + Bulk Select bar (no duplicate buttons!) */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9082]" />
                  <input
                    type="search"
                    value={filters.search}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, search: e.target.value }))
                    }
                    placeholder="Search place, area, vibe, dish…"
                    className="w-full rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] py-2 pl-10 pr-4 text-sm font-medium outline-none transition placeholder:text-[#9A9082] focus:border-[#5B3DF5]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {availableAreas.length > 0 && (
                    <select
                      value={filters.area}
                      onChange={(e) =>
                        setFilters((f) => ({ ...f, area: e.target.value }))
                      }
                      aria-label="Filter by area"
                      className="max-w-[160px] rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] px-3 py-2 text-xs font-bold text-[#1E1B16] outline-none focus:border-[#5B3DF5]"
                    >
                      <option value="all">Area: Anywhere</option>
                      {availableAreas.map(([areaName, cnt]) => (
                        <option key={areaName} value={areaName}>
                          {areaName} ({cnt})
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={filters.sort}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, sort: e.target.value as SortOption }))
                    }
                    className="rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] px-3 py-2 text-xs font-bold text-[#1E1B16] outline-none focus:border-[#5B3DF5]"
                  >
                    <option value="newest">Sort: Newest</option>
                    <option value="most-saved">Sort: Most Saved (Reels)</option>
                    <option value="distance">Sort: Closest first</option>
                    <option value="name">Sort: A – Z</option>
                    <option value="category">Sort: Category</option>
                    <option value="favorites">Sort: Favorites</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectMode((m) => !m);
                      setSelectedIds(new Set());
                    }}
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-semibold transition ${
                      selectMode
                        ? 'border-[#0B0D17] bg-[#1E1B16] text-white'
                        : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358] hover:text-[#1E1B16]'
                    }`}
                    title="Bulk select"
                  >
                    <CheckSquare className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowFiltersMobile((s) => !s)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] text-xs font-semibold text-[#1E1B16] sm:hidden"
                    title="More filters"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Near Me Radar radius selector (shown only when toggled on!) */}
              {nearMeActive && (
                <div className="space-y-1.5 rounded-2xl border-2 border-[#0B0D17] bg-[#00C2FF] px-4 py-2.5 text-xs text-[#0B0D17]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 font-extrabold">
                      <Navigation className="h-4 w-4" />
                      <span>
                        Within <strong>{nearMeRadiusKm} km</strong> of{' '}
                        {userCoords?.label ?? settings.homeCity}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setUserCoords({
                            lat: settings.homeLat,
                            lng: settings.homeLng,
                            label: `${settings.homeCity} center`,
                          });
                        }}
                        className="rounded-full border border-[#0B0D17] bg-white/85 px-2 py-0.5 text-[10px] font-extrabold hover:bg-white"
                      >
                        Use {settings.homeCity.includes('Bengaluru') ? 'BLR' : settings.homeCity} Center
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[1, 3, 5, 10, 25].map((km) => (
                        <button
                          key={km}
                          type="button"
                          onClick={() => setNearMeRadiusKm(km)}
                          className={`rounded-full border border-[#0B0D17] px-2.5 py-0.5 text-[11px] font-extrabold transition ${
                            nearMeRadiusKm === km
                              ? 'bg-[#0B0D17] text-[#B8FF3B]'
                              : 'bg-white text-[#0B0D17]'
                          }`}
                        >
                          {km} km
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setNearMeActive(false)}
                        className="ml-1 rounded-full p-1 hover:bg-black/10"
                        title="Turn off Near Me"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {unpinnedCount > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#0B0D17]/85">
                      <span>
                        {unpinnedCount} spot{unpinnedCount === 1 ? '' : 's'} don’t have GPS pins yet (card km is from {settings.homeCity} center).
                      </span>
                      <button
                        type="button"
                        onClick={() => switchTab('map')}
                        className="underline font-extrabold hover:opacity-75"
                      >
                        Find missing pins in Map →
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Single compact Status + Category strip (distance lives in the Bento tiles above!) */}
              <div
                className={`flex-wrap items-center justify-between gap-2 ${
                  showFiltersMobile ? 'flex' : 'hidden sm:flex'
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {filters.distance !== 'all' && (
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((f) => ({ ...f, distance: 'all', area: 'all' }))
                      }
                      className="inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-[#0B0D17] px-3 py-1 text-[11px] font-extrabold text-[#B8FF3B]"
                    >
                      {getDistanceLabel(filters.distance, settings.homeCity)}
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  {(
                    [
                      ['want', 'Want to go'],
                      ['visited', 'Visited'],
                      ['favorite', 'Favorites'],
                      ['free', 'FREE'],
                    ] as const
                  ).map(([val, label]) => {
                    const active = filters.status === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        onClick={() =>
                          setFilters((f) => ({
                            ...f,
                            status: active ? 'all' : val,
                          }))
                        }
                        className={`inline-flex items-center gap-1 rounded-full border-2 px-3 py-1 text-[11.5px] font-extrabold transition ${
                          active
                            ? val === 'free'
                              ? 'border-[#0B0D17] bg-[#00D67D] text-[#0B0D17]'
                              : 'border-[#0B0D17] bg-[#5B3DF5] text-white'
                            : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358] hover:bg-[#F3EDE2]'
                        }`}
                      >
                        {val === 'favorite' && (
                          <Heart className={`h-3 w-3 ${active ? 'fill-current' : ''}`} />
                        )}
                        {label}
                      </button>
                    );
                  })}
                  {(distanceCounts.get('unknown') ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setFilters((f) => ({
                          ...f,
                          distance: f.distance === 'unknown' ? 'all' : 'unknown',
                        }))
                      }
                      className={`rounded-full border-2 px-3 py-1 text-[11.5px] font-bold transition ${
                        filters.distance === 'unknown'
                          ? 'border-[#0B0D17] bg-[#FFD426] text-[#0B0D17]'
                          : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358]'
                      }`}
                    >
                      Unsorted ({distanceCounts.get('unknown')})
                    </button>
                  )}
                </div>
              </div>

              {/* Category chips row (single crisp horizontal scroll on mobile, clean wrap on desktop) */}
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, category: 'all' }))}
                  className={`shrink-0 rounded-full border-2 px-3 py-1 text-[11.5px] font-extrabold transition ${
                    filters.category === 'all'
                      ? 'border-[#0B0D17] bg-[#1E1B16] text-white'
                      : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358] hover:bg-[#F3EDE2]'
                  }`}
                >
                  All categories
                </button>
                {CATEGORIES.map((c) => {
                  const count = categoryCounts.get(c.id) ?? 0;
                  if (count === 0 && filters.category !== c.id) return null;
                  const active = filters.category === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setFilters((f) => ({
                          ...f,
                          category: active ? 'all' : c.id,
                        }))
                      }
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full border-2 px-3 py-1 text-[11.5px] font-bold transition ${
                        active
                          ? 'border-[#0B0D17] text-white shadow-[2px_2px_0px_#0B0D17]'
                          : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358] hover:bg-[#F3EDE2]'
                      }`}
                      style={active ? { backgroundColor: c.color } : undefined}
                    >
                      <span>{c.emoji}</span>
                      <span>{c.label}</span>
                      <span className="opacity-70">{count}</span>
                    </button>
                  );
                })}
              </div>

              {/* Bulk action bar */}
              {selectMode && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#1E1B16]/15 bg-[#1E1B16] px-4 py-2.5 text-white shadow-md">
                  <div className="flex items-center gap-3 text-xs font-semibold">
                    <span>{selectedIds.size} selected</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(new Set(filteredPlaces.map((p) => p.id)))
                      }
                      className="underline opacity-85 hover:opacity-100"
                    >
                      Select all ({filteredPlaces.length})
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      defaultValue=""
                      disabled={selectedIds.size === 0}
                      onChange={(e) => {
                        if (e.target.value)
                          handleBulkCategory(e.target.value as Category);
                        e.target.value = '';
                      }}
                      className="rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white outline-none"
                    >
                      <option value="" className="text-[#1E1B16]">
                        Set category…
                      </option>
                      {CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id} className="text-[#1E1B16]">
                          {c.emoji} {c.label}
                        </option>
                      ))}
                    </select>
                    <select
                      defaultValue=""
                      disabled={selectedIds.size === 0}
                      onChange={(e) => {
                        if (e.target.value)
                          handleBulkDistance(e.target.value as DistanceBucket);
                        e.target.value = '';
                      }}
                      className="rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white outline-none"
                    >
                      <option value="" className="text-[#1E1B16]">
                        Set distance…
                      </option>
                      {DISTANCE_BUCKETS.map((b) => (
                        <option key={b.id} value={b.id} className="text-[#1E1B16]">
                          {b.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleBulkDelete}
                      disabled={selectedIds.size === 0}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode(false);
                        setSelectedIds(new Set());
                      }}
                      className="rounded-lg p-1 hover:bg-white/15"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Results count + clear */}
              <div className="flex items-center justify-between text-xs text-[#6B6358]">
                <span>
                  Showing <strong className="text-[#1E1B16]">{filteredPlaces.length}</strong>{' '}
                  spot{filteredPlaces.length === 1 ? '' : 's'}
                </span>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => setFilters(INITIAL_FILTERS)}
                    className="font-semibold text-[#C8553D] hover:underline"
                  >
                    Clear filters
                  </button>
                )}
              </div>

              {/* Cards grid */}
              {filteredPlaces.length === 0 ? (
                <div className="rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] px-6 py-16 text-center">
                  <p className="font-display text-lg font-semibold text-[#1E1B16]">
                    No spots match these filters
                  </p>
                  <button
                    type="button"
                    onClick={() => setFilters(INITIAL_FILTERS)}
                    className="mt-4 rounded-full bg-[#1E1B16] px-5 py-2 text-xs font-semibold text-white"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div
                  ref={gridRef}
                  className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                >
                  {filteredPlaces.map((p) => (
                    <PlaceCard
                      key={p.id}
                      place={p}
                      thumbUrl={thumbs.get(p.id)}
                      homeCity={settings.homeCity}
                      liveDistanceKm={nearMeActive ? (liveDistances.get(p.id) ?? null) : null}
                      selectMode={selectMode}
                      selected={selectedIds.has(p.id)}
                      onToggleSelect={(id) =>
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(id)) next.delete(id);
                          else next.add(id);
                          return next;
                        })
                      }
                      onOpen={(item) => setActivePlace(item)}
                      onToggleFavorite={(id) => {
                        const target = places.find((x) => x.id === id);
                        if (target)
                          updatePlaceInStateAndDb({
                            ...target,
                            favorite: !target.favorite,
                            updatedAt: Date.now(),
                          });
                      }}
                      onToggleVisited={(id) => {
                        const target = places.find((x) => x.id === id);
                        if (target)
                          updatePlaceInStateAndDb({
                            ...target,
                            status: target.status === 'visited' ? 'want' : 'visited',
                            updatedAt: Date.now(),
                          });
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        ) : tab === 'chat' ? (
          <ConciergeChatView
            places={places}
            thumbs={thumbs}
            settings={settings}
            hasAiAccess={hasAiAccess}
            messages={chatMessages}
            onMessagesChange={setChatMessages}
            onOpenPlace={(p) => setActivePlace(p)}
            onSaveSuggestion={handleSaveAiSuggestion}
            onSaveItineraryAsList={handleSaveItineraryAsList}
            onOpenSettings={() => setTab('settings')}
          />
        ) : tab === 'lists' ? (
          <TripListsView
            lists={tripLists}
            places={places}
            thumbs={thumbs}
            settings={settings}
            neonConnected={Boolean(neonHealth?.connected)}
            onSaveList={handleSaveTripList}
            onDeleteList={handleDeleteTripList}
            onOpenPlace={(p) => setActivePlace(p)}
            onNotify={notify}
          />
        ) : tab === 'review' ? (
          <ReviewQueueView
            items={reviewItems}
            duplicates={duplicatePairs}
            thumbs={thumbs}
            settings={settings}
            initialMode={triageMode}
            onApprove={updatePlaceInStateAndDb}
            onDelete={handleDeletePlace}
            onMergeDuplicate={handleMergeDuplicate}
            onDismissDuplicate={handleDismissDuplicate}
            onGoExplore={() => setTab('explore')}
          />
        ) : tab === 'map' ? (
          <MapView
            places={places}
            thumbs={thumbs}
            settings={settings}
            isDark={isDark}
            onOpenPlace={(p) => setActivePlace(p)}
            onUpdatePlace={updatePlaceInStateAndDb}
          />
        ) : tab === 'import' ? (
          <ImportView
            places={places}
            thumbs={thumbs}
            settings={settings}
            hasAiAccess={hasAiAccess}
            isImporting={isImporting}
            importProgress={importProgress}
            isScanning={isScanning}
            scanStats={scanStats}
            lastScanError={lastScanError}
            onImportFiles={handleImportFiles}
            onStartScan={startScanQueue}
            onPauseScan={pauseScanQueue}
            onRetryFailed={handleRetryFailed}
            onClearQueued={handleClearQueued}
            onClearFailed={handleClearFailed}
            onDismissFailed={handleDismissFailedItem}
            onDeletePlace={handleDeletePlace}
            onDismissError={() => setLastScanError('')}
            onOpenSettings={() => setTab('settings')}
            onOpenPlace={(p) => setActivePlace(p)}
            onLoadDemo={handleLoadDemo}
          />
        ) : (
          <SettingsView
            settings={settings}
            places={places}
            existingHashes={existingHashes}
            neonHealth={neonHealth}
            neonUser={neonUser}
            realtimeConnected={realtimeConnected}
            syncingNeon={syncingNeon}
            onNeonUserChange={(u) => setNeonUser(u)}
            onCheckNeon={() => handleCheckNeon()}
            onSyncNeon={() => handleSyncNeon()}
            onSaveSettings={async (next) => {
              setSettings(next);
              await saveSettings(next);
            }}
            onRefreshPlaces={refreshData}
            onClearDemo={handleClearDemo}
            onClearAll={handleClearAll}
            onNotify={notify}
          />
        )}
      </main>

      {/* Unified Mobile & Tablet bottom tab bar (consistent across ALL 3 shelves!) */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t-2 border-[#E8E0D3] bg-[#FFFDF9]/95 backdrop-blur-md lg:hidden">
        {shelf === 'places' ? (
          <div className="grid grid-cols-6">
            {navItems
              .filter((item) => item.id !== 'settings')
              .map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => switchTab(item.id)}
                    className={`relative flex min-w-0 flex-col items-center gap-0.5 py-2 text-[9.5px] font-bold transition ${
                      active ? 'text-[#C8553D]' : 'text-[#6B6358]'
                    }`}
                  >
                    <div className="relative">
                      <Icon className="h-5 w-5" />
                      {item.badge !== undefined && (
                        <span
                          className={`absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full border border-[#0B0D17] px-1 text-center text-[9px] font-extrabold leading-4 ${
                            item.id === 'review'
                              ? 'bg-[#FFD426] text-[#0B0D17]'
                              : 'bg-[#FF4D6D] text-white'
                          }`}
                        >
                          {item.badge > 99 ? '99+' : item.badge}
                        </span>
                      )}
                    </div>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
          </div>
        ) : (
          <div className="grid grid-cols-4">
            {(
              [
                { id: 'explore' as const, label: 'Explore', icon: Compass },
                { id: 'mood' as const, label: 'Ask AI', icon: MessageCircleHeart },
                {
                  id: 'triage' as const,
                  label: 'Triage',
                  icon: Sparkles,
                  badge: currentMediaBadges.triage || undefined,
                  badgeTone: 'bg-[#FFD426] text-[#0B0D17]',
                },
                {
                  id: 'import' as const,
                  label: 'Import',
                  icon: Download,
                  badge: currentMediaBadges.importCount || undefined,
                  badgeTone: 'bg-[#FF4D6D] text-white',
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = mediaTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMediaTab(item.id);
                    window.scrollTo({ top: 0, behavior: 'auto' });
                  }}
                  className={`relative flex min-w-0 flex-col items-center gap-0.5 py-2 text-[9.5px] font-bold transition ${
                    active ? 'text-[#C8553D]' : 'text-[#6B6358]'
                  }`}
                >
                  <div className="relative">
                    <Icon className="h-5 w-5" />
                    {'badge' in item && item.badge !== undefined && (
                      <span
                        className={`absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full border border-[#0B0D17] px-1 text-center text-[9px] font-extrabold leading-4 ${item.badgeTone}`}
                      >
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </div>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {/* Place detail modal */}
      {activePlace && (
        <PlaceModal
          place={activePlace}
          settings={settings}
          onClose={() => setActivePlace(null)}
          onSave={updatePlaceInStateAndDb}
          onDelete={handleDeletePlace}
          onRescan={handleRescanSingle}
          isScanning={singleScanningId === activePlace.id}
        />
      )}

      {/* Add Place by text / location modal */}
      {showAddPlace && (
        <AddPlaceModal
          settings={settings}
          hasAiAccess={hasAiAccess}
          existingPlaces={places}
          initialQuery={sharePrefillQuery}
          onClose={() => {
            setShowAddPlace(false);
            setSharePrefillQuery('');
          }}
          onAdd={handleAddTextPlace}
          onOpenExisting={(p) => setActivePlace(p)}
          onOpenSettings={() => setTab('settings')}
        />
      )}

      {/* Ctrl+K Command Palette */}
      <CommandPalette
        open={cmdOpen}
        places={places}
        isDark={isDark}
        onClose={() => setCmdOpen(false)}
        onSelectPlace={(p) => {
          setShelf('places');
          setActivePlace(p);
        }}
        onNavigate={(nextTab) => switchTab(nextTab)}
        onSwitchShelf={(nextShelf) => switchShelf(nextShelf)}
        onAddPlace={() => {
          setShelf('places');
          setShowAddPlace(true);
        }}
        onToggleNearMe={handleToggleNearMe}
        onRandomPick={handleRandomPick}
        onToggleTheme={(origin) => handleThemeToggle(!isDark, origin)}
      />

      {/* GSAP animated "Pick for me" slot-machine shuffle */}
      {shufflePool && (
        <ShuffleOverlay
          pool={shufflePool}
          onPicked={(winner) => {
            setShufflePool(null);
            setActivePlace(winner);
          }}
          onCancel={() => setShufflePool(null)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#1E1B16] px-5 py-2.5 text-xs font-semibold text-white shadow-xl md:bottom-6">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
