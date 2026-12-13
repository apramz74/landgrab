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

/** Player pieces: classic game-token shapes, drawn as original 24x24 line icons. */
export const PIECES = {
  hat: '<path d="M3 18.5h18"/><path d="M7 18.5V5.5h10v13"/><path d="M7 14.5h10"/>',
  car: '<path d="M3 15.5h18v-3l-3-1.2-3-4.3H8.5l-3.2 4.3L3 12.5z"/><circle cx="7.5" cy="16.5" r="2" fill="currentFill"/><circle cx="16.5" cy="16.5" r="2" fill="currentFill"/>',
  dog: '<path d="M6.5 5.5 3 11l3.5 1.5M17.5 5.5 21 11l-3.5 1.5"/><path d="M6.5 5.5h11V13a5.5 5.5 0 0 1-11 0z"/><circle cx="10" cy="10" r=".6"/><circle cx="14" cy="10" r=".6"/><path d="M11 14h2l-1 1.2z"/>',
  boot: '<path d="M7 3h6v9l5 2a3 3 0 0 1 2 3v3H7z"/><path d="M7 16.5h13"/>',
  boat: '<path d="M3 15h18l-3 5H6z"/><path d="M12 3v12"/><path d="M12 4.5 18 13h-6"/>',
} as const;
export type Piece = keyof typeof PIECES;
export const PIECE_LIST = Object.keys(PIECES) as Piece[];

/** Action card glyphs (24x24 line icons). */
export const GLYPHS: Record<string, string> = {
  slyDeal: '<path d="M4 12h12M12 7l5 5-5 5"/><path d="M20 5v14"/>',
  passGo: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  justSayNo: '<circle cx="12" cy="12" r="8"/><path d="M6.5 6.5l11 11"/>',
  forcedDeal: '<path d="M4 8h14M14 4l4 4-4 4"/><path d="M20 16H6M10 12l-4 4 4 4"/>',
  dealBreaker: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M13 5l-3 6 4 2-2 6"/>',
  debtCollector: '<rect x="3" y="6.5" width="18" height="11" rx="1.5"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v5M18 9.5v5"/>',
  birthday: '<path d="M4.5 20h15v-8h-15z"/><path d="M4.5 15.5c2.5 1.6 5 1.6 7.5 0s5-1.6 7.5 0"/><path d="M12 12V8.5"/><path d="M12 4c1.2 1.1 1.2 2.3 0 3.2-1.2-.9-1.2-2.1 0-3.2z"/>',
};

export const HOUSE_SVG = (size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 22"><path d="M12 1.5L22.5 10H19.5V20.5H4.5V10H1.5Z" fill="#1F9A4C" stroke="#1A1A1A" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
export const HOTEL_SVG = (size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 22"><path d="M3 20.5V7.5L8 4h8l5 3.5v13H14v-5h-4v5z" fill="#D7262E" stroke="#1A1A1A" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
