import { useState, type ReactNode } from 'react';
import { GLYPHS, PIECE_LIST, type Piece } from '../theme';
import type { Seat, Settings } from '../game/store';
import { PieceIcon, Svg } from './cards';

/** Just Say No prompt, design D: one big red button, letting it go is a quiet link. */
export function SayNoModal({ seat, line, onNo, onLetGo }: { seat: Seat; line: string; onNo: () => void; onLetGo: () => void }) {
  return (
    <div className="modalWrap">
      <div className="modal">
        <div className="who">
          <PieceIcon piece={seat.piece} size={16} />
          {seat.name}
        </div>
        <div className="threat">{line}</div>
        <button className="redBtn" onClick={onNo}>
          <Svg markup={GLYPHS.justSayNo!} size={50} color="#fff" strokeWidth={2.4} />
          SAY NO
        </button>
        <button className="link dark" onClick={onLetGo}>
          Let it go
        </button>
      </div>
    </div>
  );
}

export function WinnerModal({ seat, you, onAgain, onHome }: { seat: Seat; you: boolean; onAgain: () => void; onHome: () => void }) {
  return (
    <div className="modalWrap">
      <div className="modal" style={{ gap: 12 }}>
        <PieceIcon piece={seat.piece} size={54} strokeWidth={1.6} />
        <div className="threat" style={{ fontSize: 28, fontWeight: 800, letterSpacing: '.08em', marginBottom: 4 }}>
          {you ? 'YOU WIN' : `${seat.name.toUpperCase()} WINS`}
        </div>
        <button className="hard black" style={{ width: '100%' }} onClick={onAgain}>
          Play again
        </button>
        <button className="link dark" onClick={onHome}>
          Change players
        </button>
      </div>
    </div>
  );
}

export function MenuModal({ settings, onSpeed, onNew, onHome, onClose }: { settings: Settings; onSpeed: (ms: number) => void; onNew: () => void; onHome: () => void; onClose: () => void }) {
  const speeds: [string, number][] = [
    ['Slow', 1600],
    ['Normal', 900],
    ['Fast', 350],
  ];
  return (
    <div className="modalWrap" onClick={onClose}>
      <div className="modal" style={{ gap: 14, alignItems: 'stretch' }} onClick={(e) => e.stopPropagation()}>
        <div className="label" style={{ textAlign: 'left' }}>
          CPU speed
        </div>
        <div className="seg">
          {speeds.map(([l, ms]) => (
            <button key={l} className={settings.speed === ms ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => onSpeed(ms)}>
              {l}
            </button>
          ))}
        </div>
        <button className="hard" onClick={onNew}>
          New game
        </button>
        <button className="hard" onClick={onHome}>
          Change players
        </button>
        <button className="link dark" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

export function Setup({ settings, canResume, onStart, onResume }: { settings: Settings; canResume: boolean; onStart: (s: Settings) => void; onResume: () => void }) {
  const [s, setS] = useState(settings);
  const row = (label: string, body: ReactNode) => (
    <div>
      <div className="label">{label}</div>
      {body}
    </div>
  );
  return (
    <div className="setup">
      <div>
        <div className="logo">LANDGRAB</div>
        <div style={{ color: '#55554F', fontSize: 15, marginTop: 4 }}>Collect three full sets of different colors to win.</div>
      </div>
      {row(
        'CPU opponents',
        <div className="seg">
          {[1, 2, 3, 4].map((n) => (
            <button key={n} className={s.opponents === n ? 'on' : ''} onClick={() => setS({ ...s, opponents: n })}>
              {n}
            </button>
          ))}
        </div>,
      )}
      {row(
        'Your piece',
        <div className="seg">
          {PIECE_LIST.map((p: Piece) => (
            <button key={p} className={s.piece === p ? 'on' : ''} onClick={() => setS({ ...s, piece: p })} aria-label={p} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <PieceIcon piece={p} size={24} color={s.piece === p ? '#fff' : '#1A1A1A'} fill={s.piece === p ? '#1A1A1A' : '#fff'} />
            </button>
          ))}
        </div>,
      )}
      <div style={{ flex: 1 }} />
      {canResume && (
        <button className="hard" onClick={onResume}>
          Continue game
        </button>
      )}
      <button className="hard black" onClick={() => onStart(s)}>
        Start game
      </button>
    </div>
  );
}
