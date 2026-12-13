// The fixed bottom tray: a banner (whose turn, plays, waiting) over your hand,
// or over one card per opponent when a card needs a target.
import { useEffect, useRef, useState, type ReactNode } from 'react';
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

export interface TrayProps {
  white?: boolean;
  title: ReactNode;
  right?: ReactNode;
  hand: CardId[];
  onCard: (id: CardId) => void;
  selected?: Set<CardId>;
  fadedAll?: boolean;
  ghost?: CardId | null;
  picker?: { seats: { seat: Seat; ok: boolean }[]; onPick: (id: string) => void } | null;
  toast?: ReactNode;
}

const GAP = 8;

export function Tray(p: TrayProps) {
  const showCount = !p.picker;
  // Four cards across, always filling the full width; the hand grows a row per four cards.
  const ref = useRef<HTMLDivElement>(null);
  const [inner, setInner] = useState(366);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setInner(el.clientWidth - 24));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cw = Math.floor((inner - 3 * GAP) / 4);
  const ch = Math.round((cw * 112) / 81);
  const grid = { display: 'grid', gridTemplateColumns: `repeat(4, ${cw}px)`, justifyContent: 'space-between', rowGap: 10 } as const;
  return (
    <div className="tray">
      <div className={`banner${p.white ? ' white' : ''}`}>
        <div className="title">{p.title}</div>
        <div className="meta">
          {p.right}
          {showCount && (
            <>
              {p.right && <span className="sep" />}
              <span className="count" aria-label="Cards in hand">
                {p.hand.length}
              </span>
            </>
          )}
        </div>
      </div>
      <div className="hand" ref={ref}>
        {p.picker ? (
          <div style={grid}>
            {p.picker.seats.map(({ seat, ok }) => (
              <div key={seat.id} className={`pickCard${ok ? '' : ' off'}`} style={{ width: cw, height: ch }} onClick={() => p.picker!.onPick(seat.id)}>
                <div className="face">
                  <PieceIcon piece={seat.piece} size={Math.round(cw * 0.45)} strokeWidth={1.8} />
                </div>
                <div className="nm">{seat.name}</div>
              </div>
            ))}
          </div>
        ) : p.hand.length === 0 ? (
          <div className="emptyHand" style={{ height: ch }}>NO CARDS</div>
        ) : (
          <div className="handGrid" style={grid}>
            {p.hand.map((id) => (
              <HandCard key={id} id={id} w={cw} selected={p.selected?.has(id)} faded={p.fadedAll || p.ghost === id} onClick={() => p.onCard(id)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
