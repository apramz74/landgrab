import { useState } from 'react';
import { card, colorsOf, type CardId, type PropertySet, type PublicPlayer } from '@landgrab/engine';
import type { Seat } from '../game/store';
import { Bill, HandCard, MiniCard, Ph, PieceIcon, Tick, headerH } from './cards';

/** Money in the bank grouped by value, biggest first: [value, ids]. Banked action cards are not here (see bankedCards). */
export function bankGroups(bank: CardId[]): [number, CardId[]][] {
  const by = new Map<number, CardId[]>();
  for (const c of bank) {
    if (card(c).kind !== 'money') continue;
    const v = card(c).value;
    by.set(v, [...(by.get(v) ?? []), c]);
  }
  return [...by.entries()].sort((a, b) => b[0] - a[0]);
}

/** Action and rent cards played as money: they stay themselves in the bank, shown sideways (Adam). */
export function bankedCards(bank: CardId[]): CardId[] {
  return bank.filter((c) => card(c).kind !== 'money');
}

/** A card turned sideways, like a card banked on a real table. `h` is its height on screen (the card's width). */
export function Sideways({ id, h, selected, faded, onClick, style }: { id: CardId; h: number; selected?: boolean; faded?: boolean; onClick?: () => void; style?: React.CSSProperties }) {
  const w = Math.round((h * 112) / 81);
  return (
    <div onClick={onClick} className={selected ? 'isPicked' : undefined} style={{ position: 'relative', width: w, height: h, flex: 'none', cursor: onClick ? 'pointer' : undefined, ...style }}>
      <div style={{ position: 'absolute', left: (w - h) / 2, top: (h - w) / 2, transform: 'rotate(-90deg)' }}>
        <HandCard id={id} w={h} faded={faded} />
      </div>
      {selected && <Tick />}
    </div>
  );
}

export function Dots() {
  return (
    <span className="dots">
      <i />
      <i />
      <i />
    </span>
  );
}

function Pile({ v, n }: { v: number; n: number }) {
  const off = 5;
  return (
    <div style={{ position: 'relative', width: 44, height: 26 + off * (n - 1) }}>
      {Array.from({ length: n }, (_, i) => (
        <Bill key={i} v={v} style={{ position: 'absolute', left: 0, top: (n - 1 - i) * off, zIndex: i }} />
      ))}
    </div>
  );
}

import { band, Chip } from './Accounts';
export function PlayerRow({ p, seat, turn, deciding, onTap }: { p: PublicPlayer; seat: Seat; turn: boolean; deciding: boolean; onTap: () => void }) {
  const groups = bankGroups(p.bank);
  return (
    <div className={`row${turn ? ' turn' : ''}`} onClick={onTap}>
      <div className="tab" style={band(seat.rank)} data-seat-tab={p.id}>
        <PieceIcon piece={seat.piece} color={turn ? '#fff' : '#1A1A1A'} fill={turn ? '#1A1A1A' : '#fff'} />
        {seat.name}
        {seat.offline && <Ph name="wifiSlash" size={13} color={turn ? '#fff' : '#8A8A84'} />}
        {deciding && <Dots />}
      </div>
      <div className="rowBody">
        <div className="tableau">
          {p.sets.map((s) => (
            <div className="column" key={s.id}>
              {s.cards.map((c) => (
                <MiniCard key={c} id={c} color={s.color} />
              ))}
              {s.house && <MiniCard id={s.house} color={s.color} />}
              {s.hotel && <MiniCard id={s.hotel} color={s.color} />}
            </div>
          ))}
          {p.toPlace.length > 0 && (
            <div className="column unplaced">
              {p.toPlace.map((c) => (
                <MiniCard key={c} id={c} color={colorsOf(c)[0]!} />
              ))}
            </div>
          )}
          {p.looseBuildings.length > 0 && (
            <div className="column unplaced">
              {p.looseBuildings.map((c) => (
                <MiniCard key={c} id={c} color="brown" />
              ))}
            </div>
          )}
        </div>
        <div className="bankCol">
          {p.bank.length === 0 ? <div className="emptyBill" /> : groups.map(([v, cs]) => <Pile key={v} v={v} n={cs.length} />)}
          {bankedCards(p.bank).map((c) => (
            <Sideways key={c} id={c} h={34} />
          ))}
        </div>
      </div>
    </div>
  );
}


/**
 * Detailed board view (layout B, Adam): a rail with one tab per player, and a spotlight that shows
 * the chosen player's table with cards at the same size as your hand.
 */
/** Voice chat marks for the rail: who is in voice (live or muted) and who is talking. */
export interface RailVoice {
  inVoice: ReadonlyMap<string, 'on' | 'muted'>;
  talking: ReadonlySet<string>;
}

export function Rail({ players, seatOf, current, selected, deciding, onSelect, voice }: { players: PublicPlayer[]; seatOf: (id: string) => Seat; current: string; selected: string; deciding: Set<string>; onSelect: (id: string) => void; voice?: RailVoice }) {
  return (
    <div className={`rail${voice ? ' withMic' : ''}${players.length > 5 ? ' twoRows' : ''}`}>
      {players.map((p) => {
        const seat = seatOf(p.id);
        const turn = p.id === current;
        const v = voice?.inVoice.get(p.id);
        const talking = !!v && v === 'on' && !!voice?.talking.has(p.id);
        return (
          <button key={p.id} style={band(seat.rank)} data-seat-tab={p.id} className={`railTab${turn ? ' turn' : ''}${p.id === selected ? ' sel' : ''}${talking ? ' talk' : ''}`} onClick={() => onSelect(p.id)}>
            <span className="rn">
              <PieceIcon piece={seat.piece} size={13} color={turn ? '#fff' : '#1A1A1A'} fill={turn ? '#1A1A1A' : '#fff'} />
              {seat.name}
              {seat.offline && <Ph name="wifiSlash" size={12} color={turn ? '#fff' : '#8A8A84'} />}
              {deciding.has(p.id) && <Dots />}
            </span>
            {v && (
              <span className={`vBadge${talking ? ' talk' : ''}`} aria-label={v === 'muted' ? 'In voice, muted' : 'In voice'}>
                <MicIcon size={9} color={talking ? '#fff' : '#1A1A1A'} muted={v === 'muted'} />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** A microphone; `muted` adds the red slash. */
export function MicIcon({ size, color, muted = false }: { size: number; color: string; muted?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={size < 12 ? 3 : 2.4} strokeLinecap="round" style={{ display: 'block', flexShrink: 0 }}>
      <rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill={muted ? 'none' : color} />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3.5" />
      {muted && <path d="M3.5 3.5l17 17" stroke="#D7262E" strokeWidth={size < 12 ? 3.4 : 2.6} />}
    </svg>
  );
}

/** Round button on a wild you can move to another set. */
export function FlipButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="flip"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label="Move this wild"
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#1A1A1A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" />
        <path d="M4 3.5V8h4.5" />
        <path d="M4 13a8 8 0 0 0 14.5 4.5L20 16" />
        <path d="M20 20.5V16h-4.5" />
      </svg>
    </button>
  );
}

/** One player's table in the detailed board. Sets start stacked; tapping a set fans it out in place
 * (and back), like the detailed asset view (Adam). Your own movable wilds get a flip button when open. */
export function Spotlight({
  p, seat, cw, canFlip, onFlip, onView, hidden, settling,
}: {
  p: PublicPlayer; seat: Seat; cw: number; canFlip?: (id: CardId) => boolean; onFlip?: (id: CardId) => void;
  /** Cards still flying in from the hand: kept invisible until they land. */
  hidden?: ReadonlySet<CardId>;
  /** Cards that just landed: they settle in. */
  settling?: ReadonlySet<CardId>;
  /** Zoom one card up to read it. */
  onView?: (id: CardId, color?: PropertySet['color']) => void;
}) {
  const ch = Math.round((cw * 112) / 81);
  const reveal = headerH(cw) + 2;
  const groups = bankGroups(p.bank);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  // Stacked set: tap spreads it. Spread set (or a lone card): tap a card to zoom it; the STACK tab folds it back.
  const column = (key: string, ids: CardId[], color?: PropertySet['color'], faded?: boolean) => {
    const stackable = ids.length > 1;
    const isOpen = open.has(key);
    return (
      <div key={key} className={`spotCol stackCol${isOpen ? ' open' : ''}`} onClick={stackable && !isOpen ? () => toggle(key) : undefined} style={{ cursor: 'pointer' }}>
        {ids.map((c, i) => (
          <div
            key={c}
            className={`slot${arrive(c).className ? ' settle' : ''}`}
            style={{ ...(i ? { marginTop: isOpen ? 8 : reveal - ch } : {}), ...arrive(c).style }}
            onClick={
              !stackable || isOpen
                ? (e) => {
                    e.stopPropagation();
                    onView?.(c, color);
                  }
                : undefined
            }
          >
            <HandCard id={c} w={cw} asColor={color} faded={faded} />
            {(isOpen || !stackable) && canFlip?.(c) && onFlip && <FlipButton onClick={() => onFlip(c)} />}
          </div>
        ))}
        {stackable && isOpen && (
          <button
            className="stackTab"
            onClick={(e) => {
              e.stopPropagation();
              toggle(key);
            }}
          >
            Stack
          </button>
        )}
      </div>
    );
  };
  const arrive = (c: CardId): { className?: string; style?: React.CSSProperties } =>
    hidden?.has(c) ? { style: { visibility: 'hidden' } } : settling?.has(c) ? { className: 'settle' } : {};
  // Bills share the width but never grow past a set size.
  const billW = Math.min(104, Math.floor((cw * 4 + 24 - 8 * Math.max(0, groups.length - 1)) / Math.max(1, groups.length)));
  return (
    <div className="spot">
      <div className="spotHead">
        <PieceIcon piece={seat.piece} size={18} />
        {seat.name} {!!seat.rank && <Chip rank={seat.rank} />}
      </div>
      <div className="spotGrid" style={{ gridTemplateColumns: `repeat(4, ${cw}px)` }}>
        {p.sets.map((s) => column(s.id, [...s.cards, ...(s.house ? [s.house] : []), ...(s.hotel ? [s.hotel] : [])], s.color))}
        {p.toPlace.length > 0 && column('place', p.toPlace, undefined, true)}
        {p.looseBuildings.length > 0 && column('loose', p.looseBuildings, undefined, true)}
      </div>
      {p.sets.length + p.toPlace.length + p.looseBuildings.length + p.bank.length === 0 && <FlatBroke />}
      {p.bank.length > 0 && (
        <div className="spotBank">
          {groups.map(([v, cs]) => (
            <div key={v} style={{ position: 'relative', width: billW, height: 44 + 6 * (cs.length - 1) }}>
              {cs.map((c, i) => (
                <div key={c} className={arrive(c).className} style={{ position: 'absolute', left: 0, top: (cs.length - 1 - i) * 6, zIndex: i, ...arrive(c).style }}>
                  <Bill v={v} w={billW} h={44} fs={18} />
                </div>
              ))}
            </div>
          ))}
          {bankedCards(p.bank).map((c) => (
            <div key={c} className={arrive(c).className} style={arrive(c).style}>
              <Sideways id={c} h={cw} onClick={onView ? () => onView(c) : undefined} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Empty state for a player with no properties and no cash (Adam picked "flat broke"). */
export function FlatBroke({ big }: { big?: boolean } = {}) {
  return (
    <div className={big ? 'flatBroke big' : 'flatBroke'}>
      <svg width={big ? 200 : 100} height={big ? 140 : 70} viewBox="30 10 200 150" fill="none" stroke="#1A1A1A" strokeWidth="2.6" strokeLinecap="round">
        <rect x="50" y="70" width="160" height="84" rx="6" stroke="#8A8A84" strokeDasharray="6 5" />
        <rect x="60" y="80" width="140" height="64" rx="3" stroke="#B5B5AE" strokeDasharray="3 4" />
        <g transform="translate(92 98) scale(2.1)" stroke="#B5B5AE" strokeWidth="1.7">
          <path d="M1.2 2.5C1.8 7 2.6 11.8 3.9 11.8C5.2 11.8 5.8 5 7 5C8.2 5 8.8 11.8 10.1 11.8C11.4 11.8 12.2 7 12.8 2.5" />
          <path d="M1 7.5H13" strokeWidth="1.2" />
        </g>
        <text x="143" y="126" textAnchor="middle" fontFamily="Jost" fontWeight="800" fontSize="34" fill="#B5B5AE" stroke="none">
          0<tspan fontSize="20">M</tspan>
        </text>
        <path d="M150 72 C160 55 170 50 178 38" stroke="#8A8A84" strokeDasharray="2 4" />
        <g transform="translate(186 30) rotate(-20)">
          <ellipse rx="3" ry="8" fill="#1A1A1A" />
          <path d="M-2 -4 C-16 -16 -20 2 -3 2 M2 -4 C16 -16 20 2 3 2" fill="#fff" />
        </g>
      </svg>
      <b>Flat broke</b>
    </div>
  );
}
