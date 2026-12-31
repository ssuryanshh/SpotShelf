import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Compass,
  Download,
  Map as MapIcon,
  MessageCircleHeart,
  Moon,
  Navigation,
  Plus,
  Search,
  Settings,
  Shuffle,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  DISTANCE_MAP,
  type ActiveTab,
  type PlaceRecord,
  type ShelfKind,
} from '../types';
import { cn } from '../lib/utils';

interface CommandPaletteProps {
  open: boolean;
  places: PlaceRecord[];
  isDark: boolean;
  onClose: () => void;
  onSelectPlace: (place: PlaceRecord) => void;
  onNavigate: (tab: ActiveTab) => void;
  onSwitchShelf?: (shelf: ShelfKind) => void;
  onAddPlace: () => void;
  onToggleNearMe: () => void;
  onRandomPick: () => void;
  onToggleTheme: (origin: { x: number; y: number }) => void;
}

interface CommandItem {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  emoji?: string;
  icon?: typeof Compass;
  action: () => void;
}

export function CommandPalette({
  open,
  places,
  isDark,
  onClose,
  onSelectPlace,
  onNavigate,
  onSwitchShelf,
  onAddPlace,
  onToggleNearMe,
  onRandomPick,
  onToggleTheme,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const commands = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [
      ...(onSwitchShelf
        ? [
            {
              id: 'shelf-places',
              group: 'Shelves',
              label: 'Switch to Places Shelf',
              emoji: '📍',
              action: () => {
                onSwitchShelf('places');
                onClose();
              },
            },
            {
              id: 'shelf-movies',
              group: 'Shelves',
              label: 'Switch to Movies & Shows Shelf',
              emoji: '🎬',
              action: () => {
                onSwitchShelf('movies');
                onClose();
              },
            },
            {
              id: 'shelf-books',
              group: 'Shelves',
              label: 'Switch to Books Shelf',
              emoji: '📚',
              action: () => {
                onSwitchShelf('books');
                onClose();
              },
            },
          ]
        : []),
      {
        id: 'act-add',
        group: 'Quick Actions',
        label: 'Add a place by text or Maps link',
        icon: Plus,
        action: () => {
          onClose();
          onAddPlace();
        },
      },
      {
        id: 'act-near',
        group: 'Quick Actions',
        label: 'Toggle Near Me Radar (GPS)',
        icon: Navigation,
        action: () => {
          onClose();
          onNavigate('explore');
          onToggleNearMe();
        },
      },
      {
        id: 'act-shuffle',
        group: 'Quick Actions',
        label: 'Pick a random spot for me',
        icon: Shuffle,
        action: () => {
          onClose();
          onRandomPick();
        },
      },
      {
        id: 'act-theme',
        group: 'Quick Actions',
        label: isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        icon: isDark ? Sun : Moon,
        action: () => {
          onClose();
          onToggleTheme({ x: window.innerWidth / 2, y: 36 });
        },
      },
      {
        id: 'nav-explore',
        group: 'Go To',
        label: 'Explore Shelf',
        icon: Compass,
        action: () => {
          onNavigate('explore');
          onClose();
        },
      },
      {
        id: 'nav-chat',
        group: 'Go To',
        label: 'Ask AI & Day Route Planner',
        icon: MessageCircleHeart,
        action: () => {
          onNavigate('chat');
          onClose();
        },
      },
      {
        id: 'nav-map',
        group: 'Go To',
        label: 'Map & 3D Trip Globe',
        icon: MapIcon,
        action: () => {
          onNavigate('map');
          onClose();
        },
      },
      {
        id: 'nav-lists',
        group: 'Go To',
        label: 'Shareable Trip Lists',
        icon: Bookmark,
        action: () => {
          onNavigate('lists');
          onClose();
        },
      },
      {
        id: 'nav-review',
        group: 'Go To',
        label: 'Triage & Duplicate Merger',
        icon: Sparkles,
        action: () => {
          onNavigate('review');
          onClose();
        },
      },
      {
        id: 'nav-import',
        group: 'Go To',
        label: 'Import Screenshots & AI Scanner',
        icon: Download,
        action: () => {
          onNavigate('import');
          onClose();
        },
      },
      {
        id: 'nav-settings',
        group: 'Go To',
        label: 'Account, Sync & Settings',
        icon: Settings,
        action: () => {
          onNavigate('settings');
          onClose();
        },
      },
    ];

    const placeItems: CommandItem[] = places.map((p) => {
      const cat = CATEGORY_MAP[p.category];
      return {
        id: `place-${p.id}`,
        group: 'Saved Places',
        label: p.placeName,
        sublabel: `${cat.label} · ${p.area || p.city || 'Saved'} · ${DISTANCE_MAP[p.distanceBucket].shortLabel}`,
        emoji: cat.emoji,
        action: () => {
          onClose();
          onSelectPlace(p);
        },
      };
    });

    const q = query.trim().toLowerCase();
    if (!q) return [...actions, ...placeItems.slice(0, 6)];
    return [...placeItems, ...actions].filter((item) =>
      `${item.label} ${item.sublabel ?? ''} ${item.group}`.toLowerCase().includes(q)
    );
  }, [
    isDark,
    onAddPlace,
    onClose,
    onNavigate,
    onSwitchShelf,
    onRandomPick,
    onSelectPlace,
    onToggleNearMe,
    onToggleTheme,
    places,
    query,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(commands.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && commands[activeIdx]) {
        e.preventDefault();
        commands[activeIdx].action();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIdx, commands, onClose, open]);

  if (!open) return null;

  const groups = Array.from(new Set(commands.map((c) => c.group)));

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick command palette"
        className="animate-modal-in w-full max-w-xl overflow-hidden rounded-3xl border border-[#E8E0D3] bg-[#FFFDF9] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[#E8E0D3] px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-[#9A9082]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a place, action, 3D globe, or dark mode…"
            className="flex-1 bg-transparent text-sm text-[#1E1B16] outline-none placeholder:text-[#9A9082]"
          />
          <kbd className="rounded-lg border border-[#E8E0D3] bg-[#FBF8F3] px-2 py-0.5 text-[10.5px] font-semibold text-[#6B6358]">
            Esc
          </kbd>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {commands.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#6B6358]">
              Nothing matched “{query}”.
            </p>
          ) : (
            groups.map((group) => (
              <div key={group} className="mb-2 last:mb-0">
                <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#9A9082]">
                  {group}
                </div>
                {commands
                  .filter((c) => c.group === group)
                  .map((item) => {
                    const globalIdx = commands.indexOf(item);
                    const active = globalIdx === activeIdx;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIdx(globalIdx)}
                        onClick={item.action}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition',
                          active ? 'bg-[#F9EAE5] text-[#1E1B16]' : 'text-[#1E1B16] hover:bg-[#F3EDE2]'
                        )}
                      >
                        {item.emoji ? (
                          <span className="text-lg leading-none">{item.emoji}</span>
                        ) : Icon ? (
                          <Icon className="h-4 w-4 shrink-0 text-[#C8553D]" />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold">{item.label}</div>
                          {item.sublabel && (
                            <div className="truncate text-[11px] text-[#6B6358]">
                              {item.sublabel}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
