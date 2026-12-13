// The detail sheet: one player's assets, big enough to read. Also used to pay and to pick what to steal.
import { useRef, useState, type ReactNode } from 'react';
import { type CardId, type PlayerId, type PlayerView, type PropertySet } from '@landgrab/engine';
import type { Seat } from '../game/store';
import { FlatBroke, Sideways, bankGroups, bankedCards } from './Board';
import { Bill, HandCard, PieceIcon, headerH } from './cards';

export interface SheetProps {
  view: PlayerView;
  seats: Seat[];
  playerId: PlayerId;
  onSwitch?: (id: PlayerId) => void;
  /** Which players the piece strip may switch to. */
  canSwitchTo?: (id: PlayerId) => boolean;
  onClose?: () => void;
  modeBar?: ReactNode;
  footer?: ReactNode;
  /** When set, cards are tappable: this says which ones. Others fade out. */
  selectable?: (cardId: CardId) => boolean;
  selected?: Set<CardId>;
  /** A whole set picked as one (Deal Breaker): one outline around the set. */
  selectedSetId?: string | null;
  onTap?: (cardId: CardId) => void;
  /** Bank piles: tap picks one more bill from the pile (pay mode). */
  onPileTap?: (ids: CardId[]) => void;
  /** Cards that get a flip button (wilds you can move). */
  onFlip?: (cardId: CardId) => void;
  canFlip?: (cardId: CardId) => boolean;
  /** Always show each set as one overlapping stack, tappable as a set (Deal Breaker: you take whole sets).
   *  Otherwise sets start stacked too, and tapping a set fans it out (Adam). */
  stacked?: boolean;
}

export function Sheet(props: SheetProps) {
  const { view, seats, playerId, selectable, selected } = props;
  const p = view.players.find((x) => x.id === playerId)!;
  const seat = seats.find((s) => s.id === playerId)!;
  const width = Math.min(window.innerWidth, 480);
  const cw = Math.floor((width - 32 - 20) / 3);
  const groups = bankGroups(p.bank);
  // Bills share the width but never grow past a set size (Adam).
  const pileW = groups.length ? Math.min(104, (width - 32 - 10 * (groups.length - 1)) / groups.length) : 0;
  const pileH = Math.min(64, Math.round(pileW * 0.55));

  // Sets start stacked. Tapping a set fans just that set out, in place; tapping it again (when not
  // picking cards) stacks it back. Margins animate (CSS), so it opens rather than re-rendering.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggleOpen = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const slot = (id: CardId, asColor?: PropertySet['color'], style?: React.CSSProperties, passive = false) => {
    const can = selectable ? selectable(id) : false;
    const locked = !!selectable && !can;
    return (
      <div key={id} className={`slot${locked ? ' locked' : ''}`} style={style} onClick={can && !passive ? () => props.onTap?.(id) : undefined}>
        <HandCard id={id} w={cw} selected={selected?.has(id)} faded={locked} asColor={asColor} showValue />
        {!passive && props.onFlip && props.canFlip?.(id) && (
          <button
            className="flip"
            onClick={(e) => {
              e.stopPropagation();
              props.onFlip!(id);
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
        )}
      </div>
    );
  };

  // Pull the sheet down by its head: it closes, or, when it can't close (you owe money), it tucks
  // into a bar at the bottom so you can look at the board, and pulls back up from there.
  const [collapsed, setCollapsed] = useState(false);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);
  const onDown = (e: React.PointerEvent) => {
    start.current = e.clientY;
  };
  const onMove = (e: React.PointerEvent) => {
    if (start.current === null) return;
    const dy = e.clientY - start.current;
    // Only take over the pointer once it's clearly a drag, so taps on buttons in the head still work.
    if (Math.abs(dy) > 6) (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag(collapsed ? Math.min(0, dy) : Math.max(0, dy));
  };
  const onUp = () => {
    if (start.current === null) return;
    start.current = null;
    if (!collapsed && drag > 80) {
      if (props.onClose) props.onClose();
      else setCollapsed(true);
    } else if (collapsed && drag < -30) setCollapsed(false);
    setDrag(0);
  };
  const grabbers = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp };

  if (collapsed) {
    return (
      <div className="sheetTuck" style={{ transform: drag ? `translateY(${drag}px)` : undefined }} {...grabbers} onClick={() => drag === 0 && setCollapsed(false)}>
        <div className="grab" />
        {props.modeBar ? <div className="modeBar">{props.modeBar}</div> : <div className="sheetTitle">{seat.name}</div>}
      </div>
    );
  }

  return (
    <>
      <div className="sheetBack" onClick={props.onClose} />
      <div className="sheet" style={{ transform: drag ? `translateY(${drag}px)` : undefined, transition: drag ? 'none' : 'transform .18s ease-out' }}>
        <div className="sheetHead" {...grabbers} style={{ touchAction: 'none' }}>
          <div className="grab" />
          <div className="sheetTitle">
            <PieceIcon piece={seat.piece} size={20} />
            {seat.name}
            {props.onClose && (
              <button className="x" onClick={props.onClose} aria-label="Close">
                ✕
              </button>
            )}
          </div>
          {props.onSwitch && (
            <div className="strip">
              {seats.map((s) => (
                <button
                  key={s.id}
                  className={s.id === playerId ? 'on' : ''}
                  disabled={props.canSwitchTo ? !props.canSwitchTo(s.id) : false}
                  onClick={() => props.onSwitch!(s.id)}
                  aria-label={s.name}
                >
                  <PieceIcon piece={s.piece} size={17} color={s.id === playerId ? '#fff' : '#1A1A1A'} fill={s.id === playerId ? '#1A1A1A' : '#fff'} />
                </button>
              ))}
            </div>
          )}
        </div>
        {props.modeBar && (
          <div className="modeBar" {...grabbers} style={{ touchAction: 'none' }}>
            {props.modeBar}
          </div>
        )}
        <div className="sheetBody">
          {p.bank.length === 0 && p.sets.length + p.toPlace.length + p.looseBuildings.length === 0 && <FlatBroke big />}
          <div className="stackGrid" style={{ gridTemplateColumns: `repeat(3, ${cw}px)` }}>
            {p.sets.map((set) => {
              const ids = [...set.cards, ...(set.house ? [set.house] : []), ...(set.hotel ? [set.hotel] : [])];
              const ch = Math.round((cw * 112) / 81);
              // Deal Breaker picks whole sets, so its stacks never open.
              const isOpen = !props.stacked && open.has(set.id);
              const passive = !props.stacked && !isOpen;
              const onCol = props.stacked ? undefined : !isOpen ? () => toggleOpen(set.id) : selectable ? undefined : () => toggleOpen(set.id);
              return (
                <div
                  key={set.id}
                  className={`chunk stackCol${isOpen ? ' open' : ''}${props.selectedSetId === set.id ? ' picked' : ''}`}
                  onClick={onCol}
                  style={onCol ? { cursor: 'pointer' } : undefined}
                >
                  {ids.map((id, i) => slot(id, set.color, i ? { marginTop: isOpen ? 8 : headerH(cw) + 2 - ch } : undefined, passive))}
                </div>
              );
            })}
          </div>
          {p.toPlace.length > 0 && (
            <>
              <div className="label" style={{ marginTop: 16 }}>
                Waiting to be placed
              </div>
              <div className="setRow">{p.toPlace.map((id) => slot(id))}</div>
            </>
          )}
          {p.looseBuildings.length > 0 && (
            <>
              <div className="label" style={{ marginTop: 16 }}>
                Buildings without a set
              </div>
              <div className="setRow">{p.looseBuildings.map((id) => slot(id))}</div>
            </>
          )}
          {p.bank.length > 0 && (
            <div className="piles">
              {groups.map(([v, ids]) => {
                const picked = ids.filter((id) => selected?.has(id)).length;
                const can = selectable ? ids.some((id) => selectable(id)) : false;
                const off = 6;
                return (
                  <div
                    key={v}
                    className="pile"
                    style={{ width: pileW, height: pileH + off * (ids.length - 1), opacity: selectable && !can ? 0.4 : 1 }}
                    onClick={can && props.onPileTap ? () => props.onPileTap!(ids) : undefined}
                  >
                    {ids.map((id, i) => {
                      // Picked bills sit on top of the pile (drawn last), outlined.
                      const isPicked = i >= ids.length - picked;
                      return (
                        <Bill
                          key={id}
                          v={v}
                          w={pileW}
                          h={pileH}
                          fs={Math.round(pileH * 0.42)}
                          outline={isPicked}
                          style={{ position: 'absolute', left: 0, top: (ids.length - 1 - i) * off, zIndex: i }}
                        />
                      );
                    })}
                  </div>
                );
              })}
              {bankedCards(p.bank).map((id) => {
                const can = selectable ? selectable(id) : false;
                return (
                  <Sideways key={id} id={id} h={cw} selected={selected?.has(id)} faded={!!selectable && !can} onClick={can ? () => props.onTap?.(id) : undefined} />
                );
              })}
            </div>
          )}
        </div>
        {props.footer && <div className="sheetFoot">{props.footer}</div>}
      </div>
    </>
  );
}
