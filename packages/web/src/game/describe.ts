// Short text for toasts and prompts.
import { card, type GameEvent, type PendingAction, type PlayerId, type PublicPlayer } from '@landgrab/engine';
import { cardName } from '../ui/cards';
import { COLOR_LABEL } from '../theme';
import { YOU } from './store';

export type NameOf = (id: PlayerId) => string;

/** One line per thing worth noticing that someone else did. */
export function describeEvents(events: GameEvent[], name: NameOf): string[] {
  const out: string[] = [];
  for (const e of events) {
    switch (e.type) {
      case 'banked':
        if (e.playerId !== YOU) out.push(`${name(e.playerId)} banked ${card(e.cardId).value}`);
        break;
      case 'propertyPlayed':
        if (e.playerId !== YOU) out.push(`${name(e.playerId)} played ${cardName(e.cardId)}`);
        break;
      case 'actionPlayed': {
        if (e.playerId === YOU) break;
        const first = e.cardIds[0]!;
        const doubled = e.cardIds.length > 1 ? ` ×${2 ** (e.cardIds.length - 1)}` : '';
        const targets = e.targets.length === 0 ? '' : e.targets.length > 1 ? ' → everyone' : ` → ${name(e.targets[0]!)}`;
        out.push(`${name(e.playerId)}: ${cardName(first)}${doubled}${targets}`);
        break;
      }
      case 'justSayNo':
        out.push(`${name(e.playerId)} said no!`);
        break;
      case 'paid':
        if (e.from !== YOU) {
          const total = e.cardIds.reduce((n, c) => n + card(c).value, 0);
          out.push(e.cardIds.length ? `${name(e.from)} paid ${name(e.to)} ${total}` : `${name(e.from)} had nothing to pay`);
        }
        break;
      case 'propertyMoved':
        if (e.to !== YOU || e.from !== YOU) out.push(`${e.cardIds.length > 1 ? `${e.cardIds.length} cards` : cardName(e.cardIds[0]!)}: ${name(e.from)} → ${name(e.to)}`);
        break;
      case 'discarded':
        if (e.playerId !== YOU) out.push(`${name(e.playerId)} discarded ${e.cardIds.length}`);
        break;
      default:
        break;
    }
  }
  return out;
}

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
      return `charges you ${me?.amount ?? e.amount}.`;
  }
}
