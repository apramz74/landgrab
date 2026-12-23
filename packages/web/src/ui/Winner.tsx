// Win screen (Adam, 2026-12-14): a big yellow "Winner card" in game-show style (turning sunburst,
// the winner's piece, outlined headline) with the three winning sets fanned in front of it like a
// hand, a building peeled back at the corner so its set still shows. Everything drops onto the table
// card by card, then the buttons fade in. Confetti is unchanged from "Victory lap".
import { useEffect, useMemo, useRef, useState } from 'react';
import { card, isComplete, type CardId, type PropertySet } from '@landgrab/engine';
import { COLOR_HEX, cardBg } from '../theme';
import type { Seat } from '../game/store';
import { Bill, HandCard, PieceIcon, Ph } from './cards';

const CONFETTI_COLORS = ['red', 'yellow', 'green', 'darkBlue', 'pink', 'orange', 'lightBlue'] as const;
const BILLS = [1, 2, 5, 10, 3, 4];

function rnd(i: number) {
  const x = Math.sin(i * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

/** The sets that won: complete sets, one per color, up to three. */
export function winningSets(sets: PropertySet[]): PropertySet[] {
  const seen = new Set<string>();
  return sets.filter((s) => isComplete(s) && !seen.has(s.color) && seen.add(s.color)).slice(0, 3);
}

function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        left: rnd(i) * 100,
        delay: -rnd(i + 31) * 7,
        dur: 5.5 + rnd(i + 61) * 3.5,
        spin: (rnd(i + 7) > 0.5 ? 1 : -1) * (180 + rnd(i + 3) * 360),
        r0: rnd(i + 11) * 90 - 45,
        bill: i % 4 === 0 ? BILLS[i % BILLS.length]! : 0,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]!,
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden>
      {bits.map((b, i) => (
        <div
          key={i}
          className="bit"
          style={{ left: `${b.left}%`, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`, ['--r0' as string]: `${b.r0}deg`, ['--spin' as string]: `${b.spin}deg` }}
        >
          {b.bill ? (
            <Bill v={b.bill} w={40} h={24} fs={11} />
          ) : (
            <div className="mini" style={{ background: cardBg('#fff', { bg: COLOR_HEX[b.color], h: 5 }) }}>
              <i style={{ background: COLOR_HEX[b.color] }} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Clip paths for a card peeled by amount p (0 flat .. 1 full): its top-left corner folds back along
 * the line (ax,0)-(0,by). card = what stays, edge = the folded flap's ink outline, flap = its back. */
export function peelPaths(w: number, h: number, p: number) {
  const q = Math.max(p, 0.001);
  const ax = w * 0.9 * q, by = h * 0.62 * q;
  const k = (ax * by) / (ax * ax + by * by);
  type Pt = [number, number];
  const P: [Pt, Pt, Pt] = [[ax, 0], [0, by], [2 * k * by, 2 * k * ax]];
  // Inset the flap ~1.6px for its outline: scale the triangle toward its incenter.
  const d = (u: Pt, v: Pt) => Math.hypot(u[0] - v[0], u[1] - v[1]);
  const la = d(P[1], P[2]), lb = d(P[0], P[2]), lc = d(P[0], P[1]);
  const per = la + lb + lc;
  const I = [(la * P[0][0] + lb * P[1][0] + lc * P[2][0]) / per, (la * P[0][1] + lb * P[1][1] + lc * P[2][1]) / per] as const;
  const s = per / 2;
  const r = Math.sqrt(Math.max(s * (s - la) * (s - lb) * (s - lc), 0)) / s;
  const f = r > 2 ? (r - 1.6) / r : 0.2;
  const poly = (pts: Pt[]) => `polygon(${pts.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(', ')})`;
  return {
    card: poly([[ax, 0], [w, 0], [w, h], [0, h], [0, by]]),
    edge: poly(P),
    flap: poly(P.map(([x, y]): Pt => [I[0] + (x - I[0]) * f, I[1] + (y - I[1]) * f])),
  };
}

/** A building card in front of its set, its corner peeled back so the property behind still shows. */
function Peeled({ id, w, h }: { id: CardId; w: number; h: number }) {
  const P = peelPaths(w, h, 1);
  return (
    <div className="winPeel" data-drop data-house style={{ width: w, height: h }}>
      <div data-peel="card" style={{ clipPath: P.card }}>
        <HandCard id={id} w={w} plain />
      </div>
      <div data-peel="edge" className="edge" style={{ clipPath: P.edge }} />
      <div data-peel="flap" className="flap" style={{ clipPath: P.flap }} />
    </div>
  );
}

const FAN = 4; // degrees between fanned cards under a set's top card

/** The winning sets as a hand: each set's top card big, the rest fanned behind it; a set with a
 * building sits in the middle with the building peeled over it. */
function WinHand({ sets, w, width }: { sets: PropertySet[]; w: number; width: number }) {
  const h = Math.round((w * 112) / 81);
  const spread = w * 0.81;
  const mid = sets.findIndex((s) => s.house || s.hotel);
  const order = [...sets];
  if (mid >= 0 && sets.length === 3) order.splice(1, 0, ...order.splice(mid, 1));
  const n = order.length;
  return (
    <div className="winHand" style={{ width, height: h + 46 }}>
      {order.map((s, i) => {
        const side = i - (n - 1) / 2; // -1 left, 0 middle, 1 right
        const peeled = s.hotel ?? s.house;
        const lower = s.hotel && s.house ? [s.house] : [];
        // A real property leads the set; wilds go underneath (any-color ones deepest).
        const rank = (id: CardId) => {
          const c = card(id);
          return c.kind === 'property' ? 2 : c.kind === 'wild' && c.colors !== 'any' ? 1 : 0;
        };
        const cards = [...s.cards].sort((a, b) => rank(a) - rank(b));
        // Under the top property: the other properties (and a house under a hotel), deepest first.
        const under = [...cards.slice(0, -1), ...lower].slice(-4);
        const top = cards[cards.length - 1]!;
        const fan = (depth: number) => (side === 0 ? (depth % 2 ? -1 : 1) * Math.ceil(depth / 2) : Math.sign(side) * depth) * FAN;
        return (
          <div key={s.id} data-set={i} className="winHandSet" style={{ left: (width - w - spread * (n - 1)) / 2 + i * spread, top: side === 0 ? 0 : 20, transform: `rotate(${side * 8}deg)`, zIndex: side === 0 ? 2 : 1 }}>
            {under.map((id, k) => (
              <div key={id} className="winFan" style={{ transform: `rotate(${fan(under.length - k)}deg)` }}>
                <div data-drop className="winCard">
                  <HandCard id={id} w={w} asColor={s.color} plain />
                </div>
              </div>
            ))}
            <div data-drop className="winCard top">
              <HandCard id={top} w={w} asColor={s.color} plain />
            </div>
            {peeled && <Peeled id={peeled} w={w} h={h} />}
          </div>
        );
      })}
    </div>
  );
}

/** Drops everything onto the table, from the player's point of view, then the buttons. */
function useDrop(root: React.RefObject<HTMLDivElement | null>, scale: number) {
  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const anims: Animation[] = [];
    const winner = el.querySelector<HTMLElement>('[data-winner]')!;
    const setEls = [...el.querySelectorAll<HTMLElement>('[data-set]')];
    const n = setEls.length;
    // Left set, right set, then the middle one (it overlaps both); deepest card first; buildings last.
    const setOrder = n === 3 ? [setEls[0]!, setEls[2]!, setEls[1]!] : setEls;
    const cards = setOrder.flatMap((s) => [...s.querySelectorAll<HTMLElement>('[data-drop]:not([data-house])')]);
    const houses = setOrder.flatMap((s) => [...s.querySelectorAll<HTMLElement>('[data-house]')]);
    const drops = [winner, ...cards, ...houses];
    const gravity = 'cubic-bezier(.45,0,.95,.55)';
    let t = 250;
    let lastEnd = 0;
    drops.forEach((d, i) => {
      const first = i === 0;
      const fall = first ? 520 : 360;
      const duration = fall + 300; // + the landing: squash, small rebound, settle
      const delay = t;
      t += first ? 520 : 300;
      lastEnd = delay + duration;
      const tilt = [6, -5, 4, -7, 5][i % 5]!;
      const wob = [1.6, -1.4, 1.2, -1.8, 1.5][i % 5]!;
      const f = fall / duration;
      // The winner card starts close to the camera; set cards come in from above the screen edge.
      const r = d.getBoundingClientRect();
      const from = first ? -70 : (-(r.top + r.height / 2) - r.height * 0.85 - 30) / scale;
      const s0 = first ? 1.75 : 1.6;
      anims.push(
        d.animate(
          [
            { transform: `translateY(${from}px) scale(${s0}) rotate(${tilt}deg)`, easing: gravity },
            { transform: 'translateY(0) scale(.95) rotate(0deg)', offset: f, easing: 'cubic-bezier(.2,.8,.3,1)' },
            { transform: `translateY(-3px) scale(1.035) rotate(${wob}deg)`, offset: f + (1 - f) * 0.35, easing: 'ease-in-out' },
            { transform: `translateY(0) scale(.995) rotate(${-wob * 0.3}deg)`, offset: f + (1 - f) * 0.7, easing: 'ease-out' },
            { transform: 'none' },
          ],
          { duration, delay, fill: 'backwards' },
        ),
      );
      if (first) anims.push(d.animate([{ opacity: 0 }, { opacity: 1, offset: 0.04 }, { opacity: 1 }], { duration, delay, fill: 'backwards' }));
      // The shadow starts far and soft (high above the table) and tightens as the card lands.
      const rest = getComputedStyle(d).boxShadow;
      if (rest && rest !== 'none')
        anims.push(d.animate([{ boxShadow: '0 60px 50px rgba(0,0,0,.18)', easing: gravity }, { boxShadow: rest, offset: f }, { boxShadow: rest }], { duration, delay, fill: 'backwards' }));
    });
    // Buildings land flat, then their corner peels back.
    const peelAt = lastEnd - 120;
    houses.forEach((hEl) => {
      const w = hEl.offsetWidth, h = hEl.offsetHeight;
      const steps = Array.from({ length: 13 }, (_, i) => i / 12);
      (['card', 'edge', 'flap'] as const).forEach((part) => {
        const node = hEl.querySelector<HTMLElement>(`[data-peel="${part}"]`)!;
        anims.push(node.animate(steps.map((p) => ({ clipPath: peelPaths(w, h, p)[part] })), { duration: 650, delay: peelAt, easing: 'cubic-bezier(.3,.7,.35,1.12)', fill: 'backwards' }));
      });
    });
    const landed = houses.length ? peelAt + 650 : lastEnd;
    el.querySelectorAll<HTMLElement>('[data-btns]').forEach((b) =>
      anims.push(b.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 350, delay: landed, fill: 'backwards', easing: 'ease-out' })),
    );
    return () => anims.forEach((a) => a.cancel());
    // Plays once, when the screen opens.
  }, []);
}

const STAGE_W = 340, STAGE_H = 470, CARD_W = 126;

export function WinnerModal({
  seat, you, sets, onAgain, onHome, waitingFor, homeLabel = 'Change players',
}: {
  seat: Seat; you: boolean; sets: PropertySet[]; onAgain: (() => void) | null; onHome: () => void; waitingFor?: string | null; homeLabel?: string;
}) {
  const won = winningSets(sets);
  const headline = you ? 'Winner!' : `${seat.name} wins!`;
  // One line always: shrink long names rather than wrap (the card is ~276px inside).
  const fs = Math.min(46, Math.floor(262 / (headline.length * 0.7)));
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The card + hand fit what's left after the buttons; never bigger than designed.
  const scale = Math.min(1, (box.w - 24) / STAGE_W, (box.h - 210) / STAGE_H);
  useDrop(root, scale);
  return (
    <div className="winWrap" ref={root}>
      <Confetti />
      <div className="winBody">
        <div style={{ width: STAGE_W * scale, height: STAGE_H * scale, flex: 'none' }}>
          <div className="winStage" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}>
            <div className="winCardWrap">
              <div data-drop data-winner className="winnerCard">
                <div className="face">
                  <div className="raysAt">
                    <div className="rays" />
                  </div>
                  <div className="pc">
                    <PieceIcon piece={seat.piece} size={53} />
                  </div>
                  <div className="winTitle" style={{ fontSize: fs }}>
                    <span className="sh" aria-hidden="true">{headline}</span>
                    <span className="fg">{headline}</span>
                  </div>
                </div>
                <div className="corner tl">
                  <Ph name="crown" size={20} />
                </div>
                <div className="corner br">
                  <Ph name="crown" size={20} />
                </div>
              </div>
            </div>
            <div className="winHandAt">
              <WinHand sets={won} w={CARD_W} width={STAGE_W} />
            </div>
          </div>
        </div>
        <div className="winBtns" data-btns>
          {onAgain ? (
            <button className="hard yellow" onClick={onAgain}>
              Play again
            </button>
          ) : (
            waitingFor && <div className="waitNote" style={{ color: '#fff' }}>Waiting for {waitingFor} to start the next game</div>
          )}
          <button className="link" onClick={onHome}>
            {homeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
