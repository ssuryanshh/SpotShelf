import { Moon, Sun } from 'lucide-react';
import { cn } from '../lib/utils';

interface ThemeToggleProps {
  isDark: boolean;
  onToggle: (nextDark: boolean, origin: { x: number; y: number }) => void;
  className?: string;
}

/**
 * Triggers a smooth circular clip-path wipe expanding from (x, y)
 * using the View Transitions API, with a fallback overlay for older browsers.
 */
export function runDarkModeWipe(
  nextDark: boolean,
  origin: { x: number; y: number },
  applyTheme: (dark: boolean) => void
) {
  const maxRadius = Math.hypot(
    Math.max(origin.x, window.innerWidth - origin.x),
    Math.max(origin.y, window.innerHeight - origin.y)
  );

  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => {
      ready: Promise<void>;
      finished: Promise<void>;
    };
  };

  if (typeof doc.startViewTransition === 'function') {
    const transition = doc.startViewTransition(() => {
      applyTheme(nextDark);
    });
    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${origin.x}px ${origin.y}px)`,
              `circle(${maxRadius}px at ${origin.x}px ${origin.y}px)`,
            ],
          },
          {
            duration: 620,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => {
        // Ignore aborted transition animations
      });
    return;
  }

  // Fallback radial overlay wipe for browsers without View Transitions API
  const overlay = document.createElement('div');
  overlay.className = 'dark-wipe-fallback';
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.zIndex = '99999';
  overlay.style.pointerEvents = 'none';
  overlay.style.backgroundColor = nextDark ? '#090B12' : '#F4F5FB';
  overlay.style.setProperty('--wipe-x', `${origin.x}px`);
  overlay.style.setProperty('--wipe-y', `${origin.y}px`);
  document.body.appendChild(overlay);
  setTimeout(() => applyTheme(nextDark), 260);
  setTimeout(() => overlay.remove(), 700);
}

export function ThemeToggle({ isDark, onToggle, className }: ThemeToggleProps) {
  return (
    <button
      type="button"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        onToggle(!isDark, {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
      }}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={cn(
        'street-shadow-sm relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#E8E0D3] bg-[#FFFDF9] text-[#1E1B16] transition hover:-translate-y-0.5 active:scale-95',
        className
      )}
    >
      <Sun
        className={cn(
          'h-4 w-4 transition-all duration-300 text-amber-500',
          isDark ? 'rotate-90 scale-0 opacity-0 absolute' : 'rotate-0 scale-100 opacity-100'
        )}
      />
      <Moon
        className={cn(
          'h-4 w-4 transition-all duration-300 text-[#F2A68D]',
          isDark ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-0 opacity-0 absolute'
        )}
      />
    </button>
  );
}
