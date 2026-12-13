import { useState, type ReactNode } from 'react';
import { PIECE_LIST, type Piece } from '../theme';
import type { Seat, Settings } from '../game/store';
import { PieceIcon, Ph, withMoney } from './cards';

/** Just Say No prompt, design D: one big red button, letting it go is a quiet link. */
export function SayNoModal({ seat, line, onNo, onLetGo }: { seat: Seat; line: string; onNo: () => void; onLetGo: () => void }) {
  return (
    <div className="modalWrap">
      <div className="modal">
        <p className="threat">
          <span className="nameChip">
            <PieceIcon piece={seat.piece} size={20} />
            {seat.name}
          </span>{' '}
          {withMoney(line)}
        </p>
        <button className="redBtn" onClick={onNo}>
          <Ph name="justSayNo" size={54} color="#fff" />
          SAY NO
        </button>
        <button className="hard letGo" onClick={onLetGo}>
          That&apos;s fine
        </button>
      </div>
    </div>
  );
}

export function WinnerModal({ seat, you, onAgain, onHome, waitingFor, homeLabel = 'Change players' }: { seat: Seat; you: boolean; onAgain: (() => void) | null; onHome: () => void; waitingFor?: string | null; homeLabel?: string }) {
  return (
    <div className="modalWrap">
      <div className="modal" style={{ gap: 12 }}>
        <PieceIcon piece={seat.piece} size={54} strokeWidth={1.6} />
        <div className="threat" style={{ fontSize: 28, fontWeight: 800, letterSpacing: '.08em', marginBottom: 4 }}>
          {you ? 'YOU WIN' : `${seat.name.toUpperCase()} WINS`}
        </div>
        {onAgain ? (
          <button className="hard black" style={{ width: '100%' }} onClick={onAgain}>
            Play again
          </button>
        ) : (
          waitingFor && <div className="waitNote">Waiting for {waitingFor} to start the next game</div>
        )}
        <button className="link dark" onClick={onHome}>
          {homeLabel}
        </button>
      </div>
    </div>
  );
}

export function MenuModal({ settings, online, onSpeed, onDetailed, onNew, onHome, onClose }: { settings: Settings; online: { code: string } | null; onSpeed: (ms: number) => void; onDetailed: (on: boolean) => void; onNew: (() => void) | null; onHome: () => void; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const speeds: [string, number][] = [
    ['Slow', 1600],
    ['Normal', 900],
    ['Fast', 350],
  ];
  return (
    <div className="modalWrap" onClick={onClose}>
      <div className="modal" style={{ gap: 14, alignItems: 'stretch' }} onClick={(e) => e.stopPropagation()}>
        {online ? (
          <div className="menuCode">
            Game <b>{online.code}</b>
          </div>
        ) : (
          <>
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
          </>
        )}
        <div className="label" style={{ textAlign: 'left' }}>
          Board view
        </div>
        <div className="seg">
          <button className={!settings.detailed ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => onDetailed(false)}>
            Summary
          </button>
          <button className={settings.detailed ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => onDetailed(true)}>
            Detailed
          </button>
        </div>
        {onNew && (
          <button className="hard" onClick={onNew}>
            New game
          </button>
        )}
        {online ? (
          // Leaving hands your seat to a CPU for the rest of the game, so it asks first.
          <button className={`hard${sure ? ' red' : ''}`} onClick={() => (sure ? onHome() : setSure(true))}>
            {sure ? 'Leave? A CPU takes over' : 'Leave game'}
          </button>
        ) : (
          <button className="hard" onClick={onHome}>
            Change players
          </button>
        )}
        <button className="link dark" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

export function Setup({ settings, canResume, onStart, onResume, onBack }: { settings: Settings; canResume: boolean; onStart: (s: Settings) => void; onResume: () => void; onBack?: () => void }) {
  const [s, setS] = useState(settings);
  const row = (label: string, body: ReactNode) => (
    <div>
      <div className="label">{label}</div>
      {body}
    </div>
  );
  return (
    <div className="setup">
      {onBack && <BackBtn onClick={onBack} />}
      <div>
        <div className={`logo${onBack ? ' small' : ''}`}>{onBack ? 'Practice vs CPU' : 'LANDGRAB'}</div>
        {!onBack && <div style={{ color: '#55554F', fontSize: 15, marginTop: 4 }}>Collect three full sets of different colors to win.</div>}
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

export function BackBtn({ onClick }: { onClick: () => void }) {
  return (
    <button className="backBtn" onClick={onClick} aria-label="Back">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1A1A1A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </button>
  );
}
