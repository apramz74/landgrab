// Card drawings: hand cards, board mini cards, bills and detail-sheet cards.
import type { CSSProperties, ReactNode } from 'react';
import { COLOR_DEFS, card, type CardId, type Color } from '@landgrab/engine';
import {
  BILL_TINT,
  COLOR_HEX,
  COLOR_LABEL,
  CREAM,
  DARK_COLORS,
  GLYPHS,
  HOTEL_SVG,
  HOUSE_SVG,
  INK,
  PIECES,
  RAINBOW,
  billTint,
  type Piece,
} from '../theme';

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

export function PieceIcon({ piece, size = 15, color = INK, fill = '#fff', strokeWidth = 2 }: { piece: Piece; size?: number; color?: string; fill?: string; strokeWidth?: number }) {
  return <Svg markup={PIECES[piece]} size={size} color={color} fill={fill} strokeWidth={strokeWidth} />;
}

const textOn = (c: Color) => (DARK_COLORS.has(c) ? '#fff' : INK);

/** The display name of any card. */
export function cardName(id: CardId): string {
  const c = card(id);
  switch (c.kind) {
    case 'property':
      return c.name;
    case 'wild':
      return 'Wild';
    case 'action':
      return c.referenceName;
    case 'rent':
      return 'Rent';
    case 'money':
      return `${c.value}M`;
  }
}

function Band({ bg, color, h, fs, children, flip, style }: { bg: string; color: string; h: number; fs: number; children?: ReactNode; flip?: boolean; style?: CSSProperties }) {
  return (
    <div
      style={{
        height: h,
        background: bg,
        color,
        flexShrink: 0,
        display: 'flex',
        alignItems: flip ? 'flex-end' : 'flex-start',
        padding: `${Math.round(fs * 0.55)}px ${Math.round(fs * 0.8)}px`,
        fontSize: fs,
        lineHeight: 1.1,
        fontWeight: 800,
        letterSpacing: '.06em',
        textTransform: 'uppercase',
        transform: flip ? 'rotate(180deg)' : undefined,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function RentLadder({ color, fs }: { color: Color; fs: number }) {
  const rent = COLOR_DEFS[color].rent;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: Math.max(1, fs * 0.25), padding: `${fs * 0.7}px ${fs * 0.8}px`, fontSize: fs, fontWeight: 500, color: '#55554F' }}>
      {rent.map((r, i) => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ display: 'flex', gap: Math.max(1, fs * 0.2) }}>
            {Array.from({ length: i + 1 }, (_, k) => (
              <span key={k} style={{ width: fs * 0.5, height: fs * 0.7, border: `1px solid #8A8A84`, borderRadius: 1, display: 'inline-block' }} />
            ))}
          </span>
          <span style={{ fontWeight: 700, color: INK }}>{r}<span style={{ fontSize: '0.62em', marginLeft: '0.03em' }}>M</span></span>
        </div>
      ))}
    </div>
  );
}

function ValueBadge({ v, w }: { v: number; w: number }) {
  const d = Math.round(w * 0.2);
  return (
    <div
      style={{
        position: 'absolute',
        left: Math.round(w * 0.06),
        bottom: Math.round(w * 0.06),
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
      {v}
      <span style={{ fontSize: '0.62em', marginLeft: '0.03em' }}>M</span>
    </div>
  );
}

export interface HandCardProps {
  id: CardId;
  w?: number;
  selected?: boolean;
  faded?: boolean;
  onClick?: () => void;
  style?: CSSProperties;
  /** For wilds on the table: the color it currently counts as goes on top. */
  asColor?: Color;
  showRent?: boolean;
  /** Show the money value badge on property cards (detail sheet). Action and rent cards always show it. */
  showValue?: boolean;
}

/** A full card, as in your hand and in the zoomed card-play popup. 81x112 by default. */
export function HandCard({ id, w = 81, selected, faded, onClick, style, asColor, showRent = true, showValue }: HandCardProps) {
  const h = Math.round((w * 112) / 81);
  const c = card(id);
  const fs = Math.max(8, Math.round(w * 0.12));
  const band = Math.round(h * 0.27);
  const glyph = Math.round(w * 0.34);
  const frame: CSSProperties = {
    width: w,
    height: h,
    borderRadius: Math.max(4, Math.round(w * 0.06)),
    border: `${selected ? 3 : 1.5}px solid ${faded ? '#BDBDB8' : INK}`,
    background: '#fff',
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
    flexShrink: 0,
    opacity: faded ? 0.45 : 1,
    cursor: onClick ? 'pointer' : undefined,
    ...style,
  };
  let body: ReactNode = null;
  if (c.kind === 'money') {
    return (
      <div onClick={onClick} style={{ ...frame, background: BILL_TINT[c.value], padding: Math.round(w * 0.06) }}>
        <div style={{ flex: 1, border: `1px solid ${INK}`, borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(w * 0.42), fontWeight: 800 }}>
          {c.value}
          <span style={{ fontSize: '0.62em', marginLeft: '0.03em' }}>M</span>
        </div>
      </div>
    );
  }
  if (c.kind === 'property') {
    body = (
      <>
        <Band bg={COLOR_HEX[c.color]} color={textOn(c.color)} h={band} fs={fs} style={{ borderBottom: `1.5px solid ${INK}` }}>
          {c.name}
        </Band>
        {showRent && <RentLadder color={c.color} fs={Math.max(7, Math.round(w * 0.095))} />}
      </>
    );
  } else if (c.kind === 'wild') {
    if (c.colors === 'any') {
      body = (
        <>
          <div style={{ height: band * 0.9, background: RAINBOW, borderBottom: `1.5px solid ${INK}` }} />
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: fs * 1.15, fontWeight: 800, letterSpacing: '.08em' }}>WILD</div>
          <div style={{ height: band * 0.9, background: RAINBOW, borderTop: `1.5px solid ${INK}` }} />
        </>
      );
    } else {
      const [a, b] = asColor && c.colors[1] === asColor ? [c.colors[1], c.colors[0]] : [c.colors[0], c.colors[1]];
      body = (
        <>
          <Band bg={COLOR_HEX[a!]} color={textOn(a!)} h={band} fs={fs} style={{ borderBottom: `1.5px solid ${INK}` }}>
            Wild
          </Band>
          <div style={{ flex: 1 }} />
          <Band bg={COLOR_HEX[b!]} color={textOn(b!)} h={band} fs={fs} flip style={{ borderBottom: `1.5px solid ${INK}` }}>
            Wild
          </Band>
        </>
      );
    }
  } else if (c.kind === 'rent') {
    const d = Math.round(w * 0.3);
    const dots =
      c.colors === 'any' ? (
        <div style={{ width: d * 1.2, height: d * 1.2, borderRadius: d, background: `conic-gradient(${['#7B3F2A', '#AEDBF0', '#C2187A', '#E8892B', '#D7262E', '#F5E12E', '#1F9A4C', '#1E4C9A', '#1A1A1A', '#C6E3BE', '#7B3F2A'].join(',')})`, border: `1.5px solid ${INK}` }} />
      ) : (
        <div style={{ display: 'flex' }}>
          {c.colors.map((col, i) => (
            <div key={col} style={{ width: d, height: d, borderRadius: d, background: COLOR_HEX[col], border: `1.5px solid ${INK}`, marginLeft: i ? -d * 0.3 : 0 }} />
          ))}
        </div>
      );
    body = (
      <>
        <Band bg={INK} color="#fff" h={band} fs={fs}>
          Rent
        </Band>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{dots}</div>
        <ValueBadge v={c.value} w={w} />
      </>
    );
  } else if (c.kind === 'action') {
    const building = c.action === 'house' || c.action === 'hotel';
    const icon =
      c.action === 'house' ? (
        <span dangerouslySetInnerHTML={{ __html: HOUSE_SVG(glyph * 1.2) }} />
      ) : c.action === 'hotel' ? (
        <span dangerouslySetInnerHTML={{ __html: HOTEL_SVG(glyph * 1.2) }} />
      ) : c.action === 'doubleRent' ? (
        <span style={{ fontSize: glyph * 0.95, fontWeight: 800 }}>×2</span>
      ) : (
        <Svg markup={GLYPHS[c.action] ?? ''} size={glyph} strokeWidth={1.8} />
      );
    body = (
      <>
        <Band bg={building ? CREAM : INK} color={building ? INK : '#fff'} h={band} fs={fs} style={building ? { borderBottom: `1.5px solid ${INK}` } : undefined}>
          {c.referenceName}
        </Band>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: building ? CREAM : '#fff', paddingBottom: w * 0.08 }}>{icon}</div>
        <ValueBadge v={c.value} w={w} />
      </>
    );
  }
  const propValue = showValue && (c.kind === 'property' || c.kind === 'wild') && c.value > 0;
  return (
    <div onClick={onClick} style={frame}>
      {body}
      {propValue && <ValueBadge v={c.value} w={w} />}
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
      <div style={{ ...base, background: CREAM, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 5 }} dangerouslySetInnerHTML={{ __html: (c.action === 'hotel' ? HOTEL_SVG : HOUSE_SVG)(18) }} />
    );
  }
  let top = COLOR_HEX[color];
  let bottom: string | null = null;
  if (c.kind === 'wild') {
    if (c.colors === 'any') top = RAINBOW;
    else bottom = COLOR_HEX[c.colors.find((x) => x !== color) ?? color];
  }
  return (
    <div style={base}>
      <div style={{ height: 9, background: top, borderBottom: `1.5px solid ${INK}`, flexShrink: 0 }} />
      <div style={{ flex: 1 }} />
      {bottom && <div style={{ height: 7, background: bottom, borderTop: `1.5px solid ${INK}` }} />}
    </div>
  );
}

/** A banknote: rectangle with an inner frame and the value. */
export function Bill({ v, w = 44, h = 26, fs = 12, outline, faded, style }: { v: number; w?: number; h?: number; fs?: number; outline?: boolean; faded?: boolean; style?: CSSProperties }) {
  return (
    <div
      style={{
        width: w,
        height: h,
        borderRadius: 3,
        background: billTint(v),
        border: `${outline ? 3 : 1.5}px solid ${INK}`,
        padding: outline ? 1.5 : 3,
        display: 'flex',
        opacity: faded ? 0.4 : 1,
        flexShrink: 0,
        ...style,
      }}
    >
      <div style={{ flex: 1, border: `1px solid ${INK}`, borderRadius: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: fs, fontWeight: 800 }}>{v}<span style={{ fontSize: '0.62em', marginLeft: '0.03em' }}>M</span></div>
    </div>
  );
}

export function colorLabel(c: Color) {
  return COLOR_LABEL[c];
}
