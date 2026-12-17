// Swipe an action screen (pay, Just Say No, discard, card choices) down to peek at the board, then
// tap or swipe its bar back up. Nothing about the action changes while it's tucked away (Adam).
//
// The overlay stays mounted (so picks made so far survive) and slides off-screen; a small bar at the
// bottom says what's waiting. Overlays mark where a drag may start with data-peek (a sheet's head, the
// Just Say No card, the dark area around a card popup). A drag only takes over after a few pixels, so
// taps on buttons inside those areas still work.
import { useRef, useState, type CSSProperties, type ReactNode } from "react";

/** How far down (px) a release must be to tuck; how far up to bring it back. */
const TUCK_AT = 70;
const OPEN_AT = 30;

export function Peek({
  tucked,
  setTucked,
  bar,
  action,
  children,
}: {
  tucked: boolean;
  setTucked: (t: boolean) => void;
  bar: ReactNode;
  action: string;
  children: ReactNode;
}) {
  const [drag, setDrag] = useState(0);
  const st = useRef<{
    y: number;
    el: HTMLElement;
    id: number;
    moved: boolean;
  } | null>(null);
  const swallowClick = useRef(false);

  const onPointerDown = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-peek]");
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
  const style = {
    "--peekY": `${drag}px`,
    "--peekFade": String(Math.max(0, 1 - drag / 320)),
  } as CSSProperties;
  return (
    <div
      className={`peekWrap${tucked ? " tucked" : ""}${drag ? " dragging" : ""}`}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClickCapture={onClickCapture}
    >
      {children}
      {tucked && (
        <div
          className="peekBar"
          data-peek
          style={
            drag
              ? { transform: `translateY(${drag}px)`, transition: "none" }
              : undefined
          }
          onClick={() => setTucked(false)}
        >
          <div className="grab" />
          <div className="peekRow">
            <div className="peekTxt">{bar}</div>
            <span className="peekBtn">{action}</span>
          </div>
        </div>
      )}
    </div>
  );
}
