// Playing a card from your hand: the card lifts out, shrinks and flies into the play dot it used, and the dot pops.
// The rest of the hand slides over to fill the gap, cards drawn by Pass Go deal in from the turn bar, and a card
// that lands on your table stays hidden until the flight ends, then settles in. It all runs in the hand and the
// turn bar, so it works wherever the board is scrolled. With reduced motion the card just fades.
// Timing matters: the game re-renders the instant a play is sent, so the first frame of every effect is set up in the
// same tick as that re-render (a MutationObserver), before the browser paints. Nothing flashes.
import type { CardId } from '@landgrab/engine';

const YELLOW = '#F5E12E';
const INK = '#1A1A1A';
const EASE = 'cubic-bezier(.3,.7,.3,1)';
const FLY_MS = 500;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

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

interface Snap {
  id: CardId;
  clone: HTMLElement;
  from: DOMRect;
  hand: Map<string, DOMRect>;
  banner: number;
  pip: DOMRect | null;
}

/** Call just before the play is sent. Returns at once; the animation runs on its own. */
export function flyPlayedCard(id: CardId) {
  try {
    const src = document.querySelector<HTMLElement>('.popup .zoom > div') ?? document.querySelector<HTMLElement>(`[data-hand="${id}"] > div`);
    const banner = document.querySelector<HTMLElement>('.banner');
    if (!src || !banner) return;
    const pips = document.querySelectorAll<HTMLElement>('.banner .pips i');
    if (!pips.length) return; // not your turn's counter: nothing to fly to
    const from = src.getBoundingClientRect();
    const clone = src.cloneNode(true) as HTMLElement;
    // A card whose popup is open is washed out in the hand: the copy shows the plain card.
    clone.querySelectorAll<HTMLElement>('div').forEach((d) => {
      if (d.style.background === 'rgba(255, 255, 255, 0.58)') d.remove();
    });
    Object.assign(clone.style, { position: 'absolute', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: '0', willChange: 'transform, opacity' });
    layer().appendChild(clone);
    const hand = new Map<string, DOMRect>();
    document.querySelectorAll<HTMLElement>('[data-hand]').forEach((el) => hand.set(el.dataset.hand!, el.getBoundingClientRect()));
    const pip = pips[document.querySelectorAll('.banner .pips i.on').length]?.getBoundingClientRect() ?? null;
    watch({ id, clone, from, hand, banner: banner.getBoundingClientRect().top, pip });
  } catch {
    // Animation is decoration: never let it get in the way of the play.
  }
}

/** Run `go` in the very tick the card leaves the hand (before paint); give up if it never does. */
function watch(s: Snap) {
  const gone = () => !document.querySelector(`[data-hand="${s.id}"]`);
  let done = false;
  const stop = () => {
    done = true;
    mo.disconnect();
    clearTimeout(timer);
  };
  const mo = new MutationObserver(() => {
    if (done || !gone()) return;
    stop();
    try {
      go(s);
    } catch {
      s.clone.remove();
    }
  });
  // The play didn't happen after all (refused online, or too slow): drop the copy.
  const timer = setTimeout(() => {
    if (done) return;
    stop();
    s.clone.remove();
  }, 4000);
  mo.observe(document.body, { childList: true, subtree: true });
}

function go(s: Snap) {
  const { id, clone, from } = s;
  const banner = document.querySelector<HTMLElement>('.banner');
  // The turn bar moves when the hand loses a row: slide it instead of jumping.
  const bannerDy = banner ? s.banner - banner.getBoundingClientRect().top : 0;
  if (banner && Math.abs(bannerDy) > 1) banner.animate([{ transform: `translateY(${bannerDy}px)` }, { transform: 'none' }], { duration: 260, easing: EASE });
  const shift = banner ? banner.getBoundingClientRect().top - s.banner : 0;

  // Hold back whatever the card turns into on the table until it lands.
  const dest = document.querySelector<HTMLElement>(`[data-table="${id}"]`);
  if (dest) dest.style.visibility = 'hidden';
  const land = () => {
    if (!dest) return;
    dest.style.visibility = '';
    dest.animate([{ transform: 'scale(.94)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'ease-out' });
  };

  if (reduced()) {
    reflowHand(s.hand, 120, 60);
    clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' }).finished.then(() => {
      clone.remove();
      land();
    });
    return;
  }

  reflowHand(s.hand, 400, 120);
  // The dot, where the card is headed (the bar may have moved).
  const r = s.pip ? new DOMRect(s.pip.left, s.pip.top + shift, s.pip.width, s.pip.height) : new DOMRect(from.left + from.width / 2, from.top - 40, 9, 9);
  const realPip = [...document.querySelectorAll<HTMLElement>('.banner .pips i')].find((_, i) => i === document.querySelectorAll('.banner .pips i.on').length - 1) ?? null;
  if (realPip) realPip.style.visibility = 'hidden';
  const cx0 = from.left + from.width / 2;
  const cy0 = from.top + from.height / 2;
  const T = (x: number, y: number) => `translate(${x - cx0}px, ${y - cy0}px)`;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const mx = (cx0 + cx) / 2;
  const my = Math.min(from.top, cy) - 24;
  const end = 12 / from.width;
  clone
    .animate(
      [
        { transform: 'none', boxShadow: '0 0 0 rgba(0,0,0,0)' },
        { transform: 'translateY(-12px) rotate(-3deg) scale(1.08)', boxShadow: `5px 7px 0 ${INK}`, offset: 0.2 },
        { transform: `${T(mx, my)} rotate(6deg) scale(0.45)`, boxShadow: `3px 4px 0 ${INK}`, offset: 0.6 },
        { transform: `${T(cx, cy)} rotate(0deg) scale(${end})`, boxShadow: '0 0 0 rgba(0,0,0,0)' },
      ],
      { duration: FLY_MS, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' },
    )
    .finished.then(() => {
      clone.remove();
      land();
      popDot(r, realPip);
    });
}

/** The dot lights up where the card arrives. Drawn on the overlay, so it also shows when the bar changes to "Waiting". */
function popDot(r: DOMRect, real: HTMLElement | null) {
  const dot = document.createElement('div');
  Object.assign(dot.style, {
    position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: '50%',
    background: '#fff', border: '1.5px solid #fff', boxSizing: 'border-box',
  });
  layer().appendChild(dot);
  if (real) real.style.visibility = '';
  dot
    .animate([{ transform: 'scale(2.2)', boxShadow: `0 0 0 3px ${YELLOW}` }, { transform: 'scale(.85)', offset: 0.6 }, { transform: 'none', boxShadow: `0 0 0 0 ${YELLOW}` }], { duration: 340, easing: 'ease-out' })
    .finished.then(() => dot.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: real ? 0 : 150 }).finished)
    .then(() => dot.remove());
}

/** Remaining hand cards slide into the gap; freshly drawn ones deal in from the turn bar. */
function reflowHand(before: Map<string, DOMRect>, delayNew: number, delayOld: number) {
  document.querySelectorAll<HTMLElement>('[data-hand]').forEach((el, k) => {
    const old = before.get(el.dataset.hand!);
    const now = el.getBoundingClientRect();
    if (old) {
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 260, delay: delayOld, easing: EASE, fill: 'backwards' });
    } else {
      el.animate(
        [
          { transform: 'translateY(-70px) rotate(-8deg) scale(.7)', opacity: 0 },
          { transform: 'translateY(6px) rotate(1deg) scale(1.02)', opacity: 1, offset: 0.75 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 380, delay: delayNew + (k % 2) * 90, easing: EASE, fill: 'backwards' },
      );
    }
  });
}
