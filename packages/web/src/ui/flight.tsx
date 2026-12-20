// Playing a card from your hand: it lifts out, shrinks and flies into the play dot it used on the turn bar,
// and that dot lights with a pop. The rest of the hand slides over to close the gap, cards drawn by Pass Go
// deal in from the bar, and a card that lands on your table stays hidden until the flight ends, then settles in.
//
// How it stays smooth:
// - The flying card is a real <HandCard> in a fixed layer, moved by one transform per frame.
// - The flight re-measures the dot every frame, so it lands on the dot even if the bar moves mid-flight.
// - Everything starts in a layout effect, after the game re-renders and before the browser paints.
// - With reduced motion there's no flight: the play just shows, as before.
//
// Someone else's play (a CPU, or another player online) gets the same flight. Their hand isn't on screen, so
// the card grows out of their piece in the turn bar, rises above the bar for a beat so you can read it, then
// flies into their play dot. Their table card stays hidden until it lands, like yours.
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { CardId } from '@landgrab/engine';
import { HandCard } from './cards';

const FLY_MS = 480;
const LIFT = 0.18; // share of the flight spent lifting the card out of the hand
const EASE = 'cubic-bezier(.3,.7,.3,1)';
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the card starts: its centre on screen, its unscaled width and its tilt. */
interface Start {
  cx: number;
  cy: number;
  w: number;
  rot: number;
  /** Starting scale (the small card in the turn bar or pick sheet). */
  s?: number;
}

interface Flight {
  key: number;
  id: CardId;
  start: Start;
  /** Index of the play dot it flies to. */
  dot: number;
  /** Someone else's play: it grows out of their piece in the turn bar (see launchOther). */
  other?: boolean;
  /** Wait this long before starting (a rent card's Double the Rents follow it). */
  delay?: number;
}

interface Launch {
  id: CardId;
  start: Start;
  hand: Map<CardId, DOMRect>;
  /** Top of the tray (turn bar + hand), which moves when the hand gains or loses a row. */
  trayTop: number | null;
  at: number;
}

/** When a play last moved the tray, so the tray doesn't also animate itself for the same change. */
let trayMovedAt = -1e9;
export const trayBusy = () => performance.now() - trayMovedAt < 400;

const trayTop = () => document.querySelector<HTMLElement>('.tray')?.getBoundingClientRect().top ?? null;

/** The card as it looks right now: the popup's zoomed card if one is open, else the card in the hand. */
function measure(id: CardId): Start | null {
  const zoom = document.querySelector<HTMLElement>('.popup .zoom > div');
  const el = zoom ?? document.querySelector<HTMLElement>(`[data-hand="${id}"] > div`);
  if (!el) {
    // Picking a player hides the hand behind the player cards: start from the middle of that area.
    const area = document.querySelector<HTMLElement>('.tray .hand');
    const pick = document.querySelector<HTMLElement>('.pickCard');
    if (!area) return null;
    const r = area.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: pick?.offsetWidth ?? 82, rot: 0 };
  }
  const r = el.getBoundingClientRect();
  // The zoomed card is tilted (-3deg): its box is bigger than the card, so use its own width.
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: el.offsetWidth, rot: zoom ? -3 : 0 };
}

/**
 * Card-play animation for the game screen.
 * Call launch(cardId) just before sending a play; pass the hand and the plays used so far.
 */
export function useCardFlight(hand: CardId[], used: number) {
  const launchRef = useRef<Launch | null>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [hidden, setHidden] = useState<ReadonlySet<CardId>>(new Set());
  const [settling, setSettling] = useState<ReadonlySet<CardId>>(new Set());
  const [pop, setPop] = useState<{ dot: number; key: number } | null>(null);
  const nextKey = useRef(1);

  const launch = (id: CardId) => {
    if (reduced()) return;
    const start = measure(id);
    if (!start) return;
    const handRects = new Map<CardId, DOMRect>();
    document.querySelectorAll<HTMLElement>('[data-hand]').forEach((el) => handRects.set(el.dataset.hand!, el.getBoundingClientRect()));
    launchRef.current = { id, start, hand: handRects, trayTop: trayTop(), at: performance.now() };
    setLeaving(id);
  };
  /** Someone else just played these cards (already off their hand and on the table or in the discard pile).
   * Call it in a layout effect, so their table cards are hidden before the browser paints. */
  const launchOther = (ids: CardId[], firstDot: number) => {
    if (reduced() || !ids.length) return;
    const tray = document.querySelector<HTMLElement>('.tray .hand');
    const piece = document.querySelector<HTMLElement>('.banner .turnPiece') ?? document.querySelector<HTMLElement>('.banner .title');
    if (!tray || !piece) return;
    const r = piece.getBoundingClientRect();
    // As big as a card in your hand, so it reads the same.
    const w = Math.floor((tray.clientWidth - 24 - 3 * 8) / 4);
    const start: Start = { cx: r.left + Math.min(r.width, 20) / 2, cy: r.top + r.height / 2, w, rot: 0, s: 14 / w };
    const add = ids.map((id, i) => ({ key: nextKey.current++, id, start, dot: Math.max(0, firstDot + i), other: true, delay: i * 140 }));
    setFlights((f) => [...f, ...add]);
    setHidden((h) => {
      const n = new Set(h);
      ids.forEach((id) => n.add(id));
      return n;
    });
  };
  // The played card, between the tap and the game taking it out of your hand (online: a server round trip).
  const [leaving, setLeaving] = useState<CardId | null>(null);

  // The moment the card has left the hand (local: right away; online: when the server answers).
  useLayoutEffect(() => {
    const l = launchRef.current;
    if (!l) return;
    if (hand.includes(l.id)) {
      // Still in the hand: the play hasn't gone through. Give up if it never does.
      if (performance.now() - l.at > 5000) {
        launchRef.current = null;
        setLeaving(null);
      }
      return;
    }
    launchRef.current = null;
    setLeaving(null);
    if (performance.now() - l.at > 5000) return;
    const key = nextKey.current++;
    setFlights((f) => [...f, { key, id: l.id, start: l.start, dot: Math.max(0, used - 1) }]);
    setHidden((h) => new Set(h).add(l.id));
    trayMovedAt = performance.now();
    slideTray(l.trayTop, l.hand);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hand]);

  const land = (f: Flight) => {
    setFlights((all) => all.filter((x) => x.key !== f.key));
    setHidden((h) => {
      const n = new Set(h);
      n.delete(f.id);
      return n;
    });
    setSettling((s) => new Set(s).add(f.id));
    setTimeout(() => setSettling((s) => {
      const n = new Set(s);
      n.delete(f.id);
      return n;
    }), 300);
    setPop({ dot: f.dot, key: f.key });
    // Clear it once it has played, so a bar that re-mounts later doesn't pop again.
    setTimeout(() => setPop((p) => (p?.key === f.key ? null : p)), 400);
  };

  const layer = flights.length ? (
    <div className="flightLayer">
      {flights.map((f) => (
        <FlyingCard key={f.key} f={f} onLand={() => land(f)} />
      ))}
    </div>
  ) : null;

  /** Dots that are counted but whose card is still in the air show as not yet used. */
  const dotsUsed = Math.max(0, used - flights.length);
  return { launch, launchOther, layer, hidden, settling, dotsUsed, pop, leaving };
}

/**
 * The hand closes the gap. If it lost (or gained) a row, the whole tray glides to its new height instead of
 * jumping; inside it, remaining cards slide from where they were, and new ones (Pass Go draws) deal in.
 */
function slideTray(oldTop: number | null, before: Map<CardId, DOMRect>) {
  const tray = document.querySelector<HTMLElement>('.tray');
  // Measure everything first: once the tray animation starts, its transform shows in every measurement.
  const newTop = tray?.getBoundingClientRect().top ?? null;
  const trayDy = oldTop !== null && newTop !== null ? oldTop - newTop : 0;
  const cards = before.size ? [...document.querySelectorAll<HTMLElement>('[data-hand]')].map((el) => ({ el, old: before.get(el.dataset.hand!), now: el.getBoundingClientRect() })) : [];
  if (tray && Math.abs(trayDy) > 0.5) {
    // While a shorter tray glides down, white below it covers the strip it hasn't reached yet.
    const fill = trayDy < 0 ? `0 ${-trayDy}px 0 0 #fff` : 'none';
    tray.animate([{ transform: `translateY(${trayDy}px)`, boxShadow: fill }, { transform: 'none', boxShadow: fill }], { duration: 300, easing: EASE });
  }
  // While cards slide and deal in, their overshoot pokes a few px past the hand's scroll box. On desktop that
  // would flash a scrollbar, which narrows the hand and makes the whole tray shake. Keep it from scrolling
  // until they've settled (a hand that already scrolls keeps its scrollbar).
  const grid = document.querySelector<HTMLElement>('.handGrid');
  const lock = grid && grid.scrollHeight <= grid.clientHeight ? grid : null;
  if (lock) lock.style.overflowY = 'hidden';
  const anims: Animation[] = [];
  let fresh = 0;
  for (const { el, old, now } of cards) {
    if (old) {
      // Relative to the tray, which is itself gliding.
      const dx = old.left - now.left;
      const dy = old.top - now.top - trayDy;
      if (Math.abs(dx) + Math.abs(dy) > 0.5) anims.push(el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 280, delay: 90, easing: EASE, fill: 'backwards' }));
    } else {
      anims.push(el.animate(
        [
          { transform: 'translateY(-60px) scale(.7) rotate(-6deg)', opacity: 0 },
          { transform: 'translateY(4px) scale(1.02)', opacity: 1, offset: 0.75 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 360, delay: FLY_MS - 60 + fresh++ * 100, easing: EASE, fill: 'backwards' },
      ));
    }
  }
  if (lock) {
    locks.set(lock, (locks.get(lock) ?? 0) + 1);
    // Another play may start before these settle: unlock after the last one.
    Promise.allSettled(anims.map((a) => a.finished)).then(() => {
      const left = (locks.get(lock) ?? 1) - 1;
      if (left > 0) return void locks.set(lock, left);
      locks.delete(lock);
      lock.style.overflowY = '';
    });
  }
}

const locks = new WeakMap<HTMLElement, number>();

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function FlyingCard({ f, onLand }: { f: Flight; onLand: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => (f.other ? flyOther(ref.current!, f, onLand) : flyMine(ref.current!, f, onLand)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);
  const style: CSSProperties = { position: 'absolute', left: 0, top: 0, transformOrigin: '50% 50%', willChange: 'transform', opacity: f.other ? 0 : 1 };
  return (
    <div ref={ref} style={style}>
      <HandCard id={f.id} w={f.start.w} style={{ boxShadow: '4px 5px 0 #1A1A1A' }} />
    </div>
  );
}

/** Where play dot i is now (it can move mid-flight), or null if the bar isn't showing. */
function dotAt(i: number): { x: number; y: number } | null {
  const dot = document.querySelectorAll<HTMLElement>('.banner .pips i')[i];
  if (!dot) return null;
  const r = dot.getBoundingClientRect();
  return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}

const place = (el: HTMLElement, w: number, x: number, y: number, s: number, deg: number) => {
  el.style.transform = `translate3d(${x - w / 2}px, ${y - (w * 112) / 81 / 2}px, 0) rotate(${deg}deg) scale(${s})`;
};

const OTHER_MS = 680;
const GROW = 0.4; // share spent growing out of the piece and rising above the bar
const HOLD = 0.55; // ...then a beat to read it, until here

/** Someone else's card: grows out of their piece, rises above the bar, hangs for a beat, then drops into the dot. */
function flyOther(el: HTMLElement, f: Flight, onLand: () => void) {
  const { cx: x0, cy: y0, w } = f.start;
  const s0 = f.start.s ?? 0.2;
  const sTop = 0.8;
  const h = (w * 112) / 81;
  const first = dotAt(f.dot) ?? { x: x0 + 200, y: y0 };
  let last = first;
  // The spot it rises to: a third of the way along the bar, its bottom just clear of the bar's top.
  const barTop = document.querySelector<HTMLElement>('.banner')?.getBoundingClientRect().top ?? y0 - 20;
  const px = lerp(x0, first.x, 0.3) + (w * sTop) / 2;
  const py = barTop - (h * sTop) / 2 - 14;
  let t0 = 0;
  let raf = 0;
  place(el, w, x0, y0, s0, 0);
  const tick = (now: number) => {
    if (!t0) t0 = now;
    const ms = now - t0 - (f.delay ?? 0);
    if (ms < 0) return void (raf = requestAnimationFrame(tick));
    const p = Math.min(1, ms / OTHER_MS);
    last = dotAt(f.dot) ?? last;
    if (p <= GROW) {
      const q = easeOut(p / GROW);
      el.style.opacity = String(Math.min(1, p / (GROW * 0.35)));
      place(el, w, lerp(x0, px, q), lerp(y0, py, q), lerp(s0, sTop, q), lerp(0, -4, q));
    } else if (p <= HOLD) {
      el.style.opacity = '1';
      // Barely drifting, so it doesn't look stuck.
      const q = (p - GROW) / (HOLD - GROW);
      place(el, w, px, py - 3 * Math.sin(q * Math.PI), sTop, -4);
    } else {
      const q = easeInOut((p - HOLD) / (1 - HOLD));
      const cx = (px + last.x) / 2;
      const cy = Math.min(py, last.y) - 20;
      const x = (1 - q) ** 2 * px + 2 * (1 - q) * q * cx + q * q * last.x;
      const y = (1 - q) ** 2 * py + 2 * (1 - q) * q * cy + q * q * last.y;
      place(el, w, x, y, lerp(sTop, 10 / w, q), lerp(-4, 0, q));
    }
    if (p < 1) raf = requestAnimationFrame(tick);
    else onLand();
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

/** Your card: lifts out of the hand and arcs into the dot. */
function flyMine(el: HTMLElement, f: Flight, onLand: () => void) {
  const { cx: x0, cy: y0, w, rot } = f.start;
  const s0 = f.start.s ?? 1;
  let last = { x: x0, y: y0 - 80 };
  let t0 = 0;
  let raf = 0;
  place(el, w, x0, y0, s0, rot);
  const tick = (now: number) => {
    if (!t0) t0 = now;
    const p = Math.min(1, (now - t0) / FLY_MS);
    last = dotAt(f.dot) ?? last;
    const { x: x1, y: y1 } = last;
    // Lift: up a little, tilt, grow a touch.
    const lift = Math.min(1, p / LIFT);
    // Travel: a soft arc from the lifted card to the dot, shrinking to the dot's size.
    const q = p <= LIFT ? 0 : easeInOut((p - LIFT) / (1 - LIFT));
    const ly = y0 - 12 * easeOut(lift);
    const cx = (x0 + x1) / 2;
    const cy = Math.min(ly, y1) - 50;
    const x = (1 - q) ** 2 * x0 + 2 * (1 - q) * q * cx + q * q * x1;
    const y = (1 - q) ** 2 * ly + 2 * (1 - q) * q * cy + q * q * y1;
    // A small start (the chip) grows to a readable size as it lifts, then shrinks into the dot.
    const top = Math.max(s0 * 1.06, 0.5);
    const s = q === 0 ? lerp(s0, top, easeOut(lift)) : q < 0.35 ? top : lerp(top, 10 / w, (q - 0.35) / 0.65);
    const deg = q === 0 ? lerp(rot, -4, easeOut(lift)) : lerp(-4, 0, q);
    place(el, w, x, y, s, deg);
    if (p < 1) raf = requestAnimationFrame(tick);
    else onLand();
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
