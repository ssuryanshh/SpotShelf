import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Download,
  ExternalLink,
  FolderOpen,
  GitMerge,
  Heart,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  VERDICT_OPTIONS,
  type AppSettings,
  type MediaFormat,
  type MediaItem,
  type MediaStatus,
  type VisitVerdict,
} from '../types';
import { fetchCoverForMedia } from '../lib/mediaCovers';
import {
  extractMediaFromScreenshot,
  lookupMediaByText,
  recommendMediaByMood,
} from '../lib/mediaGemini';
import {
  findMediaDuplicatePairs,
  mergeMediaItems,
  normalizeMediaTitle,
  type MediaDuplicatePair,
} from '../lib/mediaDuplicates';
import {
  deleteMediaImage,
  getAllMediaImageIds,
  getMediaImage,
  saveMediaImage,
} from '../lib/db';
import { compressScreenshot, hashFile } from '../lib/imageUtils';

export type MediaTab = 'explore' | 'mood' | 'triage' | 'import';

interface MediaShelfViewProps {
  shelf: 'movies' | 'books';
  items: MediaItem[];
  settings: AppSettings;
  hasAiAccess: boolean;
  subTab: MediaTab;
  onSubTabChange: (tab: MediaTab) => void;
  showAdd: boolean;
  onShowAddChange: (show: boolean) => void;
  onSaveItem: (item: MediaItem) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onNotify: (msg: string) => void;
}

const MOVIE_MOODS = [
  'Mind-bending thriller',
  'Feel-good comfort',
  'Short under 2 hrs',
  'Sci-fi masterpiece',
  'Indian cinema',
];
const BOOK_MOODS = [
  'Quick weekend read',
  'Self-improvement',
  'Gripping fiction',
  'Business / money',
  'Deep biography',
];

const FORMAT_OPTIONS: Record<'movies' | 'books', MediaFormat[]> = {
  movies: ['movie', 'series', 'anime', 'documentary', 'other'],
  books: ['fiction', 'non-fiction', 'self-help', 'biography', 'business', 'sci-fi', 'other'],
};

function normKey(t: string): string {
  return normalizeMediaTitle(t).replace(/\s+/g, '');
}

export function MediaShelfView({
  shelf,
  items,
  settings,
  hasAiAccess,
  subTab,
  onSubTabChange,
  showAdd,
  onShowAddChange,
  onSaveItem,
  onDeleteItem,
  onSaveSettings,
  onNotify,
}: MediaShelfViewProps) {
  const setSubTab = onSubTabChange;
  const setShowAdd = onShowAddChange;
  const isMovies = shelf === 'movies';
  const shelfItems = useMemo(() => items.filter((i) => i.shelf === shelf), [items, shelf]);
  const shelfItemsRef = useRef<MediaItem[]>(shelfItems);
  useEffect(() => {
    shelfItemsRef.current = shelfItems;
  }, [shelfItems]);

  // Done items live on Explore / Mood / Triage; pending/scanning/error live in Import Queue
  const doneItems = useMemo(
    () => shelfItems.filter((i) => i.scanStatus === 'done'),
    [shelfItems]
  );
  const queuedItems = useMemo(
    () => shelfItems.filter((i) => i.scanStatus === 'pending' || i.scanStatus === 'scanning'),
    [shelfItems]
  );
  const failedItems = useMemo(
    () => shelfItems.filter((i) => i.scanStatus === 'error'),
    [shelfItems]
  );

  const duplicatePairs = useMemo(
    () => findMediaDuplicatePairs(doneItems, settings.dismissedMediaDuplicates ?? []),
    [doneItems, settings.dismissedMediaDuplicates]
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MediaStatus | 'all' | 'favorite'>('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [sort, setSort] = useState<'newest' | 'most-saved' | 'rating' | 'title'>('newest');

  const [addTitle, setAddTitle] = useState('');
  const [addingBusy, setAddingBusy] = useState(false);

  const [localImageIds, setLocalImageIds] = useState<Set<string>>(new Set());
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState({
    done: 0,
    total: 0,
    added: 0,
    skipped: 0,
  });
  const [dragging, setDragging] = useState(false);

  const [isScanning, setIsScanning] = useState(false);
  const [lastScanError, setLastScanError] = useState('');
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanningFlagRef = useRef(false);

  const [fetchingCovers, setFetchingCovers] = useState(false);

  const [moodInput, setMoodInput] = useState('');
  const [moodBusy, setMoodBusy] = useState(false);
  const [moodResult, setMoodResult] = useState<{ reply: string; itemIds: string[] } | null>(
    null
  );

  const [editing, setEditing] = useState<MediaItem | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const folderRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    getAllMediaImageIds().then(setLocalImageIds).catch(() => {});
    return () => {
      scanningFlagRef.current = false;
      scanAbortRef.current?.abort();
    };
  }, []);

  const labels = isMovies
    ? {
        emoji: '🎬',
        heading: 'Movies & Shows.',
        queue: 'Watchlist',
        active: 'Watching',
        done: 'Watched',
        creator: 'Director / Studio',
        hook: 'Why Watch',
        addPlaceholder: 'e.g. "Interstellar", "Panchayat", "Dark"…',
        gradient: 'from-[#FF4D6D] via-[#FF8A00] to-[#FFD426]',
      }
    : {
        emoji: '📚',
        heading: 'Books.',
        queue: 'Want to Read',
        active: 'Reading',
        done: 'Finished',
        creator: 'Author',
        hook: 'Why Read',
        addPlaceholder: 'e.g. "Atomic Habits", "Dune", "Alchemist"…',
        gradient: 'from-[#00D4FF] via-[#7C63FF] to-[#E11D84]',
      };

  const counts = useMemo(() => {
    let queue = 0;
    let active = 0;
    let done = 0;
    let noCover = 0;
    for (const i of doneItems) {
      if (i.status === 'queue') queue++;
      else if (i.status === 'active') active++;
      else done++;
      if (!i.coverUrl || i.publicRating == null || (isMovies && !i.imdbId)) noCover++;
    }
    return { queue, active, done, noCover };
  }, [doneItems, isMovies]);

  const genres = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of doneItems) {
      if (i.genre) map.set(i.genre, (map.get(i.genre) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
  }, [doneItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = doneItems.filter((i) => {
      if (statusFilter === 'favorite' && !i.favorite) return false;
      if (statusFilter !== 'all' && statusFilter !== 'favorite' && i.status !== statusFilter)
        return false;
      if (genreFilter !== 'all' && i.genre !== genreFilter) return false;
      if (q) {
        const hay =
          `${i.title} ${i.creator} ${i.genre} ${i.platform} ${i.language} ${i.hook} ${i.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sort === 'most-saved') return (b.mergedCount ?? 1) - (a.mergedCount ?? 1);
      if (sort === 'rating') return (b.publicRating ?? b.rating ?? 0) - (a.publicRating ?? a.rating ?? 0);
      if (sort === 'title') return a.title.localeCompare(b.title);
      return b.createdAt - a.createdAt;
    });
    return list;
  }, [doneItems, search, statusFilter, genreFilter, sort]);

  const recentSorted = useMemo(
    () =>
      [...doneItems]
        .sort((a, b) => (b.scannedAt ?? b.createdAt) - (a.scannedAt ?? a.createdAt))
        .slice(0, 8),
    [doneItems]
  );

  // Add single title by text (parallel AI + free cover lookup with crisp timeouts!)
  const handleAddByText = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = addTitle.trim();
    if (!clean) return;
    setAddingBusy(true);
    try {
      const aiPromise = hasAiAccess
        ? (() => {
            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 6000);
            return lookupMediaByText(clean, shelf, settings, controller.signal)
              .catch(() => null)
              .finally(() => window.clearTimeout(timer));
          })()
        : Promise.resolve(null);

      const initialCoverPromise = fetchCoverForMedia({
        shelf,
        title: clean,
        creator: '',
        format: isMovies ? 'movie' : 'non-fiction',
        year: null,
      }).catch(() => null);

      const [aiInfo, initialCover] = await Promise.all([aiPromise, initialCoverPromise]);

      const baseTitle = aiInfo?.title || clean;
      const baseFormat: MediaFormat = aiInfo?.format || (isMovies ? 'movie' : 'non-fiction');
      const cover = initialCover?.coverUrl
        ? initialCover
        : await fetchCoverForMedia({
            shelf,
            title: baseTitle,
            creator: aiInfo?.creator || '',
            format: baseFormat,
            year: aiInfo?.year ?? null,
          }).catch(() => initialCover);

      const now = Date.now();
      const item: MediaItem = {
        id: crypto.randomUUID(),
        shelf,
        fileHash: `text-${now}-${normKey(baseTitle)}`,
        originalFilename: 'Added by title',
        createdAt: now,
        updatedAt: now,
        title: baseTitle,
        creator: aiInfo?.creator || cover?.creator || '',
        format: baseFormat,
        genre: aiInfo?.genre || cover?.genre || '',
        year: aiInfo?.year ?? cover?.year ?? null,
        lengthLabel: aiInfo?.lengthLabel || cover?.lengthLabel || '',
        platform: aiInfo?.platform || cover?.platform || '',
        language: aiInfo?.language || cover?.language || '',
        hook: aiInfo?.hook || '',
        coverUrl: cover?.coverUrl || '',
        publicRating: cover?.publicRating ?? aiInfo?.publicRating ?? null,
        ratingSource: cover?.ratingSource || (aiInfo?.publicRating ? aiInfo.ratingSource || (isMovies ? 'IMDb' : 'Readers') : ''),
        imdbId: cover?.imdbId || '',
        status: 'queue',
        favorite: false,
        rating: 0,
        notes: '',
        tags: aiInfo?.tags || [],
        mergedCount: 1,
        scanStatus: 'done',
        scanError: '',
        scannedAt: now,
      };
      await onSaveItem(item);
      setAddTitle('');
      setShowAdd(false);
      onNotify(`Added "${item.title}"${item.coverUrl ? ' with cover!' : '!'}`);
    } finally {
      setAddingBusy(false);
    }
  };

  // Persistent resumable queue scanner (reads image blobs from local IndexedDB `mediaImages`)
  const startScanQueue = useCallback(async () => {
    if (scanningFlagRef.current) return;
    if (!hasAiAccess) {
      onNotify('Sign in under Account & Settings to unlock smart sorting.');
      return;
    }

    const queue = shelfItemsRef.current
      .filter((i) => i.scanStatus === 'pending' || i.scanStatus === 'scanning')
      .map((i) => i.id);

    if (queue.length === 0) {
      onNotify('No queued screenshots left to scan.');
      return;
    }

    scanningFlagRef.current = true;
    setIsScanning(true);
    setLastScanError('');
    const controller = new AbortController();
    scanAbortRef.current = controller;

    for (const id of queue) {
      if (!scanningFlagRef.current || controller.signal.aborted) break;
      const target = shelfItemsRef.current.find((i) => i.id === id);
      if (!target || target.scanStatus === 'done') continue;

      await onSaveItem({ ...target, scanStatus: 'scanning', scanError: '' });

      try {
        const img = await getMediaImage(id);
        if (!img) {
          throw new Error('Screenshot missing from local storage — remove or re-import.');
        }

        const res = await extractMediaFromScreenshot(
          img.blob,
          img.mimeType,
          shelf,
          settings,
          controller.signal
        );

        if (res.items.length === 0) {
          await onSaveItem({
            ...target,
            title: res.summaryTitle || target.originalFilename,
            scanStatus: 'error',
            scanError: `No ${isMovies ? 'movies or shows' : 'books'} detected in this screenshot.`,
            updatedAt: Date.now(),
          });
          continue;
        }

        let usedSlot = false;
        let extracted = 0;
        let merged = 0;

        for (let k = 0; k < res.items.length; k++) {
          const ext = res.items[k];
          const existing = shelfItemsRef.current.find(
            (x) =>
              x.id !== target.id &&
              x.scanStatus === 'done' &&
              normKey(x.title) === normKey(ext.title)
          );

          if (existing) {
            await onSaveItem({
              ...existing,
              creator: existing.creator || ext.creator,
              genre: existing.genre || ext.genre,
              year: existing.year ?? ext.year,
              lengthLabel: existing.lengthLabel || ext.lengthLabel,
              platform: existing.platform || ext.platform,
              language: existing.language || ext.language,
              hook: existing.hook || ext.hook,
              tags: Array.from(new Set([...existing.tags, ...ext.tags])).slice(0, 6),
              mergedCount: (existing.mergedCount ?? 1) + 1,
              updatedAt: Date.now(),
            });
            merged++;
            continue;
          }

          const cover = await fetchCoverForMedia({
            shelf,
            title: ext.title,
            creator: ext.creator,
            format: ext.format,
            year: ext.year,
          }).catch(() => null);

          const now = Date.now();
          if (!usedSlot) {
            usedSlot = true;
            await onSaveItem({
              ...target,
              title: ext.title,
              creator: ext.creator || cover?.creator || '',
              format: ext.format,
              genre: ext.genre || cover?.genre || '',
              year: ext.year ?? cover?.year ?? null,
              lengthLabel: ext.lengthLabel || cover?.lengthLabel || '',
              platform: ext.platform || cover?.platform || '',
              language: ext.language || cover?.language || '',
              hook: ext.hook,
              coverUrl: cover?.coverUrl || '',
              publicRating: cover?.publicRating ?? ext.publicRating ?? null,
              ratingSource: cover?.ratingSource || (ext.publicRating ? ext.ratingSource || (isMovies ? 'IMDb' : 'Readers') : ''),
              imdbId: cover?.imdbId || '',
              notes: res.summaryTitle ? `From: ${res.summaryTitle}` : '',
              tags: ext.tags,
              instagramHandle: res.instagramHandle,
              scanStatus: 'done',
              scanError: '',
              scannedAt: now,
              updatedAt: now,
            });
            extracted++;
          } else {
            await onSaveItem({
              id: crypto.randomUUID(),
              shelf,
              fileHash: `${target.fileHash}-item-${k}`,
              originalFilename: target.originalFilename,
              createdAt: now - k,
              updatedAt: now,
              title: ext.title,
              creator: ext.creator || cover?.creator || '',
              format: ext.format,
              genre: ext.genre || cover?.genre || '',
              year: ext.year ?? cover?.year ?? null,
              lengthLabel: ext.lengthLabel || cover?.lengthLabel || '',
              platform: ext.platform || cover?.platform || '',
              language: ext.language || cover?.language || '',
              hook: ext.hook,
              coverUrl: cover?.coverUrl || '',
              publicRating: cover?.publicRating ?? ext.publicRating ?? null,
              ratingSource: cover?.ratingSource || (ext.publicRating ? ext.ratingSource || (isMovies ? 'IMDb' : 'Readers') : ''),
              imdbId: cover?.imdbId || '',
              status: 'queue',
              favorite: false,
              rating: 0,
              notes: res.summaryTitle ? `From: ${res.summaryTitle}` : '',
              tags: ext.tags,
              mergedCount: 1,
              instagramHandle: res.instagramHandle,
              hasImage: false,
              scanStatus: 'done',
              scanError: '',
              scannedAt: now,
            });
            extracted++;
          }
        }

        // If every title merged into existing cards, remove the empty placeholder row & blob
        if (!usedSlot) {
          await onDeleteItem(target.id);
        } else {
          // Delete raw screenshot blob once sorted to keep device storage lean!
          await deleteMediaImage(target.id);
          setLocalImageIds((prev) => {
            const next = new Set(prev);
            next.delete(target.id);
            return next;
          });
        }

        if (res.items.length > 1 || merged > 0) {
          onNotify(
            `Sorted ${res.items.length} ${isMovies ? 'titles' : 'books'}` +
              (merged > 0 ? ` (${merged} merged with existing!)` : '!')
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          await onSaveItem({ ...target, scanStatus: 'pending', scanError: '' });
          break;
        }
        const msg = err instanceof Error ? err.message : 'Scan failed';
        setLastScanError(msg);
        await onSaveItem({
          ...target,
          scanStatus: 'error',
          scanError: msg,
          updatedAt: Date.now(),
        });
      }

      if (scanningFlagRef.current && !controller.signal.aborted) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }

    scanningFlagRef.current = false;
    setIsScanning(false);
    scanAbortRef.current = null;
  }, [hasAiAccess, isMovies, onDeleteItem, onNotify, onSaveItem, settings, shelf]);

  const pauseScanQueue = useCallback(() => {
    scanningFlagRef.current = false;
    scanAbortRef.current?.abort();
    setIsScanning(false);
    onNotify('Scanning paused. Progress is saved.');
  }, [onNotify]);

  // Save imported screenshots into local IndexedDB queue first (never lost on error/refresh!)
  const handleImportFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setSubTab('import');
    setIsImporting(true);
    setImportProgress({ done: 0, total: files.length, added: 0, skipped: 0 });

    const existingHashes = new Set(shelfItemsRef.current.map((i) => i.fileHash));
    let added = 0;
    let skipped = 0;
    const nextImgIds = new Set(localImageIds);

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const hash = await hashFile(file);
        if (existingHashes.has(hash)) {
          skipped++;
          setImportProgress({ done: i + 1, total: files.length, added, skipped });
          continue;
        }
        const compressed = await compressScreenshot(file);
        const id = crypto.randomUUID();
        const now = Date.now();
        await saveMediaImage(id, compressed.previewBlob, compressed.mimeType);
        nextImgIds.add(id);

        const placeholder: MediaItem = {
          id,
          shelf,
          fileHash: hash,
          originalFilename: file.name,
          createdAt: now - (files.length - i),
          updatedAt: now,
          title: file.name.replace(/\.[^.]+$/, ''),
          creator: '',
          format: isMovies ? 'movie' : 'non-fiction',
          genre: '',
          year: null,
          lengthLabel: '',
          platform: '',
          language: '',
          hook: '',
          coverUrl: '',
          status: 'queue',
          favorite: false,
          rating: 0,
          notes: '',
          tags: [],
          mergedCount: 1,
          hasImage: true,
          scanStatus: 'pending',
          scanError: '',
          scannedAt: null,
        };
        await onSaveItem(placeholder);
        existingHashes.add(hash);
        added++;
      } catch {
        skipped++;
      }
      setImportProgress({ done: i + 1, total: files.length, added, skipped });
    }

    setLocalImageIds(nextImgIds);
    setIsImporting(false);
    onNotify(
      `Queued ${added} screenshot${added === 1 ? '' : 's'}${
        skipped > 0 ? ` (${skipped} skipped)` : ''
      }.`
    );

    if (added > 0 && hasAiAccess) {
      setTimeout(() => startScanQueue(), 200);
    }
  };

  const handleRetryFailed = async () => {
    for (const item of failedItems) {
      await onSaveItem({ ...item, scanStatus: 'pending', scanError: '', updatedAt: Date.now() });
    }
    setLastScanError('');
    if (failedItems.length > 0 && hasAiAccess) {
      setTimeout(() => startScanQueue(), 120);
    }
  };

  const handleClearQueue = async () => {
    if (queuedItems.length === 0) return;
    if (
      !window.confirm(
        `Clear ${queuedItems.length} queued screenshot${queuedItems.length === 1 ? '' : 's'}? Your sorted ${
          isMovies ? 'movies & shows' : 'books'
        } won’t be touched.`
      )
    ) {
      return;
    }
    for (const item of queuedItems) {
      await onDeleteItem(item.id);
    }
    setLastScanError('');
    onNotify(`Cleared ${queuedItems.length} queued item${queuedItems.length === 1 ? '' : 's'}.`);
  };

  const handleClearFailed = async () => {
    if (failedItems.length === 0) return;
    if (
      !window.confirm(
        `Remove ${failedItems.length} failed screenshot${failedItems.length === 1 ? '' : 's'}?`
      )
    ) {
      return;
    }
    for (const item of failedItems) {
      await onDeleteItem(item.id);
    }
    setLastScanError('');
    onNotify(`Cleared ${failedItems.length} failed item${failedItems.length === 1 ? '' : 's'}.`);
  };

  const handleMergePair = async (pair: MediaDuplicatePair) => {
    const merged = mergeMediaItems(pair.primary, pair.duplicate);
    await onSaveItem(merged);
    await onDeleteItem(pair.duplicate.id);
    onNotify(`Merged into "${merged.title}" (${merged.mergedCount} reels kept)!`);
  };

  const handleDismissPair = async (pairKey: string) => {
    await onSaveSettings({
      ...settings,
      dismissedMediaDuplicates: [...(settings.dismissedMediaDuplicates ?? []), pairKey],
    });
    onNotify('Kept both titles separate.');
  };

  const handleFetchMissingCovers = async () => {
    const missing = doneItems.filter(
      (i) => !i.coverUrl || i.publicRating == null || (isMovies && !i.imdbId)
    );
    if (missing.length === 0) return;
    setFetchingCovers(true);
    let found = 0;
    for (const item of missing) {
      const hit = await fetchCoverForMedia(item).catch(() => null);
      let aiRating: number | null = null;
      let aiSource = '';
      if (hasAiAccess && item.publicRating == null && hit?.publicRating == null) {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 6000);
        const ai = await lookupMediaByText(item.title, shelf, settings, controller.signal)
          .catch(() => null)
          .finally(() => window.clearTimeout(timer));
        if (ai?.publicRating != null) {
          aiRating = ai.publicRating;
          aiSource = ai.ratingSource || (isMovies ? 'IMDb' : 'Readers');
        }
      }
      const nextRating = item.publicRating ?? hit?.publicRating ?? aiRating ?? null;
      const nextSource =
        item.ratingSource || hit?.ratingSource || (nextRating != null ? aiSource : '');
      if (
        (!item.coverUrl && hit?.coverUrl) ||
        (!item.imdbId && hit?.imdbId) ||
        (item.publicRating == null && nextRating != null)
      ) {
        found++;
        await onSaveItem({
          ...item,
          coverUrl: item.coverUrl || hit?.coverUrl || '',
          creator: item.creator || hit?.creator || '',
          year: item.year ?? hit?.year ?? null,
          lengthLabel: item.lengthLabel || hit?.lengthLabel || '',
          genre: item.genre || hit?.genre || '',
          platform: item.platform || hit?.platform || '',
          language: item.language || hit?.language || '',
          publicRating: nextRating,
          ratingSource: nextSource,
          imdbId: item.imdbId || hit?.imdbId || '',
          updatedAt: Date.now(),
        });
      }
    }
    setFetchingCovers(false);
    onNotify(`Updated ${found} of ${missing.length} covers & ratings!`);
  };

  const handleAskMood = async (query: string) => {
    if (!query.trim()) return;
    setMoodBusy(true);
    const res = await recommendMediaByMood(query, shelf, doneItems, settings);
    setMoodResult(res);
    setMoodBusy(false);
  };

  const handlePickRandom = () => {
    const pool = filtered.filter((i) => i.status !== 'done');
    const src = pool.length > 0 ? pool : filtered;
    if (src.length === 0) return;
    setEditing(src[Math.floor(Math.random() * src.length)]);
  };

  const extractImages = (list: FileList | null): File[] => {
    if (!list) return [];
    return Array.from(list).filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name)
    );
  };

  const importBadge = queuedItems.length + failedItems.length;
  const totalScanTarget = doneItems.length + queuedItems.length + failedItems.length;
  const scanPct =
    totalScanTarget > 0 ? Math.round((doneItems.length / totalScanTarget) * 100) : 0;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Shared hidden file/folder inputs */}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const imgs = extractImages(e.target.files);
          if (imgs.length > 0) handleImportFiles(imgs);
          e.target.value = '';
        }}
      />
      <input
        ref={folderRef}
        type="file"
        accept="image/*"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          const imgs = extractImages(e.target.files);
          if (imgs.length > 0) handleImportFiles(imgs);
          e.target.value = '';
        }}
      />

      {/* Live mini-banner when scanning in background from another tab */}
      {isScanning && subTab !== 'import' && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setSubTab('import')}
            className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-[#FFD426] px-3 py-1 text-[11px] font-extrabold text-[#0B0D17]"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Sorting… ({scanPct}%)
          </button>
        </div>
      )}

      {/* ================= EXPLORE TAB ================= */}
      {subTab === 'explore' && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-12">
            <div
              className={`street-shadow col-span-2 flex flex-col justify-between rounded-2xl border-2 border-[#0B0D17] bg-gradient-to-br ${labels.gradient} p-3.5 text-[#0B0D17] sm:rounded-3xl sm:p-5 lg:col-span-6`}
            >
              <div>
                <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-white px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#0B0D17]">
                  {labels.emoji} {doneItems.length} Saved · {counts.done} {labels.done}
                </span>
                <h1 className="font-display mt-1.5 text-2xl font-extrabold leading-tight sm:text-3xl">
                  {labels.heading}
                </h1>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSubTab('import')}
                  className="street-shadow-sm inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-[#0B0D17] px-3.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-[#B8FF3B] sm:text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  Import Screenshots
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd(!showAdd)}
                  className="street-shadow-sm inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-white px-3.5 py-1.5 text-[11px] font-extrabold text-[#0B0D17] sm:text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Title
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('mood')}
                  className="street-shadow-sm inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-[#FFD426] px-3.5 py-1.5 text-[11px] font-extrabold text-[#0B0D17] sm:text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Mood Pick
                </button>
              </div>
            </div>

            <div className="col-span-2 grid grid-cols-3 gap-2 sm:col-span-2 lg:col-span-4">
              {(
                [
                  ['queue', labels.queue, '#00C2FF', '#0B0D17', counts.queue],
                  ['active', labels.active, '#FFD426', '#0B0D17', counts.active],
                  ['done', labels.done, '#B8FF3B', '#0B0D17', counts.done],
                ] as const
              ).map(([st, label, bg, ink, cnt]) => {
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter((cur) => (cur === st ? 'all' : st))}
                    className="street-shadow-sm flex flex-col justify-between rounded-2xl border-2 border-[#0B0D17] p-3 text-left transition hover:-translate-y-0.5 dark:border-[#2E3756]"
                    style={active ? { backgroundColor: bg, color: ink } : undefined}
                  >
                    <span
                      className={`text-[10.5px] font-extrabold uppercase tracking-tight ${
                        active ? '' : 'text-[#6B6358]'
                      }`}
                    >
                      {label}
                    </span>
                    <span className="font-display mt-1 text-2xl font-extrabold">{cnt}</span>
                  </button>
                );
              })}
            </div>

            <div className="col-span-2 grid grid-cols-2 gap-2 lg:col-span-2 lg:grid-cols-1">
              <button
                type="button"
                onClick={handlePickRandom}
                disabled={filtered.length === 0}
                className="street-shadow-sm flex items-center gap-2 rounded-2xl border-2 border-[#0B0D17] bg-[#5B3DF5] px-3 py-2.5 text-left text-white disabled:opacity-45 lg:flex-col lg:items-start lg:justify-between"
              >
                <Shuffle className="h-4 w-4 text-[#B8FF3B]" />
                <div className="text-xs font-extrabold uppercase">Pick for Me</div>
              </button>
              <button
                type="button"
                onClick={handleFetchMissingCovers}
                disabled={fetchingCovers || counts.noCover === 0}
                className="street-shadow-sm flex items-center gap-2 rounded-2xl border-2 border-[#0B0D17] bg-[#FFFDF9] px-3 py-2.5 text-left text-[#1E1B16] disabled:opacity-45 lg:flex-col lg:items-start lg:justify-between"
              >
                {fetchingCovers ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#5B3DF5]" />
                ) : (
                  <ImageIcon className="h-4 w-4 text-[#5B3DF5]" />
                )}
                <div className="text-[11px] font-extrabold uppercase">
                  {counts.noCover > 0 ? `Refresh ${counts.noCover} Info` : 'All Covers Set'}
                </div>
              </button>
            </div>
          </div>

          {showAdd && (
            <form
              onSubmit={handleAddByText}
              className="street-shadow-sm flex flex-col gap-2 rounded-2xl border-2 border-[#0B0D17] bg-[#FFFDF9] p-3 sm:flex-row"
            >
              <input
                type="text"
                value={addTitle}
                onChange={(e) => setAddTitle(e.target.value)}
                placeholder={labels.addPlaceholder}
                autoFocus
                className="flex-1 rounded-xl border-2 border-[#E8E0D3] bg-[#FBF8F3] px-3.5 py-2 text-sm font-medium outline-none focus:border-[#5B3DF5]"
              />
              <button
                type="submit"
                disabled={addingBusy || !addTitle.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-[#0B0D17] bg-[#B8FF3B] px-4 py-2 text-xs font-extrabold uppercase text-[#0B0D17] disabled:opacity-50"
              >
                {addingBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                {addingBusy ? 'Fetching info & cover…' : 'Add with Cover'}
              </button>
            </form>
          )}

          {/* Search & filters */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9082]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${
                  isMovies ? 'movies, director, platform…' : 'books, author, genre…'
                }`}
                className="w-full rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] py-2 pl-10 pr-4 text-sm outline-none focus:border-[#5B3DF5]"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
                className="rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] px-3 py-2 text-xs font-bold text-[#1E1B16]"
              >
                <option value="newest">Sort: Newest</option>
                <option value="most-saved">Sort: Most Saved (Reels)</option>
                <option value="rating">Sort: Public Score</option>
                <option value="title">Sort: A – Z</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  setStatusFilter((s) => (s === 'favorite' ? 'all' : 'favorite'))
                }
                className={`inline-flex h-9 items-center gap-1 rounded-full border-2 px-3 text-xs font-extrabold ${
                  statusFilter === 'favorite'
                    ? 'border-[#0B0D17] bg-[#FF4D6D] text-white'
                    : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358]'
                }`}
              >
                <Heart
                  className={`h-3.5 w-3.5 ${statusFilter === 'favorite' ? 'fill-current' : ''}`}
                />
                Favs
              </button>
            </div>
          </div>

          {genres.length > 0 && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
              <button
                type="button"
                onClick={() => setGenreFilter('all')}
                className={`shrink-0 rounded-full border-2 px-3 py-1 text-[11px] font-extrabold ${
                  genreFilter === 'all'
                    ? 'border-[#0B0D17] bg-[#1E1B16] text-white'
                    : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358]'
                }`}
              >
                All genres
              </button>
              {genres.map(([g, cnt]) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGenreFilter((cur) => (cur === g ? 'all' : g))}
                  className={`shrink-0 rounded-full border-2 px-3 py-1 text-[11px] font-bold ${
                    genreFilter === g
                      ? 'border-[#0B0D17] bg-[#5B3DF5] text-white'
                      : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358]'
                  }`}
                >
                  {g} ({cnt})
                </button>
              ))}
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="street-shadow rounded-3xl border-2 border-[#0B0D17] bg-[#FFFDF9] px-6 py-14 text-center">
              <div className="text-5xl">{labels.emoji}</div>
              <h3 className="font-display mt-3 text-xl font-extrabold text-[#1E1B16]">
                {doneItems.length === 0
                  ? `Your ${isMovies ? 'Movie & Show' : 'Book'} shelf is empty`
                  : 'Nothing matches these filters'}
              </h3>
              <p className="mx-auto mt-1 max-w-md text-xs text-[#6B6358]">
                Drop your Insta reel screenshots of{' '}
                {isMovies ? 'movie/series lists' : 'book recommendations'} — we extract every
                title and fetch free covers automatically!
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setSubTab('import')}
                  className="street-shadow-sm inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-[#5B3DF5] px-5 py-2.5 text-xs font-extrabold uppercase text-white"
                >
                  <Download className="h-4 w-4" /> Import Screenshots
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  className="street-shadow-sm inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-[#B8FF3B] px-5 py-2.5 text-xs font-extrabold uppercase text-[#0B0D17]"
                >
                  <Plus className="h-4 w-4" /> Add by Title
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
              {filtered.map((item) => (
                <article
                  key={item.id}
                  onClick={() => setEditing(item)}
                  className="street-shadow street-shadow-hover group flex cursor-pointer flex-col overflow-hidden rounded-2xl border-2 border-[#0B0D17] bg-[#FFFDF9] transition dark:border-[#2E3756]"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#16192C]">
                    {item.coverUrl ? (
                      <img
                        src={item.coverUrl}
                        alt={item.title}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div
                        className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br ${labels.gradient} p-3 text-center text-[#0B0D17]`}
                      >
                        <span className="text-4xl">{labels.emoji}</span>
                        <span className="font-display mt-2 line-clamp-3 text-sm font-extrabold leading-tight">
                          {item.title}
                        </span>
                      </div>
                    )}

                    {/* Crisp public audience score badge (IMDb / TVMaze / Readers) */}
                    {item.publicRating !== null && item.publicRating !== undefined && item.publicRating > 0 && (
                      <div
                        title={`${item.ratingSource || (isMovies ? 'IMDb' : 'Readers')} public score`}
                        className="absolute left-2 top-2 inline-flex items-center gap-0.5 rounded-full border-2 border-[#0B0D17] bg-[#FFD426] px-2 py-0.5 text-[10px] font-extrabold leading-none text-[#0B0D17] shadow-sm"
                      >
                        <Star className="h-2.5 w-2.5 fill-[#0B0D17]" />
                        <span>
                          {item.publicRating.toFixed(1)}
                          {item.shelf === 'books' && item.publicRating <= 5 ? '/5' : ''}
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSaveItem({
                          ...item,
                          favorite: !item.favorite,
                          updatedAt: Date.now(),
                        });
                      }}
                      className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#0B0D17] bg-white/95 text-[#0B0D17]"
                      aria-label="Toggle favorite"
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          item.favorite ? 'fill-[#FF4D6D] text-[#FF4D6D]' : ''
                        }`}
                      />
                    </button>

                    <div className="absolute bottom-2 left-2 right-2 flex flex-wrap gap-1">
                      {item.status === 'done' && (
                        <span className="sticker-stamp inline-flex items-center gap-0.5 rounded-full bg-[#B8FF3B] px-2 py-0.5 text-[9.5px] font-extrabold uppercase text-[#0B0D17]">
                          <CheckCircle2 className="h-2.5 w-2.5" /> {labels.done}
                        </span>
                      )}
                      {item.status === 'active' && (
                        <span className="sticker-stamp rounded-full bg-[#FFD426] px-2 py-0.5 text-[9.5px] font-extrabold uppercase text-[#0B0D17]">
                          {labels.active}
                        </span>
                      )}
                      {(item.mergedCount ?? 1) > 1 && (
                        <span className="rounded-full border border-[#0B0D17] bg-[#0B0D17] px-2 py-0.5 text-[9.5px] font-extrabold text-[#B8FF3B]">
                          {item.mergedCount} reels
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col p-2.5">
                    <h3 className="font-display line-clamp-2 text-[13.5px] font-extrabold leading-tight text-[#1E1B16]">
                      {item.title}
                    </h3>
                    {(item.creator || item.year) && (
                      <p className="mt-0.5 truncate text-[11px] font-medium text-[#6B6358]">
                        {[item.creator, item.year].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    <div className="mt-auto flex flex-wrap items-center gap-1 pt-2">
                      {item.genre && (
                        <span className="rounded-md bg-[#ECE8FF] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#3A1FC4]">
                          {item.genre}
                        </span>
                      )}
                      {item.platform && (
                        <span className="rounded-md bg-[#D9F4FF] px-1.5 py-0.5 text-[9.5px] font-bold text-[#00668F]">
                          {item.platform}
                        </span>
                      )}
                      {item.lengthLabel && (
                        <span className="text-[9.5px] font-semibold text-[#9A9082]">
                          {item.lengthLabel}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {/* ================= MOOD AI TAB ================= */}
      {subTab === 'mood' && (
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="street-shadow space-y-3 rounded-3xl border-2 border-[#0B0D17] bg-[#FFFDF9] p-5">
            <div>
              <h2 className="font-display text-2xl font-extrabold text-[#1E1B16]">
                {labels.emoji} What are you in the mood for?
              </h2>
              <p className="mt-1 text-xs text-[#6B6358]">
                SpotShelf AI picks the best match right from your saved {doneItems.length}{' '}
                {isMovies ? 'movies & shows' : 'books'}.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(isMovies ? MOVIE_MOODS : BOOK_MOODS).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleAskMood(m)}
                  disabled={moodBusy}
                  className="rounded-full border-2 border-[#0B0D17] bg-[#ECE8FF] px-3 py-1.5 text-[11.5px] font-extrabold text-[#0B0D17] transition hover:bg-[#B8FF3B]"
                >
                  {m}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAskMood(moodInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={moodInput}
                onChange={(e) => setMoodInput(e.target.value)}
                placeholder={`e.g. "something cozy after a tiring day"`}
                className="flex-1 rounded-full border-2 border-[#E8E0D3] bg-[#FBF8F3] px-4 py-2 text-sm outline-none focus:border-[#5B3DF5]"
              />
              <button
                type="submit"
                disabled={moodBusy || !moodInput.trim()}
                className="street-shadow-sm rounded-full border-2 border-[#0B0D17] bg-[#5B3DF5] px-5 py-2 text-xs font-extrabold uppercase text-white disabled:opacity-50"
              >
                {moodBusy ? 'Picking…' : 'Ask'}
              </button>
            </form>
          </div>

          {moodResult && (
            <div className="space-y-3 rounded-3xl border-2 border-[#0B0D17] bg-[#FFFDF9] p-5">
              <p className="text-sm font-semibold text-[#1E1B16]">{moodResult.reply}</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {moodResult.itemIds.map((id) => {
                  const found = doneItems.find((i) => i.id === id);
                  if (!found) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEditing(found)}
                      className="street-shadow-sm overflow-hidden rounded-2xl border-2 border-[#0B0D17] bg-[#FBF8F3] text-left transition hover:-translate-y-0.5"
                    >
                      <div className="aspect-[2/3] w-full bg-[#16192C]">
                        {found.coverUrl ? (
                          <img
                            src={found.coverUrl}
                            alt={found.title}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div
                            className={`flex h-full items-center justify-center bg-gradient-to-br ${labels.gradient} text-3xl`}
                          >
                            {labels.emoji}
                          </div>
                        )}
                      </div>
                      <div className="p-2.5">
                        <div className="font-display line-clamp-1 text-xs font-extrabold text-[#1E1B16]">
                          {found.title}
                        </div>
                        <div className="truncate text-[10.5px] text-[#6B6358]">
                          {[found.creator, found.lengthLabel].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= TRIAGE / DUPLICATE MERGER TAB ================= */}
      {subTab === 'triage' && (
        <div className="mx-auto max-w-4xl space-y-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-[#1E1B16]">
              Duplicate Triage
            </h2>
            <p className="mt-1 text-xs text-[#6B6358]">
              Spots near-duplicate {isMovies ? 'movies & shows' : 'books'} (like “3 Idiots” vs
              “3 Idiots (2009)”). Merge them into one card keeping the best cover &amp; count.
            </p>
          </div>

          {duplicatePairs.length === 0 ? (
            <div className="street-shadow rounded-3xl border-2 border-[#0B0D17] bg-[#FFFDF9] p-12 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-[#00A862]" />
              <h3 className="font-display mt-3 text-lg font-extrabold text-[#1E1B16]">
                Shelf is spotless!
              </h3>
              <p className="mt-1 text-xs text-[#6B6358]">
                No fuzzy duplicates found across your {doneItems.length}{' '}
                {isMovies ? 'movies & shows' : 'books'}.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {duplicatePairs.map((pair) => (
                <div
                  key={pair.key}
                  className="street-shadow space-y-3 rounded-3xl border-2 border-[#0B0D17] bg-[#FFFDF9] p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#0B0D17] bg-[#FFD426] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#0B0D17]">
                      <GitMerge className="h-3 w-3" /> {pair.reason}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleDismissPair(pair.key)}
                        className="rounded-full border border-[#D8CCB8] bg-white px-3 py-1 text-[11px] font-bold text-[#6B6358] hover:bg-[#F3EDE2]"
                      >
                        Keep separate
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMergePair(pair)}
                        className="inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-[#B8FF3B] px-3.5 py-1 text-[11px] font-extrabold text-[#0B0D17]"
                      >
                        <GitMerge className="h-3 w-3" /> Merge into one
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {[pair.primary, pair.duplicate].map((item, idx) => (
                      <div
                        key={item.id}
                        className={`flex gap-3 rounded-2xl border p-3 ${
                          idx === 0
                            ? 'border-[#00A862] bg-[#E6F0EA]/40'
                            : 'border-[#E8E0D3] bg-[#FBF8F3]'
                        }`}
                      >
                        {item.coverUrl ? (
                          <img
                            src={item.coverUrl}
                            alt=""
                            className="h-20 w-14 shrink-0 rounded-lg border border-[#0B0D17] object-cover"
                          />
                        ) : (
                          <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-lg border border-[#E8E0D3] bg-white text-xl">
                            {labels.emoji}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-display text-sm font-extrabold text-[#1E1B16]">
                              {item.title}
                            </span>
                            {idx === 0 && (
                              <span className="shrink-0 rounded bg-[#00A862] px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-white">
                                Keep
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[#6B6358]">
                            {[item.creator, item.year, item.genre].filter(Boolean).join(' · ') ||
                              'No details'}
                          </p>
                          <p className="mt-1 text-[10.5px] text-[#9A9082]">
                            {item.mergedCount ?? 1} reel{(item.mergedCount ?? 1) === 1 ? '' : 's'}
                            {item.notes ? ` · ${item.notes}` : ''}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================= IMPORT & QUEUE TAB ================= */}
      {subTab === 'import' && (
        <div className="mx-auto max-w-4xl space-y-5">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-[#1E1B16]">
              Import &amp; AI Sort ({isMovies ? 'Movies & Shows' : 'Books'})
            </h2>
            <p className="mt-1 text-xs text-[#6B6358]">
              Drop reel screenshots or an entire folder. Exact duplicates are skipped, images
              stay offline on your device, and free covers are fetched automatically.
            </p>
          </div>

          {/* Drag & drop dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const imgs = extractImages(e.dataTransfer.files);
              if (imgs.length > 0) handleImportFiles(imgs);
            }}
            className={`flex flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-10 text-center transition ${
              dragging
                ? 'border-[#5B3DF5] bg-[#ECE8FF]'
                : 'border-[#D8CCB8] bg-[#FFFDF9] hover:border-[#5B3DF5]/60'
            }`}
          >
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3EDE2] text-[#5B3DF5]">
              {isImporting ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <Download className="h-6 w-6" />
              )}
            </div>

            {isImporting ? (
              <div className="w-full max-w-md space-y-2">
                <p className="font-display text-base font-extrabold text-[#1E1B16]">
                  Saving screenshots to queue… {importProgress.done}/{importProgress.total}
                </p>
                <p className="text-xs text-[#6B6358]">
                  {importProgress.added} added · {importProgress.skipped} duplicates skipped
                </p>
              </div>
            ) : (
              <>
                <h3 className="font-display text-lg font-extrabold text-[#1E1B16]">
                  Drop {isMovies ? 'movie/series list' : 'book recommendation'} screenshots here
                </h3>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => folderRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1B16] px-5 py-2 text-xs font-extrabold text-white hover:bg-[#353028]"
                  >
                    <FolderOpen className="h-4 w-4" /> Select Entire Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-white px-5 py-2 text-xs font-extrabold text-[#0B0D17] hover:bg-[#F3EDE2]"
                  >
                    <ImagePlus className="h-4 w-4" /> Choose Screenshots
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Queue Control Panel (Pause / Resume / Retry / Clear Queue / Clear Failed) */}
          <div className="street-shadow rounded-3xl border-2 border-[#0B0D17] bg-[#FFFDF9] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-extrabold text-[#1E1B16]">
                  SpotShelf AI Sorter
                </h3>
                <p className="text-xs text-[#6B6358]">
                  Batch queue · Pause, resume, retry, or clear anytime
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {failedItems.length > 0 && !isScanning && (
                  <>
                    <button
                      type="button"
                      onClick={handleRetryFailed}
                      className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Retry {failedItems.length} Failed
                    </button>
                    <button
                      type="button"
                      onClick={handleClearFailed}
                      className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-white px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Clear Failed
                    </button>
                  </>
                )}
                {queuedItems.length > 0 && !isScanning && (
                  <button
                    type="button"
                    onClick={handleClearQueue}
                    className="inline-flex items-center gap-1 rounded-full border border-[#D8CCB8] bg-white px-3.5 py-2 text-xs font-bold text-[#6B6358] hover:bg-[#F3EDE2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear Queue
                  </button>
                )}
                {isScanning ? (
                  <button
                    type="button"
                    onClick={pauseScanQueue}
                    className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-white px-4 py-2 text-xs font-extrabold text-[#0B0D17]"
                  >
                    <Pause className="h-3.5 w-3.5" /> Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startScanQueue}
                    disabled={queuedItems.length === 0 || !hasAiAccess}
                    className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-[#5B3DF5] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-45"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {queuedItems.length > 0 ? `Scan ${queuedItems.length} Queued` : 'Queue Empty'}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl bg-[#FBF8F3] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[#9A9082]">Queued</div>
                <div className="font-display text-2xl font-extrabold text-[#1E1B16]">
                  {queuedItems.length}
                </div>
              </div>
              <div className="rounded-2xl bg-[#E6F0EA] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[#2D5A43]">Sorted</div>
                <div className="font-display text-2xl font-extrabold text-[#2D5A43]">
                  {doneItems.length}
                </div>
              </div>
              <div className="rounded-2xl bg-[#FBF2DE] p-3">
                <div className="text-[10.5px] font-bold uppercase text-[#82560E]">Duplicates</div>
                <div className="font-display text-2xl font-extrabold text-[#82560E]">
                  {duplicatePairs.length}
                </div>
              </div>
              <div className="rounded-2xl bg-red-50 p-3">
                <div className="text-[10.5px] font-bold uppercase text-red-700">Failed</div>
                <div className="font-display text-2xl font-extrabold text-red-700">
                  {failedItems.length}
                </div>
              </div>
            </div>

            {totalScanTarget > 0 && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs font-semibold text-[#6B6358]">
                  <span>Overall progress</span>
                  <span>{scanPct}%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-[#EFECE6]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isScanning ? 'bg-[#5B3DF5] animate-scan-pulse' : 'bg-[#2D5A43]'
                    }`}
                    style={{ width: `${scanPct}%` }}
                  />
                </div>
              </div>
            )}

            {lastScanError && (
              <div className="mt-4 flex items-start justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{lastScanError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLastScanError('')}
                  className="rounded p-0.5 hover:bg-red-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Queued Items list */}
            {queuedItems.length > 0 && !isScanning && (
              <div className="mt-4 border-t border-[#F0EAE0] pt-4">
                <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Queued Items ({queuedItems.length})
                </h4>
                <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                  {queuedItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#F0EAE0] bg-[#FBF8F3] px-3 py-1.5 text-xs"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-[#1E1B16]">
                        {item.originalFilename || item.title}
                      </span>
                      {!localImageIds.has(item.id) && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          No local image
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        className="rounded p-1 text-[#9A9082] hover:bg-red-50 hover:text-red-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Failed Items list */}
            {failedItems.length > 0 && (
              <div className="mt-4 border-t border-[#F0EAE0] pt-4">
                <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-red-700">
                  Failed Items ({failedItems.length})
                </h4>
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                  {failedItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-red-50/70 px-3 py-1.5 text-xs"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium text-red-900">
                        {item.originalFilename || item.title}
                      </span>
                      <span className="hidden max-w-[40%] truncate text-[11px] text-red-700 sm:inline">
                        {item.scanError}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        className="rounded-full border border-red-200 bg-white px-2 py-0.5 text-[10px] font-bold text-red-700 hover:bg-red-100"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recently Sorted */}
            {recentSorted.length > 0 && (
              <div className="mt-4 border-t border-[#F0EAE0] pt-4">
                <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                  Recently Sorted
                </h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  {recentSorted.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setEditing(item)}
                      className="flex items-center gap-2.5 rounded-xl border border-[#F0EAE0] bg-[#FBF8F3] px-3 py-2 text-left hover:bg-white"
                    >
                      {item.coverUrl ? (
                        <img
                          src={item.coverUrl}
                          alt=""
                          className="h-10 w-7 shrink-0 rounded object-cover"
                        />
                      ) : (
                        <span className="text-lg">{labels.emoji}</span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-[#1E1B16]">{item.title}</p>
                        <p className="truncate text-[10.5px] text-[#6B6358]">
                          {[item.creator, item.genre, item.year].filter(Boolean).join(' · ') ||
                            'Sorted'}
                        </p>
                      </div>
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2D5A43]" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"
          onClick={() => setEditing(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="animate-modal-in flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border-2 border-[#0B0D17] bg-[#FFFDF9] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E8E0D3] px-5 py-3.5">
              <h3 className="font-display text-lg font-extrabold text-[#1E1B16]">
                {labels.emoji} Edit {isMovies ? 'Title' : 'Book'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[#F3EDE2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 text-xs">
              <div className="flex gap-3">
                {editing.coverUrl && (
                  <img
                    src={editing.coverUrl}
                    alt=""
                    className="h-28 w-20 shrink-0 rounded-xl border-2 border-[#0B0D17] object-cover"
                  />
                )}
                <div className="flex-1 space-y-2">
                  <input
                    type="text"
                    value={editing.title}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    className="font-display w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-base font-extrabold"
                  />
                  <input
                    type="text"
                    value={editing.creator}
                    onChange={(e) => setEditing({ ...editing, creator: e.target.value })}
                    placeholder={labels.creator}
                    className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-1.5"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['queue', labels.queue],
                        ['active', labels.active],
                        ['done', labels.done],
                      ] as const
                    ).map(([st, lbl]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setEditing({ ...editing, status: st })}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-extrabold ${
                          editing.status === st
                            ? 'border-[#0B0D17] bg-[#B8FF3B] text-[#0B0D17]'
                            : 'border-[#E8E0D3] bg-white text-[#6B6358]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Public audience review links (IMDb + Popcornmeter / Goodreads) */}
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2">
                {editing.publicRating !== null && editing.publicRating !== undefined && editing.publicRating > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#0B0D17] bg-[#FFD426] px-2.5 py-0.5 text-[11px] font-extrabold text-[#0B0D17]">
                    <Star className="h-3 w-3 fill-[#0B0D17]" />
                    {editing.publicRating.toFixed(1)}
                    {editing.shelf === 'books' && editing.publicRating <= 5 ? '/5' : '/10'}
                    {editing.ratingSource ? ` · ${editing.ratingSource}` : ''}
                  </span>
                )}
                {isMovies ? (
                  <>
                    <a
                      href={
                        editing.imdbId
                          ? `https://www.imdb.com/title/${editing.imdbId}/`
                          : `https://www.imdb.com/find/?q=${encodeURIComponent(
                              `${editing.title}${editing.year ? ` ${editing.year}` : ''}`
                            )}`
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-[#0B0D17] bg-[#F5C518] px-2.5 py-1 text-[10.5px] font-extrabold text-[#0B0D17] hover:opacity-90"
                    >
                      IMDb <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={`https://www.rottentomatoes.com/search?search=${encodeURIComponent(
                        editing.title
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-[#E8E0D3] bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#1E1B16] hover:bg-[#F3EDE2]"
                    >
                      Popcornmeter <ExternalLink className="h-3 w-3" />
                    </a>
                  </>
                ) : (
                  <a
                    href={`https://www.goodreads.com/search?q=${encodeURIComponent(
                      `${editing.title}${editing.creator ? ` ${editing.creator}` : ''}`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-[#E8E0D3] bg-white px-2.5 py-1 text-[10.5px] font-bold text-[#1E1B16] hover:bg-[#F3EDE2]"
                  >
                    Goodreads Reviews <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={editing.format}
                  onChange={(e) =>
                    setEditing({ ...editing, format: e.target.value as MediaFormat })
                  }
                  className="rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2"
                >
                  {FORMAT_OPTIONS[shelf].map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={editing.genre}
                  onChange={(e) => setEditing({ ...editing, genre: e.target.value })}
                  placeholder="Genre"
                  className="rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2"
                />
                <input
                  type="text"
                  value={editing.lengthLabel}
                  onChange={(e) => setEditing({ ...editing, lengthLabel: e.target.value })}
                  placeholder={isMovies ? 'e.g. 2h 15m' : 'e.g. 320 pages'}
                  className="rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2"
                />
                <input
                  type="text"
                  value={editing.platform}
                  onChange={(e) => setEditing({ ...editing, platform: e.target.value })}
                  placeholder={isMovies ? 'Netflix / Prime / Hotstar' : 'Kindle / Paperback'}
                  className="rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2"
                />
              </div>

              <textarea
                rows={2}
                value={editing.hook}
                onChange={(e) => setEditing({ ...editing, hook: e.target.value })}
                placeholder={labels.hook}
                className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() =>
                        setEditing({ ...editing, rating: editing.rating === n ? 0 : n })
                      }
                    >
                      <Star
                        className={`h-5 w-5 ${
                          n <= editing.rating
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-[#D8CCB8]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <div className="flex gap-1">
                  {VERDICT_OPTIONS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() =>
                        setEditing({
                          ...editing,
                          verdict: (editing.verdict === v.id ? '' : v.id) as VisitVerdict,
                        })
                      }
                      className={`rounded-full border px-2 py-1 text-[10px] font-bold ${
                        editing.verdict === v.id
                          ? 'border-[#0B0D17] bg-[#0B0D17] text-[#B8FF3B]'
                          : 'border-[#E8E0D3] bg-white text-[#6B6358]'
                      }`}
                    >
                      {v.emoji} {v.label.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                rows={2}
                value={editing.notes}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                placeholder="Personal notes…"
                className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2"
              />
            </div>

            <div className="flex items-center justify-between border-t border-[#E8E0D3] bg-[#FBF8F3] px-5 py-3">
              <button
                type="button"
                onClick={async () => {
                  await onDeleteItem(editing.id);
                  setEditing(null);
                }}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onSaveItem({ ...editing, updatedAt: Date.now() });
                  setEditing(null);
                }}
                className="rounded-full border-2 border-[#0B0D17] bg-[#B8FF3B] px-5 py-2 text-xs font-extrabold uppercase text-[#0B0D17]"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
