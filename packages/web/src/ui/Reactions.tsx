// In-game reactions (online games): a smiley in the tray banner opens four reactions; the one you pick flies up
// and becomes a speech bubble under your name tab. Everyone else's show as bubbles under theirs. Each bubble
// lasts 3s, then shrinks back into its tab. Design: /mnt/project-files/design/reactions/reactions-v2-animation.mp4
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PlayerId } from '@landgrab/engine';
import type { ReactionId } from '@landgrab/server';
import { INK } from '../theme';
import { Ph } from './cards';

export const REACTION_LOOK: Record<ReactionId, { icon: string; label: string; bg: string; fg: string }> = {
  nice: { icon: 'thumbsUp', label: 'Nice one!', bg: '#1F9A4C', fg: '#fff' },
  haha: { icon: 'smiley', label: 'Haha', bg: '#F5E12E', fg: INK },
  rude: { icon: 'smileyAngry', label: 'Rude!', bg: '#D7262E', fg: '#fff' },
  hurry: { icon: 'hourglass', label: 'Hurry up!', bg: '#AEDBF0', fg: INK },
};
const ORDER: ReactionId[] = ['nice', 'haha', 'rude', 'hurry'];

export interface ReactionEvent {
  key: number;
  from: PlayerId;
  r: ReactionId;
  /** Yours: where the picked button was, so the bubble flies up from it. */
  fromRect?: DOMRect;
}

/** How long a bubble stays, and how long you wait between sends. */
const SHOW_MS = 3000;
const COOL_MS = 3000;
const OUT_MS = 220;
const FLY_MS = 460;

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function Pill({ r }: { r: ReactionId }) {
  const l = REACTION_LOOK[r];
  return (
    <>
      <span className="ic">
        <Ph name={l.icon} size={22} />
      </span>
      {l.label}
    </>
  );
}

/** The smiley in the banner, and the four reactions it opens. */
export function ReactButton({ onSend }: { onSend: (r: ReactionId, fromRect?: DOMRect) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<DOMRect | null>(null);
  const [cooling, setCooling] = useState(false);
  useEffect(() => {
    if (!cooling) return;
    const t = setTimeout(() => setCooling(false), COOL_MS);
    return () => clearTimeout(t);
  }, [cooling]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <>
      <button
        ref={ref}
        className={`rxBtn${open ? ' on' : ''}`}
        disabled={cooling}
        aria-label="React"
        aria-expanded={!!open}
        onClick={() => setOpen(open ? null : (ref.current!.closest('.banner') ?? ref.current!).getBoundingClientRect())}
      >
        <Ph name="smileySticker" size={19} color="currentColor" />
        {cooling && <span className="rxCool" />}
      </button>
      {open &&
        createPortal(
          <>
            <div className="rxCatch" onClick={() => setOpen(null)} />
            <div className="rxPick" style={{ left: open.left + 12, bottom: innerHeight - open.top + 12 }} role="menu">
              {ORDER.map((r, i) => (
                <button
                  key={r}
                  role="menuitem"
                  className="rxPill"
                  style={{ background: REACTION_LOOK[r].bg, color: REACTION_LOOK[r].fg, animationDelay: `${(ORDER.length - 1 - i) * 45}ms` }}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setOpen(null);
                    setCooling(true);
                    onSend(r, rect);
                  }}
                >
                  <Pill r={r} />
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

interface Spot {
  x: number;
  y: number;
  w: number;
}

/** Every bubble on screen, each under its sender's name tab (`[data-seat-tab]`). */
export function ReactionLayer({ list }: { list: ReactionEvent[] }) {
  const [live, setLive] = useState<{ ev: ReactionEvent; out: boolean }[]>([]);
  const seen = useRef(new Set<number>());
  const placed = useRef(new Map<number, Spot>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const fresh = list.filter((e) => !seen.current.has(e.key));
    if (!fresh.length) return;
    for (const ev of fresh) {
      seen.current.add(ev.key);
      const stay = SHOW_MS + (ev.fromRect ? FLY_MS : 0);
      timers.current.push(
        setTimeout(() => setLive((l) => l.map((x) => (x.ev.key === ev.key ? { ...x, out: true } : x))), stay),
        setTimeout(() => setLive((l) => l.filter((x) => x.ev.key !== ev.key)), stay + OUT_MS),
      );
    }
    // A newer bubble from the same player replaces theirs.
    setLive((l) => [...l.filter((x) => !fresh.some((f) => f.from === x.ev.from)), ...fresh.map((ev) => ({ ev, out: false }))]);
  }, [list]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  return createPortal(
    <>
      {live.map(({ ev, out }) => (
        <Bubble key={ev.key} ev={ev} out={out} placed={placed.current} />
      ))}
    </>,
    document.body,
  );
}

function Bubble({ ev, out, placed }: { ev: ReactionEvent; out: boolean; placed: Map<number, Spot> }) {
  const ref = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const l = REACTION_LOOK[ev.r];

  useLayoutEffect(() => {
    const el = ref.current!;
    const anchor = document.querySelector(`[data-seat-tab="${ev.from}"]`);
    const app = (document.querySelector('.app') ?? document.body).getBoundingClientRect();
    const r = anchor?.getBoundingClientRect() ?? new DOMRect(app.left + app.width / 2, app.top, 0, 0);
    const w = el.offsetWidth;
    const cx = r.left + r.width / 2;
    let x = Math.max(app.left + 8, Math.min(app.right - 10 - w, cx - w / 2));
    let y = Math.max(app.top + 8, r.bottom + 10);
    // Slide sideways to clear a bubble already up (the tail still points at the tab), else drop a row.
    for (const o of [...placed.values()].sort((a, b) => a.y - b.y)) {
      if (o.y !== y || x >= o.x + o.w + 6 || x + w + 6 <= o.x) continue;
      const right = o.x + o.w + 6;
      const left = o.x - 6 - w;
      if (cx >= o.x + o.w / 2 && right + w <= app.right - 8 && cx - right >= 16) x = right;
      else if (left >= app.left + 8 && left + w - cx >= 16) x = left;
      else y += 40;
    }
    placed.set(ev.key, { x, y, w });
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    const tx = Math.max(10, Math.min(w - 22, cx - x - 6));
    tail.current!.style.left = `${tx}px`;
    el.style.transformOrigin = `${tx + 6}px 0`;
    el.style.visibility = 'visible';

    if (reduced()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
    } else if (ev.fromRect) {
      // Yours: the picked button flies up in an arc and lands as this bubble, with a little squash.
      const f = ev.fromRect;
      const s = f.height / el.offsetHeight;
      const dx = f.left - x;
      const dy = f.top - y;
      el.style.transformOrigin = '0 0';
      const fly = el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
          { transform: `translate(${dx / 2}px, ${dy / 2 - 60}px) scale(${(s + 1) / 2}) rotate(-6deg)`, offset: 0.5 },
          { transform: 'none' },
        ],
        { duration: FLY_MS, easing: 'cubic-bezier(.65,0,.35,1)' },
      );
      tail.current!.animate([{ opacity: 0 }, { opacity: 0, offset: 0.85 }, { opacity: 1 }], { duration: FLY_MS });
      fly.onfinish = () => {
        el.style.transformOrigin = `${tx + 6}px 0`;
        el.animate([{ transform: 'none' }, { transform: 'scale(1.08, .92)' }, { transform: 'none' }], { duration: 240, easing: 'ease-out' });
      };
    } else {
      // Theirs: grows out of the tail with a small overshoot.
      el.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.1)', offset: 0.7 }, { transform: 'none' }], { duration: 320, easing: 'ease-out' });
    }
    return () => {
      placed.delete(ev.key);
    };
  }, [ev, placed]);

  useEffect(() => {
    if (out && ref.current && !reduced()) ref.current.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(0)', opacity: 0 }], { duration: OUT_MS, easing: 'ease-in', fill: 'forwards' });
    else if (out && ref.current) ref.current.style.opacity = '0';
  }, [out]);

  return (
    <div ref={ref} className="rxBubble" style={{ background: l.bg, color: l.fg }} aria-live="polite">
      <Pill r={ev.r} />
      <span ref={tail} className="rxTail" style={{ background: l.bg }} />
    </div>
  );
}
