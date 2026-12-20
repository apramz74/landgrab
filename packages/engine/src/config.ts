import data from './data/cards.json';
import type { GameConfig } from './types';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 7;
export const PLAYER_COUNTS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

export const DEFAULT_CONFIG: GameConfig = {
  handSize: data.rules.handSize,
  drawPerTurn: data.rules.drawPerTurn,
  drawWhenEmpty: data.rules.drawWhenEmpty,
  playsPerTurn: data.rules.playsPerTurn,
  handLimit: data.rules.handLimit,
  setsToWin: data.rules.setsToWin,
  sameColorSetsCountTowardWin: !data.rules.setsMustDifferInColor,
  hotelReplacesHouse: data.rules.hotelReplacesHouse,
  jsnCancelsOnlyDoubling: !data.rules.jsnCancelsWholeRent,
  autoAcceptWithoutJsn: true,
  jsnUsesPlayOnOwnTurn: true, // Adam, 2026-12-13
  rearrangeUsesPlay: true, // Adam, 2026-12-13: flipping a two-color wild is an action
};
