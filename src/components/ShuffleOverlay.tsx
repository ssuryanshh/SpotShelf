import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { CATEGORY_MAP, DISTANCE_MAP, type PlaceRecord } from '../types';

interface ShuffleOverlayProps {
  pool: PlaceRecord[];
  onPicked: (place: PlaceRecord) => void;
  onCancel: () => void;
}

/**
 * Playful GSAP-animated slot-machine card shuffle for "Pick for me".
 */
export function ShuffleOverlay({ pool, onPicked, onCancel }: ShuffleOverlayProps) {
  const [displayIdx, setDisplayIdx] = useState(0);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (pool.length === 0) {
      onCancel();
      return;
    }

    const winnerIdx = Math.floor(Math.random() * pool.length);
    let step = 0;
    const totalSteps = Math.min(14, Math.max(8, pool.length * 2));
    let timer: number;

    const tick = () => {
      step++;
      if (step < totalSteps) {
        setDisplayIdx(Math.floor(Math.random() * pool.length));
        if (cardRef.current) {
          gsap.fromTo(
            cardRef.current,
            { y: 12, scale: 0.96, rotation: step % 2 === 0 ? -2 : 2 },
            { y: 0, scale: 1, rotation: 0, duration: 0.09, ease: 'power2.out' }
          );
        }
        const delay = 55 + step * 14;
        timer = window.setTimeout(tick, delay);
      } else {
        setDisplayIdx(winnerIdx);
        if (cardRef.current) {
          gsap.fromTo(
            cardRef.current,
            { scale: 0.85, rotation: -3 },
            { scale: 1.04, rotation: 0, duration: 0.35, ease: 'back.out(2.2)' }
          );
        }
        timer = window.setTimeout(() => onPicked(pool[winnerIdx]), 520);
      }
    };

    timer = window.setTimeout(tick, 40);
    return () => window.clearTimeout(timer);
  }, []);

  const current = pool[displayIdx] ?? pool[0];
  if (!current) return null;
  const cat = CATEGORY_MAP[current.category];

  return (
    <div
      className="fixed inset-0 z-[65] flex flex-col items-center justify-center bg-black/55 px-4 backdrop-blur-md"
      onClick={onCancel}
    >
      <div className="mb-3 text-xs font-bold uppercase tracking-widest text-white/80">
        Picking your next spot…
      </div>
      <div
        ref={cardRef}
        className="w-full max-w-xs overflow-hidden rounded-3xl border border-white/25 bg-[#FFFDF9] p-6 text-center shadow-2xl"
      >
        <div
          className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl text-4xl"
          style={{ backgroundColor: cat.softBg }}
        >
          {cat.emoji}
        </div>
        <div
          className="text-[11px] font-bold uppercase tracking-wider"
          style={{ color: cat.textColor }}
        >
          {cat.label} · {DISTANCE_MAP[current.distanceBucket].shortLabel}
        </div>
        <h3 className="font-display mt-1 text-xl font-semibold text-[#1E1B16]">
          {current.placeName}
        </h3>
        <p className="mt-1 text-xs text-[#6B6358]">{current.area || current.city}</p>
      </div>
    </div>
  );
}
