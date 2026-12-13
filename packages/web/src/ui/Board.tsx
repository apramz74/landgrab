import { card, colorsOf, type CardId, type PublicPlayer } from '@landgrab/engine';
import type { Seat } from '../game/store';
import { Bill, HandCard, MiniCard, Ph, PieceIcon, headerH } from './cards';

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
export function Sideways({ id, h, selected, onClick, style }: { id: CardId; h: number; selected?: boolean; onClick?: () => void; style?: React.CSSProperties }) {
  const w = Math.round((h * 112) / 81);
  return (
    <div onClick={onClick} style={{ position: 'relative', width: w, height: h, flex: 'none', cursor: onClick ? 'pointer' : undefined, ...style }}>
      <div style={{ position: 'absolute', left: (w - h) / 2, top: (h - w) / 2, transform: 'rotate(-90deg)' }}>
        <HandCard id={id} w={h} selected={selected} />
      </div>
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

export function PlayerRow({ p, seat, turn, deciding, onTap }: { p: PublicPlayer; seat: Seat; turn: boolean; deciding: boolean; onTap: () => void }) {
  const groups = bankGroups(p.bank);
  return (
    <div className={`row${turn ? ' turn' : ''}`} onClick={onTap}>
      <div className="tab">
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
            <Sideways key={c} id={c} h={26} />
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
export function Rail({ players, seatOf, current, selected, deciding, onSelect }: { players: PublicPlayer[]; seatOf: (id: string) => Seat; current: string; selected: string; deciding: Set<string>; onSelect: (id: string) => void }) {
  return (
    <div className="rail">
      {players.map((p) => {
        const seat = seatOf(p.id);
        const turn = p.id === current;
        return (
          <button key={p.id} className={`railTab${turn ? ' turn' : ''}${p.id === selected ? ' sel' : ''}`} onClick={() => onSelect(p.id)}>
            <span className="rn">
              <PieceIcon piece={seat.piece} size={13} color={turn ? '#fff' : '#1A1A1A'} fill={turn ? '#1A1A1A' : '#fff'} />
              {seat.name}
              {seat.offline && <Ph name="wifiSlash" size={12} color={turn ? '#fff' : '#8A8A84'} />}
              {deciding.has(p.id) && <Dots />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Spotlight({ p, seat, cw, onTap }: { p: PublicPlayer; seat: Seat; cw: number; onTap: () => void }) {
  const ch = Math.round((cw * 112) / 81);
  const reveal = headerH(cw) + 2;
  const groups = bankGroups(p.bank);
  const column = (key: string, ids: CardId[], color?: Parameters<typeof HandCard>[0]['asColor'], faded?: boolean) => (
    <div key={key} className="spotCol">
      {ids.map((c, i) => (
        <HandCard key={c} id={c} w={cw} asColor={color} faded={faded} style={i ? { marginTop: reveal - ch } : undefined} />
      ))}
    </div>
  );
  // Bills share the width but never grow past a set size.
  const nBanked = bankedCards(p.bank).length; // each lies sideways, 61px wide
  const nItems = groups.length + nBanked;
  const billW = Math.min(104, Math.floor((cw * 4 + 24 - 8 * Math.max(0, nItems - 1) - 61 * nBanked) / Math.max(1, groups.length)));
  return (
    <div className="spot" onClick={onTap}>
      <div className="spotHead">
        <PieceIcon piece={seat.piece} size={18} />
        {seat.name}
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
                <Bill key={c} v={v} w={billW} h={44} fs={18} style={{ position: 'absolute', left: 0, top: (cs.length - 1 - i) * 6, zIndex: i }} />
              ))}
            </div>
          ))}
          {bankedCards(p.bank).map((c) => (
            <Sideways key={c} id={c} h={44} />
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
        <path d="M106 104V126H117 M101 112H112 M101 118H112" stroke="#B5B5AE" strokeWidth="3.4" strokeLinecap="square" />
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
