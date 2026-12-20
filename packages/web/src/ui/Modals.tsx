import { useEffect, useState, type ReactNode } from 'react';
import { useAccount, useGameIcon, initialPiece } from './Accounts';
import { PLAYER_COUNTS } from '@landgrab/engine';
import type { Seat, Settings } from '../game/store';
import { PieceIcon, Ph, withMoney } from './cards';
import { setMusicEnabled, useMusicEnabled } from '../game/music';
import { SeeTable } from './Peek';

/** Just Say No prompt, design D: one big red button, letting it go is a quiet link. */
export function SayNoModal({ seat, line, onNo, onLetGo }: { seat: Seat; line: string; onNo: () => void; onLetGo: () => void }) {
  return (
    <div className="modalWrap" data-peek>
      <div className="modal">
        <div className="peekTop">
          <SeeTable />
        </div>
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

export function MenuModal({ settings, cpuLevel = null, online, onLeaveVoice = null, onSpeed, onCpuLevel, onDetailed, onNew, onHome, onClose }: { settings: Settings; cpuLevel?: Settings['cpuLevel'] | null; online: { code: string } | null; onLeaveVoice?: (() => void) | null; onSpeed: (ms: number) => void; onCpuLevel?: (l: Settings['cpuLevel']) => void; onDetailed: (on: boolean) => void; onNew: (() => void) | null; onHome: () => void; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const music = useMusicEnabled();
  const { me, open, authenticate, pending } = useAccount();
  const speeds: [string, number][] = [
    ['Slow', 1600],
    ['Normal', 900],
    ['Fast', 350],
  ];
  return (
    <div className="modalWrap" onClick={onClose}>
      <div className="modal gameMenu" style={{ gap: 14, alignItems: 'stretch' }} onClick={(e) => e.stopPropagation()}>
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
            {cpuLevel && onCpuLevel && (
              <>
                <div className="label" style={{ textAlign: 'left' }}>
                  CPU skill
                </div>
                <div className="seg">
                  {LEVELS.map(([l, level]) => (
                    <button key={level} className={cpuLevel === level ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => onCpuLevel(level)}>
                      {l}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {onLeaveVoice && (
          <>
            <div className="label" style={{ textAlign: 'left' }}>
              Voice
            </div>
            <button className="hard" onClick={onLeaveVoice}>
              Leave voice
            </button>
          </>
        )}
        <div className="label" style={{ textAlign: 'left' }}>
          Board view
        </div>
        <div className="seg">
          <button className={settings.summary ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => onDetailed(false)}>
            Summary
          </button>
          <button className={!settings.summary ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => onDetailed(true)}>
            Detailed
          </button>
        </div>
        <div className="label" style={{ textAlign: 'left' }}>
          Music
        </div>
        <div className="seg">
          <button className={music ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => setMusicEnabled(true)}>
            On
          </button>
          <button className={!music ? 'on' : ''} style={{ fontSize: 14 }} onClick={() => setMusicEnabled(false)}>
            Off
          </button>
        </div>
        {!['single', 'demo'].includes(import.meta.env.MODE) &&
          (me ? (
            <button
              className="hard"
              onClick={() => {
                onClose();
                open('account');
              }}
            >
              Account
            </button>
          ) : (
            <div className="btns menuAuth">
              <button className="hard" disabled={pending} onClick={() => authenticate('login')}>
                Log in
              </button>
              <button className="hard yellow" disabled={pending} onClick={() => authenticate('signup', online ? undefined : { piece: initialPiece(settings.piece) })}>
                Sign up
              </button>
            </div>
          ))}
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

const OPPONENT_COUNTS = PLAYER_COUNTS.map((count) => count - 1);
const LEVELS: [string, Settings['cpuLevel']][] = [
  ['Easy', 'easy'],
  ['Normal', 'normal'],
  ['Hard', 'hard'],
];

export function Setup({ settings, canResume, onStart, onResume, onBack }: { settings: Settings; canResume: boolean; onStart: (s: Settings) => void; onResume: () => void; onBack?: () => void }) {
  const { me } = useAccount();
  const [s, setS] = useState({ ...settings, piece: me?.piece ?? initialPiece(settings.piece) });
  useEffect(() => setS((s) => ({ ...s, piece: me?.piece ?? initialPiece(s.piece) })), [me?.piece]);
  const { picker, confirm, saving } = useGameIcon(s.piece, (piece) => setS({ ...s, piece }));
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
        <div className={`logo${onBack ? ' small' : ''}`}>{onBack ? 'Practice vs CPU' : 'WHEEL & DEAL'}</div>
        {!onBack && <div style={{ color: '#55554F', fontSize: 15, marginTop: 4 }}>Collect three full sets of different colors to win.</div>}
      </div>
      {row(
        'CPU opponents',
        <div className="seg">
          {OPPONENT_COUNTS.map((n) => (
            <button key={n} className={s.opponents === n ? 'on' : ''} onClick={() => setS({ ...s, opponents: n })}>
              {n}
            </button>
          ))}
        </div>,
      )}
      {row(
        'CPU skill',
        <div className="seg">
          {LEVELS.map(([label, level]) => (
            <button key={level} className={s.cpuLevel === level ? 'on' : ''} style={{ fontSize: 16 }} onClick={() => setS({ ...s, cpuLevel: level })}>
              {label}
            </button>
          ))}
        </div>,
      )}
      {picker}
      <div style={{ flex: 1 }} />
      {canResume && (
        <button className="hard" onClick={onResume}>
          Continue game
        </button>
      )}
      <button className="hard black" disabled={saving} onClick={() => confirm(() => onStart(s))}>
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
