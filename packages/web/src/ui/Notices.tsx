// "What just happened" notices: a short card drops in at the top whenever something changes hands
// (or someone says no), then slides away after a few seconds. Tap to dismiss early.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { card, colorsOf, isPropertyCard, type GameEvent, type PlayerId, type PublicPlayer } from '@landgrab/engine';
import type { Notice as StoreNotice, Seat } from '../game/store';
import { COLOR_LABEL } from '../theme';
import { Bill, MiniCard, Ph, PieceIcon, cardName, withMoney } from './cards';

interface Item {
  id: number;
  by: Seat;
  text: string;
  vis: ReactNode;
  /** Just Say No gets the loud version: blue card with a shake. */
  loud?: boolean;
  /** Small chip under the notice (e.g. you had no plays left to say no back). */
  hint?: string;
}

const SHOW_MS = 3200;

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function fan(ids: string[]) {
  return (
    <div className="vis" style={{ marginRight: 4 }}>
      {ids.slice(0, 5).map((id, i) => (
        // Toasts are small, so cards show as the board's mini cards (color bands only), which are made for this size.
        <div key={id} style={{ marginLeft: i ? -16 : 0, transform: `rotate(${(i - 1) * 5}deg)` }}>
          {isPropertyCard(id) ? <MiniCard id={id} color={colorsOf(id)[0]!} /> : <Bill v={card(id).value} w={40} h={24} fs={11} />}
        </div>
      ))}
    </div>
  );
}

export function describeNotices(events: GameEvent[], seatOf: (id: PlayerId) => Seat, players: PublicPlayer[], YOU: PlayerId, noPlaysHint = false): Omit<Item, 'id'>[] {
  const nm = (id: PlayerId) => (id === YOU ? 'you' : seatOf(id).name);
  const Nm = (id: PlayerId) => (id === YOU ? 'You' : seatOf(id).name);
  const whose = (id: PlayerId) => (id === YOU ? 'your ' : `${seatOf(id).name}'s `);
  const out: Omit<Item, 'id'>[] = [];
  const moves = events.filter((e): e is Extract<GameEvent, { type: 'propertyMoved' }> => e.type === 'propertyMoved');
  if (moves.length === 2) {
    // Forced Deal: the actor takes one card and gives one.
    const [take, give] = moves as [typeof moves[0], typeof moves[0]];
    out.push({
      by: seatOf(take.to),
      text: `${Nm(take.to)} swapped ${cardName(give.cardIds[0]!)} for ${whose(take.from)}${cardName(take.cardIds[0]!)}.`,
      vis: fan([give.cardIds[0]!, take.cardIds[0]!]),
    });
  } else if (moves.length === 1) {
    const m = moves[0]!;
    const props = m.cardIds.filter(isPropertyCard);
    let what = cardName(m.cardIds[0]!);
    if (props.length > 1) {
      const set = players.find((p) => p.id === m.to)?.sets.find((s) => props.every((c) => s.cards.includes(c)));
      what = `${set ? COLOR_LABEL[set.color] : ''} set`;
    }
    out.push({
      by: seatOf(m.to),
      text: `${Nm(m.to)} took ${m.from === YOU || props.length > 1 ? whose(m.from) : ''}${what}${m.from !== YOU && props.length === 1 ? ` from ${nm(m.from)}` : ''}.`,
      vis: fan(m.cardIds),
    });
  }
  for (const e of events) {
    if (e.type === 'paid') {
      out.push({
        by: seatOf(e.from),
        text: e.cardIds.length === 0 ? `${Nm(e.from)} had nothing to pay.` : `${Nm(e.from)} paid ${nm(e.to)}.`,
        vis: e.cardIds.length ? fan(e.cardIds) : null,
      });
    } else if (e.type === 'wildDiscarded') {
      const n = e.cardIds.length;
      out.push({
        by: seatOf(e.playerId),
        text: `${cap(whose(e.playerId))}lone Wild Card${n === 1 ? ' was' : 's were'} discarded.`,
        vis: fan(e.cardIds),
      });
    } else if (e.type === 'justSayNo') {
      out.push({
        by: seatOf(e.playerId),
        loud: true,
        text: `${Nm(e.playerId)} said no!`,
        vis: <Ph name="justSayNo" size={34} color="#D7262E" />,
        hint: noPlaysHint && e.playerId !== YOU ? 'No plays left to say no back' : undefined,
      });
    }
  }
  return out;
}

/** `noPlaysHint`: you hold a Just Say No but have no plays left on your own turn, so you can't say no back (jsnUsesPlayOnOwnTurn). */
export function Notices({ notice, seatOf, players, you, noPlaysHint = false }: { notice: StoreNotice | null; seatOf: (id: PlayerId) => Seat; players: PublicPlayer[]; you: PlayerId; noPlaysHint?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const next = useRef(0);
  const seen = useRef<number | null>(null);

  const slots = useRef(new Map<number, HTMLDivElement>());
  const leaving = useRef(new Set<number>());

  // Leaving: the notice rises and fades, then its slot folds shut so the ones below glide up
  // instead of jumping into the gap.
  const dismiss = (id: number) => {
    if (leaving.current.has(id)) return;
    leaving.current.add(id);
    const remove = () => {
      leaving.current.delete(id);
      setItems((xs) => xs.filter((x) => x.id !== id));
    };
    const slot = slots.current.get(id);
    const els = slot ? ([...slot.children] as HTMLElement[]) : [];
    if (!slot || !els.length || typeof slot.animate !== 'function') return remove();
    for (const el of els) el.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-30px)', opacity: 0 }], { duration: 280, easing: 'ease-in', fill: 'forwards' });
    const h = slot.offsetHeight;
    const fold = slot.animate(
      [
        { height: `${h}px`, marginBottom: '0px' },
        { height: '0px', marginBottom: '-10px' }, // -10px swallows the list's gap too
      ],
      { duration: 320, delay: 180, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' },
    );
    fold.finished.then(remove, remove);
  };

  useEffect(() => {
    if (!notice || seen.current === notice.id) return;
    seen.current = notice.id;
    const fresh = describeNotices(notice.events, seatOf, players, you, noPlaysHint).map((n) => ({ ...n, id: ++next.current }));
    if (!fresh.length) return;
    setItems((xs) => [...xs, ...fresh].slice(-3));
    for (const f of fresh) setTimeout(() => dismiss(f.id), SHOW_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notice]);

  if (!items.length) return null;
  return (
    <div className="notices">
      {items.map((n) => (
        <div
          key={n.id}
          className="noticeSlot"
          ref={(el) => {
            if (el) slots.current.set(n.id, el);
            else slots.current.delete(n.id);
          }}
        >
          <div className={n.loud ? 'notice loud' : 'notice'} onClick={() => dismiss(n.id)}>
            <div className="pc">
              <PieceIcon piece={n.by.piece} size={22} />
            </div>
            <div className="msg">{withMoney(n.text)}</div>
            {n.vis}
          </div>
          {n.hint && (
            <div className="noticeHint" onClick={() => dismiss(n.id)}>
              <Ph name="justSayNo" size={18} color="#D7262E" />
              {n.hint}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
