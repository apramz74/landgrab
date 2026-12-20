import { describe, expect, it } from 'vitest';
import { CARD_LIST, apply, createGame, viewFor } from '../src';
import { everyCard, p, rejects, run, table } from './helpers';

const players = (n: number) => 'abcdefgh'.slice(0, n).split('').map((id) => ({ id, name: id }));

describe('deck', () => {
  it('has 106 cards in the right mix', () => {
    const count = (k: string) => CARD_LIST.filter((c) => c.kind === k).length;
    expect(CARD_LIST).toHaveLength(106);
    expect(count('property')).toBe(28);
    expect(count('wild')).toBe(11);
    expect(count('action')).toBe(34);
    expect(count('rent')).toBe(13);
    expect(count('money')).toBe(20);
    const money = CARD_LIST.filter((c) => c.kind === 'money').reduce((s, c) => s + c.value, 0);
    expect(money).toBe(57);
    expect(new Set(CARD_LIST.map((c) => c.id)).size).toBe(106);
  });
});

describe('createGame', () => {
  it('deals 5 each and the first player draws 2 automatically', () => {
    const s = createGame({ players: players(3), seed: 42 });
    const first = s.players[s.currentPlayer]!;
    for (const pl of s.players) expect(pl.hand).toHaveLength(pl === first ? 7 : 5);
    expect(s.drawPile).toHaveLength(106 - 17);
    expect(s.phase).toBe('play');
    expect(s.playsLeft).toBe(3);
    expect(everyCard(s).sort()).toEqual(CARD_LIST.map((c) => c.id).sort());
  });

  it('is deterministic for a seed', () => {
    expect(createGame({ players: players(4), seed: 7 })).toEqual(createGame({ players: players(4), seed: 7 }));
    expect(createGame({ players: players(4), seed: 7 }).drawPile).not.toEqual(
      createGame({ players: players(4), seed: 8 }).drawPile,
    );
  });

  it('takes 2 to 7 players', () => {
    expect(() => createGame({ players: players(1), seed: 1 })).toThrow();
    expect(createGame({ players: players(7), seed: 1 }).players).toHaveLength(7);
    expect(() => createGame({ players: players(8), seed: 1 })).toThrow(/2 to 7 players/);
    expect(() => createGame({ players: [{ id: 'a', name: 'x' }, { id: 'a', name: 'y' }], seed: 1 })).toThrow();
  });
});

describe('turns', () => {
  it('allows 3 plays, then only ending the turn', () => {
    let s = table([{ hand: ['money-1-1', 'money-1-2', 'money-1-3', 'money-1-4'] }, {}]);
    s = run(s, ['a', { type: 'bank', cardId: 'money-1-1' }], ['a', { type: 'bank', cardId: 'money-1-2' }], ['a', { type: 'bank', cardId: 'money-1-3' }]);
    rejects(s, 'a', { type: 'bank', cardId: 'money-1-4' }, 'no_plays');
    s = run(s, ['a', { type: 'endTurn' }]);
    expect(s.currentPlayer).toBe(1);
    expect(s.playsLeft).toBe(3);
  });

  it('rejects moves out of turn and cards not in hand', () => {
    const s = table([{ hand: ['money-1-1'] }, { hand: ['money-1-2'] }]);
    rejects(s, 'b', { type: 'bank', cardId: 'money-1-2' }, 'not_your_turn');
    rejects(s, 'a', { type: 'bank', cardId: 'money-1-2' }, 'not_in_hand');
  });

  it('draws 2 at turn start, or 5 with an empty hand', () => {
    let s = table([{}, { hand: ['money-1-1'] }, {}]);
    s = run(s, ['a', { type: 'endTurn' }]);
    expect(p(s, 'b').hand).toHaveLength(3);
    s = run(s, ['b', { type: 'endTurn' }]);
    expect(p(s, 'c').hand).toHaveLength(5);
  });

  it('can turn off the draw-5 rule', () => {
    let s = table([{}, {}], { drawWhenEmpty: null });
    s = run(s, ['a', { type: 'endTurn' }]);
    expect(p(s, 'b').hand).toHaveLength(2);
  });

  it('makes you discard down to 7 at end of turn', () => {
    const hand = ['money-1-1', 'money-1-2', 'money-1-3', 'money-1-4', 'money-1-5', 'money-1-6', 'money-2-1', 'money-2-2', 'money-2-3'];
    let s = run(table([{ hand }, {}]), ['a', { type: 'endTurn' }]);
    expect(s.phase).toBe('discard');
    expect(s.currentPlayer).toBe(0);
    rejects(s, 'a', { type: 'discard', cardIds: ['money-1-1'] }, 'wrong_count');
    rejects(s, 'a', { type: 'discard', cardIds: ['money-1-1', 'money-1-1'] }, 'duplicate_card');
    s = run(s, ['a', { type: 'discard', cardIds: ['money-1-1', 'money-1-2'] }]);
    expect(p(s, 'a').hand).toHaveLength(7);
    expect(s.currentPlayer).toBe(1);
    expect(s.discardPile).toEqual(['money-1-1', 'money-1-2']);
  });

  it('has no hand limit when configured off', () => {
    const hand = ['money-1-1', 'money-1-2', 'money-1-3', 'money-1-4', 'money-1-5', 'money-1-6', 'money-2-1', 'money-2-2'];
    const s = run(table([{ hand }, {}], { handLimit: null }), ['a', { type: 'endTurn' }]);
    expect(s.currentPlayer).toBe(1);
  });

  it('Pass Go draws 2 and may go over 7 until end of turn', () => {
    const hand = ['act-passGo-1', 'money-1-1', 'money-1-2', 'money-1-3', 'money-1-4', 'money-1-5', 'money-1-6'];
    const s = run(table([{ hand }, {}]), ['a', { type: 'passGo', cardId: 'act-passGo-1' }]);
    expect(p(s, 'a').hand).toHaveLength(8);
    expect(s.playsLeft).toBe(2);
    expect(s.discardPile).toContain('act-passGo-1');
  });

  it('reshuffles the discard pile when the draw pile runs out', () => {
    let s = table([{}, {}]);
    s.discardPile = s.drawPile.slice(0, 50);
    s.drawPile = s.drawPile.slice(50, 51);
    s = run(s, ['a', { type: 'endTurn' }]);
    expect(p(s, 'b').hand).toHaveLength(5);
    expect(s.drawPile).toHaveLength(46);
    expect(s.discardPile).toHaveLength(0);
  });

  it('draws what it can when both piles are empty', () => {
    let s = table([{}, {}]);
    s.drawPile = s.drawPile.slice(0, 1);
    s = run(s, ['a', { type: 'endTurn' }]);
    expect(p(s, 'b').hand).toHaveLength(1);
  });

  it('does not change the input state', () => {
    const s = table([{ hand: ['money-1-1'] }, {}]);
    const before = JSON.stringify(s);
    apply(s, 'a', { type: 'bank', cardId: 'money-1-1' });
    expect(JSON.stringify(s)).toBe(before);
  });

  it('bumps the version on every accepted intent only', () => {
    const s = table([{ hand: ['money-1-1'] }, {}]);
    const r = apply(s, 'a', { type: 'bank', cardId: 'money-1-1' });
    expect(r.ok && r.state.version).toBe(s.version + 1);
  });
});

describe('viewFor', () => {
  it('shows your hand and only counts for others', () => {
    const s = table([{ hand: ['money-1-1', 'money-2-1'] }, { hand: ['money-5-1'] }]);
    const v = viewFor(s, 'b');
    expect(v.hand).toEqual(['money-5-1']);
    expect(v.players[0]!.handCount).toBe(2);
    expect(JSON.stringify(v)).not.toContain('money-2-1');
    expect(v.drawPileCount).toBe(s.drawPile.length);
    expect(v).not.toHaveProperty('drawPile');
    expect(v).not.toHaveProperty('rngState');
    expect(v.currentPlayer).toBe('a');
  });
});
