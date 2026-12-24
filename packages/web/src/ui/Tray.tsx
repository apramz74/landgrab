// The fixed bottom tray: a banner (whose turn, plays, waiting) over your hand,
// or over one card per opponent when a card needs a target.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { trayBusy } from './flight';
import type { CardId } from '@landgrab/engine';
import type { Seat } from '../game/store';
import { HandCard, PieceIcon, Tick } from './cards';
import { notePickedSeat } from './Sheet';

/** Play dots. `pop` lights one dot with a little bounce (a played card just arrived in it). */
export function Pips({ used, total, pop }: { used: number; total: number; pop?: { dot: number; key: number } | null }) {
  return (
    <span className="pips">
      {Array.from({ length: total }, (_, i) => {
        const popping = pop?.dot === i && i < used;
        return <i key={popping ? `p${pop!.key}` : i} className={`${i < used ? 'on' : ''}${popping ? ' pop' : ''}`} />;
      })}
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
  /** A card on its way out (played, waiting for the game to confirm): kept out of sight. */
  hidden?: CardId | null;
  picker?: { seats: { seat: Seat; ok: boolean }[]; onPick: (id: string) => void; chosen?: string } | null;
  toast?: ReactNode;
}

const GAP = 8;

export function Tray(p: TrayProps) {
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
  // Switching between your hand and the player cards: the tray glides to its new height instead of jumping.
  const trayRef = useRef<HTMLDivElement>(null);
  const lastTop = useRef<number | null>(null);
  const picking = !!p.picker;
  const wasPicking = useRef(picking);
  useLayoutEffect(() => {
    const el = trayRef.current!;
    const top = el.offsetTop;
    const prev = lastTop.current;
    lastTop.current = top;
    if (wasPicking.current === picking) return;
    wasPicking.current = picking;
    // A play that's flying out of the hand moves the tray itself (see flight.tsx).
    if (prev === null || trayBusy() || Math.abs(prev - top) < 0.5 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dy = prev - top;
    const fill = dy < 0 ? `0 ${-dy}px 0 0 #fff` : 'none';
    el.animate([{ transform: `translateY(${dy}px)`, boxShadow: fill }, { transform: 'none', boxShadow: fill }], { duration: 300, easing: 'cubic-bezier(.3,.7,.3,1)' });
  });
  const grid = { display: 'grid', gridTemplateColumns: `repeat(4, ${cw}px)`, justifyContent: 'space-between', rowGap: 10 } as const;
  return (
    <div className="tray" ref={trayRef}>
      <div className={`banner${p.white ? ' white' : ''}`}>
        <div className="title">{p.title}</div>
        <div className="meta">
          {p.right}
        </div>
      </div>
      <div className="hand" ref={ref}>
        {p.picker ? (
          <div style={grid}>
            {p.picker.seats.map(({ seat, ok }, i) => (
              <div key={seat.id} className={`pickWrap${p.picker!.chosen === seat.id ? ' isPicked' : ''}`}>
                <div className={`pickCard${ok ? '' : ' off'}`} style={{ width: cw, height: ch, ['--i' as string]: i }} onClick={(e) => { notePickedSeat(seat.id, e.currentTarget); p.picker!.onPick(seat.id); }}>
                  <div className="face">
                    <PieceIcon piece={seat.piece} size={Math.round(cw * 0.45)} strokeWidth={1.8} />
                  </div>
                  <div className="nm">{seat.name}</div>
                </div>
                {p.picker!.chosen === seat.id && <Tick />}
              </div>
            ))}
          </div>
        ) : p.hand.length === 0 ? (
          <div className="emptyHand" style={{ height: ch }}>NO CARDS</div>
        ) : (
          <div className="handGrid" style={grid}>
            {p.hand.map((id) => (
              <div key={id} data-hand={id} className={p.selected?.has(id) ? 'isPicked' : undefined} style={p.hidden === id ? { visibility: 'hidden', position: 'relative' } : { position: 'relative' }}>
                <HandCard id={id} w={cw} faded={p.fadedAll || p.ghost === id} onClick={() => p.onCard(id)} />
                {p.selected?.has(id) && <Tick />}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
