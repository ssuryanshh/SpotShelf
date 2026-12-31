import { Loader2, Pause, Play, Sparkles } from 'lucide-react';

interface ScanProgressBarProps {
  isRunning: boolean;
  done: number;
  total: number;
  pending: number;
  failed: number;
  onStart: () => void;
  onPause: () => void;
  onClearQueued?: () => void;
  onOpenImport: () => void;
  hasApiKey: boolean;
}

export function ScanProgressBar({
  isRunning,
  done,
  total,
  pending,
  failed,
  onStart,
  onPause,
  onClearQueued,
  onOpenImport,
  hasApiKey,
}: ScanProgressBarProps) {
  if (pending === 0 && !isRunning) return null;

  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="border-b border-[#E8E0D3] bg-[#FFF8EE]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          {isRunning ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#C8553D]" />
          ) : (
            <Sparkles className="h-4 w-4 shrink-0 text-[#B57B1C]" />
          )}
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[#1E1B16]">
              {isRunning
                ? `Sorting screenshots with SpotShelf AI… ${done}/${total} (${pct}%)`
                : `${pending} screenshot${pending === 1 ? '' : 's'} queued for smart sorting`}
              {failed > 0 && (
                <span className="ml-1.5 text-red-600">· {failed} failed</span>
              )}
            </p>
            <div className="mt-1 h-1.5 w-48 overflow-hidden rounded-full bg-[#EFE2CE] sm:w-64">
              <div
                className="h-full rounded-full bg-[#C8553D] transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isRunning ? (
            <button
              type="button"
              onClick={onPause}
              className="inline-flex items-center gap-1 rounded-full border border-[#D8CCB8] bg-white px-3 py-1 text-xs font-semibold text-[#1E1B16] hover:bg-[#F3EDE2]"
            >
              <Pause className="h-3 w-3" /> Pause
            </button>
          ) : hasApiKey ? (
            <>
              {onClearQueued && pending > 0 && (
                <button
                  type="button"
                  onClick={onClearQueued}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D8CCB8] bg-white px-3 py-1 text-xs font-semibold text-[#6B6358] hover:bg-[#F3EDE2] hover:text-[#1E1B16]"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={onStart}
                className="inline-flex items-center gap-1 rounded-full bg-[#C8553D] px-3 py-1 text-xs font-semibold text-white hover:bg-[#A6402B]"
              >
                <Play className="h-3 w-3" /> Start AI Scan
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex items-center gap-1 rounded-full bg-[#1E1B16] px-3 py-1 text-xs font-semibold text-white hover:bg-[#332E26]"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
