// Playing a card that needs no more input (bank, property, Pass Go): the card lifts out of your hand,
// shrinks and flies into the play dot it used, and the dot pops. The rest of the hand slides over to fill
// the gap, and cards drawn by Pass Go deal in from the turn bar. It all happens in the hand and the turn bar,
// so it works wherever the board is scrolled. With reduced motion the card just fades.
import type { CardId } from '@landgrab/engine';

const YELLOW = '#F5E12E';
const INK = '#1A1A1A';
const EASE = 'cubic-bezier(.3,.7,.3,1)';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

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

/** Call just before the play is sent. Returns at once; the animation runs on its own. */
export function flyPlayedCard(id: CardId) {
  try {
    const src = document.querySelector<HTMLElement>('.popup .zoom > div') ?? document.querySelector<HTMLElement>(`[data-hand="${id}"] > div`);
    if (!src) return;
    const from = src.getBoundingClientRect();
    const clone = src.cloneNode(true) as HTMLElement;
    // A card whose popup is open is washed out in the hand: the copy shows the plain card.
    clone.querySelectorAll<HTMLElement>('div').forEach((d) => {
      if (d.style.background === 'rgba(255, 255, 255, 0.58)') d.remove();
    });
    Object.assign(clone.style, { position: 'absolute', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: '0', willChange: 'transform, opacity' });
    layer().appendChild(clone);
    const before = new Map<string, DOMRect>();
    document.querySelectorAll<HTMLElement>('[data-hand]').forEach((el) => before.set(el.dataset.hand!, el.getBoundingClientRect()));
    const pipIdx = document.querySelectorAll('.banner .pips i.on').length;
    void run(id, clone, from, before, pipIdx);
  } catch {
    // Animation is decoration: never let it get in the way of the play.
  }
}

/** Remaining hand cards slide into the gap; freshly drawn ones deal in from the turn bar. */
function reflowHand(before: Map<string, DOMRect>, delayNew: number, delayOld: number) {
  document.querySelectorAll<HTMLElement>('[data-hand]').forEach((el, k) => {
    const old = before.get(el.dataset.hand!);
    const now = el.getBoundingClientRect();
    if (old) {
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 300, delay: delayOld, easing: EASE, fill: 'backwards' });
    } else {
      el.animate(
        [
          { transform: 'translateY(-70px) rotate(-8deg) scale(.7)', opacity: 0 },
          { transform: 'translateY(6px) rotate(1deg) scale(1.02)', opacity: 1, offset: 0.75 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 420, delay: delayNew + (k % 2) * 110, easing: EASE, fill: 'backwards' },
      );
    }
  });
}

async function run(id: CardId, clone: HTMLElement, from: DOMRect, before: Map<string, DOMRect>, pipIdx: number) {
  // Wait for the game to take the card out of the hand (online it comes back from the server).
  for (let i = 0; i < 150 && document.querySelector(`[data-hand="${id}"]`); i++) await frame();
  if (document.querySelector(`[data-hand="${id}"]`)) {
    // The play didn't happen after all: put things back.
    clone.remove();
    return;
  }
  await frame();
  const pip = document.querySelectorAll<HTMLElement>('.banner .pips i')[pipIdx] ?? null;

  if (reduced()) {
    reflowHand(before, 200, 120);
    await clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }).finished;
    clone.remove();
    return;
  }

  reflowHand(before, 520, 160);
  if (pip) pip.style.visibility = 'hidden';
  const r = pip?.getBoundingClientRect() ?? new DOMRect(from.left + from.width / 2, from.top - 40, 10, 10);
  const cx0 = from.left + from.width / 2;
  const cy0 = from.top + from.height / 2;
  const T = (x: number, y: number) => `translate(${x - cx0}px, ${y - cy0}px)`;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const mx = (cx0 + cx) / 2;
  const my = Math.min(from.top, cy) - 30;
  const end = (pip ? 12 : 4) / from.width;
  await clone.animate(
    [
      { transform: 'none', boxShadow: '0 0 0 rgba(0,0,0,0)' },
      { transform: 'translateY(-14px) rotate(-3deg) scale(1.08)', boxShadow: `5px 7px 0 ${INK}`, offset: 0.22 },
      { transform: `${T(mx, my)} rotate(6deg) scale(0.45)`, boxShadow: `3px 4px 0 ${INK}`, offset: 0.62 },
      { transform: `${T(cx, cy)} rotate(0deg) scale(${end})`, boxShadow: '0 0 0 rgba(0,0,0,0)' },
    ],
    { duration: 620, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' },
  ).finished;
  clone.remove();
  if (pip) {
    pip.style.visibility = '';
    pip.animate([{ transform: 'scale(2.2)', boxShadow: `0 0 0 3px ${YELLOW}` }, { transform: 'scale(.85)', offset: 0.6 }, { transform: 'none', boxShadow: `0 0 0 0 ${YELLOW}` }], { duration: 380, easing: 'ease-out' });
  }
}
