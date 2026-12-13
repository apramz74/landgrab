// Short text for toasts and prompts.
import type { PendingAction, PublicPlayer } from '@landgrab/engine';
import { cardName } from '../ui/cards';
import { COLOR_LABEL } from '../theme';
import { YOU } from './store';

/** "wants your Harbor St." etc., for the Just Say No prompt aimed at you. */
export function threatLine(p: PendingAction, players: PublicPlayer[]): string {
  const e = p.effect;
  const me = p.targets.find((t) => t.playerId === YOU);
  switch (e.kind) {
    case 'slyDeal':
      return `wants your ${cardName(e.takeCardId)}.`;
    case 'forcedDeal':
      return `wants your ${cardName(e.takeCardId)} for their ${cardName(e.giveCardId)}.`;
    case 'dealBreaker': {
      const set = players.flatMap((x) => x.sets).find((s) => s.id === e.setId);
      return `wants your ${set ? COLOR_LABEL[set.color] : ''} set.`;
    }
    case 'charge':
      return `charges you ${me?.amount ?? e.amount}M.`;
  }
}
