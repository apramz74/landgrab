import { describe, expect, it } from 'vitest';
import { isComplete, legalIntents, rentFor } from '../src';
import { p, run, table } from './helpers';

const wild = 'wild-pink-orange-1';
const pink = ['prop-pink-1', 'prop-pink-2', 'prop-pink-3'];
const full = { color: 'pink' as const, cards: [pink[0]!, pink[1]!, wild] };
const spare = { color: 'pink' as const, cards: [pink[2]!] };
const flip = { type: 'rearrange', cardId: wild, color: 'orange', setId: 'new' } as const;

describe('refilling same-color sets', () => {
  it('uses a stolen spare after a flip, with normal rent, play cost and undo', () => {
    const s = run(
      table([{ hand: ['act-slyDeal-1'], sets: [full] }, { sets: [spare] }]),
      ['a', { type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: pink[2]! }],
      ['a', flip],
    );
    const sets = p(s, 'a').sets;
    expect(sets.map(x => x.cards)).toEqual([pink, [wild]]);
    expect(sets[1]!.color).toBe('orange');
    expect(rentFor(sets[0]!, s.config)).toBe(4);
    expect(s.playsLeft).toBe(1);
    expect(p(run(s, ['a', { type: 'undo' }]), 'a').sets.map(x => x.cards)).toEqual([full.cards, spare.cards]);
  });

  it('keeps buildings on the refilled set when the spare came from hand', () => {
    const s = run(
      table([{ hand: spare.cards, sets: [{ ...full, house: 'act-house-1', hotel: 'act-hotel-1' }] }, {}]),
      ['a', { type: 'playProperty', cardId: pink[2]!, color: 'pink' }],
      ['a', flip],
    );
    expect(p(s, 'a').sets[0]).toMatchObject({ id: 'set-1', cards: pink, house: 'act-house-1', hotel: 'act-hotel-1' });
  });

  it('refills the payer’s set after paying with a wild', () => {
    const s = run(
      table([{ hand: ['act-birthday-1'] }, { sets: [full, spare] }]),
      ['a', { type: 'birthday', cardId: 'act-birthday-1' }],
      ['b', { type: 'pay', cardIds: [wild] }],
    );
    expect(p(s, 'b').sets.map(x => x.cards)).toEqual([pink]);
    expect(p(s, 'a').toPlace).toEqual([wild]);
  });

  it.each(['slyDeal', 'forcedDeal'] as const)('repairs a split board after %s before checking victory', type => {
    const giveCardId = 'prop-red-1';
    const cardId = 'act-' + type + '-1';
    const s = run(
      table([
        { hand: [cardId], sets: [{ color: 'red', cards: [giveCardId] }] },
        { sets: [{ color: 'pink', cards: pink.slice(0, 2) }, { color: 'pink', cards: [pink[2]!, wild] }] },
      ], { setsToWin: 1 }),
      ['a', { type, cardId, takeCardId: wild, giveCardId }],
    );
    expect(s.winner).toBe('b');
    expect(isComplete(p(s, 'b').sets[0]!)).toBe(true);
  });

  it('does not offer a move that splits a complete set into two partials', () => {
    const s = table([{ sets: [full, spare] }, {}]);
    expect(legalIntents(s, 'a').some(i => i.type === 'rearrange' && i.cardId === wild && i.color === 'pink')).toBe(false);
  });

  it('keeps a spare anchored when only one more card fits', () => {
    const s = run(table([{ sets: [full, { color: 'pink', cards: [pink[2]!, 'wild-any-1'] }] }, {}]), ['a', flip]);
    expect(p(s, 'a').sets.map(x => x.cards)).toEqual([
      [pink[0], pink[1], 'wild-any-1'], spare.cards, [wild],
    ]);
    expect(p(s, 'a').toPlace).toEqual([]);
  });

  it('leaves a second completed set untouched', () => {
    const other = { color: 'pink' as const, cards: ['wild-pink-orange-2', 'wild-any-1', 'wild-any-2'] };
    const s = run(table([{ sets: [full, other, spare] }, {}]), ['a', flip]);
    expect(p(s, 'a').sets.map(x => x.cards)).toEqual([pink, other.cards, [wild]]);
  });
});
