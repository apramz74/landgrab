// Colors, labels and line icons from the design mockups (/mnt/project-files/design).
import type { Color } from '@landgrab/engine';

export const INK = '#1A1A1A';
export const TABLE = '#E4ECEF';

export const COLOR_HEX: Record<Color, string> = {
  brown: '#7B3F2A',
  lightBlue: '#AEDBF0',
  pink: '#C2187A',
  orange: '#E8892B',
  red: '#D7262E',
  yellow: '#F5E12E',
  green: '#1F9A4C',
  darkBlue: '#1E4C9A',
  railroad: '#1A1A1A',
  utility: '#C6E3BE',
};

/** Colors dark enough to need white text on top. */
export const DARK_COLORS = new Set<Color>(['brown', 'pink', 'red', 'green', 'darkBlue', 'railroad']);

export const COLOR_LABEL: Record<Color, string> = {
  brown: 'Brown',
  lightBlue: 'Light Blue',
  pink: 'Pink',
  orange: 'Orange',
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  darkBlue: 'Dark Blue',
  railroad: 'Rail',
  utility: 'Utility',
};

export const RAINBOW =
  'linear-gradient(90deg,#7B3F2A 0 10%,#AEDBF0 10% 20%,#C2187A 20% 30%,#E8892B 30% 40%,#D7262E 40% 50%,#F5E12E 50% 60%,#1F9A4C 60% 70%,#1E4C9A 70% 80%,#1A1A1A 80% 90%,#C6E3BE 90%)';

export const BILL_TINT: Record<number, string> = {
  0: '#F4F4F0',
  1: '#EDEAC4',
  2: '#F2D5C4',
  3: '#D3E2C6',
  4: '#C7DFE8',
  5: '#CDBFE2',
  10: '#EEC46A',
};
export const billTint = (v: number) => BILL_TINT[v] ?? '#EEE';

export const CREAM = '#EDEAC4';

import { PH } from './icons';

/** Player pieces: simple classic game-token shapes, from Phosphor (fill). The first five are the originals; Adam picked the rest (2026-12-14). */
export const PIECE_LIST = ['car', 'dog', 'boot', 'boat', 'horse', 'train', 'plane', 'anchor', 'piggyBank', 'rocket', 'tractor', 'avocado', 'umbrella', 'fish', 'cactus', 'bird', 'key', 'motorbike'] as const;
export type Piece = (typeof PIECE_LIST)[number];
/** Old piece names that were replaced, so saved profiles and running rooms still show a piece. */
const RENAMED: Record<string, Piece> = { lighthouse: 'avocado' };
export const pieceOf = (p: string): Piece => RENAMED[p] ?? ((PIECE_LIST as readonly string[]).includes(p) ? (p as Piece) : 'horse');

/** A Phosphor icon as an SVG string, for places that set innerHTML. */
export const phSvg = (name: string, size: number, color: string) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 256 256" fill="${color}" style="display:block">${PH[name] ?? ''}</svg>`;
export const HOUSE_SVG = (size: number) => phSvg('house', size, '#1F9A4C');
export const HOTEL_SVG = (size: number) => phSvg('hotel', size, '#D7262E');
