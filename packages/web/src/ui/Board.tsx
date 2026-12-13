import { card, colorsOf, isComplete, rentFor, COLOR_DEFS, type CardId, type Color, type GameConfig, type PropertySet, type PublicPlayer } from '@landgrab/engine';
import { COLOR_HEX, RAINBOW, CREAM, HOUSE_SVG, HOTEL_SVG } from '../theme';
import { textOn } from './cards';
import type { Seat } from '../game/store';
import { Bill, MiniCard, PieceIcon } from './cards';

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

export function PlayerRow({ p, seat, turn, deciding, onTap, detailed, config }: { p: PublicPlayer; seat: Seat; turn: boolean; deciding: boolean; onTap: () => void; detailed?: boolean; config?: GameConfig }) {
  const groups = bankGroups(p.bank);
  return (
    <div className={`row${turn ? ' turn' : ''}`} onClick={onTap}>
      <div className="tab">
        <PieceIcon piece={seat.piece} color={turn ? '#fff' : '#1A1A1A'} fill={turn ? '#1A1A1A' : '#fff'} />
        {seat.name}
        {deciding && <Dots />}
      </div>
      <div className="rowBody">
        <div className={`tableau${detailed ? ' detailed' : ''}`}>
          {detailed && config ? (
            <>
              {p.sets.map((s) => <NameStack key={s.id} set={s} config={config} />)}
              {p.toPlace.length > 0 && <NameStack loose cards={p.toPlace} />}
              {p.looseBuildings.length > 0 && <NameStack loose cards={p.looseBuildings} />}
            </>
          ) : (
          <>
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
          </>
          )}
        </div>
        <div className="bankCol">
          {groups.length === 0 ? <div className="emptyBill" /> : groups.map(([v, cs]) => <Pile key={v} v={v} n={cs.length} />)}
        </div>
      </div>
    </div>
  );
}

/** Detailed board view: each set is a stack of name bands (like the detail sheet), with its count and current rent below. */
const NW = 64;
const NBAND = 17;
const NH = 40;

function NameCard({ id, color, top }: { id: CardId; color: Color; top: number }) {
  const c = card(id);
  let bg = COLOR_HEX[color];
  let fg = textOn(color);
  let label = '';
  let icon: string | null = null;
  if (c.kind === 'property') label = c.name;
  else if (c.kind === 'wild') {
    label = 'Wild';
    if (c.colors === 'any') bg = RAINBOW;
  } else if (c.kind === 'action') {
    bg = CREAM;
    fg = '#1A1A1A';
    label = c.action === 'hotel' ? 'Hotel' : 'House';
    icon = (c.action === 'hotel' ? HOTEL_SVG : HOUSE_SVG)(11);
  }
  const other = c.kind === 'wild' && c.colors !== 'any' ? c.colors.find((x) => x !== color) : undefined;
  return (
    <div className="nameCard" style={{ top, width: NW, height: NH }}>
      <div className="nb" style={{ background: bg, color: fg, height: NBAND }}>
        {icon && <span dangerouslySetInnerHTML={{ __html: icon }} />}
        <span className={c.kind === 'wild' && c.colors === 'any' ? 'pill' : undefined}>{label}</span>
      </div>
      {other && <div className="nbOther" style={{ background: COLOR_HEX[other] }} />}
    </div>
  );
}

function NameStack({ set, config, loose, cards }: { set?: PropertySet; config?: GameConfig; loose?: boolean; cards?: CardId[] }) {
  const items: [CardId, Color][] = set
    ? [...set.cards, ...(set.house ? [set.house] : []), ...(set.hotel ? [set.hotel] : [])].map((c) => [c, set.color])
    : (cards ?? []).map((c) => [c, colorsOf(c)[0] ?? 'brown']);
  const h = (items.length - 1) * NBAND + NH;
  const done = set ? isComplete(set) : false;
  return (
    <div className={`nameStack${loose ? ' unplaced' : ''}`}>
      <div style={{ position: 'relative', width: NW, height: h }}>
        {items.map(([c, col], i) => (
          <NameCard key={c} id={c} color={col} top={i * NBAND} />
        ))}
      </div>
      {set && config && (
        <div className="ledger">
          <span className={done ? 'full' : undefined}>{done ? 'SET' : `${set.cards.length}/${COLOR_DEFS[set.color].setSize}`}</span>
          <span>
            {rentFor(set, config)}
            <small>M</small>
          </span>
        </div>
      )}
    </div>
  );
}
