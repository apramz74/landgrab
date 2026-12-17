// Step away from an action screen (pay, Just Say No, discard, card choices) to look at the table, then come
// back (Adam picked option A, design/peek/concept-A.png): a labeled SEE TABLE button on the screen tucks it
// away, and a bar at the bottom with a yellow BACK TO … button brings it back. Swiping down / up does the
// same, as a shortcut. Nothing about the action changes while it's tucked away.
//
// The overlay stays mounted (so picks made so far survive) and slides off-screen. Overlays mark where a
// swipe may start with data-peek (a sheet's head, the Just Say No card, the dark area around a card popup).
// A drag only takes over after a few pixels, so taps on buttons inside those areas still work.
import { createContext, useContext, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/** How far down (px) a release must be to tuck; how far up to bring it back. */
const TUCK_AT = 70;
const OPEN_AT = 30;

const PeekCtx = createContext<(() => void) | null>(null);

function EyeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** The SEE TABLE button. Renders nothing outside <Peek>, so screens can always include it. */
export function SeeTable({ floating }: { floating?: boolean }) {
  const tuck = useContext(PeekCtx);
  if (!tuck) return null;
  return (
    <button
      className={`seeTable${floating ? ' floating' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        tuck();
      }}
    >
      <EyeIcon />
      See table
    </button>
  );
}

export function Peek({ tucked, setTucked, bar, action, children }: { tucked: boolean; setTucked: (t: boolean) => void; bar: ReactNode; action: string; children: ReactNode }) {
  const [drag, setDrag] = useState(0);
  const st = useRef<{ y: number; el: HTMLElement; id: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);

  const onPointerDown = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-peek]');
    if (!el) return;
    st.current = { y: e.clientY, el, id: e.pointerId, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    const dy = e.clientY - s.y;
    if (!s.moved && Math.abs(dy) < 6) return;
    if (!s.moved) {
      s.moved = true;
      s.el.setPointerCapture?.(e.pointerId);
    }
    setDrag(tucked ? Math.min(0, dy) : Math.max(0, dy));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s || e.pointerId !== s.id) return;
    st.current = null;
    if (s.moved) {
      // The release of a drag isn't a tap: don't let it press a button or close a popup.
      swallowClick.current = true;
      setTimeout(() => (swallowClick.current = false), 0);
      if (!tucked && drag > TUCK_AT) setTucked(true);
      else if (tucked && drag < -OPEN_AT) setTucked(false);
    }
    setDrag(0);
  };
  const onClickCapture = (e: React.MouseEvent) => {
    if (!swallowClick.current) return;
    e.stopPropagation();
    e.preventDefault();
  };

  // Overlays follow the finger (CSS reads --peekY); the backdrop fades as it goes.
  const style = { '--peekY': `${drag}px`, '--peekFade': String(Math.max(0, 1 - drag / 320)) } as CSSProperties;
  return (
    <div
      className={`peekWrap${tucked ? ' tucked' : ''}${drag ? ' dragging' : ''}`}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClickCapture={onClickCapture}
    >
      <PeekCtx.Provider value={() => setTucked(true)}>{children}</PeekCtx.Provider>
      {tucked && (
        <div className="peekBar" data-peek style={drag ? { transform: `translateY(${drag}px)`, transition: 'none' } : undefined} onClick={() => setTucked(false)}>
          <div className="peekRow">
            <div className="peekTxt">{bar}</div>
            <button className="peekBtn">{action}</button>
          </div>
        </div>
      )}
    </div>
  );
}
