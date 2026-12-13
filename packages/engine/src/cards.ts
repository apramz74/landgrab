import data from './data/cards.json';
import type { CardDef, CardId, Color, ColorDef } from './types';

/** Per-color set size and rent table. */
export const COLOR_DEFS = data.colors as Record<Color, ColorDef>;

export const HOUSE_BONUS = data.buildings.house.rentBonus;
export const HOTEL_BONUS = data.buildings.hotel.rentBonus;

/** Every card in the deck, in a fixed order. */
export const CARD_LIST: readonly CardDef[] = data.cards as CardDef[];

const BY_ID = new Map<CardId, CardDef>(CARD_LIST.map((c) => [c.id, c]));

export function card(id: CardId): CardDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`Unknown card ${id}`);
  return def;
}

export function isCard(id: CardId): boolean {
  return BY_ID.has(id);
}

export function cardValue(id: CardId): number {
  return card(id).value;
}

/** Property or property wild: lives in a set, never in a bank or back in a hand. */
export function isPropertyCard(id: CardId): boolean {
  const k = card(id).kind;
  return k === 'property' || k === 'wild';
}

/** A multicolor wild: no value, cannot pay, cannot be charged rent on its own. */
export function isAnyWild(id: CardId): boolean {
  const c = card(id);
  return c.kind === 'wild' && c.colors === 'any';
}

export function isAction(id: CardId, action?: string): boolean {
  const c = card(id);
  return c.kind === 'action' && (action === undefined || c.action === action);
}

/** Colors a property card may count as. */
export function colorsOf(id: CardId): readonly Color[] {
  const c = card(id);
  if (c.kind === 'property') return [c.color];
  if (c.kind === 'wild') return c.colors === 'any' ? (Object.keys(COLOR_DEFS) as Color[]) : c.colors;
  return [];
}

export function canBeColor(id: CardId, color: Color): boolean {
  return colorsOf(id).includes(color);
}
