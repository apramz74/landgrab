// PROTOTYPE (design exploration, not for main): what happens when you play a card that needs no more input.
// Four variants, picked with ?fx=A|B|C|D (or the chip on screen). ?rm=1 forces the reduced-motion version.
import { card, type CardId, type PlayerView } from '@landgrab/engine';
import { COLOR_LABEL } from '../theme';
import { cardName } from './cards';

export type FxVariant = 'A' | 'B' | 'C' | 'D' | 'off';
const KEY = 'landgrab.fx';
const qs = new URLSearchParams(location.search);
let cur: FxVariant = (qs.get('fx') as FxVariant) || (localStorage.getItem(KEY) as FxVariant) || 'A';
export function fxVariant(): FxVariant {
  return cur;
}
export function setFxVariant(v: FxVariant) {
  cur = v;
  localStorage.setItem(KEY, v);
}
const reduced = () => qs.get('rm') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;

const YELLOW = '#F5E12E';
const INK = '#1A1A1A';
/** Cards this effect places itself, so the generic "a card landed" glow skips them. */
const claimed = new Set<CardId>();
let pending: null | { id: CardId; type: string; clone: HTMLElement; from: DOMRect; hand: Map<string, DOMRect>; handIds: string[]; label: string } = null;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frames = (n = 1) => new Promise<void>((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const ease = 'cubic-bezier(.3,.7,.3,1)';

function labelFor(id: CardId, type: string, color?: string) {
  const c = card(id);
  if (type === 'bank') return `Banked ₩${c.value}M`;
  if (type === 'passGo') return 'Pass Go · drew 2';
  return `${cardName(id)} → ${color ? COLOR_LABEL[color as keyof typeof COLOR_LABEL] : ''}`;
}

/** Call just before the play is sent: snapshot the card being played and the hand. */
export function fxBefore(id: CardId, type: string, color?: string) {
  if (fxVariant() === 'off') return;
  const src = document.querySelector<HTMLElement>('.popup .zoom > div') ?? document.querySelector<HTMLElement>(`[data-hand="${id}"] > div`);
  if (!src) return;
  const from = src.getBoundingClientRect();
  const clone = src.cloneNode(true) as HTMLElement;
  // the hand card may be washed out (ghosted) while its popup is open: drop the wash
  clone.querySelectorAll<HTMLElement>('div').forEach((d) => { if (d.style.background === 'rgba(255, 255, 255, 0.58)') d.remove(); });
  const hand = new Map<string, DOMRect>();
  const handIds: string[] = [];
  document.querySelectorAll<HTMLElement>('[data-hand]').forEach((el) => { hand.set(el.dataset.hand!, el.getBoundingClientRect()); handIds.push(el.dataset.hand!); });
  claimed.add(id);
  pending = { id, type, clone, from, hand, handIds, label: labelFor(id, type, color) };
  void run();
}

function layer() {
  let l = document.getElementById('fxLayer');
  if (!l) {
    l = document.createElement('div');
    l.id = 'fxLayer';
    Object.assign(l.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '60', overflow: 'hidden' });
    document.body.appendChild(l);
  }
  return l;
}

function place(el: HTMLElement, r: DOMRect) {
  Object.assign(el.style, { position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', transformOrigin: '50% 50%', willChange: 'transform, opacity' });
}

/** Scroll the board so the landing spot shows; returns where it will be once the scroll ends. */
function bringIntoView(dest: HTMLElement): DOMRect {
  const board = document.querySelector<HTMLElement>('.board');
  const r = dest.getBoundingClientRect();
  if (!board) return r;
  const b = board.getBoundingClientRect();
  const rail = board.querySelector<HTMLElement>('.rail')?.offsetHeight ?? 0;
  let target = board.scrollTop;
  if (r.bottom > b.bottom - 14) target += r.bottom - (b.bottom - 14);
  else if (r.top < b.top + rail + 10) target -= b.top + rail + 10 - r.top;
  target = Math.max(0, Math.min(target, board.scrollHeight - board.clientHeight));
  const dy = target - board.scrollTop;
  if (Math.abs(dy) > 1) board.scrollTo({ top: target, behavior: 'smooth' });
  return new DOMRect(r.left, r.top - dy, r.width, r.height);
}

function glow(el: HTMLElement, ms = 1400) {
  el.animate(
    [{ boxShadow: `0 0 0 4px ${YELLOW}, 0 0 0 5.5px ${INK}` }, { boxShadow: `0 0 0 4px ${YELLOW}, 0 0 0 5.5px ${INK}`, offset: 0.6 }, { boxShadow: `0 0 0 0px ${YELLOW}, 0 0 0 0px ${INK}` }],
    { duration: ms, easing: 'ease-out' },
  );
}

function land(el: HTMLElement) {
  el.animate(
    [
      { transform: 'translateY(-6px) scale(1.04,.96)' },
      { transform: 'translateY(0) scale(1.08,.9)', offset: 0.3 },
      { transform: 'scale(.97,1.04)', offset: 0.65 },
      { transform: 'none' },
    ],
    { duration: 320, easing: 'ease-out' },
  );
}

/** Remaining hand cards slide into the gap; freshly drawn ones deal in from the banner. */
function reflowHand(before: Map<string, DOMRect>, delayNew = 0) {
  document.querySelectorAll<HTMLElement>('[data-hand]').forEach((el, k) => {
    const old = before.get(el.dataset.hand!);
    const now = el.getBoundingClientRect();
    if (old) {
      const dx = old.left - now.left, dy = old.top - now.top;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 300, easing: ease });
    } else {
      el.animate(
        [
          { transform: 'translateY(-70px) rotate(-8deg) scale(.7)', opacity: 0 },
          { transform: 'translateY(6px) rotate(1deg) scale(1.02)', opacity: 1, offset: 0.75 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 420, delay: delayNew + (k % 2) * 110, easing: ease, fill: 'backwards' },
      );
    }
  });
}

function toast(text: string) {
  const el = document.createElement('div');
  el.textContent = text;
  const tray = document.querySelector('.tray')!.getBoundingClientRect();
  Object.assign(el.style, {
    position: 'absolute', left: '50%', top: `${tray.top - 46}px`, transform: 'translateX(-50%)', background: INK, color: '#fff',
    borderRadius: '16px', padding: '8px 16px', font: '700 14px Jost, sans-serif', letterSpacing: '.04em', whiteSpace: 'nowrap',
  });
  layer().appendChild(el);
  el.animate([{ opacity: 0, transform: 'translate(-50%,10px)' }, { opacity: 1, transform: 'translate(-50%,0)', offset: 0.1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 1700, easing: 'ease-out' }).finished.then(() => el.remove());
}

function stamp(text: string, over: DOMRect) {
  const el = document.createElement('div');
  el.textContent = text.toUpperCase();
  Object.assign(el.style, {
    position: 'absolute', left: `${over.left + over.width / 2}px`, top: `${over.bottom + 14}px`, transform: 'translateX(-50%) rotate(-3deg)',
    background: YELLOW, color: INK, border: `2px solid ${INK}`, boxShadow: `3px 3px 0 ${INK}`, borderRadius: '6px', padding: '6px 12px',
    font: '800 15px Jost, sans-serif', letterSpacing: '.1em', whiteSpace: 'nowrap',
  });
  layer().appendChild(el);
  el.animate([{ opacity: 0, transform: 'translateX(-50%) rotate(-3deg) scale(1.6)' }, { opacity: 1, transform: 'translateX(-50%) rotate(-3deg) scale(1)', offset: 0.18 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' }).finished.then(() => el.remove());
}

async function findDest(id: CardId): Promise<HTMLElement | null> {
  for (let i = 0; i < 30; i++) {
    await frames();
    const el = document.querySelector<HTMLElement>(`[data-table="${id}"]`);
    if (el) return el;
    if (!document.querySelector(`[data-hand="${id}"]`) && pending?.type === 'passGo') return null;
  }
  return null;
}

async function run() {
  const p = pending!;
  pending = null;
  const v = fxVariant();
  const L = layer();
  const clone = p.clone;
  place(clone, p.from);
  L.appendChild(clone);
  const dest = p.type === 'passGo' ? null : await findDest(p.id);
  if (p.type === 'passGo') for (let i = 0; i < 30 && document.querySelector(`[data-hand="${p.id}"]`); i++) await frames();
  await frames();
  const target = dest ? (dest.querySelector<HTMLElement>(':scope > div') ?? dest) : null;
  if (target) target.style.visibility = 'hidden';
  const to = target ? bringIntoView(target) : null;
  const board = document.querySelector('.board')!.getBoundingClientRect();
  const done = () => { clone.remove(); if (target) target.style.visibility = ''; };

  // Fly transform from p.from to a rect r, at scale s.
  const T = (r: DOMRect, s = 1, rot = 0) => `translate(${r.left + r.width / 2 - (p.from.left + p.from.width / 2)}px, ${r.top + r.height / 2 - (p.from.top + p.from.height / 2)}px) rotate(${rot}deg) scale(${s})`;
  const fit = (r: DOMRect) => Math.min(r.width / p.from.width, r.height / p.from.height) * (r.width > r.height ? 1.25 : 1);
  const isBill = !!dest && dest.parentElement?.classList.contains('spotBank') === false && p.type === 'bank';
  const discard = new DOMRect(board.left + board.width / 2 - p.from.width / 2, board.top - p.from.height, p.from.width, p.from.height);

  if (reduced()) {
    reflowHand(p.hand);
    await clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished;
    done();
    if (target) { target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); glow(target, 1200); }
    if (p.type === 'passGo') toast(p.label);
    return;
  }

  if (v === 'A') {
    // Lift, then fly on a slight arc to the exact spot on your table; it lands with a small squash.
    reflowHand(p.hand, 380);
    const end = to ?? discard;
    const s = to ? fit(to) : 0.6;
    const mid = new DOMRect((p.from.left + end.left) / 2, Math.min(p.from.top, end.top) - 40, p.from.width, p.from.height);
    const a = clone.animate(
      [
        { transform: 'none', boxShadow: '0 0 0 rgba(0,0,0,0)' },
        { transform: 'translateY(-14px) rotate(-3deg) scale(1.08)', boxShadow: `5px 7px 0 ${INK}`, offset: 0.2 },
        { transform: T(mid, (1.08 + s) / 2, 3), boxShadow: `5px 7px 0 ${INK}`, offset: 0.6 },
        { transform: T(end, s, 0), boxShadow: '0 0 0 rgba(0,0,0,0)', opacity: to ? 1 : 0 },
      ],
      { duration: 640, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' },
    );
    if (isBill && target) { target.style.visibility = ''; target.animate([{ opacity: 0 }, { opacity: 0, offset: 0.72 }, { opacity: 1 }], { duration: 640 }); clone.animate([{ opacity: 1, offset: 0.72 }, { opacity: 0 }], { duration: 640, fill: 'forwards' }); }
    await a.finished;
    done();
    if (target) land(target);
    if (p.type === 'passGo') toast(p.label);
    return;
  }

  if (v === 'B') {
    // Light: the card pops up and fades in place, the hand closes up, a short line says what happened.
    reflowHand(p.hand, 160);
    toast(p.label);
    await clone.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-10px) scale(1.1)', opacity: 1, offset: 0.35 }, { transform: 'translateY(-34px) scale(1.12)', opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' }).finished;
    done();
    if (target) glow(target, 1100);
    return;
  }

  if (v === 'C') {
    // Center stage: big for a beat with a stamp, then into its spot.
    const big = Math.min(2, (board.width * 0.42) / p.from.width);
    const center = new DOMRect(board.left + board.width / 2 - p.from.width / 2, board.top + board.height * 0.42 - p.from.height / 2, p.from.width, p.from.height);
    reflowHand(p.hand, 900);
    await clone.animate([{ transform: 'none' }, { transform: T(center, big, -3), boxShadow: `6px 6px 0 ${INK}` }], { duration: 300, easing: ease, fill: 'forwards' }).finished;
    const bigR = new DOMRect(center.left + center.width / 2 - (center.width * big) / 2, center.top + center.height / 2 - (center.height * big) / 2, center.width * big, center.height * big);
    stamp(p.label, bigR);
    await wait(700);
    const end = to ?? discard;
    const s = to ? fit(to) : 0.5;
    const b = clone.animate([{ transform: T(center, big, -3), boxShadow: `6px 6px 0 ${INK}` }, { transform: T(end, s, 0), boxShadow: '0 0 0 rgba(0,0,0,0)', opacity: to ? 1 : 0 }], { duration: 360, easing: 'cubic-bezier(.5,0,.4,1)', fill: 'forwards' });
    if (isBill && target) { target.style.visibility = ''; target.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: 360 }); clone.animate([{ opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 360, fill: 'forwards' }); }
    await b.finished;
    done();
    if (target) land(target);
    return;
  }

  // D: no flight. The hand card drops away; the board brings your spot into view and the card drops in there with a glow.
  reflowHand(p.hand, 260);
  await clone.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px) scale(.88)', opacity: 0 }], { duration: 180, easing: 'ease-in', fill: 'forwards' }).finished;
  clone.remove();
  if (p.type === 'passGo') { toast(p.label); return; }
  await wait(220);
  if (target) {
    target.style.visibility = '';
    target.animate([{ transform: 'translateY(-46px) rotate(-4deg)', opacity: 0 }, { transform: 'translateY(0) rotate(0)', opacity: 1, offset: 0.55 }, { transform: 'scale(1.07,.9)', offset: 0.72 }, { transform: 'scale(.98,1.03)', offset: 0.88 }, { transform: 'none' }], { duration: 520, easing: 'ease-out' });
    glow(target, 1600);
  }
}

// ---------- everyone else's plays: the same drop-in + glow where the card lands ----------
let seen: Map<string, string> | null = null;
export function fxWatchTable(view: PlayerView) {
  const now = new Map<string, string>();
  for (const pl of view.players) {
    for (const s of pl.sets) for (const c of [...s.cards, ...(s.house ? [s.house] : []), ...(s.hotel ? [s.hotel] : [])]) now.set(c, pl.id);
    for (const c of pl.bank) now.set(c, pl.id);
  }
  const prev = seen;
  seen = now;
  if (!prev || fxVariant() === 'off') return;
  const fresh = [...now].filter(([c, who]) => prev.get(c) !== who && !claimed.has(c) && who !== view.you).map(([c]) => c);
  if (!fresh.length || fresh.length > 3) return;
  void (async () => {
    await frames(2);
    for (const c of fresh) {
      const el = document.querySelector<HTMLElement>(`[data-table="${c}"]`);
      const t = el ? (el.querySelector<HTMLElement>(':scope > div') ?? el) : null;
      if (!t) continue;
      if (!reduced()) t.animate([{ transform: 'translateY(-36px)', opacity: 0 }, { transform: 'none', opacity: 1, offset: 0.6 }, { transform: 'scale(1.05,.92)', offset: 0.78 }, { transform: 'none' }], { duration: 480, easing: 'ease-out' });
      glow(t, 1800);
    }
  })();
}
