import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Heart,
  Image as ImageIcon,
  Loader2,
  Plus,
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
import { compressScreenshot, hashFile } from '../lib/imageUtils';

interface MediaShelfViewProps {
  shelf: 'movies' | 'books';
  items: MediaItem[];
  settings: AppSettings;
  hasAiAccess: boolean;
  onSaveItem: (item: MediaItem) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

const MOVIE_MOODS = ['Mind-bending thriller', 'Feel-good comfort', 'Short under 2 hrs', 'Sci-fi masterpiece', 'Indian cinema'];
const BOOK_MOODS = ['Quick weekend read', 'Self-improvement', 'Gripping fiction', 'Business / money', 'Deep biography'];

const FORMAT_OPTIONS: Record<'movies' | 'books', MediaFormat[]> = {
  movies: ['movie', 'series', 'anime', 'documentary', 'other'],
  books: ['fiction', 'non-fiction', 'self-help', 'biography', 'business', 'sci-fi', 'other'],
};

function normTitle(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function MediaShelfView({
  shelf,
  items,
  settings,
  hasAiAccess,
  onSaveItem,
  onDeleteItem,
  onNotify,
}: MediaShelfViewProps) {
  const isMovies = shelf === 'movies';
  const shelfItems = useMemo(() => items.filter((i) => i.shelf === shelf), [items, shelf]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MediaStatus | 'all' | 'favorite'>('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [sort, setSort] = useState<'newest' | 'most-saved' | 'rating' | 'title'>('newest');

  const [showAdd, setShowAdd] = useState(false);
  const [addTitle, setAddTitle] = useState('');
  const [addingBusy, setAddingBusy] = useState(false);

  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState('');
  const [fetchingCovers, setFetchingCovers] = useState(false);

  const [moodOpen, setMoodOpen] = useState(false);
  const [moodInput, setMoodInput] = useState('');
  const [moodBusy, setMoodBusy] = useState(false);
  const [moodResult, setMoodResult] = useState<{ reply: string; itemIds: string[] } | null>(null);

  const [editing, setEditing] = useState<MediaItem | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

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
        accent: '#FF4D6D',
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
        accent: '#5B3DF5',
        gradient: 'from-[#00D4FF] via-[#7C63FF] to-[#E11D84]',
      };

  const counts = useMemo(() => {
    let queue = 0;
    let active = 0;
    let done = 0;
    let noCover = 0;
    for (const i of shelfItems) {
      if (i.status === 'queue') queue++;
      else if (i.status === 'active') active++;
      else done++;
      if (!i.coverUrl) noCover++;
    }
    return { queue, active, done, noCover };
  }, [shelfItems]);

  const genres = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of shelfItems) {
      if (i.genre) map.set(i.genre, (map.get(i.genre) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10);
  }, [shelfItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = shelfItems.filter((i) => {
      if (statusFilter === 'favorite' && !i.favorite) return false;
      if (statusFilter !== 'all' && statusFilter !== 'favorite' && i.status !== statusFilter)
        return false;
      if (genreFilter !== 'all' && i.genre !== genreFilter) return false;
      if (q) {
        const hay = `${i.title} ${i.creator} ${i.genre} ${i.platform} ${i.language} ${i.hook} ${i.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sort === 'most-saved') return (b.mergedCount ?? 1) - (a.mergedCount ?? 1);
      if (sort === 'rating') return b.rating - a.rating;
      if (sort === 'title') return a.title.localeCompare(b.title);
      return b.createdAt - a.createdAt;
    });
    return list;
  }, [shelfItems, search, statusFilter, genreFilter, sort]);

  const handleAddByText = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = addTitle.trim();
    if (!clean) return;
    setAddingBusy(true);
    try {
      // Run optional AI enrichment (6s cap) AND free cover lookup in parallel so Add Title never hangs!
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
      // Only re-fetch cover if AI returned a noticeably better title/format and we didn't get one yet
      const cover =
        initialCover?.coverUrl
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
        fileHash: `text-${now}-${normTitle(baseTitle)}`,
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

  const handleImportScreenshots = async (files: File[]) => {
    if (files.length === 0) return;
    if (!hasAiAccess) {
      onNotify('Sign in under Settings to unlock automatic screenshot sorting.');
      return;
    }
    setImporting(true);
    let totalExtracted = 0;
    let totalMerged = 0;

    for (let fIdx = 0; fIdx < files.length; fIdx++) {
      const file = files[fIdx];
      setImportStatus(`Scanning ${fIdx + 1}/${files.length}: ${file.name}…`);
      try {
        const hash = await hashFile(file);
        const compressed = await compressScreenshot(file);
        const res = await extractMediaFromScreenshot(
          compressed.previewBlob,
          compressed.mimeType,
          shelf,
          settings
        );

        for (let k = 0; k < res.items.length; k++) {
          const ext = res.items[k];
          const existing = shelfItems.find(
            (i) => normTitle(i.title) === normTitle(ext.title)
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
            totalMerged++;
            continue;
          }

          const cover = await fetchCoverForMedia({
            shelf,
            title: ext.title,
            creator: ext.creator,
            format: ext.format,
            year: ext.year,
          });

          const now = Date.now();
          const newItem: MediaItem = {
            id: crypto.randomUUID(),
            shelf,
            fileHash: `${hash}-${k}`,
            originalFilename: file.name,
            createdAt: now - k,
            updatedAt: now,
            title: ext.title,
            creator: ext.creator || cover?.creator || '',
            format: ext.format,
            genre: ext.genre,
            year: ext.year ?? cover?.year ?? null,
            lengthLabel: ext.lengthLabel || cover?.lengthLabel || '',
            platform: ext.platform,
            language: ext.language,
            hook: ext.hook,
            coverUrl: cover?.coverUrl || '',
            status: 'queue',
            favorite: false,
            rating: 0,
            notes: res.summaryTitle ? `From: ${res.summaryTitle}` : '',
            tags: ext.tags,
            mergedCount: 1,
            instagramHandle: res.instagramHandle,
            scanStatus: 'done',
            scanError: '',
            scannedAt: now,
          };
          await onSaveItem(newItem);
          totalExtracted++;
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : `Failed to scan ${file.name}`);
      }
    }

    setImporting(false);
    setImportStatus('');
    onNotify(
      `Extracted ${totalExtracted} ${isMovies ? 'titles' : 'books'}` +
        (totalMerged > 0 ? ` (${totalMerged} merged with existing!)` : '!')
    );
  };

  const handleFetchMissingCovers = async () => {
    const missing = shelfItems.filter((i) => !i.coverUrl);
    if (missing.length === 0) return;
    setFetchingCovers(true);
    let found = 0;
    for (const item of missing) {
      const hit = await fetchCoverForMedia(item);
      if (hit?.coverUrl) {
        found++;
        await onSaveItem({
          ...item,
          coverUrl: hit.coverUrl,
          creator: item.creator || hit.creator || '',
          year: item.year ?? hit.year ?? null,
          lengthLabel: item.lengthLabel || hit.lengthLabel || '',
          updatedAt: Date.now(),
        });
      }
    }
    setFetchingCovers(false);
    onNotify(`Found ${found} of ${missing.length} free covers!`);
  };

  const handleAskMood = async (query: string) => {
    if (!query.trim()) return;
    setMoodBusy(true);
    const res = await recommendMediaByMood(query, shelf, shelfItems, settings);
    setMoodResult(res);
    setMoodBusy(false);
  };

  const handlePickRandom = () => {
    const pool = filtered.filter((i) => i.status !== 'done');
    const src = pool.length > 0 ? pool : filtered;
    if (src.length === 0) return;
    setEditing(src[Math.floor(Math.random() * src.length)]);
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Compact Bento Header */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-12">
        <div
          className={`street-shadow col-span-2 flex flex-col justify-between rounded-2xl border-2 border-[#0B0D17] bg-gradient-to-br ${labels.gradient} p-3.5 text-[#0B0D17] sm:rounded-3xl sm:p-5 lg:col-span-6`}
        >
          <div>
            <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-white px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#0B0D17]">
              {labels.emoji} {shelfItems.length} Saved · {counts.done} {labels.done}
            </span>
            <h1 className="font-display mt-1.5 text-2xl font-extrabold leading-tight sm:text-3xl">
              {labels.heading}
            </h1>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              className="street-shadow-sm inline-flex items-center gap-1.5 rounded-full border-2 border-[#0B0D17] bg-[#0B0D17] px-3.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-[#B8FF3B] disabled:opacity-60 sm:text-xs"
            >
              {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              {importing ? 'Scanning…' : 'Import Screenshots'}
            </button>
            <button
              type="button"
              onClick={() => setShowAdd((s) => !s)}
              className="street-shadow-sm inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-white px-3.5 py-1.5 text-[11px] font-extrabold text-[#0B0D17] sm:text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Add Title
            </button>
            <button
              type="button"
              onClick={() => setMoodOpen((m) => !m)}
              className="street-shadow-sm inline-flex items-center gap-1 rounded-full border-2 border-[#0B0D17] bg-[#FFD426] px-3.5 py-1.5 text-[11px] font-extrabold text-[#0B0D17] sm:text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" /> Mood Pick
            </button>
          </div>
          {importStatus && (
            <p className="mt-2 rounded-xl bg-white/80 px-3 py-1 text-[11px] font-bold text-[#0B0D17]">
              {importStatus}
            </p>
          )}
        </div>

        {/* Status tiles */}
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
                <span className={`text-[10.5px] font-extrabold uppercase tracking-tight ${active ? '' : 'text-[#6B6358]'}`}>
                  {label}
                </span>
                <span className="font-display mt-1 text-2xl font-extrabold">
                  {cnt}
                </span>
              </button>
            );
          })}
        </div>

        {/* Random & Covers actions */}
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
              {counts.noCover > 0 ? `Get ${counts.noCover} Covers` : 'All Covers Set'}
            </div>
          </button>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const imgs = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith('image/'));
          if (imgs.length > 0) handleImportScreenshots(imgs);
          e.target.value = '';
        }}
      />

      {/* Quick Add by Title bar */}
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
            {addingBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-4 w-4" />}
            {addingBusy ? 'Fetching info & cover…' : 'Add with Cover'}
          </button>
        </form>
      )}

      {/* Mood AI Recommender bar */}
      {moodOpen && (
        <div className="street-shadow-sm space-y-2.5 rounded-2xl border-2 border-[#0B0D17] bg-[#FFFDF9] p-4">
          <div className="flex flex-wrap gap-1.5">
            {(isMovies ? MOVIE_MOODS : BOOK_MOODS).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => handleAskMood(m)}
                disabled={moodBusy}
                className="rounded-full border-2 border-[#0B0D17] bg-[#ECE8FF] px-3 py-1 text-[11px] font-extrabold text-[#0B0D17] hover:bg-[#B8FF3B]"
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
              placeholder={`Describe your mood for a ${isMovies ? 'movie/show' : 'book'}…`}
              className="flex-1 rounded-full border-2 border-[#E8E0D3] bg-[#FBF8F3] px-3.5 py-1.5 text-xs outline-none focus:border-[#5B3DF5]"
            />
            <button
              type="submit"
              disabled={moodBusy || !moodInput.trim()}
              className="rounded-full border-2 border-[#0B0D17] bg-[#5B3DF5] px-4 py-1.5 text-xs font-extrabold text-white"
            >
              {moodBusy ? 'Thinking…' : 'Ask'}
            </button>
          </form>
          {moodResult && (
            <div className="space-y-2 rounded-xl bg-[#F3EDE2] p-3 text-xs">
              <p className="font-semibold text-[#1E1B16]">{moodResult.reply}</p>
              <div className="flex flex-wrap gap-2">
                {moodResult.itemIds.map((id) => {
                  const found = shelfItems.find((i) => i.id === id);
                  if (!found) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEditing(found)}
                      className="rounded-full border-2 border-[#0B0D17] bg-white px-3 py-1 text-[11px] font-extrabold text-[#0B0D17] hover:bg-[#B8FF3B]"
                    >
                      {found.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search & filters */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A9082]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${isMovies ? 'movies, director, platform…' : 'books, author, genre…'}`}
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
            <option value="rating">Sort: Highest Rated</option>
            <option value="title">Sort: A – Z</option>
          </select>
          <button
            type="button"
            onClick={() => setStatusFilter((s) => (s === 'favorite' ? 'all' : 'favorite'))}
            className={`inline-flex h-9 items-center gap-1 rounded-full border-2 px-3 text-xs font-extrabold ${
              statusFilter === 'favorite'
                ? 'border-[#0B0D17] bg-[#FF4D6D] text-white'
                : 'border-[#E8E0D3] bg-[#FFFDF9] text-[#6B6358]'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${statusFilter === 'favorite' ? 'fill-current' : ''}`} />
            Favs
          </button>
        </div>
      </div>

      {/* Genre chips */}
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

      {/* Grid or empty state */}
      {filtered.length === 0 ? (
        <div className="street-shadow rounded-3xl border-2 border-[#0B0D17] bg-[#FFFDF9] px-6 py-14 text-center">
          <div className="text-5xl">{labels.emoji}</div>
          <h3 className="font-display mt-3 text-xl font-extrabold text-[#1E1B16]">
            {shelfItems.length === 0
              ? `Your ${isMovies ? 'Movie & Show' : 'Book'} shelf is empty`
              : 'Nothing matches these filters'}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#6B6358]">
            Drop your Insta reel screenshots of {isMovies ? 'movie/series lists' : 'book recommendations'} — we extract every title and fetch free covers automatically!
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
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
              {/* Crisp 2:3 free real cover / poster! */}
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

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSaveItem({ ...item, favorite: !item.favorite, updatedAt: Date.now() });
                  }}
                  className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border-2 border-[#0B0D17] bg-white/95 text-[#0B0D17]"
                  aria-label="Toggle favorite"
                >
                  <Heart
                    className={`h-3.5 w-3.5 ${item.favorite ? 'fill-[#FF4D6D] text-[#FF4D6D]' : ''}`}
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

              {/* Compact info */}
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

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={editing.format}
                  onChange={(e) => setEditing({ ...editing, format: e.target.value as MediaFormat })}
                  className="rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2"
                >
                  {FORMAT_OPTIONS[shelf].map((f) => (
                    <option key={f} value={f}>{f}</option>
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
                      onClick={() => setEditing({ ...editing, rating: editing.rating === n ? 0 : n })}
                    >
                      <Star className={`h-5 w-5 ${n <= editing.rating ? 'fill-amber-400 text-amber-400' : 'text-[#D8CCB8]'}`} />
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
