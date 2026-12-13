// Win screen (Adam picked "Victory lap"): the winner's piece, a big white headline, the three
// sets that won fanned like a trophy hand, and confetti of little property cards and bills.
import { useMemo } from 'react';
import { isComplete, type CardId, type PropertySet } from '@landgrab/engine';
import { COLOR_HEX } from '../theme';
import type { Seat } from '../game/store';
import { Bill, HandCard, PieceIcon, headerH } from './cards';

const CONFETTI_COLORS = ['red', 'yellow', 'green', 'darkBlue', 'pink', 'orange', 'lightBlue'] as const;
const BILLS = [1, 2, 5, 10, 3, 4];

function rnd(i: number) {
  const x = Math.sin(i * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

/** The sets that won: complete sets, one per color, up to three. */
export function winningSets(sets: PropertySet[]): PropertySet[] {
  const seen = new Set<string>();
  return sets.filter((s) => isComplete(s) && !seen.has(s.color) && seen.add(s.color)).slice(0, 3);
}

function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        left: rnd(i) * 100,
        delay: -rnd(i + 31) * 7,
        dur: 5.5 + rnd(i + 61) * 3.5,
        spin: (rnd(i + 7) > 0.5 ? 1 : -1) * (180 + rnd(i + 3) * 360),
        r0: rnd(i + 11) * 90 - 45,
        bill: i % 4 === 0 ? BILLS[i % BILLS.length]! : 0,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]!,
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden>
      {bits.map((b, i) => (
        <div
          key={i}
          className="bit"
          style={{ left: `${b.left}%`, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`, ['--r0' as string]: `${b.r0}deg`, ['--spin' as string]: `${b.spin}deg` }}
        >
          {b.bill ? (
            <Bill v={b.bill} w={40} h={24} fs={11} />
          ) : (
            <div className="mini">
              <i style={{ background: COLOR_HEX[b.color] }} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function WinnerModal({
  seat, you, sets, onAgain, onHome, waitingFor, homeLabel = 'Change players',
}: {
  seat: Seat; you: boolean; sets: PropertySet[]; onAgain: (() => void) | null; onHome: () => void; waitingFor?: string | null; homeLabel?: string;
}) {
  const won = winningSets(sets);
  const headline = you ? 'You win!' : `${seat.name} wins!`;
  // One line always: shrink long names rather than wrap.
  const fs = Math.min(64, Math.floor(330 / (headline.length * 0.66)));
  const width = Math.min(window.innerWidth, 480);
  const cw = Math.min(100, Math.floor((width - 40 - 16) / 3));
  const ch = Math.round((cw * 112) / 81);
  return (
    <div className="winWrap">
      <Confetti />
      <div className="winBody">
        <div className="winBadge">
          <PieceIcon piece={seat.piece} size={48} />
        </div>
        <div className="winTitle" style={{ fontSize: fs }}>
          {headline}
        </div>
        <div className="winSets">
          {won.map((set, si) => {
            const ids: CardId[] = [...set.cards, ...(set.house ? [set.house] : []), ...(set.hotel ? [set.hotel] : [])];
            const tilt = (si - (won.length - 1) / 2) * 7;
            return (
              <div key={set.id} className="winSet" style={{ ['--tilt' as string]: `${tilt}deg`, ['--lift' as string]: `${tilt === 0 ? -12 : 0}px`, animationDelay: `${0.35 + si * 0.12}s` }}>
                <div className="stackCol">
                  {ids.map((id, i) => (
                    <div key={id} className="slot" style={i ? { marginTop: headerH(cw) + 2 - ch } : undefined}>
                      <HandCard id={id} w={cw} asColor={set.color} />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className="winBtns">
          {onAgain ? (
            <button className="hard yellow" onClick={onAgain}>
              Play again
            </button>
          ) : (
            waitingFor && <div className="waitNote" style={{ color: '#fff' }}>Waiting for {waitingFor} to start the next game</div>
          )}
          <button className="link" onClick={onHome}>
            {homeLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
