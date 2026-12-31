import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  RefreshCw,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, PlaceRecord } from '../types';
import type { NeonHealthStatus } from '../lib/neonSync';
import type { NeonSessionUser } from '../lib/neonAuth';
import { NeonAccountCard } from './NeonAccountCard';
import {
  fetchAvailableGeminiModels,
  testGeminiConnection,
  type GeminiModelOption,
} from '../lib/gemini';
import {
  exportBackupJson,
  exportPlacesToCsv,
  importBackupJson,
} from '../lib/exportUtils';

interface SettingsViewProps {
  settings: AppSettings;
  places: PlaceRecord[];
  existingHashes: Set<string>;
  neonHealth: NeonHealthStatus | null;
  neonUser: NeonSessionUser | null;
  realtimeConnected: boolean;
  syncingNeon: boolean;
  onNeonUserChange: (user: NeonSessionUser | null) => void;
  onCheckNeon: () => Promise<void>;
  onSyncNeon: () => Promise<void>;
  onSaveSettings: (s: AppSettings) => Promise<void>;
  onRefreshPlaces: () => Promise<void>;
  onClearDemo: () => Promise<void>;
  onClearAll: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const DEFAULT_MODELS: GeminiModelOption[] = [
  { id: 'gemini-3.8-flash', displayName: 'Gemini 3.8 Flash (Recommended)' },
  { id: 'gemini-3.6-flash', displayName: 'Gemini 3.6 Flash' },
  { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' },
  { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro' },
];

export function SettingsView({
  settings,
  places,
  existingHashes,
  neonHealth,
  neonUser,
  realtimeConnected,
  syncingNeon,
  onNeonUserChange,
  onCheckNeon,
  onSyncNeon,
  onSaveSettings,
  onRefreshPlaces,
  onClearDemo,
  onClearAll,
  onNotify,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<GeminiModelOption[]>(DEFAULT_MODELS);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [exportProgress, setExportProgress] = useState<{
    active: boolean;
    done: number;
    total: number;
  }>({ active: false, done: 0, total: 0 });
  const [importingBackup, setImportingBackup] = useState(false);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const demoCount = places.filter((p) => p.isDemo).length;

  const handleSave = async () => {
    await onSaveSettings(draft);
    onNotify('Settings saved locally on this device.');
  };

  const handleLoadModels = async () => {
    setLoadingModels(true);
    setTestResult(null);
    try {
      const list = await fetchAvailableGeminiModels(draft.geminiApiKey);
      if (list.length > 0) {
        setModels(list);
        setTestResult({
          ok: true,
          message: `Found ${list.length} available models on your key.`,
        });
      } else {
        setTestResult({ ok: false, message: 'No compatible Gemini models returned.' });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to load models.',
      });
    }
    setLoadingModels(false);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testGeminiConnection(draft.geminiApiKey, draft.geminiModel);
    setTestResult(res);
    if (res.ok) await onSaveSettings(draft);
    setTesting(false);
  };

  const handleFullExport = async (includeImages: boolean) => {
    setExportProgress({ active: true, done: 0, total: places.length });
    try {
      await exportBackupJson(places, includeImages, (done, total) => {
        setExportProgress({ active: true, done, total });
      });
      onNotify(
        includeImages
          ? 'Full backup (with screenshots) downloaded!'
          : 'Metadata backup downloaded!'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup export failed.');
    }
    setExportProgress({ active: false, done: 0, total: 0 });
  };

  const handleRestore = async (file: File) => {
    setImportingBackup(true);
    try {
      const { imported, skipped } = await importBackupJson(
        file,
        new Set(existingHashes)
      );
      await onRefreshPlaces();
      onNotify(
        `Restored ${imported} spot${imported === 1 ? '' : 's'}${
          skipped > 0 ? ` (${skipped} duplicates skipped)` : ''
        }.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invalid backup file.');
    }
    setImportingBackup(false);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-2xl font-extrabold text-[#1E1B16] sm:text-3xl">
          Account &amp; Settings
        </h2>
        <p className="mt-1 text-sm text-[#6B6358]">
          Manage your profile, home city, backups, and device preferences.
        </p>
      </div>

      {/* Account & Cloud Sync (consumer-clean, zero infra jargon!) */}
      <section className="street-shadow rounded-3xl border-2 border-[#E8E0D3] bg-[#FFFDF9] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                neonUser && neonHealth?.connected
                  ? 'bg-[#E6F0EA] text-[#2D5A43]'
                  : 'bg-[#F3EDE2] text-[#6B6358]'
              }`}
            >
              {neonUser && neonHealth?.connected ? (
                <Cloud className="h-5 w-5" />
              ) : (
                <CloudOff className="h-5 w-5" />
              )}
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#1E1B16]">
                Account &amp; Cloud Sync
              </h3>
              <p className="text-xs text-[#6B6358]">
                {neonUser && neonHealth?.connected
                  ? 'Your private shelf syncs automatically across your phone and laptop.'
                  : 'Create a free account to get your own private shelf, sync across phone & laptop, and unlock SpotShelf AI.'}
              </p>
            </div>
          </div>
          <span
            className={`rounded-full border border-[#0B0D17] px-3 py-1 text-[11px] font-extrabold ${
              neonUser && neonHealth?.connected
                ? 'bg-[#B8FF3B] text-[#0B0D17]'
                : 'bg-[#F3EDE2] text-[#1E1B16]'
            }`}
          >
            {neonUser && neonHealth?.connected ? (realtimeConnected ? 'Live Sync' : 'Synced') : 'On This Device'}
          </span>
        </div>

        {/* Clean sign-in / account card */}
        <NeonAccountCard
          user={neonUser}
          onUserChange={onNeonUserChange}
          onNotify={onNotify}
        />

        {neonUser && (
          <>
            <label className="flex items-center gap-2 text-xs font-medium text-[#1E1B16]">
              <input
                type="checkbox"
                checked={Boolean(draft.autoSyncNeon)}
                onChange={(e) =>
                  setDraft({ ...draft, autoSyncNeon: e.target.checked })
                }
                className="h-4 w-4 rounded accent-[#5B3DF5]"
              />
              Auto-sync edits across devices
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onSyncNeon}
                disabled={syncingNeon || !neonHealth?.connected}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#2D5A43] px-4 py-2 text-xs font-semibold text-white hover:bg-[#234935] disabled:opacity-45"
              >
                {syncingNeon ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sync Now
              </button>
              {settings.lastSyncedAt && (
                <span className="text-[11px] text-[#9A9082]">
                  Last synced: {new Date(settings.lastSyncedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
          </>
        )}
      </section>

      {/* AI Preferences (clean, no scary API key requirement for friends!) */}
      <section className="rounded-3xl border-2 border-[#E8E0D3] bg-[#FFFDF9] p-5 shadow-sm sm:p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F9EAE5] text-[#C8553D]">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-lg font-bold text-[#1E1B16]">
              Smart Sorting Preferences
            </h3>
            <p className="text-xs text-[#6B6358]">
              Control how SpotShelf AI scans your newly imported screenshots.
            </p>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-[#1E1B16]">
          <input
            type="checkbox"
            checked={draft.autoScanOnImport}
            onChange={(e) =>
              setDraft({ ...draft, autoScanOnImport: e.target.checked })
            }
            className="h-4 w-4 rounded accent-[#5B3DF5]"
          />
          Automatically sort screenshots right after importing
        </label>

        {/* Hidden developer override only for power users */}
        <details className="rounded-2xl border border-[#E8E0D3] bg-[#FBF8F3] px-4 py-3 text-xs text-[#6B6358]">
          <summary className="cursor-pointer font-semibold text-[#1E1B16]">
            Advanced (Optional custom key)
          </summary>
          <div className="mt-3 space-y-3">
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={draft.geminiApiKey}
                onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
                placeholder="Optional personal AI key"
                autoComplete="off"
                className="w-full rounded-xl border border-[#E8E0D3] bg-white py-2 pl-3 pr-10 text-xs font-mono outline-none focus:border-[#C8553D]"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#6B6358] hover:bg-[#EFECE6]"
                aria-label={showKey ? 'Hide key' : 'Show key'}
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex gap-2">
                <select
                  value={draft.geminiModel}
                  onChange={(e) => setDraft({ ...draft, geminiModel: e.target.value })}
                  className="flex-1 rounded-xl border border-[#E8E0D3] bg-white px-3 py-2 text-xs outline-none focus:border-[#C8553D]"
                >
                  {!models.some((m) => m.id === draft.geminiModel) && (
                    <option value={draft.geminiModel}>{draft.geminiModel}</option>
                  )}
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleLoadModels}
                  disabled={loadingModels || !draft.geminiApiKey.trim()}
                  className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl border border-[#E8E0D3] bg-white text-[#6B6358] hover:bg-[#F3EDE2] disabled:opacity-45"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingModels ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-[11px] font-semibold">
                  Speed ({draft.concurrency}x)
                </span>
                <input
                  type="range"
                  min={1}
                  max={4}
                  value={draft.concurrency}
                  onChange={(e) =>
                    setDraft({ ...draft, concurrency: Number(e.target.value) })
                  }
                  className="w-full accent-[#5B3DF5]"
                />
              </div>
            </div>

            {testResult && (
              <div
                className={`rounded-xl px-3 py-2 text-xs font-medium ${
                  testResult.ok
                    ? 'border border-[#b9d9c6] bg-[#E6F0EA] text-[#2D5A43]'
                    : 'border border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {testResult.message}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSave}
                className="rounded-full bg-[#1E1B16] px-4 py-1.5 text-xs font-semibold text-white"
              >
                Save Preferences
              </button>
              <button
                type="button"
                onClick={handleTest}
                disabled={testing || !draft.geminiApiKey.trim()}
                className="inline-flex items-center gap-1 rounded-full border border-[#D8CCB8] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1E1B16] disabled:opacity-45"
              >
                {testing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3 w-3 text-[#2D5A43]" />
                )}
                Test
              </button>
            </div>
          </div>
        </details>
      </section>

      {/* Home city & distance rules */}
      <section className="rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-5 shadow-sm sm:p-6 space-y-4">
        <h3 className="font-display text-lg font-semibold text-[#1E1B16]">
          Home City &amp; Distance Buckets
        </h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              Home City
            </label>
            <input
              type="text"
              value={draft.homeCity}
              onChange={(e) => setDraft({ ...draft, homeCity: e.target.value })}
              className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              “In City” Max km
            </label>
            <input
              type="number"
              value={draft.localMaxKm}
              onChange={(e) =>
                setDraft({ ...draft, localMaxKm: Math.max(5, Number(e.target.value)) })
              }
              className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#9A9082]">
              “Nearby” Max km
            </label>
            <input
              type="number"
              value={draft.nearbyMaxKm}
              onChange={(e) =>
                setDraft({ ...draft, nearbyMaxKm: Math.max(30, Number(e.target.value)) })
              }
              className="w-full rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-3 py-2 text-sm outline-none focus:border-[#C8553D]"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={handleSave}
          className="rounded-full border border-[#D8CCB8] bg-white px-4 py-2 text-xs font-semibold text-[#1E1B16] hover:bg-[#F3EDE2]"
        >
          Update Location Rules
        </button>
      </section>

      {/* Export & Sync */}
      <section className="rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] p-5 shadow-sm sm:p-6 space-y-4">
        <div>
          <h3 className="font-display text-lg font-semibold text-[#1E1B16]">
            Backup &amp; Move to Phone
          </h3>
          <p className="mt-0.5 text-xs text-[#6B6358]">
            Scan all 200+ screenshots fast on your laptop, then export a backup file and
            restore it inside SpotShelf on your phone.
          </p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => exportPlacesToCsv(places)}
            disabled={places.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-4 py-3 text-xs font-semibold text-[#1E1B16] transition hover:bg-[#F3EDE2] disabled:opacity-45"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#2D5A43]" />
            Export CSV Spreadsheet
          </button>

          <button
            type="button"
            onClick={() => handleFullExport(false)}
            disabled={places.length === 0 || exportProgress.active}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#E8E0D3] bg-[#FBF8F3] px-4 py-3 text-xs font-semibold text-[#1E1B16] transition hover:bg-[#F3EDE2] disabled:opacity-45"
          >
            <Download className="h-4 w-4 text-[#C8553D]" />
            Export Light Backup (JSON)
          </button>

          <button
            type="button"
            onClick={() => handleFullExport(true)}
            disabled={places.length === 0 || exportProgress.active}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E1B16] px-4 py-3 text-xs font-semibold text-white transition hover:bg-[#353028] disabled:opacity-45"
          >
            {exportProgress.active ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Packing {exportProgress.done}/{exportProgress.total}…
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                Full Backup + Screenshots
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => backupInputRef.current?.click()}
            disabled={importingBackup}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#2D5A43]/40 bg-[#E6F0EA] px-4 py-3 text-xs font-semibold text-[#2D5A43] transition hover:bg-[#d7e8de] disabled:opacity-45"
          >
            {importingBackup ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            Restore Backup File
          </button>
        </div>

        <input
          ref={backupInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleRestore(f);
            e.target.value = '';
          }}
        />
      </section>

      {/* Install on Phone guide */}
      <section className="rounded-3xl border border-[#E8E0D3] bg-[#F3EDE2]/60 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#1E1B16] shadow-sm">
            <Smartphone className="h-5 w-5" />
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-[#4F483E]">
            <h3 className="font-display text-base font-semibold text-[#1E1B16]">
              Install SpotShelf on your Phone
            </h3>
            <p>
              <strong>Android (Chrome):</strong> Open the app URL → tap menu (⋮) →{' '}
              <strong>Install app</strong> / <strong>Add to Home screen</strong>.
            </p>
            <p>
              <strong>iPhone (Safari):</strong> Open the app URL → tap Share →{' '}
              <strong>Add to Home Screen</strong>.
            </p>
          </div>
        </div>
      </section>

      {/* Danger zone */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-red-200/80 bg-red-50/40 p-5">
        <p className="text-xs font-medium text-red-900">
          {places.length} total spots stored locally
          {demoCount > 0 ? ` (including ${demoCount} demo spots)` : ''}.
        </p>
        <div className="flex flex-wrap gap-2">
          {demoCount > 0 && (
            <button
              type="button"
              onClick={onClearDemo}
              className="rounded-full border border-[#D8CCB8] bg-white px-4 py-1.5 text-xs font-semibold text-[#1E1B16] hover:bg-[#F3EDE2]"
            >
              Remove Demo Spots
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  'Delete ALL saved places and screenshots from this device? Export a backup first if you want to keep them.'
                )
              ) {
                onClearAll();
              }
            }}
            disabled={places.length === 0}
            className="inline-flex items-center gap-1 rounded-full bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All Data
          </button>
        </div>
      </section>
    </div>
  );
}
