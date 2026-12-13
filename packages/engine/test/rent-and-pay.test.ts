import { describe, expect, it } from 'vitest';
import { apply } from '../src';
import { p, rejects, run, table } from './helpers';

const redSet = { color: 'red' as const, cards: ['prop-red-1', 'prop-red-2'] }; // rent 3

describe('rent', () => {
  it('a two-color rent charges every other player the set rent', () => {
    const s = run(
      table([{ hand: ['rent-red-yellow-1'], sets: [redSet] }, { bank: ['money-3-1'] }, { bank: ['money-5-1'] }]),
      ['a', { type: 'playRent', cardId: 'rent-red-yellow-1', setId: 'set-1' }],
    );
    expect(s.phase).toBe('respond');
    expect(s.pending!.targets.map((t) => [t.playerId, t.amount, t.stage])).toEqual([
      ['b', 3, 'pay'],
      ['c', 3, 'pay'],
    ]);
  });

  it('rejects a set the card does not cover, and an any-color rent with no target', () => {
    const s = table([{ hand: ['rent-red-yellow-1', 'rent-any-1'], sets: [{ color: 'green', cards: ['prop-green-1'] }] }, {}]);
    rejects(s, 'a', { type: 'playRent', cardId: 'rent-red-yellow-1', setId: 'set-1' }, 'wrong_color');
    rejects(s, 'a', { type: 'playRent', cardId: 'rent-any-1', setId: 'set-1' }, 'bad_target');
  });

  it('an any-color rent charges one chosen player', () => {
    const s = run(
      table([{ hand: ['rent-any-1'], sets: [redSet] }, { bank: ['money-3-1'] }, { bank: ['money-3-2'] }]),
      ['a', { type: 'playRent', cardId: 'rent-any-1', setId: 'set-1', targetId: 'c' }],
    );
    expect(s.pending!.targets.map((t) => t.playerId)).toEqual(['c']);
  });

  it('Double the Rent doubles, twice quadruples, each using a play', () => {
    const s0 = table([
      { hand: ['rent-red-yellow-1', 'act-doubleRent-1', 'act-doubleRent-2'], sets: [redSet] },
      { bank: ['money-10-1', 'money-5-1'] },
    ]);
    const one = run(s0, ['a', { type: 'playRent', cardId: 'rent-red-yellow-1', setId: 'set-1', doubleRentIds: ['act-doubleRent-1'] }]);
    expect(one.pending!.targets[0]!.amount).toBe(6);
    expect(one.playsLeft).toBe(1);
    const two = run(s0, ['a', { type: 'playRent', cardId: 'rent-red-yellow-1', setId: 'set-1', doubleRentIds: ['act-doubleRent-1', 'act-doubleRent-2'] }]);
    expect(two.pending!.targets[0]!.amount).toBe(12);
    expect(two.playsLeft).toBe(0);
    const late = { ...s0, playsLeft: 1 };
    rejects(late, 'a', { type: 'playRent', cardId: 'rent-red-yellow-1', setId: 'set-1', doubleRentIds: ['act-doubleRent-1'] }, 'no_plays');
  });

  it('adds house and hotel to the rent', () => {
    const s = run(
      table([
        { hand: ['rent-red-yellow-1'], sets: [{ color: 'red', cards: ['prop-red-1', 'prop-red-2', 'prop-red-3'], house: 'act-house-1', hotel: 'act-hotel-1' }] },
        { bank: ['money-10-1', 'money-5-1'] },
      ]),
      ['a', { type: 'playRent', cardId: 'rent-red-yellow-1', setId: 'set-1' }],
    );
    expect(s.pending!.targets[0]!.amount).toBe(6 + 7);
  });
});

describe('Debt Collector and Birthday', () => {
  it('Debt Collector charges one player 5', () => {
    const s = run(table([{ hand: ['act-debtCollector-1'] }, { bank: ['money-10-1'] }]), [
      'a',
      { type: 'debtCollector', cardId: 'act-debtCollector-1', targetId: 'b' },
    ]);
    expect(s.pending!.targets[0]!.amount).toBe(5);
    rejects(table([{ hand: ['act-debtCollector-1'] }, {}]), 'a', { type: 'debtCollector', cardId: 'act-debtCollector-1', targetId: 'a' }, 'bad_target');
  });

  it('Birthday charges everyone else 2 and they pay in any order', () => {
    let s = run(table([{ hand: ['act-birthday-1'] }, { bank: ['money-2-1'] }, { bank: ['money-2-2'] }]), [
      'a',
      { type: 'birthday', cardId: 'act-birthday-1' },
    ]);
    s = run(s, ['c', { type: 'pay', cardIds: ['money-2-2'] }]);
    expect(s.phase).toBe('respond');
    s = run(s, ['b', { type: 'pay', cardIds: ['money-2-1'] }]);
    expect(s.phase).toBe('play');
    expect(s.pending).toBeNull();
    expect(p(s, 'a').bank.sort()).toEqual(['money-2-1', 'money-2-2']);
  });
});

describe('paying', () => {
  const owe5 = (b: Parameters<typeof table>[0][1]) =>
    run(table([{ hand: ['act-debtCollector-1'] }, b]), ['a', { type: 'debtCollector', cardId: 'act-debtCollector-1', targetId: 'b' }]);

  it('gives no change', () => {
    const s = run(owe5({ bank: ['money-10-1', 'money-1-1'] }), ['b', { type: 'pay', cardIds: ['money-10-1'] }]);
    expect(p(s, 'a').bank).toEqual(['money-10-1']);
    expect(p(s, 'b').bank).toEqual(['money-1-1']);
  });

  it('must cover the debt unless it is everything', () => {
    const s = owe5({ bank: ['money-1-1', 'money-3-1'], sets: [{ color: 'brown', cards: ['prop-brown-1'] }] });
    rejects(s, 'b', { type: 'pay', cardIds: ['money-3-1'] }, 'too_little');
    rejects(s, 'b', { type: 'pay', cardIds: ['money-3-1', 'money-3-1'] }, 'duplicate_card');
    const r = run(s, ['b', { type: 'pay', cardIds: ['money-1-1', 'money-3-1', 'prop-brown-1'] }]);
    expect(r.phase).toBe('play');
    expect(p(r, 'a').sets[0]!.cards).toEqual(['prop-brown-1']);
  });

  it('a player with nothing on the table pays nothing', () => {
    const s = owe5({ hand: ['money-10-1'] });
    expect(s.phase).toBe('play');
    expect(p(s, 'b').hand).toEqual(['money-10-1']);
  });

  it('never pays from hand, and a multicolor wild cannot pay', () => {
    const s = owe5({ hand: ['money-5-1'], bank: ['money-1-1'], sets: [{ color: 'red', cards: ['prop-red-1', 'wild-any-1'] }] });
    rejects(s, 'b', { type: 'pay', cardIds: ['money-5-1'] }, 'not_payable');
    rejects(s, 'b', { type: 'pay', cardIds: ['wild-any-1'] }, 'not_payable');
    run(s, ['b', { type: 'pay', cardIds: ['money-1-1', 'prop-red-1'] }]);
  });

  it('paying away the anchor leaves the multicolor wild unplaced until a new anchor', () => {
    let s = owe5({ bank: ['money-5-1'], sets: [{ color: 'red', cards: ['prop-red-1', 'wild-any-1'] }] });
    s = run(s, ['b', { type: 'pay', cardIds: ['prop-red-1', 'money-5-1'] }]);
    expect(p(s, 'b').sets).toEqual([]);
    expect(p(s, 'b').toPlace).toEqual(['wild-any-1']);
    s = run(s, ['a', { type: 'endTurn' }]);
    // b has nowhere to put it, so it does not block the turn.
    s.players[1]!.hand.push('prop-green-1');
    s.drawPile = s.drawPile.filter((c) => c !== 'prop-green-1');
    s = run(s, ['b', { type: 'playProperty', cardId: 'prop-green-1', color: 'green' }]);
    rejects(s, 'b', { type: 'endTurn' }, 'place_first');
    s = run(s, ['b', { type: 'placeReceived', cardId: 'wild-any-1', color: 'green' }]);
    expect(p(s, 'b').sets[0]!.cards).toEqual(['prop-green-1', 'wild-any-1']);
  });

  it('a paid wild waits for its receiver to place it', () => {
    let s = owe5({ sets: [{ color: 'red', cards: ['wild-red-yellow-1'] }] });
    s = run(s, ['b', { type: 'pay', cardIds: ['wild-red-yellow-1'] }]);
    expect(p(s, 'a').toPlace).toEqual(['wild-red-yellow-1']);
    rejects(s, 'a', { type: 'endTurn' }, 'place_first');
    s = run(s, ['a', { type: 'placeReceived', cardId: 'wild-red-yellow-1', color: 'yellow' }]);
    expect(p(s, 'a').sets[0]!.color).toBe('yellow');
  });

  it('buildings can pay, go to the bank, and leave the set legal', () => {
    let s = owe5({
      sets: [{ color: 'red', cards: ['prop-red-1', 'prop-red-2', 'prop-red-3'], house: 'act-house-1', hotel: 'act-hotel-1' }],
    });
    s = run(s, ['b', { type: 'pay', cardIds: ['act-house-1', 'prop-red-1'] }]);
    expect(p(s, 'a').bank).toEqual(['act-house-1']);
    // The set broke: the hotel sits aside, waiting for the next complete set.
    expect(p(s, 'b').sets[0]!.hotel).toBeNull();
    expect(p(s, 'b').looseBuildings).toEqual(['act-hotel-1']);
  });

  it('paying with everything includes a house that sits on the set', () => {
    let s = owe5({ sets: [{ color: 'brown', cards: ['prop-brown-1', 'prop-brown-2'], house: 'act-house-1' }] });
    rejects(s, 'b', { type: 'pay', cardIds: ['prop-brown-1', 'prop-brown-2'] }, 'too_little');
    s = run(s, ['b', { type: 'pay', cardIds: ['prop-brown-1', 'prop-brown-2', 'act-house-1'] }]);
    expect(s.phase).toBe('play');
    expect(p(s, 'a').bank).toEqual(['act-house-1']);
    expect(p(s, 'a').sets[0]!.cards).toEqual(['prop-brown-1', 'prop-brown-2']);
    expect(p(s, 'b').sets).toEqual([]);
  });

  it('a received house goes to the bank, not onto a set', () => {
    const s = run(
      table([{ hand: ['act-debtCollector-1'], sets: [{ color: 'brown', cards: ['prop-brown-1', 'prop-brown-2'] }] }, { bank: ['act-house-1', 'money-2-1'] }]),
      ['a', { type: 'debtCollector', cardId: 'act-debtCollector-1', targetId: 'b' }],
      ['b', { type: 'pay', cardIds: ['act-house-1', 'money-2-1'] }],
    );
    expect(p(s, 'a').sets[0]!.house).toBeNull();
    expect(p(s, 'a').bank).toContain('act-house-1');
  });
});

describe('a pending action blocks the turn', () => {
  it('the attacker cannot play on until everyone has paid', () => {
    const s = run(table([{ hand: ['act-debtCollector-1', 'money-1-1'] }, { bank: ['money-5-1'] }]), [
      'a',
      { type: 'debtCollector', cardId: 'act-debtCollector-1', targetId: 'b' },
    ]);
    rejects(s, 'a', { type: 'bank', cardId: 'money-1-1' }, 'waiting');
    expect(apply(s, 'b', { type: 'pay', cardIds: ['money-5-1'] }).ok).toBe(true);
  });
});
