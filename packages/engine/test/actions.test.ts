import { describe, expect, it } from 'vitest';
import { apply } from '../src';
import { p, rejects, run, table } from './helpers';

const debt = { type: 'debtCollector', cardId: 'act-debtCollector-1', targetId: 'b' } as const;

describe('Just Say No', () => {
  it('the target cancels the action; it uses no play and both cards are discarded', () => {
    let s = run(table([{ hand: ['act-debtCollector-1'] }, { hand: ['act-justSayNo-1'], bank: ['money-5-1'] }]), ['a', debt]);
    expect(s.pending!.targets[0]!.waitingOn).toBe('target');
    s = run(s, ['b', { type: 'justSayNo', cardId: 'act-justSayNo-1' }]);
    // a has no Just Say No, so a accepts automatically and the debt is cancelled.
    expect(s.phase).toBe('play');
    expect(p(s, 'b').bank).toEqual(['money-5-1']);
    expect(s.discardPile).toEqual(['act-debtCollector-1', 'act-justSayNo-1']);
    expect(s.playsLeft).toBe(2);
  });

  it('a counter Just Say No lets the action through', () => {
    let s = run(
      table([{ hand: ['act-debtCollector-1', 'act-justSayNo-1'] }, { hand: ['act-justSayNo-2'], bank: ['money-5-1'] }]),
      ['a', debt],
      ['b', { type: 'justSayNo', cardId: 'act-justSayNo-2' }],
    );
    expect(s.pending!.targets[0]!.waitingOn).toBe('actor');
    rejects(s, 'b', { type: 'accept' }, 'not_asked');
    s = run(s, ['a', { type: 'justSayNo', cardId: 'act-justSayNo-1' }]);
    // b has none left, so the chain closes with 2 Just Say No: the debt stands.
    expect(s.pending!.targets[0]!.stage).toBe('pay');
    // Adam: a Just Say No on your own turn uses a play (the debt took one, the counter another).
    expect(s.playsLeft).toBe(1);
    s = run(s, ['b', { type: 'pay', cardIds: ['money-5-1'] }]);
    expect(p(s, 'a').bank).toEqual(['money-5-1']);
  });

  it('on your own turn it needs a play left; with none you just accept', () => {
    let s = table([{ hand: ['act-debtCollector-1', 'act-justSayNo-1'] }, { hand: ['act-justSayNo-2'], bank: ['money-5-1'] }]);
    s = { ...s, playsLeft: 1 };
    s = run(s, ['a', debt], ['b', { type: 'justSayNo', cardId: 'act-justSayNo-2' }]);
    // a holds a Just Say No but has no play left, so a accepts automatically: cancelled.
    expect(s.phase).toBe('play');
    expect(p(s, 'a').hand).toEqual(['act-justSayNo-1']);
    expect(p(s, 'b').bank).toEqual(['money-5-1']);
  });

  it('the old free rule stays available as a config flag', () => {
    const s = run(
      table([{ hand: ['act-debtCollector-1', 'act-justSayNo-1'] }, { hand: ['act-justSayNo-2'], bank: ['money-5-1'] }], { jsnUsesPlayOnOwnTurn: false }),
      ['a', debt],
      ['b', { type: 'justSayNo', cardId: 'act-justSayNo-2' }],
      ['a', { type: 'justSayNo', cardId: 'act-justSayNo-1' }],
    );
    expect(s.playsLeft).toBe(2);
  });

  it('three in a chain cancel', () => {
    const s = run(
      table([
        { hand: ['act-debtCollector-1', 'act-justSayNo-1'] },
        { hand: ['act-justSayNo-2', 'act-justSayNo-3'], bank: ['money-5-1'] },
      ]),
      ['a', debt],
      ['b', { type: 'justSayNo', cardId: 'act-justSayNo-2' }],
      ['a', { type: 'justSayNo', cardId: 'act-justSayNo-1' }],
      ['b', { type: 'justSayNo', cardId: 'act-justSayNo-3' }],
    );
    expect(s.phase).toBe('play');
    expect(p(s, 'b').bank).toEqual(['money-5-1']);
  });

  it('a target holding one may still accept', () => {
    const s = run(
      table([{ hand: ['act-debtCollector-1'] }, { hand: ['act-justSayNo-1'], bank: ['money-5-1'] }]),
      ['a', debt],
      ['b', { type: 'accept' }],
    );
    expect(s.pending!.targets[0]!.stage).toBe('pay');
    expect(p(s, 'b').hand).toEqual(['act-justSayNo-1']);
  });

  it('can be asked of every player when auto-accept is off', () => {
    const s = run(table([{ hand: ['act-debtCollector-1'] }, { bank: ['money-5-1'] }], { autoAcceptWithoutJsn: false }), ['a', debt]);
    expect(s.pending!.targets[0]!.stage).toBe('respond');
    rejects(s, 'b', { type: 'pay', cardIds: ['money-5-1'] }, 'nothing_owed');
  });

  it('on a Birthday, cancels only for the player who plays it', () => {
    let s = run(
      table([{ hand: ['act-birthday-1'] }, { hand: ['act-justSayNo-1'], bank: ['money-2-1'] }, { bank: ['money-2-2'] }]),
      ['a', { type: 'birthday', cardId: 'act-birthday-1' }],
    );
    expect(s.pending!.targets.map((t) => t.stage)).toEqual(['respond', 'pay']);
    s = run(s, ['b', { type: 'justSayNo', cardId: 'act-justSayNo-1' }], ['c', { type: 'pay', cardIds: ['money-2-2'] }]);
    expect(s.phase).toBe('play');
    expect(p(s, 'a').bank).toEqual(['money-2-2']);
    expect(p(s, 'b').bank).toEqual(['money-2-1']);
  });

  it('the attacker answers several chains by naming the target', () => {
    let s = run(
      table([
        { hand: ['act-birthday-1', 'act-justSayNo-1'] },
        { hand: ['act-justSayNo-2'], bank: ['money-2-1'] },
        { hand: ['act-justSayNo-3'], bank: ['money-2-2'] },
      ]),
      ['a', { type: 'birthday', cardId: 'act-birthday-1' }],
      ['b', { type: 'justSayNo', cardId: 'act-justSayNo-2' }],
      ['c', { type: 'justSayNo', cardId: 'act-justSayNo-3' }],
    );
    rejects(s, 'a', { type: 'accept' }, 'choose_target');
    s = run(s, ['a', { type: 'justSayNo', cardId: 'act-justSayNo-1', targetId: 'c' }]);
    // a now holds no Just Say No, so the chain with b closes as cancelled.
    expect(s.pending!.targets.map((t) => [t.playerId, t.stage, t.cancelled])).toEqual([
      ['b', 'done', true],
      ['c', 'pay', false],
    ]);
  });

  it('cancels the whole rent when played against Double the Rent', () => {
    const s = run(
      table([
        { hand: ['rent-red-yellow-1', 'act-doubleRent-1'], sets: [{ color: 'red', cards: ['prop-red-1'] }] },
        { hand: ['act-justSayNo-1'], bank: ['money-5-1'] },
      ]),
      ['a', { type: 'playRent', cardId: 'rent-red-yellow-1', setId: 'set-1', doubleRentIds: ['act-doubleRent-1'] }],
      ['b', { type: 'justSayNo', cardId: 'act-justSayNo-1' }],
    );
    expect(s.phase).toBe('play');
    expect(p(s, 'b').bank).toEqual(['money-5-1']);
  });

  it('with the variant on, cancels only the doubling', () => {
    const s = run(
      table(
        [
          { hand: ['rent-red-yellow-1', 'act-doubleRent-1'], sets: [{ color: 'red', cards: ['prop-red-1'] }] },
          { hand: ['act-justSayNo-1'], bank: ['money-5-1'] },
        ],
        { jsnCancelsOnlyDoubling: true },
      ),
      ['a', { type: 'playRent', cardId: 'rent-red-yellow-1', setId: 'set-1', doubleRentIds: ['act-doubleRent-1'] }],
      ['b', { type: 'justSayNo', cardId: 'act-justSayNo-1' }],
    );
    expect(s.pending!.targets[0]!.amount).toBe(2);
    expect(s.pending!.targets[0]!.stage).toBe('pay');
  });

  it('cannot be played when nothing is pending', () => {
    rejects(table([{ hand: ['act-justSayNo-1'] }, {}]), 'a', { type: 'justSayNo', cardId: 'act-justSayNo-1' }, 'nothing_pending');
  });
});

describe('Sly Deal', () => {
  it('takes a property that is not in a complete set', () => {
    const s = run(
      table([{ hand: ['act-slyDeal-1'] }, { sets: [{ color: 'red', cards: ['prop-red-1', 'prop-red-2'] }] }]),
      ['a', { type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: 'prop-red-2' }],
    );
    expect(p(s, 'a').sets[0]!.cards).toEqual(['prop-red-2']);
    expect(p(s, 'b').sets[0]!.cards).toEqual(['prop-red-1']);
  });

  it('cannot take from a complete set or from yourself', () => {
    const s = table([
      { hand: ['act-slyDeal-1'], sets: [{ color: 'red', cards: ['prop-red-3'] }] },
      { sets: [{ color: 'brown', cards: ['prop-brown-1', 'prop-brown-2'] }] },
    ]);
    rejects(s, 'a', { type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: 'prop-brown-1' }, 'set_complete');
    rejects(s, 'a', { type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: 'prop-red-3' }, 'bad_target');
  });

  it('can take a multicolor wild, which its new owner places on one of their sets', () => {
    let s = run(
      table([{ hand: ['act-slyDeal-1'], sets: [{ color: 'green', cards: ['prop-green-1'] }] }, { sets: [{ color: 'red', cards: ['prop-red-1', 'wild-any-1'] }] }]),
      ['a', { type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: 'wild-any-1' }],
    );
    expect(p(s, 'a').toPlace).toEqual(['wild-any-1']);
    rejects(s, 'a', { type: 'placeReceived', cardId: 'wild-any-1', color: 'red', setId: 'new' }, 'needs_anchor');
    s = run(s, ['a', { type: 'placeReceived', cardId: 'wild-any-1', color: 'green' }]);
    expect(p(s, 'a').sets[0]).toMatchObject({ color: 'green', cards: ['prop-green-1', 'wild-any-1'] });
  });

  it('taking the anchor discards the multicolor wild left behind', () => {
    const r = apply(
      table([{ hand: ['act-slyDeal-1'] }, { sets: [{ color: 'red', cards: ['prop-red-1', 'wild-any-1'] }] }]),
      'a',
      { type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: 'prop-red-1' },
    );
    if (!r.ok) throw new Error(r.error.message);
    const s = r.state;
    expect(p(s, 'b').sets).toEqual([]);
    expect(p(s, 'b').toPlace).toEqual([]);
    expect(s.discardPile).toContain('wild-any-1');
    expect(r.events).toContainEqual({ type: 'wildDiscarded', playerId: 'b', cardIds: ['wild-any-1'] });
  });

  it('a multicolor wild taken by a player with no set for it is discarded', () => {
    const s = run(
      table([{ hand: ['act-slyDeal-1'] }, { sets: [{ color: 'red', cards: ['prop-red-1', 'wild-any-1'] }] }]),
      ['a', { type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: 'wild-any-1' }],
    );
    expect(p(s, 'a').toPlace).toEqual([]);
    expect(p(s, 'a').sets).toEqual([]);
    expect(s.discardPile).toContain('wild-any-1');
  });

  it('a lone wild left behind keeps its place if another set can take it', () => {
    const s = run(
      table([
        { hand: ['act-slyDeal-1'] },
        { sets: [{ color: 'red', cards: ['prop-red-1', 'wild-any-1'] }, { color: 'green', cards: ['prop-green-1'] }] },
      ]),
      ['a', { type: 'slyDeal', cardId: 'act-slyDeal-1', takeCardId: 'prop-red-1' }],
    );
    // b still has a green set, so the wild waits to be placed there instead of being discarded.
    expect(p(s, 'b').toPlace).toEqual(['wild-any-1']);
    expect(s.discardPile).not.toContain('wild-any-1');
  });
});

describe('Forced Deal', () => {
  it('swaps one loose property for another', () => {
    const s = run(
      table([
        { hand: ['act-forcedDeal-1'], sets: [{ color: 'brown', cards: ['prop-brown-1'] }] },
        { sets: [{ color: 'darkBlue', cards: ['prop-darkBlue-1'] }] },
      ]),
      ['a', { type: 'forcedDeal', cardId: 'act-forcedDeal-1', giveCardId: 'prop-brown-1', takeCardId: 'prop-darkBlue-1' }],
    );
    expect(p(s, 'a').sets.map((x) => x.cards)).toEqual([['prop-darkBlue-1']]);
    expect(p(s, 'b').sets.map((x) => x.cards)).toEqual([['prop-brown-1']]);
  });

  it('neither card may come from a complete set', () => {
    const s = table([
      { hand: ['act-forcedDeal-1'], sets: [{ color: 'brown', cards: ['prop-brown-1', 'prop-brown-2'] }, { color: 'red', cards: ['prop-red-1'] }] },
      { sets: [{ color: 'darkBlue', cards: ['prop-darkBlue-1'] }] },
    ]);
    rejects(s, 'a', { type: 'forcedDeal', cardId: 'act-forcedDeal-1', giveCardId: 'prop-brown-1', takeCardId: 'prop-darkBlue-1' }, 'set_complete');
    rejects(s, 'a', { type: 'forcedDeal', cardId: 'act-forcedDeal-1', giveCardId: 'prop-darkBlue-1', takeCardId: 'prop-red-1' }, 'not_on_table');
  });
});

describe('Deal Breaker', () => {
  it('takes a complete set with its buildings', () => {
    const s = run(
      table([
        { hand: ['act-dealBreaker-1'] },
        { sets: [{ color: 'darkBlue', cards: ['prop-darkBlue-1', 'prop-darkBlue-2'], house: 'act-house-1', hotel: 'act-hotel-1' }] },
      ]),
      ['a', { type: 'dealBreaker', cardId: 'act-dealBreaker-1', setId: 'set-1' }],
    );
    expect(p(s, 'a').sets[0]).toMatchObject({ cards: ['prop-darkBlue-1', 'prop-darkBlue-2'], house: 'act-house-1', hotel: 'act-hotel-1' });
    expect(p(s, 'b').sets).toEqual([]);
  });

  it('only takes a complete set', () => {
    const s = table([{ hand: ['act-dealBreaker-1'] }, { sets: [{ color: 'darkBlue', cards: ['prop-darkBlue-1'] }] }]);
    rejects(s, 'a', { type: 'dealBreaker', cardId: 'act-dealBreaker-1', setId: 'set-1' }, 'set_incomplete');
  });
});

describe('winning', () => {
  const twoSets = [
    { color: 'brown' as const, cards: ['prop-brown-1', 'prop-brown-2'] },
    { color: 'darkBlue' as const, cards: ['prop-darkBlue-1', 'prop-darkBlue-2'] },
  ];

  it('the third set of a different color wins at once', () => {
    const s = run(table([{ hand: ['prop-utility-2'], sets: [...twoSets, { color: 'utility', cards: ['prop-utility-1'] }] }, {}]), [
      'a',
      { type: 'playProperty', cardId: 'prop-utility-2', color: 'utility' },
    ]);
    expect(s.phase).toBe('gameOver');
    expect(s.winner).toBe('a');
    rejects(s, 'a', { type: 'endTurn' }, 'game_over');
  });

  it('two sets of one color count once', () => {
    const s = table([
      {
        sets: [
          ...twoSets,
          { color: 'brown', cards: ['wild-lightBlue-brown-1', 'wild-any-1'] },
        ],
      },
      {},
    ]);
    const r = run(s, ['a', { type: 'endTurn' }]);
    expect(r.winner).toBeNull();
    const variant = run(table([{ sets: [...twoSets, { color: 'brown', cards: ['wild-lightBlue-brown-1', 'wild-any-1'] }] }, {}], { sameColorSetsCountTowardWin: true }), [
      'a',
      { type: 'endTurn' },
    ]);
    expect(variant.winner).toBe('a');
  });

  it('can happen on another player\'s turn: a Forced Deal hands them their third set', () => {
    const s = run(
      table([
        { hand: ['act-forcedDeal-1'], sets: [{ color: 'utility', cards: ['prop-utility-2'] }] },
        { sets: [...twoSets, { color: 'utility', cards: ['prop-utility-1'] }, { color: 'red', cards: ['prop-red-1'] }] },
      ]),
      ['a', { type: 'forcedDeal', cardId: 'act-forcedDeal-1', giveCardId: 'prop-utility-2', takeCardId: 'prop-red-1' }],
    );
    expect(s.winner).toBe('b');
    expect(s.phase).toBe('gameOver');
  });

  it('a received property completing the third set wins for the receiver', () => {
    const s = run(
      table([
        { hand: ['act-debtCollector-1'], sets: [...twoSets, { color: 'utility', cards: ['prop-utility-1'] }] },
        { sets: [{ color: 'utility', cards: ['prop-utility-2'] }] },
      ]),
      ['a', { type: 'debtCollector', cardId: 'act-debtCollector-1', targetId: 'b' }],
      ['b', { type: 'pay', cardIds: ['prop-utility-2'] }],
    );
    expect(s.winner).toBe('a');
  });

  it('three sets need 4 when configured', () => {
    const s = run(table([{ hand: ['prop-utility-2'], sets: [...twoSets, { color: 'utility', cards: ['prop-utility-1'] }] }, {}], { setsToWin: 4 }), [
      'a',
      { type: 'playProperty', cardId: 'prop-utility-2', color: 'utility' },
    ]);
    expect(s.winner).toBeNull();
  });
});
