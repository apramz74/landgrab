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
  place(clone, from);
  layer().appendChild(clone);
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
function reflowHand(before: Map<string, DOMRect>, delayNew = 0, delayOld = 0) {
  document.querySelectorAll<HTMLElement>('[data-hand]').forEach((el, k) => {
    const old = before.get(el.dataset.hand!);
    const now = el.getBoundingClientRect();
    if (old) {
      const dx = old.left - now.left, dy = old.top - now.top;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 300, delay: delayOld, easing: ease, fill: 'backwards' });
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
  const clone = p.clone;
  // Which play pip this uses (before the play is counted).
  const pipIdx = document.querySelectorAll('.banner .pips i.on').length;
  // Wait for the hand to drop the card.
  for (let i = 0; i < 30 && document.querySelector(`[data-hand="${p.id}"]`); i++) await frames();
  await frames();
  const pip = document.querySelectorAll<HTMLElement>('.banner .pips i')[pipIdx] ?? null;
  const banner = document.querySelector<HTMLElement>('.banner')!;
  const handTop = banner.getBoundingClientRect().bottom;
  const short = captionFor(p);

  if (reduced()) {
    reflowHand(p.hand, 200, 120);
    bannerCaption(short, true);
    await clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished;
    clone.remove();
    return;
  }

  if (v === 'A') {
    // Into the counter: the card shrinks and flies into the play pip it used; the pip pops.
    reflowHand(p.hand, 520, 160);
    if (pip) pip.style.visibility = 'hidden';
    const r = pip?.getBoundingClientRect() ?? new DOMRect(p.from.left, handTop - 20, 10, 10);
    const s = 12 / p.from.width;
    const T = (x: number, y: number) => `translate(${x - (p.from.left + p.from.width / 2)}px, ${y - (p.from.top + p.from.height / 2)}px)`;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const mx = (p.from.left + p.from.width / 2 + cx) / 2, my = Math.min(p.from.top, cy) - 30;
    await clone.animate(
      [
        { transform: 'none', boxShadow: '0 0 0 rgba(0,0,0,0)' },
        { transform: 'translateY(-14px) rotate(-3deg) scale(1.08)', boxShadow: `5px 7px 0 ${INK}`, offset: 0.22 },
        { transform: `${T(mx, my)} rotate(6deg) scale(0.45)`, boxShadow: `3px 4px 0 ${INK}`, offset: 0.62 },
        { transform: `${T(cx, cy)} rotate(0deg) scale(${s})`, boxShadow: '0 0 0 rgba(0,0,0,0)' },
      ],
      { duration: 620, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' },
    ).finished;
    clone.remove();
    if (pip) {
      pip.style.visibility = '';
      pip.animate([{ transform: 'scale(2.2)', boxShadow: `0 0 0 3px ${YELLOW}` }, { transform: 'scale(.85)', offset: 0.6 }, { transform: 'none', boxShadow: `0 0 0 0 ${YELLOW}` }], { duration: 380, easing: 'ease-out' });
    }
    if (p.type === 'passGo') bannerCaption(short);
    return;
  }

  if (v === 'B') {
    // Stamp: the card gets stamped where it sits, then shrinks away and the hand closes up.
    reflowHand(p.hand, 760, 700);
    const st = document.createElement('div');
    st.textContent = p.type === 'bank' ? 'BANKED' : short;
    Object.assign(st.style, {
      position: 'absolute', left: `${p.from.left + p.from.width / 2}px`, top: `${p.from.top + p.from.height / 2}px`, transform: 'translate(-50%,-50%) rotate(-12deg)',
      background: YELLOW, color: INK, border: `2px solid ${INK}`, boxShadow: `2px 2px 0 ${INK}`, borderRadius: '5px', padding: '4px 8px',
      font: `800 ${p.type === 'bank' ? 13 : 12}px Jost, sans-serif`, letterSpacing: '.08em', whiteSpace: 'nowrap',
    });
    layer().appendChild(st);
    clone.animate([{ transform: 'none' }, { transform: 'scale(.94)', offset: 0.5 }, { transform: 'none' }], { duration: 220, delay: 90, easing: 'ease-out' });
    await st.animate([{ opacity: 0, transform: 'translate(-50%,-50%) rotate(-12deg) scale(2.2)' }, { opacity: 1, transform: 'translate(-50%,-50%) rotate(-12deg) scale(1)' }], { duration: 200, easing: 'cubic-bezier(.5,0,.6,1.4)', fill: 'forwards' }).finished;
    await wait(420);
    const out = [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-8px) scale(.55)', opacity: 0 }];
    st.animate([{ transform: 'translate(-50%,-50%) rotate(-12deg)', opacity: 1 }, { transform: 'translate(-50%,-60%) rotate(-12deg) scale(.55)', opacity: 0 }], { duration: 220, easing: 'ease-in', fill: 'forwards' });
    await clone.animate(out, { duration: 220, easing: 'ease-in', fill: 'forwards' }).finished;
    clone.remove(); st.remove();
    return;
  }

  if (v === 'C') {
    // Tuck under the bar: the card slides up under the turn bar (as if pushed onto the table); the bar says what happened.
    const clip = document.createElement('div');
    Object.assign(clip.style, { position: 'absolute', left: '0', right: '0', top: `${handTop}px`, bottom: '0', overflow: 'hidden' });
    const local = new DOMRect(p.from.left, p.from.top - handTop, p.from.width, p.from.height);
    place(clone, local);
    clip.appendChild(clone);
    layer().appendChild(clip);
    reflowHand(p.hand, 420, 300);
    bannerCaption(short);
    const up = p.from.bottom - handTop + 6;
    await clone.animate(
      [
        { transform: 'none' },
        { transform: 'translateY(8px) scale(1.04)', offset: 0.25 },
        { transform: `translateY(${-up}px) scale(.96)` },
      ],
      { duration: 460, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' },
    ).finished;
    clip.remove();
    banner.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-3px)', offset: 0.4 }, { transform: 'none' }], { duration: 220, easing: 'ease-out' });
    return;
  }

  // D: pop + caption. The card pops up and fades where it sits; a short line says what happened.
  reflowHand(p.hand, 260, 160);
  toast(p.label);
  await clone.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-10px) scale(1.1)', opacity: 1, offset: 0.35 }, { transform: 'translateY(-34px) scale(1.12)', opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' }).finished;
  clone.remove();
}

function captionFor(p: { id: CardId; type: string; label: string }) {
  if (p.type === 'bank') return `BANKED ₩${card(p.id).value}M`;
  if (p.type === 'passGo') return '+2 CARDS';
  return 'PLAYED';
}

/** The turn bar's title briefly reads what just happened, then goes back. */
function bannerCaption(text: string, still = false) {
  const t = document.querySelector<HTMLElement>('.banner .title');
  const b = document.querySelector<HTMLElement>('.banner');
  if (!t || !b) return;
  const r = t.getBoundingClientRect();
  const br = b.getBoundingClientRect();
  const el = document.createElement('div');
  el.textContent = text;
  const cs = getComputedStyle(b);
  Object.assign(el.style, {
    position: 'absolute', left: `${r.left}px`, top: `${br.top}px`, minWidth: `${r.width}px`, paddingRight: '10px', height: `${br.height}px`, display: 'flex', alignItems: 'center',
    background: cs.backgroundColor, color: YELLOW, font: getComputedStyle(t).font, letterSpacing: getComputedStyle(t).letterSpacing, whiteSpace: 'nowrap', overflow: 'hidden',
  });
  layer().appendChild(el);
  // Shrink to the title's room so it never covers the play counter.
  const fs = parseFloat(getComputedStyle(el).fontSize);
  if (el.scrollWidth > r.width + 6) el.style.fontSize = `${Math.max(11, (fs * (r.width + 4)) / el.scrollWidth)}px`;
  el.style.minWidth = ''; el.style.width = `${r.width + 6}px`; el.style.paddingRight = '0';
  const k = still
    ? [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }]
    : [{ clipPath: 'inset(100% 0 0 0)', transform: 'translateY(10px)' }, { clipPath: 'inset(0 0 0 0)', transform: 'none', offset: 0.12 }, { clipPath: 'inset(0 0 0 0)', transform: 'none', offset: 0.85 }, { clipPath: 'inset(0 0 100% 0)', transform: 'translateY(-10px)' }];
  el.animate(k, { duration: 1500, easing: 'ease-out', fill: 'forwards' }).finished.then(() => el.remove());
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
  if (!prev || fxVariant() === 'off' || !qs.has('others')) return;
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
