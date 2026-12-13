import { card, colorsOf, type CardId, type PublicPlayer } from '@landgrab/engine';
import type { Seat } from '../game/store';
import { Bill, HandCard, MiniCard, PieceIcon } from './cards';

/** Bank cards grouped by value, biggest first: [value, count]. */
export function bankGroups(bank: CardId[]): [number, CardId[]][] {
  const by = new Map<number, CardId[]>();
  for (const c of bank) {
    const v = card(c).value;
    by.set(v, [...(by.get(v) ?? []), c]);
  }
  return [...by.entries()].sort((a, b) => b[0] - a[0]);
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
          {groups.length === 0 ? <div className="emptyBill" /> : groups.map(([v, cs]) => <Pile key={v} v={v} n={cs.length} />)}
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
  const reveal = Math.round(ch * 0.27);
  const groups = bankGroups(p.bank);
  const column = (key: string, ids: CardId[], color?: Parameters<typeof HandCard>[0]['asColor'], faded?: boolean) => (
    <div key={key} className="spotCol">
      {ids.map((c, i) => (
        <HandCard key={c} id={c} w={cw} asColor={color} faded={faded} style={i ? { marginTop: reveal - ch } : undefined} />
      ))}
    </div>
  );
  const billW = Math.floor((cw * 4 + 24 - 8 * Math.max(0, groups.length - 1)) / Math.max(1, groups.length));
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
      {p.sets.length + p.toPlace.length + p.looseBuildings.length === 0 && <div className="spotEmpty">No properties yet</div>}
      <div className="spotBank">
        {groups.length === 0 ? (
          <div className="emptyBill" style={{ width: cw, height: 40 }} />
        ) : (
          groups.map(([v, cs]) => (
            <div key={v} style={{ position: 'relative', width: Math.min(billW, 2 * cw), height: 44 + 6 * (cs.length - 1) }}>
              {cs.map((c, i) => (
                <Bill key={c} v={v} w={Math.min(billW, 2 * cw)} h={44} fs={18} style={{ position: 'absolute', left: 0, top: (cs.length - 1 - i) * 6, zIndex: i }} />
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
