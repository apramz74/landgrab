// Discard down to the hand limit (design option C): tap cards into the toss slots, then DISCARD.
import { useState } from 'react';
import type { CardId } from '@landgrab/engine';
import { HandCard } from './cards';
import { SeeTable } from './Peek';

export function DiscardSheet({ hand, need, onDiscard }: { hand: CardId[]; need: number; onDiscard: (ids: CardId[]) => void }) {
  const [picked, setPicked] = useState<CardId[]>([]);
  const keep = hand.filter((c) => !picked.includes(c));
  const width = Math.min(window.innerWidth, 480);
  const slotW = Math.max(40, Math.min(72, Math.floor((width - 32 - 32 - 150) / need) - 8));
  const slotH = Math.round((slotW * 112) / 81);
  const cw = Math.min(81, Math.floor((width - 32 - 30) / 4));
  const full = picked.length === need;
  return (
    <>
      <div className="sheetBack" />
      <div className="sheet">
        <div className="sheetBody" style={{ paddingTop: 10 }}>
          <div data-peek className="peekHead">
            <div className="peekTop">
              <SeeTable />
            </div>
            <div className="toss">
              <div className="txt">
                <h2>TOO MANY</h2>
                <p>
                  Discard {need} to end your turn
                </p>
              </div>
              <div className="slots">
                {Array.from({ length: need }, (_, i) => {
                  const id = picked[i];
                  return id ? (
                    <div key={id} className="tossed" style={{ transform: `rotate(${i % 2 ? 2 : -3}deg)` }} onClick={() => setPicked(picked.filter((x) => x !== id))}>
                      <HandCard id={id} w={slotW} />
                      <span className="unpick" aria-label="Put back">
                        <svg width="10" height="10" viewBox="0 0 10 10" stroke="#fff" strokeWidth="1.8" strokeLinecap="round">
                          <path d="M2 2l6 6M8 2l-6 6" />
                        </svg>
                      </span>
                    </div>
                  ) : (
                    <div key={`e${i}`} className="slotEmpty" style={{ width: slotW, height: slotH }} />
                  );
                })}
              </div>
            </div>
          </div>
          <div className="label">Keep</div>
          <div className="keep">
            {keep.map((id) => (
              <HandCard key={id} id={id} w={cw} onClick={full ? undefined : () => setPicked([...picked, id])} />
            ))}
          </div>
        </div>
        <div className="sheetFoot">
          <button className="wide" disabled={!full} onClick={() => onDiscard(picked)}>
            Discard
          </button>
        </div>
      </div>
    </>
  );
}
