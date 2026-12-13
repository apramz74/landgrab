// The fixed bottom tray: a banner (whose turn, plays, waiting) over your hand,
// or over one card per opponent when a card needs a target.
import type { ReactNode } from 'react';
import type { CardId } from '@landgrab/engine';
import type { Seat } from '../game/store';
import { HandCard, PieceIcon } from './cards';

export function Pips({ used, total }: { used: number; total: number }) {
  return (
    <span className="pips">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < used ? 'on' : ''} />
      ))}
    </span>
  );
}

export function Chevron({ up }: { up: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d={up ? 'M5 15l7-7 7 7' : 'M5 9l7 7 7-7'} />
    </svg>
  );
}

export interface TrayProps {
  white?: boolean;
  title: ReactNode;
  right?: ReactNode;
  hand: CardId[];
  expanded: boolean;
  onToggle: () => void;
  onCard: (id: CardId) => void;
  selected?: Set<CardId>;
  fadedAll?: boolean;
  ghost?: CardId | null;
  picker?: { seats: { seat: Seat; ok: boolean }[]; onPick: (id: string) => void } | null;
  toast?: ReactNode;
}

export function Tray(p: TrayProps) {
  const showCount = !p.picker;
  const many = p.hand.length > 4;
  const cards = (ids: CardId[]) =>
    ids.map((id) => (
      <HandCard
        key={id}
        id={id}
        selected={p.selected?.has(id)}
        faded={p.fadedAll || p.ghost === id}
        onClick={() => p.onCard(id)}
      />
    ));
  return (
    <div className="tray">
      {p.toast}
      <div className={`banner${p.white ? ' white' : ''}`} onClick={many && showCount ? p.onToggle : undefined}>
        <div className="title">{p.title}</div>
        <div className="meta" onClick={(e) => e.stopPropagation()}>
          {p.right}
          {showCount && (
            <>
              {p.right && <span className="sep" />}
              <button className="count" onClick={many ? p.onToggle : undefined} aria-label="Show all cards">
                {p.hand.length}
                {many && <Chevron up={!p.expanded} />}
              </button>
            </>
          )}
        </div>
      </div>
      <div className="hand">
        {p.picker ? (
          <div className="handRow" style={{ justifyContent: p.picker.seats.length < 4 ? 'flex-start' : 'space-between' }}>
            {p.picker.seats.map(({ seat, ok }) => (
              <div key={seat.id} className={`pickCard${ok ? '' : ' off'}`} onClick={() => p.picker!.onPick(seat.id)}>
                <div className="face">
                  <PieceIcon piece={seat.piece} size={38} strokeWidth={1.8} />
                </div>
                <div className="nm">{seat.name}</div>
              </div>
            ))}
          </div>
        ) : p.hand.length === 0 ? (
          <div className="emptyHand">NO CARDS</div>
        ) : p.expanded ? (
          <div className="handGrid">{cards(p.hand)}</div>
        ) : (
          <div className="handRow" onClick={undefined}>
            {cards(p.hand.slice(0, 4))}
            {many && (
              <div className="peek" style={{ left: 4 * 81 + 3 * 8 + 1 }} onClick={p.onToggle}>
                {Array.from({ length: Math.min(3, p.hand.length - 4) }, (_, i) => (
                  <i key={i} style={{ left: i * 4 }} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
