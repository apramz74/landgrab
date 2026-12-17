// The action card you're playing, kept in view as a small card while you pick who and what (Sly Deal, Forced
// Deal, Deal Breaker, Debt Collector, one-player Rent). It glides down from the popup into the turn bar, rides
// along in the pick sheet's bar, and when the play goes through the card flies from there into its play dot.
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CardId } from '@landgrab/engine';
import { HandCard } from './cards';

export const CHIP_W = 24;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the next chip should glide in from (the popup's zoomed card), if it mounts soon. */
let from: { cx: number; cy: number; w: number; rot: number; at: number } | null = null;

/** Call just before leaving the popup for the player picker: the chip in the bar will glide in from `el`. */
export function chipFrom(el: HTMLElement | null, rot = 0) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  from = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: el.offsetWidth, rot, at: performance.now() };
}

export function ActChip({ id }: { id: CardId }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fly = useRef<HTMLDivElement>(null);
  // The turn bar clips its title, so the glide in happens in a copy above everything, over the chip's spot.
  const [glide, setGlide] = useState<{ x: number; y: number; dx: number; dy: number; s: number; rot: number } | null>(null);
  useLayoutEffect(() => {
    const f = from;
    from = null;
    if (!f || performance.now() - f.at > 1500 || reduced()) return;
    const r = ref.current!.getBoundingClientRect();
    setGlide({ x: r.left, y: r.top, dx: f.cx - (r.left + r.width / 2), dy: f.cy - (r.top + r.height / 2), s: f.w / r.width, rot: f.rot });
  }, []);
  useLayoutEffect(() => {
    if (!glide || !fly.current) return;
    const { dx, dy, s, rot } = glide;
    const a = fly.current.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(${rot}deg)` },
        { transform: `translate(${dx * 0.4}px, ${dy * 0.3 - 30}px) scale(${1 + (s - 1) * 0.35}) rotate(-6deg)`, offset: 0.5 },
        { transform: 'none' },
      ],
      { duration: 440, easing: 'cubic-bezier(.3,.7,.3,1)' },
    );
    a.onfinish = () => setGlide(null);
  }, [glide]);
  const w = ref.current?.offsetWidth ?? CHIP_W;
  return (
    <span className="actChip" ref={ref} data-act-chip={id} style={glide ? { visibility: 'hidden' } : undefined}>
      <span className="actChipIn">
        <HandCard id={id} w={81} />
      </span>
      {glide &&
        createPortal(
          <div ref={fly} className="actChip" style={{ position: 'fixed', left: glide.x, top: glide.y, zIndex: 60, width: w, height: (w * 112) / 81, visibility: 'visible' }}>
            <span className="actChipIn" style={{ transform: `scale(${w / 81})` }}>
              <HandCard id={id} w={81} style={{ boxShadow: '4px 5px 0 #1A1A1A' }} />
            </span>
          </div>,
          document.body,
        )}
    </span>
  );
}
