// The card-play popup (design B/D): the tapped card zooms up over the dimmed board with its choices.
import { useState, type ReactNode } from 'react';
import { COLOR_DEFS, card, type CardId, type Color, type Intent, type PlayerView, type PropertySet, type SetId } from '@landgrab/engine';
import { COLOR_HEX } from '../theme';
import { HandCard, colorLabel } from './cards';
import { SeeTable } from './Peek';

export function SetButton({ color, set, label, disabled, onClick }: { color: Color; set?: PropertySet; label?: string; disabled?: boolean; onClick: () => void }) {
  const size = COLOR_DEFS[color].setSize;
  const have = set?.cards.length ?? 0;
  return (
    <button className="hard tile setBtn" disabled={disabled} onClick={onClick}>
      <div className="bandSide" style={{ background: COLOR_HEX[color] }} />
      <div className="lbl">{label ?? colorLabel(color).toUpperCase()}</div>
      <div className="preview">
        {Array.from({ length: Math.max(size, have) }, (_, i) =>
          i < have ? (
            <i key={i}>
              <span style={{ position: 'absolute', inset: '0 0 auto 0', height: 5, background: COLOR_HEX[color], borderBottom: '1px solid #1A1A1A' }} />
            </i>
          ) : (
            <i key={i} className="empty" />
          ),
        )}
      </div>
    </button>
  );
}

/** Height the popup needs below the zoomed card: question, stacked bars, Cancel. */
export function popupControlsH(rows: number, question: boolean) {
  const rowH = rows > 4 ? 44 : 52;
  return (question ? 44 : 0) + rows * (rowH + 12) + 56;
}

export interface CardPlayProps {
  cardId: CardId;
  view: PlayerView;
  /** Your legal intents right now. Empty when you can only look. */
  legal: Intent[];
  act: (i: Intent) => void;
  /** Go on to the player picker. rent carries the chosen set for an any-color rent card. */
  pick: (rent?: { setId: SetId; doubles: CardId[] }) => void;
  close: () => void;
  /** Width for the zoomed card, given the height the controls below it need. */
  zoomW: (controlsH: number) => number;
}

export function CardPlay({ cardId, view, legal, act, pick, close, zoomW }: CardPlayProps) {
  const [doubles, setDoubles] = useState(0);
  const c = card(cardId);
  const mine = legal.filter((i) => 'cardId' in i && i.cardId === cardId);
  const me = view.players.find((p) => p.id === view.you)!;
  const setById = (id: SetId) => me.sets.find((s) => s.id === id);
  const canBank = mine.some((i) => i.type === 'bank');
  const bank = () => act({ type: 'bank', cardId });

  let question: string | null = null;
  let choices: ReactNode = null;
  let showBank = canBank;
  let extra: ReactNode = null;

  if (c.kind === 'wild') {
    const plays = mine.filter((i): i is Extract<Intent, { type: 'playProperty' }> => i.type === 'playProperty');
    if (c.colors === 'any') {
      question = plays.length ? 'Add to which set?' : 'It needs a set with a property to join';
      choices = plays
        .filter((i) => i.setId !== 'new')
        .map((i) => <SetButton key={`${i.color}-${i.setId}`} color={i.color} set={setById(i.setId!)} onClick={() => act(i)} />);
    } else {
      question = plays.length ? 'Which set?' : null;
      choices = c.colors.map((color) => {
        const options = plays.filter((i) => i.color === color);
        // Prefer the fullest set with room; otherwise start a new one.
        const existing = options
          .filter((i) => i.setId !== 'new')
          .sort((a, b) => (setById(b.setId!)?.cards.length ?? 0) - (setById(a.setId!)?.cards.length ?? 0))[0];
        const choice = existing ?? options[0];
        return <SetButton key={color} color={color} set={existing ? setById(existing.setId!) : undefined} disabled={!choice} onClick={() => choice && act(choice)} />;
      });
    }
  } else if (c.kind === 'rent') {
    const rents = mine.filter((i): i is Extract<Intent, { type: 'playRent' }> => i.type === 'playRent');
    const setIds = [...new Set(rents.map((i) => i.setId))];
    const maxDoubles = Math.max(0, ...rents.map((i) => i.doubleRentIds?.length ?? 0));
    question = setIds.length ? 'Charge for which set?' : null;
    choices = setIds.map((setId) => {
      const set = setById(setId)!;
      const withD = rents.find((i) => i.setId === setId && (i.doubleRentIds?.length ?? 0) === doubles);
      return (
        <SetButton
          key={setId}
          color={set.color}
          set={set}
          disabled={!withD}
          onClick={() => {
            if (!withD) return;
            if (c.targets === 'onePlayer') pick({ setId, doubles: withD.doubleRentIds ?? [] });
            else act({ type: 'playRent', cardId, setId, doubleRentIds: withD.doubleRentIds ?? [] });
          }}
        />
      );
    });
    if (maxDoubles > 0) {
      extra = (
        <button className={`hard tile dblTile${doubles ? ' on' : ''}`} onClick={() => setDoubles((d) => (d + 1) % (maxDoubles + 1))}>
          <span className="lbl">{doubles === 0 ? 'Double the rent' : `Rent ×${2 ** doubles}`}</span>
          <span className="switch"><i /></span>
        </button>
      );
    }
  } else if (c.kind === 'action' && (c.action === 'house' || c.action === 'hotel')) {
    const builds = mine.filter((i): i is Extract<Intent, { type: 'playBuilding' }> => i.type === 'playBuilding');
    // Only the sets you can build on (Adam: don't show options you can't pick).
    question = builds.length ? 'Build on which set?' : null;
    choices = builds.map((i) => {
      const s = setById(i.setId)!;
      return <SetButton key={s.id} color={s.color} set={s} onClick={() => act(i)} />;
    });
  } else if (c.kind === 'action') {
    const targeted = ['slyDeal', 'forcedDeal', 'dealBreaker', 'debtCollector'].includes(c.action);
    const playable = mine.some((i) => i.type !== 'bank');
    if (c.action === 'justSayNo' || c.action === 'doubleRent') {
      // Played in answer to an action / together with a rent card, never on their own.
      question = c.action === 'justSayNo' ? 'Save it for when someone comes for you' : 'Play it from a rent card';
    } else if (playable) {
      choices = (
        <button
          key="play" className="hard tile yellow"
          onClick={() => {
            if (targeted) pick();
            else act(mine.find((i) => i.type !== 'bank')!);
          }}
        >
          Play it
        </button>
      );
    }
  } else if (c.kind === 'property') {
    const play = mine.find((i) => i.type === 'playProperty');
    if (play) choices = <button key="play" className="hard tile yellow" onClick={() => act(play)}>Play it</button>;
  }

  const interactive = legal.length > 0 && (canBank || mine.length > 0);
  if (!interactive) {
    showBank = false;
    choices = null;
    extra = null;
    question = null;
  }
  const bankTile = showBank ? (
    <button key="bank" className="hard tile" onClick={bank}>
      Play as cash
    </button>
  ) : null;
  // Stacked full-width bars (Adam picked A): the play choices first, Bank it always last.
  const tiles: ReactNode[] = [
    ...(Array.isArray(choices) ? choices : choices ? [choices] : []),
    ...(extra ? [<span key="dbl" style={{ display: 'contents' }}>{extra}</span>] : []),
    ...(bankTile ? [bankTile] : []),
  ];
  const tight = tiles.length > 4;
  const controlsH = popupControlsH(tiles.length, !!question);

  return (
    <div className="popup" data-peek onClick={close}>
      <SeeTable floating />
      <div onClick={(e) => e.stopPropagation()} className="zoom">
        <HandCard id={cardId} w={zoomW(controlsH)} />
      </div>
      {question && <div className="question">{question}</div>}
      {tiles.length > 0 && (
        <div className={`tiles${tight ? ' tight' : ''}`} onClick={(e) => e.stopPropagation()}>
          {tiles}
        </div>
      )}
      <button className="link" onClick={close}>
        {interactive ? 'Cancel' : 'Close'}
      </button>
    </div>
  );
}
