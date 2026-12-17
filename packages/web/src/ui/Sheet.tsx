// The detail sheet: one player's assets, big enough to read. Also used to pay and to pick what to steal.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { type CardId, type PlayerId, type PlayerView, type PropertySet } from '@landgrab/engine';
import type { Seat } from '../game/store';
import { FlatBroke, FlipButton, Sideways, bankGroups, bankedCards } from './Board';
import { Bill, HandCard, PieceIcon, Tick, headerH } from './cards';
import { SeeTable } from './Peek';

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
  /** Inside <Peek>: pulling the head down tucks the sheet away (an action is waiting); ✕ still cancels. */
  peekable?: boolean;
}

/** The player tile just tapped in the picker (Deal Breaker, Sly Deal, Forced Deal): the sheet opens out of it. */
let pickedSeat: { id: PlayerId; tile: HTMLElement; at: number } | null = null;
export function notePickedSeat(id: PlayerId, tile: HTMLElement) {
  pickedSeat = { id, tile, at: performance.now() };
}

/** PROTOTYPE switch while Adam picks (?handoff=A|B in the URL, remembered): A = the tile opens up into the sheet,
 *  B = the tick lands on the tile, then the sheet rises. */
const handoff = () => {
  const q = new URLSearchParams(location.search).get('handoff');
  if (q) localStorage.setItem('landgrab.handoff', q.toUpperCase());
  return localStorage.getItem('landgrab.handoff') || 'A';
};

/** Connects picking a player to their sheet (Adam: something small that links the two, not bouncy). */
function useSeatHandoff(playerId: PlayerId, sheetRef: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const f = pickedSeat;
    const sheet = sheetRef.current;
    if (!f || f.id !== playerId || !sheet || performance.now() - f.at > 600 || !f.tile.isConnected) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const back = sheet.previousElementSibling as HTMLElement | null;
    if (handoff() === 'B') {
      // The tick lands on the tile first (the picked look), then the sheet rises as usual.
      for (const el of [sheet, back]) if (el) Object.assign(el.style, { animationDelay: '200ms', animationFillMode: 'backwards' });
      return () => {
        for (const el of [sheet, back]) if (el) Object.assign(el.style, { animationDelay: '', animationFillMode: '' });
      };
    }
    // A: the sheet opens out of the tile: a window the size of the tile grows to the full sheet, the
    // sheet's own content fading in as it opens. One smooth move, no overshoot.
    sheet.getAnimations().forEach((a) => a.cancel());
    sheet.style.animation = 'none';
    const to = sheet.getBoundingClientRect();
    const t = f.tile.getBoundingClientRect();
    const inset = (r: number) => `inset(${t.top - to.top}px ${to.right - t.right}px ${to.bottom - t.bottom}px ${t.left - to.left}px round ${r}px)`;
    const D = 340;
    const ease = 'cubic-bezier(.3,.7,.25,1)';
    const anims = [
      sheet.animate([{ clipPath: inset(5) }, { clipPath: 'inset(0px 0px 0px 0px round 14px)' }], { duration: D, easing: ease }),
      ...[...sheet.children].map((c) =>
        (c as HTMLElement).animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: D, easing: 'ease-out' }),
      ),
    ];
    return () => {
      anims.forEach((a) => a.cancel());
      sheet.style.animation = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

export function Sheet(props: SheetProps) {
  const { view, seats, playerId, selectable, selected } = props;
  const p = view.players.find((x) => x.id === playerId)!;
  const seat = seats.find((s) => s.id === playerId)!;
  const sheetRef = useRef<HTMLDivElement>(null);
  useSeatHandoff(playerId, sheetRef);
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
      <div key={id} className={`slot${locked ? ' locked' : ''}${selected?.has(id) ? ' isPicked' : ''}`} style={style} onClick={can && !passive ? () => props.onTap?.(id) : undefined}>
        <HandCard id={id} w={cw} faded={locked} asColor={asColor} showValue />
        {selected?.has(id) && <Tick />}
        {!passive && props.onFlip && props.canFlip?.(id) && <FlipButton onClick={() => props.onFlip!(id)} />}
      </div>
    );
  };

  // Pull the sheet down by its head to close it. In an action (peekable), <Peek> takes the drag instead
  // and tucks the sheet into a bar, so you can look at the board and come back.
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
    setDrag(Math.max(0, dy));
  };
  const onUp = () => {
    if (start.current === null) return;
    start.current = null;
    if (drag > 80) props.onClose?.();
    setDrag(0);
  };
  const grabbers = props.peekable
    ? { 'data-peek': true }
    : props.onClose
      ? { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp }
      : {};

  return (
    <>
      <div className="sheetBack" onClick={props.onClose} />
      <div className="sheet" ref={sheetRef} style={{ transform: drag ? `translateY(${drag}px)` : undefined, transition: drag ? 'none' : undefined }}>
        <div className="sheetHead" {...grabbers} style={{ touchAction: 'none' }}>
          {!props.peekable && <div className="grab" />}
          <div className="sheetTitle">
            <PieceIcon piece={seat.piece} size={20} />
            {seat.name}
            {props.peekable && <SeeTable />}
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
                  {props.selectedSetId === set.id && <Tick />}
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
                      // Picked bills sit on top of the pile (drawn last); the pile gets the tick.
                      const isPicked = i >= ids.length - picked;
                      return (
                        <Bill
                          key={id}
                          v={v}
                          w={pileW}
                          h={pileH}
                          fs={Math.round(pileH * 0.42)}
                          style={{ position: 'absolute', left: 0, top: (ids.length - 1 - i) * off - (isPicked ? 4 : 0), zIndex: i, transition: 'top .18s cubic-bezier(.3,.7,.3,1)' }}
                        />
                      );
                    })}
                    {picked > 0 && <Tick />}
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
