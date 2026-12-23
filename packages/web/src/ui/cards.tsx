// Card drawings: hand cards, board mini cards, bills and detail-sheet cards.
import type { CSSProperties, ReactNode } from 'react';
import { RING } from '@landgrab/server';
import { COLOR_DEFS, card, type CardId, type Color } from '@landgrab/engine';
import {
  COLOR_HEX,
  COLOR_LABEL,
  CREAM,
  DARK_COLORS,
  HOTEL_SVG,
  HOUSE_SVG,
  INK,
  RAINBOW,
  billTint,
  cardBg,
  pieceOf,
  type Piece,
} from '../theme';
import { PH } from '../icons';

export function Svg({ markup, size, color = INK, fill = '#fff', strokeWidth = 2 }: { markup: string; size: number; color?: string; fill?: string; strokeWidth?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, display: 'block' }}
      dangerouslySetInnerHTML={{ __html: markup.replaceAll('currentFill', fill) }}
    />
  );
}

/** A Phosphor (fill) icon. */
export function Ph({ name, size, color = INK }: { name: string; size: number; color?: string }) {
  return <svg width={size} height={size} viewBox="0 0 256 256" fill={color} style={{ flexShrink: 0, display: 'block' }} dangerouslySetInnerHTML={{ __html: PH[name] ?? '' }} />;
}

import { Cat, Tree, Bicycle, Sun, Coffee, PawPrint, CastleTurret, AirplaneTilt, Diamond, Guitar, Lightning, Planet, Crown, Trophy, FlyingSaucer, Butterfly, TreasureChest, Fire } from '@phosphor-icons/react';
const extras = { Cat, Tree, Bicycle, Sun, Coffee, PawPrint, CastleTurret, AirplaneTilt, Diamond, Guitar, Lightning, Planet, Crown, Trophy, FlyingSaucer, Butterfly, TreasureChest, Fire };
// fill and strokeWidth are kept for callers; Phosphor fill icons use one color.
export function PieceIcon({ piece, size = 15, color = INK }: { piece: Piece | string; size?: number; color?: string; fill?: string; strokeWidth?: number }) {
  if (piece.startsWith(RING)) {
    return (
      <span style={{ width: size, height: size, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: '50%', border: `1.5px solid ${color}` }}>
        <Ph name={pieceOf(piece.slice(RING.length))} size={Math.round(size * 0.66)} color={color} />
      </span>
    );
  }
  const Icon = Object.hasOwn(extras, piece) ? extras[piece as keyof typeof extras] : undefined;
  if (Icon) return <Icon weight="fill" color={color} size={size} />;
  return <Ph name={pieceOf(piece)} size={size} color={color} />;
}

export const textOn = (c: Color) => (DARK_COLORS.has(c) ? '#fff' : INK);

/** The display name of any card. */
export function cardName(id: CardId): string {
  const c = card(id);
  switch (c.kind) {
    case 'property':
      return c.name;
    case 'wild':
      return c.colors === 'any' ? 'Any-color wild' : `${COLOR_LABEL[c.colors[0]!]}/${COLOR_LABEL[c.colors[1]!]} wild`;
    case 'action':
      return c.referenceName;
    case 'rent':
      return 'Rent';
    case 'money':
      return `${c.value}M`;
  }
}

/** Wheel & Deal's own currency mark (Adam picked it, option J): a rounded W with one bar, set before every amount. */
export function WMark({ size = '0.8em' }: { size?: string }) {
  return (
    <svg viewBox="0 0 14 14" style={{ height: size, width: 'auto', marginRight: '0.08em', verticalAlign: '-0.06em', flexShrink: 0, overflow: 'visible' }} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <path d="M1.2 2.5C1.8 7 2.6 11.8 3.9 11.8C5.2 11.8 5.8 5 7 5C8.2 5 8.8 11.8 10.1 11.8C11.4 11.8 12.2 7 12.8 2.5" />
      <path d="M1 7.5H13" strokeWidth="1.2" />
    </svg>
  );
}

/** An amount: mark, number, small M. */
export function Money({ v, m = '0.62em' }: { v: number | string; m?: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', whiteSpace: 'nowrap' }}>
      <WMark />
      {v}
      <span style={{ fontSize: m, marginLeft: '0.03em' }}>M</span>
    </span>
  );
}

/** Text with amounts like "5M" drawn as <Money>. */
export function withMoney(text: string): ReactNode {
  const parts = text.split(/(\d+M)\b/);
  return parts.map((part, i) => (/^\d+M$/.test(part) ? <Money key={i} v={part.slice(0, -1)} m="0.8em" /> : part));
}

/** Every card's header band is the same height (like the real cards); text is sized to fit it. */
export const headerH = (w: number) => Math.round(((w * 112) / 81) * 0.22);
const headerFs = (w: number) => Math.max(7, Math.round(w * 0.1));

function Band({ bg, color, h, fs, children, flip, style }: { bg: string; color: string; h: number; fs: number; children?: ReactNode; flip?: boolean; style?: CSSProperties }) {
  return (
    <div
      style={{
        height: h,
        background: bg,
        color,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        overflow: 'hidden',
        padding: `0 ${Math.round(fs * 0.5)}px`,
        fontSize: fs,
        lineHeight: 1.05,
        fontWeight: 800,
        letterSpacing: '.04em',
        textTransform: 'uppercase',
        ...style,
      }}
    >
      {/* Flip only the label, never the band: a rotated band left hairline seams at its edges on iPhone. */}
      {flip ? <span style={{ display: 'block', transform: 'rotate(180deg)' }}>{children}</span> : children}
    </div>
  );
}

/** A fan of n tiny property cards (color band on top, count on the front card), like the real rent tables. */
function Fan({ n, color, u }: { n: number; color: Color; u: number }) {
  const h = Math.round(u * 1.38);
  const step = u * 0.36;
  const wTot = u + (n - 1) * step + (n > 1 ? u * 0.12 : 0);
  return (
    <span style={{ position: 'relative', display: 'inline-block', width: wTot, height: h + 2, flexShrink: 0 }}>
      {Array.from({ length: n }, (_, k) => {
        const back = n - 1 - k; // 0 = front card
        return (
          <span
            key={k}
            style={{
              position: 'absolute',
              left: wTot - u - back * step,
              top: 1,
              width: u,
              height: h,
              border: `1px solid ${INK}`,
              borderRadius: Math.max(1.5, u * 0.18),
              background: cardBg('#fff', { bg: COLOR_HEX[color], h: Math.round(h * 0.28) }),
              overflow: 'hidden',
              transform: back ? `rotate(${-9 * back}deg)` : undefined,
              transformOrigin: '50% 100%',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <span style={{ height: Math.round(h * 0.28), background: COLOR_HEX[color], borderBottom: `1px solid ${INK}`, flexShrink: 0 }} />
            {!back && (
              <span style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.max(5, u * 0.62), fontWeight: 700, color: INK, lineHeight: 1 }}>{n}</span>
            )}
          </span>
        );
      })}
    </span>
  );
}

function RentLadder({ color, fs, tight }: { color: Color; fs: number; tight?: boolean }) {
  const rent = COLOR_DEFS[color].rent;
  const u = tight ? fs * 1.05 : fs * 1.15;
  return (
    <div style={{ flex: tight ? 1 : undefined, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: tight ? Math.max(1, fs * 0.15) : Math.max(1, fs * (rent.length > 3 ? 0.15 : 0.45)), padding: tight ? `${fs * 0.3}px ${fs * 0.45}px` : `${fs * (rent.length > 3 ? 0.55 : 0.8)}px ${fs * 0.8}px`, fontSize: fs, minWidth: 0 }}>
      {rent.map((r, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: fs * 0.25 }}>
          <Fan n={i + 1} color={color} u={u} />
          <span style={{ flex: 1, minWidth: fs * 0.6, borderBottom: '1.5px dotted #8A8A84', alignSelf: 'center', height: 0 }} />
          <span style={{ fontWeight: 700, color: INK, lineHeight: 1 }}><Money v={r} /></span>
        </div>
      ))}
    </div>
  );
}

function ValueBadge({ v, w, inline }: { v: number; w: number; inline?: boolean }) {
  const d = Math.round(w * 0.2);
  return (
    <div
      style={{
        ...(inline ? {} : { position: 'absolute' as const, left: Math.round(w * 0.06), bottom: Math.round(w * 0.06) }),
        minWidth: d,
        height: d,
        padding: `0 ${Math.round(d * 0.18)}px`,
        borderRadius: d,
        border: `1.5px solid ${INK}`,
        background: '#fff',
        fontSize: Math.round(d * 0.58),
        fontWeight: 800,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Money v={v} />
    </div>
  );
}

export interface HandCardProps {
  id: CardId;
  w?: number;
  faded?: boolean;
  onClick?: () => void;
  style?: CSSProperties;
  /** For wilds on the table: the color it currently counts as goes on top. */
  asColor?: Color;
  showRent?: boolean;
  /** Show the money value badge on property cards (detail sheet). Action and rent cards always show it. */
  showValue?: boolean;
  /** Leave off the rules/help text (win screen). */
  plain?: boolean;
}

/** A full card, as in your hand and in the zoomed card-play popup. 81x112 by default. */
export function HandCard({ id, w = 81, faded, onClick, style, asColor, showRent = true, showValue, plain }: HandCardProps) {
  const h = Math.round((w * 112) / 81);
  const c = card(id);
  const fs = Math.max(8, Math.round(w * 0.12));
  const band = Math.round(h * 0.27);
  const glyph = Math.round(w * 0.34);
  const frame: CSSProperties = {
    width: w,
    height: h,
    borderRadius: Math.max(4, Math.round(w * 0.06)),
    border: `1.5px solid ${INK}`, // faded cards keep the ink border (Adam): the wash alone says "can't pick"; picked = <Tick/> + lift (on the wrapper)
    background: '#fff',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
    // Its own stacking context, so a faded card's wash covers only that card: without it, in a stack
    // each wash also painted over the cards on top of it and lower cards looked more faded (Adam).
    isolation: 'isolate',
    flexShrink: 0,
    cursor: onClick ? 'pointer' : undefined,
    ...style,
  };
  // Faded = an opaque card under a white wash (not opacity), so stacked faded cards never show through each other.
  const wash = faded ? <div style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,.58)', pointerEvents: 'none', zIndex: 5 }} /> : null;
  let body: ReactNode = null;
  if (c.kind === 'action' || c.kind === 'rent') {
    return (
      <div onClick={onClick} style={{ ...frame, background: cardBg(actionTint(id)) }}>
        <ActionFace id={id} w={w} plain={plain} />
        {wash}
      </div>
    );
  }
  if (c.kind === 'money') {
    const inset = Math.max(3, Math.round(w * 0.05));
    const d = Math.round(w * 0.66);
    return (
      <div onClick={onClick} style={{ ...frame, background: cardBg(billTint(c.value)) }}>
        <div style={{ position: 'absolute', inset, border: `1px solid ${INK}`, borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: d, height: d, borderRadius: d, border: `1px solid ${INK}`, background: 'rgba(255,255,255,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(w * (c.value >= 10 ? 0.19 : 0.235)), fontWeight: 800 }}>
            <Money v={c.value} m="0.55em" />
          </div>
        </div>
        <Corners v={c.value} w={w} inset={inset} />
        {wash}
      </div>
    );
  }
  if (c.kind === 'property') {
    body = (
      <>
        <Band bg={COLOR_HEX[c.color]} color={textOn(c.color)} h={headerH(w)} fs={headerFs(w)} style={{ borderBottom: `1.5px solid ${INK}` }}>
          {c.name}
        </Band>
        {showRent && <RentLadder color={c.color} fs={Math.max(7, Math.round(w * 0.095))} />}
      </>
    );
  } else if (c.kind === 'wild') {
    const lfs = headerFs(w);
    const label = (
      <span>
        Property
        <br />
        wild card
      </span>
    );
    if (c.colors === 'any') {
      body = (
        <>
          <Band bg={RAINBOW} color={INK} h={headerH(w)} fs={lfs} style={{ borderBottom: `1.5px solid ${INK}` }} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: fs * 0.4, padding: '0 6px', textAlign: 'center' }}>
            <div style={{ fontSize: fs, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', lineHeight: 1.1 }}>Property<br />wild card</div>
            {w >= 110 && !plain && <div style={{ fontSize: Math.round(w * 0.075), color: '#55554F', lineHeight: 1.25 }}>Any color. Must sit with a property: left alone, it's discarded.</div>}
          </div>
          <Band bg={RAINBOW} color={INK} h={headerH(w)} fs={lfs} style={{ borderTop: `1.5px solid ${INK}` }} />
        </>
      );
    } else {
      const [a, b] = asColor && c.colors[1] === asColor ? [c.colors[1], c.colors[0]] : [c.colors[0], c.colors[1]];
      const ladder = showRent && w >= 78;
      const lfs2 = Math.max(6.5, w * 0.08);
      // Like the real card: top band, the two rent tables side by side (the second one upside down), bottom band flipped.
      body = (
        <>
          <Band bg={COLOR_HEX[a!]} color={textOn(a!)} h={headerH(w)} fs={lfs} style={{ borderBottom: `1.5px solid ${INK}` }}>
            {label}
          </Band>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden', background: '#fff' }}>
            {ladder && (
              <>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', transform: 'rotate(180deg)' }}>
                  <RentLadder color={b!} fs={lfs2} tight />
                </div>
                <div style={{ flex: 1, minWidth: 0, display: 'flex' }}>
                  <RentLadder color={a!} fs={lfs2} tight />
                </div>
              </>
            )}
          </div>
          <Band bg={COLOR_HEX[b!]} color={textOn(b!)} h={headerH(w)} fs={lfs} flip style={{ borderTop: `1.5px solid ${INK}` }}>
            {label}
          </Band>
        </>
      );
    }
  }
  const propValue = showValue && (c.kind === 'property' || c.kind === 'wild') && c.value > 0;
  let bg = '#fff';
  if (c.kind === 'property') bg = cardBg('#fff', { bg: COLOR_HEX[c.color], h: headerH(w) });
  else if (c.kind === 'wild') {
    const [a, b] = c.colors === 'any' ? [RAINBOW, RAINBOW] : (asColor && c.colors[1] === asColor ? [c.colors[1], c.colors[0]] : c.colors).map((x) => COLOR_HEX[x!]);
    bg = cardBg('#fff', { bg: a!, h: headerH(w) }, { bg: b!, h: headerH(w) });
  }
  return (
    <div onClick={onClick} style={{ ...frame, background: bg }}>
      {body}
      {propValue && <ValueBadge v={c.value} w={w} />}
      {wash}
    </div>
  );
}

function Corners({ v, w, inset }: { v: number; w: number; inset: number }) {
  const o = inset - Math.round(w * 0.03);
  return (
    <>
      <div style={{ position: 'absolute', left: o, top: o, transform: 'scale(0.8)', transformOrigin: 'top left' }}>
        <ValueBadge v={v} w={w} inline />
      </div>
      <div style={{ position: 'absolute', right: o, bottom: o, transform: 'scale(0.8)', transformOrigin: 'bottom right' }}>
        <div style={{ transform: 'rotate(180deg)' }}>
          <ValueBadge v={v} w={w} inline />
        </div>
      </div>
    </>
  );
}

const CIRCLE_NAME: Record<string, string> = {
  passGo: 'PASS GO',
  dealBreaker: 'DEAL BREAKER',
  justSayNo: 'JUST SAY NO!',
  slyDeal: 'SLY DEAL',
  forcedDeal: 'FORCED DEAL',
  debtCollector: 'DEBT COLLECTOR',
  birthday: "IT'S MY BIRTHDAY",
  doubleRent: 'DOUBLE THE RENT!',
  house: 'HOUSE',
  hotel: 'HOTEL',
};

const EFFECT: Record<string, string> = {
  passGo: 'Draw 2 extra cards.',
  dealBreaker: 'Steal a full set of properties, buildings and all.',
  justSayNo: 'Cancel an action played against you.',
  slyDeal: "Steal a property that isn't part of a full set.",
  forcedDeal: "Swap a property with another player's. Not from a full set.",
  debtCollector: 'Make one player pay you 5M.',
  birthday: 'Every player pays you 2M.',
  doubleRent: 'Play with a rent card to double it.',
  house: 'Add to a full set: +3M rent. Not rail or utility.',
  hotel: 'Add to a full set with a house: +4M rent. Not rail or utility.',
};

const RAINBOW_RING = `conic-gradient(${['#7B3F2A', '#AEDBF0', '#C2187A', '#E8892B', '#D7262E', '#F5E12E', '#1F9A4C', '#1E4C9A', '#1A1A1A', '#C6E3BE']
  .map((c, i) => `${c} ${i * 36}deg ${(i + 1) * 36}deg`)
  .join(',')})`;

/** Action and rent cards, after the real deck's layout: tinted by value, framed, "ACTION CARD",
 *  a big circle with the name, the effect underneath (on big cards), value in two corners. */
/** Action cards are tinted like the bill of their value, except where the real deck differs (Adam's reference photo). */
const TINT_OVERRIDE: Record<string, number> = { debtCollector: 5 };
const actionTint = (id: CardId) => {
  const c = card(id);
  return billTint(c.kind === 'action' ? (TINT_OVERRIDE[c.action] ?? c.value) : c.value);
};

export function ActionFace({ id, w, plain }: { id: CardId; w: number; plain?: boolean }) {
  const c = card(id);
  if (c.kind !== 'action' && c.kind !== 'rent') return null;
  const inset = Math.max(3, Math.round(w * 0.05));
  const d = Math.round(w * 0.7);
  const big = w >= 120;
  const ring = Math.max(5, Math.round(d * 0.17));
  let circle: ReactNode;
  let effect: string;
  if (c.kind === 'rent') {
    const bg = c.colors === 'any' ? RAINBOW_RING : `linear-gradient(180deg, ${COLOR_HEX[c.colors[0]!]} 50%, ${COLOR_HEX[c.colors[1]!]} 50%)`;
    circle = (
      <div style={{ width: d, height: d, borderRadius: d, background: bg, border: `${big ? 3 : 1.5}px solid ${INK}`, padding: ring, display: 'flex' }}>
        <div style={{ flex: 1, borderRadius: d, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(d * 0.2), fontWeight: 800, letterSpacing: '.02em' }}>RENT</div>
      </div>
    );
    effect = c.colors === 'any' ? 'One player pays you rent for one of your sets.' : 'Everyone pays you rent for one of your sets in these colors.';
  } else {
    const a = c.action;
    const name = CIRCLE_NAME[a] ?? c.referenceName.toUpperCase();
    const icon =
      a === 'house' || a === 'hotel' ? (
        <span style={{ display: 'flex' }} dangerouslySetInnerHTML={{ __html: (a === 'house' ? HOUSE_SVG : HOTEL_SVG)(Math.round(d * 0.4)) }} />
      ) : a === 'passGo' || a === 'birthday' ? (
        <Ph name={a} size={Math.round(d * 0.3)} color={a === 'passGo' ? '#D7262E' : INK} />
      ) : null;
    const long = name.length > 10;
    circle = (
      <div style={{ width: d, height: d, borderRadius: d, background: '#fff', border: `${big ? 3 : 1.5}px solid ${INK}`, display: 'flex', flexDirection: icon && a === 'passGo' ? 'column-reverse' : 'column', alignItems: 'center', justifyContent: 'center', gap: Math.round(d * 0.03), padding: Math.round(d * 0.1), textAlign: 'center' }}>
        {icon}
        <span style={{ fontSize: Math.round(d * (icon ? (long ? 0.12 : 0.17) : long ? 0.15 : 0.2)), fontWeight: 800, lineHeight: 1.02, letterSpacing: '.01em' }}>{name}</span>
      </div>
    );
    effect = EFFECT[a] ?? '';
  }
  return (
    <div style={{ position: 'absolute', inset: 0, background: actionTint(id) }}>
      <div style={{ position: 'absolute', inset, border: `1px solid ${INK}`, borderRadius: 3, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: big ? 'flex-start' : 'center', paddingTop: big ? Math.round(w * 0.06) : 0 }}>
        {/* Small cards: the header sits on top and the circle is centered on the card. */}
        <div style={{ fontSize: Math.max(5, w * 0.068), fontWeight: 800, letterSpacing: '.06em', marginBottom: Math.round(w * 0.035), whiteSpace: 'nowrap', ...(big ? {} : { position: 'absolute', top: Math.round(w * 0.06), right: Math.round(w * 0.06) }) }}>ACTION CARD</div>
        {circle}
        {big && !plain && (
          <div style={{ fontSize: Math.round(w * 0.058), fontWeight: 500, textAlign: 'center', lineHeight: 1.2, padding: `${Math.round(w * 0.04)}px ${Math.round(w * 0.2)}px 0` }}>{withMoney(effect)}</div>
        )}
      </div>
      <Corners v={c.value} w={w} inset={inset} />
    </div>
  );
}

// ---------- board pieces ----------

export const MINI_W = 34;
export const MINI_H = 47;
export const MINI_REVEAL = 14;

/** A small card on the board. Bands only; the name is in the detail sheet. */
export function MiniCard({ id, color }: { id: CardId; color: Color }) {
  const c = card(id);
  const base: CSSProperties = {
    width: MINI_W,
    height: MINI_H,
    borderRadius: 4,
    border: `1.5px solid ${INK}`,
    background: '#fff',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
  };
  if (c.kind === 'action') {
    return (
      <div style={{ ...base, background: cardBg(CREAM), justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 5 }} dangerouslySetInnerHTML={{ __html: (c.action === 'hotel' ? HOTEL_SVG : HOUSE_SVG)(18) }} />
    );
  }
  let top = COLOR_HEX[color];
  let bottom: string | null = null;
  if (c.kind === 'wild') {
    if (c.colors === 'any') top = RAINBOW;
    else bottom = COLOR_HEX[c.colors.find((x) => x !== color) ?? color];
  }
  return (
    <div style={{ ...base, background: cardBg('#fff', { bg: top, h: 9 }, bottom ? { bg: bottom, h: 7 } : undefined) }}>
      <div style={{ height: 9, background: top, borderBottom: `1.5px solid ${INK}`, flexShrink: 0 }} />
      <div style={{ flex: 1 }} />
      {bottom && <div style={{ height: 7, background: bottom, borderTop: `1.5px solid ${INK}` }} />}
    </div>
  );
}

/**
 * The "picked" mark (Adam picked option C, design/selection/selection-options.png): a yellow check badge
 * at the top-right corner of whatever is picked, which also lifts a little (.isPicked). Replaces the black outline.
 * Put it inside a positioned wrapper (the slot, pile, set or hand cell), not inside the card (cards clip).
 */
export function Tick() {
  return (
    <span className="tick" aria-label="Picked">
      <svg viewBox="0 0 256 256" width="14" height="14" aria-hidden>
        <path d="M40 136l56 56L216 72" fill="none" stroke={INK} strokeWidth="30" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** A banknote: rectangle with an inner frame and the value. */
export function Bill({ v, w = 44, h = 26, fs = 12, faded, style }: { v: number; w?: number; h?: number; fs?: number; faded?: boolean; style?: CSSProperties }) {
  return (
    <div
      style={{
        width: w,
        height: h,
        borderRadius: 3,
        background: billTint(v),
        border: `1.5px solid ${INK}`,
        padding: 3,
        display: 'flex',
        opacity: faded ? 0.4 : 1,
        flexShrink: 0,
        ...style,
      }}
    >
      <div style={{ flex: 1, border: `1px solid ${INK}`, borderRadius: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: v >= 10 ? Math.round(fs * 0.84) : fs, fontWeight: 800 }}><Money v={v} /></div>
    </div>
  );
}

export function colorLabel(c: Color) {
  return COLOR_LABEL[c];
}
