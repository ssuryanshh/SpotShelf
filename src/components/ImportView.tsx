import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  ImagePlus,
  KeyRound,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  DISTANCE_MAP,
  type AppSettings,
  type PlaceRecord,
} from '../types';

interface ImportViewProps {
  places: PlaceRecord[];
  thumbs: Map<string, string>;
  settings: AppSettings;
  hasAiAccess?: boolean;
  isImporting: boolean;
  importProgress: { done: number; total: number; added: number; skipped: number };
  isScanning: boolean;
  scanStats: {
    done: number;
    pending: number;
    failed: number;
    review: number;
    totalWithImage: number;
  };
  lastScanError: string;
  onImportFiles: (files: File[]) => void;
  onStartScan: () => void;
  onPauseScan: () => void;
  onRetryFailed: () => void;
  onClearQueued: () => void;
  onClearFailed: () => void;
  onDismissFailed: (place: PlaceRecord) => void;
  onDeletePlace: (id: string) => void;
  onDismissError: () => void;
  onOpenSettings: () => void;
  onOpenPlace: (place: PlaceRecord) => void;
  onLoadDemo: () => void;
}

export function ImportView({
  places,
  thumbs,
  settings,
  hasAiAccess,
  isImporting,
  importProgress,
  isScanning,
  scanStats,
  lastScanError,
  onImportFiles,
  onStartScan,
  onPauseScan,
  onRetryFailed,
  onClearQueued,
  onClearFailed,
  onDismissFailed,
  onDeletePlace,
  onDismissError,
  onOpenSettings,
  onOpenPlace,
  onLoadDemo,
}: ImportViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const hasKey = hasAiAccess ?? settings.geminiApiKey.trim().length > 0;
  const recentScanned = places
    .filter((p) => p.scanStatus === 'done' && !p.isDemo)
    .sort((a, b) => (b.scannedAt ?? 0) - (a.scannedAt ?? 0))
    .slice(0, 8);

  const queuedPlaces = places.filter(
    (p) => !p.isDemo && (p.scanStatus === 'pending' || p.scanStatus === 'scanning')
  );
  const failedPlaces = places.filter((p) => !p.isDemo && p.scanStatus === 'error');
  const totalScanTarget = scanStats.done + scanStats.pending + scanStats.failed;
  const pct =
    totalScanTarget > 0 ? Math.round((scanStats.done / totalScanTarget) * 100) : 0;

  const extractImageFiles = (list: FileList | null): File[] => {
    if (!list) return [];
    return Array.from(list).filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name)
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#1E1B16] sm:text-3xl">
            Import &amp; AI Sort
          </h2>
          <p className="mt-1 text-sm text-[#6B6358]">
            Drop 200+ Insta reel screenshots at once. Exact duplicates are skipped, images
            stay offline on your device, and SpotShelf AI sorts every place automatically.
          </p>
        </div>
        {places.length === 0 && (
          <button
            type="button"
            onClick={onLoadDemo}
            className="rounded-full border border-[#D8CCB8] bg-[#FFFDF9] px-4 py-2 text-xs font-semibold text-[#1E1B16] hover:bg-[#F3EDE2]"
          >
            Load 10 Demo BLR Spots
          </button>
        )}
      </div>

      {/* Clean friendly AI note instead of nagging API key banner */}
      {!hasKey && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-2 border-[#0B0D17] bg-[#F3F0FF] p-4 dark:border-[#2E3756]">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-[#0B0D17] bg-[#B8FF3B] text-[#0B0D17]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#1E1B16]">
                Sign in to unlock automatic SpotShelf AI sorting
              </h3>
              <p className="mt-0.5 text-xs text-[#6B6358]">
                Drop screenshots anytime — they’re saved safely right here and sorted
                automatically when you’re signed in.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-full border-2 border-[#0B0D17] bg-[#5B3DF5] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#4A2CE0]"
          >
            Sign In
          </button>
        </div>
      )}

      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const imgs = extractImageFiles(e.dataTransfer.files);
          if (imgs.length > 0) onImportFiles(imgs);
        }}
        className={`relative flex flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-12 text-center transition ${
          dragging
            ? 'border-[#C8553D] bg-[#F9EAE5]'
            : 'border-[#D8CCB8] bg-[#FFFDF9] hover:border-[#C8553D]/60'
        }`}
      >
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3EDE2] text-[#C8553D]">
          {isImporting ? (
            <Loader2 className="h-7 w-7 animate-spin" />
          ) : (
            <Download className="h-7 w-7" />
          )}
        </div>

        {isImporting ? (
          <div className="w-full max-w-md space-y-2">
            <p className="font-display text-lg font-semibold text-[#1E1B16]">
              Saving &amp; compressing screenshots… {importProgress.done}/
              {importProgress.total}
            </p>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE6]">
              <div
                className="h-full rounded-full bg-[#2D5A43] transition-all"
                style={{
                  width: `${
                    importProgress.total > 0
                      ? Math.round((importProgress.done / importProgress.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
            <p className="text-xs text-[#6B6358]">
              {importProgress.added} added · {importProgress.skipped} duplicate
              {importProgress.skipped === 1 ? '' : 's'} skipped
            </p>
          </div>
        ) : (
          <>
            <h3 className="font-display text-xl font-extrabold text-[#1E1B16]">
              Drop your screenshots here — even 25-place list posters!
            </h3>
            <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-[#6B6358]">
              Understands <strong>single reels &amp; ads</strong> (with pricing &amp; phone),{' '}
              <strong>numbered list posters</strong>, <strong>radial distance maps</strong>,{' '}
              <strong>weekend decision tables</strong>, and <strong>free-things captions</strong>.
              Repeated spots like Nandi Hills auto-merge into one card!
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-full bg-[#1E1B16] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#353028]"
              >
                <FolderOpen className="h-4 w-4" />
                Select Entire Folder
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-full border border-[#D8CCB8] bg-white px-5 py-2.5 text-sm font-semibold text-[#1E1B16] transition hover:bg-[#F3EDE2]"
              >
                <ImagePlus className="h-4 w-4" />
                Choose Screenshots
              </button>
            </div>
            <p className="mt-3 text-[11px] text-[#9A9082]">
              Tip: Folder selection works on Chrome/Edge/Desktop. On phones, tap “Choose
              Screenshots” to multi-select from your Gallery.
            </p>
          </>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const imgs = extractImageFiles(e.target.files);
            if (imgs.length > 0) onImportFiles(imgs);
            e.target.value = '';
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          accept="image/*"
          multiple
          webkitdirectory=""
          className="hidden"
          onChange={(e) => {
            const imgs = extractImageFiles(e.target.files);
            if (imgs.length > 0) onImportFiles(imgs);
            e.target.value = '';
          }}
        />
      </div>

      {/* Batch AI Scanner Status */}
      <div className="rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F9EAE5] text-[#C8553D]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-lg font-extrabold text-[#1E1B16]">
                SpotShelf AI Sorter
              </h3>
              <p className="text-xs text-[#6B6358]">
                Smart batch sorting · Pause &amp; resume anytime
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {scanStats.failed > 0 && !isScanning && (
              <>
                <button
                  type="button"
                  onClick={onRetryFailed}
                  className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry {scanStats.failed} Failed
                </button>
                <button
                  type="button"
                  onClick={onClearFailed}
                  className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear Failed
                </button>
              </>
            )}
            {scanStats.pending > 0 && !isScanning && (
              <button
                type="button"
                onClick={onClearQueued}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D8CCB8] bg-white px-3.5 py-2 text-xs font-semibold text-[#6B6358] hover:bg-[#F3EDE2] hover:text-[#1E1B16]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Queue
              </button>
            )}
            {isScanning ? (
              <button
                type="button"
                onClick={onPauseScan}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D8CCB8] bg-white px-5 py-2 text-xs font-semibold text-[#1E1B16] hover:bg-[#F3EDE2]"
              >
                <Pause className="h-3.5 w-3.5" /> Pause Scanning
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartScan}
                disabled={scanStats.pending === 0 || !hasKey}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#C8553D] px-5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#A6402B] disabled:opacity-45"
              >
                <Play className="h-3.5 w-3.5" />
                {scanStats.pending > 0
                  ? `Scan ${scanStats.pending} Queued`
                  : 'Queue Empty'}
              </button>
            )}
          </div>
        </div>

        {/* Stat pills */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-[#FBF8F3] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              Queued
            </div>
            <div className="font-display mt-0.5 text-2xl font-semibold text-[#1E1B16]">
              {scanStats.pending}
            </div>
          </div>
          <div className="rounded-2xl bg-[#E6F0EA] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#2D5A43]">
              Sorted
            </div>
            <div className="font-display mt-0.5 text-2xl font-semibold text-[#2D5A43]">
              {scanStats.done}
            </div>
          </div>
          <div className="rounded-2xl bg-[#FBF2DE] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#82560E]">
              Needs Review
            </div>
            <div className="font-display mt-0.5 text-2xl font-semibold text-[#82560E]">
              {scanStats.review}
            </div>
          </div>
          <div className="rounded-2xl bg-red-50 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-red-700">
              Failed
            </div>
            <div className="font-display mt-0.5 text-2xl font-semibold text-red-700">
              {scanStats.failed}
            </div>
          </div>
        </div>

        {/* Overall bar */}
        {totalScanTarget > 0 && (
          <div className="mt-4">
            <div className="mb-1 flex items-center justify-between text-xs font-medium text-[#6B6358]">
              <span>Overall progress</span>
              <span>{pct}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFECE6]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isScanning ? 'bg-[#C8553D] animate-scan-pulse' : 'bg-[#2D5A43]'
                }`}
                style={{ width: `${pct}%` }}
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
              onClick={onDismissError}
              aria-label="Dismiss error"
              className="rounded-lg p-0.5 text-red-500 hover:bg-red-100 hover:text-red-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Queued / stuck items list (makes it obvious when synced items have no local image!) */}
        {queuedPlaces.length > 0 && !isScanning && (
          <div className="mt-4 border-t border-[#F0EAE0] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
                Queued Items ({queuedPlaces.length})
              </h4>
              <button
                type="button"
                onClick={onClearQueued}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline"
              >
                <Trash2 className="h-3 w-3" /> Clear all queued
              </button>
            </div>
            <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
              {queuedPlaces.map((p) => {
                const missingLocal = !p.hasImage || !thumbs.has(p.id);
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#F0EAE0] bg-[#FBF8F3] px-3 py-1.5 text-xs"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-[#1E1B16]">
                      {p.originalFilename || p.placeName}
                    </span>
                    {missingLocal ? (
                      <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        No local image
                      </span>
                    ) : p.scanStatus === 'scanning' ? (
                      <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                        Stuck scanning
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-[#EFECE6] px-2 py-0.5 text-[10px] font-semibold text-[#6B6358]">
                        Ready
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeletePlace(p.id)}
                      title="Remove from queue"
                      className="rounded p-1 text-[#9A9082] hover:bg-red-50 hover:text-red-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Recent AI detections */}
        {recentScanned.length > 0 && (
          <div className="mt-5 border-t border-[#F0EAE0] pt-4">
            <h4 className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              Recently Sorted
            </h4>
            <div className="grid gap-2 sm:grid-cols-2">
              {recentScanned.map((p) => {
                const cat = CATEGORY_MAP[p.category];
                const dist = DISTANCE_MAP[p.distanceBucket];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onOpenPlace(p)}
                    className="flex items-center gap-2.5 rounded-xl border border-[#F0EAE0] bg-[#FBF8F3] px-3 py-2 text-left transition hover:border-[#D8CCB8] hover:bg-white"
                  >
                    <span className="text-lg">{cat.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#1E1B16]">
                        {p.placeName}
                      </p>
                      <p className="truncate text-[11px] text-[#6B6358]">
                        {p.area || p.city || 'Location unknown'} · {dist.shortLabel}
                      </p>
                    </div>
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2D5A43]" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {failedPlaces.length > 0 && (
          <div className="mt-4 border-t border-[#F0EAE0] pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-red-700">
                Failed Items ({failedPlaces.length})
              </h4>
              <button
                type="button"
                onClick={onClearFailed}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline"
              >
                <Trash2 className="h-3 w-3" /> Clear all failed
              </button>
            </div>
            <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
              {failedPlaces.map((p) => {
                const isNamed =
                  p.placeName.trim().length > 0 &&
                  !/^Screenshot[_\s-]/i.test(p.placeName.trim()) &&
                  !/^WhatsApp[_\s-]/i.test(p.placeName.trim());
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-red-50/70 px-3 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPlace(p)}
                      className="min-w-0 flex-1 truncate text-left font-medium text-red-900 hover:underline"
                    >
                      {isNamed ? p.placeName : p.originalFilename}
                    </button>
                    <span className="hidden max-w-[40%] truncate text-[11px] text-red-700 sm:inline">
                      {p.scanError}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDismissFailed(p)}
                      title={isNamed ? 'Keep spot & clear error' : 'Remove failed item'}
                      className="shrink-0 rounded-full border border-red-200 bg-white px-2 py-0.5 text-[10px] font-bold text-red-700 hover:bg-red-100"
                    >
                      {isNamed ? 'Keep' : 'Remove'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
