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

/** Where a bubble sits: its left/top, its width, and which row under the tabs (0 = right under them). */
interface Spot {
  x: number;
  y: number;
  w: number;
  row: number;
  /** Middle of the sender's tab, and its bottom edge. */
  cx: number;
  tabBottom: number;
}

const GAP = 6; // between two bubbles in a row
const ROW_H = 40; // a bubble is 32px tall
const EDGE = 8; // from the screen edge
const TAIL_IN = 16; // the tail stays this far inside the bubble's ends
const STEM_W = 8;

interface Item {
  key: number;
  w: number;
  cx: number;
  /** Fixed stems from bubbles in lower rows pass through this row: nothing may cover them. */
  fixed?: boolean;
}

/** Lays out one row: each bubble as near its tab as it can be, sliding sideways to clear the others while its
 *  tail still points at its tab. Returns the left edges, or null when they don't all fit. */
function packRow(items: Item[], left: number, right: number): Map<number, number> | null {
  const s = [...items].sort((a, b) => a.cx - b.cx);
  const lo = s.map((it) => (it.fixed ? it.cx - it.w / 2 : Math.max(left, it.cx - it.w + TAIL_IN)));
  const hi = s.map((it) => (it.fixed ? it.cx - it.w / 2 : Math.min(right - it.w, it.cx - TAIL_IN)));
  const x = s.map((it, i) => Math.max(lo[i]!, Math.min(hi[i]!, it.cx - it.w / 2)));
  // Push right to clear the one before, then pull left to clear the one after.
  for (let i = 1; i < s.length; i++) x[i] = Math.max(x[i]!, x[i - 1]! + s[i - 1]!.w + GAP);
  for (let i = s.length - 2; i >= 0; i--) x[i] = Math.min(x[i]!, x[i + 1]! - s[i]!.w - GAP);
  for (let i = 0; i < s.length; i++) {
    if (x[i]! < lo[i]! - 0.5 || x[i]! > hi[i]! + 0.5) return null;
    if (i && x[i]! < x[i - 1]! + s[i - 1]!.w + GAP - 0.5) return null;
  }
  return new Map(s.map((it, i) => [it.key, x[i]!]));
}

/**
 * Places every bubble. Bubbles keep the row they started in; a new one takes the highest row where everything
 * still fits (bubbles already in that row may slide over to make room). A bubble below the first row hangs
 * from its tab on a stem, so it always reads as that player's.
 */
function layout(live: { key: number; w: number; cx: number; tabBottom: number }[], prev: Map<number, Spot>, left: number, right: number): Map<number, Spot> {
  const rows = new Map<number, number>();
  for (const b of live) if (prev.has(b.key)) rows.set(b.key, prev.get(b.key)!.row);
  const solve = (): Map<number, number> | null => {
    const out = new Map<number, number>();
    const maxRow = Math.max(0, ...rows.values());
    for (let r = 0; r <= maxRow; r++) {
      const items: Item[] = live.filter((b) => rows.get(b.key) === r).map((b) => ({ key: b.key, w: b.w, cx: b.cx }));
      // Stems of the bubbles hanging below this row.
      live.forEach((b) => (rows.get(b.key) ?? 0) > r && items.push({ key: -b.key - 1, w: STEM_W + 4, cx: b.cx, fixed: true }));
      const xs = packRow(items, left, right);
      if (!xs) return null;
      xs.forEach((x, k) => k >= 0 && out.set(k, x));
    }
    return out;
  };
  let xs = solve();
  for (const b of live) {
    if (rows.has(b.key)) continue;
    for (let r = 0; r < 6; r++) {
      rows.set(b.key, r);
      const t = solve();
      if (t) {
        xs = t;
        break;
      }
    }
  }
  const out = new Map<number, Spot>();
  for (const b of live) {
    const row = rows.get(b.key) ?? 0;
    const x = xs?.get(b.key) ?? Math.max(left, Math.min(right - b.w, b.cx - b.w / 2));
    out.set(b.key, { x, y: b.tabBottom + 10 + row * ROW_H, w: b.w, row, cx: b.cx, tabBottom: b.tabBottom });
  }
  return out;
}

interface Parts {
  el: HTMLDivElement;
  tail: HTMLSpanElement;
  stem: HTMLSpanElement;
}

/** Every bubble on screen, each under its sender's name tab (`[data-seat-tab]`). */
export function ReactionLayer({ list }: { list: ReactionEvent[] }) {
  const [live, setLive] = useState<{ ev: ReactionEvent; out: boolean }[]>([]);
  const seen = useRef(new Set<number>());
  const placed = useRef(new Map<number, Spot>());
  const parts = useRef(new Map<number, Parts>());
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

  // Lay out all bubbles together whenever one comes or goes; ones already up glide to their new spots.
  useLayoutEffect(() => {
    const app = (document.querySelector('.app') ?? document.body).getBoundingClientRect();
    const items = live
      .filter((x) => parts.current.has(x.ev.key))
      .map(({ ev }) => {
        const r = document.querySelector(`[data-seat-tab="${ev.from}"]`)?.getBoundingClientRect() ?? new DOMRect(app.left + app.width / 2, app.top, 0, 0);
        return { key: ev.key, w: parts.current.get(ev.key)!.el.offsetWidth, cx: r.left + r.width / 2, tabBottom: Math.max(app.top - 2, r.bottom) };
      });
    const spots = layout(items, placed.current, app.left + EDGE, app.right - EDGE);
    for (const { ev } of live) {
      const s = spots.get(ev.key);
      const p = parts.current.get(ev.key);
      if (!s || !p) continue;
      const was = placed.current.get(ev.key);
      place(p, s, !!was && (was.x !== s.x || was.y !== s.y));
      if (!was) enter(p, s, ev);
    }
    placed.current = spots;
  }, [live]);

  return createPortal(
    <>
      {live.map(({ ev, out }) => (
        <Bubble
          key={ev.key}
          ev={ev}
          out={out}
          register={(p) => (p ? parts.current.set(ev.key, p) : parts.current.delete(ev.key))}
        />
      ))}
    </>,
    document.body,
  );
}

/** Puts a bubble (and its tail, or its stem in a lower row) in place; `glide` animates it from where it was. */
function place({ el, tail, stem }: Parts, s: Spot, glide: boolean) {
  const from = glide ? el.getBoundingClientRect() : null;
  el.style.left = `${s.x}px`;
  el.style.top = `${s.y}px`;
  const tx = Math.max(10, Math.min(s.w - 22, s.cx - s.x - 6));
  tail.style.left = `${tx}px`;
  const stemH = s.y - s.tabBottom - 4;
  stem.style.display = s.row ? 'block' : 'none';
  stem.style.left = `${tx + 5.5 - STEM_W / 2}px`;
  stem.style.height = `${stemH + 2}px`; // 2px into the bubble, over its top border, so the two read as one
  tail.style.display = s.row ? 'none' : '';
  stem.style.top = `${-stemH}px`;
  // Grows from, and shrinks back into, the tip that touches the tab.
  el.style.transformOrigin = `${tx + 6}px ${s.row ? -stemH : 0}px`;
  el.style.visibility = 'visible';
  if (from && !reduced()) {
    const dx = from.left - s.x;
    const dy = from.top - s.y;
    el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }
}

function enter({ el, tail }: Parts, s: Spot, ev: ReactionEvent) {
  if (reduced()) {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
  } else if (ev.fromRect) {
    // Yours: the picked button flies up in an arc and lands as this bubble, with a little squash.
    const f = ev.fromRect;
    const sc = f.height / el.offsetHeight;
    const dx = f.left - s.x;
    const dy = f.top - s.y;
    const origin = el.style.transformOrigin;
    el.style.transformOrigin = '0 0';
    const fly = el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${sc})` },
        { transform: `translate(${dx / 2}px, ${dy / 2 - 60}px) scale(${(sc + 1) / 2}) rotate(-6deg)`, offset: 0.5 },
        { transform: 'none' },
      ],
      { duration: FLY_MS, easing: 'cubic-bezier(.65,0,.35,1)' },
    );
    for (const t of [tail, el.querySelector<HTMLElement>('.rxStem')!]) t.animate([{ opacity: 0 }, { opacity: 0, offset: 0.85 }, { opacity: 1 }], { duration: FLY_MS });
    fly.onfinish = () => {
      el.style.transformOrigin = origin;
      el.animate([{ transform: 'none' }, { transform: 'scale(1.08, .92)' }, { transform: 'none' }], { duration: 240, easing: 'ease-out' });
    };
  } else {
    // Theirs: grows out of the tab with a small overshoot.
    el.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.1)', offset: 0.7 }, { transform: 'none' }], { duration: 320, easing: 'ease-out' });
  }
}

function Bubble({ ev, out, register }: { ev: ReactionEvent; out: boolean; register: (p: Parts | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLSpanElement>(null);
  const stem = useRef<HTMLSpanElement>(null);
  const l = REACTION_LOOK[ev.r];

  useLayoutEffect(() => {
    register({ el: ref.current!, tail: tail.current!, stem: stem.current! });
    return () => register(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (out && ref.current && !reduced()) ref.current.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(0)', opacity: 0 }], { duration: OUT_MS, easing: 'ease-in', fill: 'forwards' });
    else if (out && ref.current) ref.current.style.opacity = '0';
  }, [out]);

  return (
    <div ref={ref} className="rxBubble" style={{ background: l.bg, color: l.fg }} aria-live="polite">
      <span ref={stem} className="rxStem" style={{ background: l.bg }} />
      <Pill r={ev.r} />
      <span ref={tail} className="rxTail" style={{ background: l.bg }} />
    </div>
  );
}
