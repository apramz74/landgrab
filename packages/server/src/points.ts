import { thresholds } from './protocol';
import { dayOf } from './stats';
export type Result = { id: string; device: string; account: string | null; at: number; turns: number; level: string | null; cpu: number; won: number };
export function month(ms = Date.now()) {
  const day = dayOf(ms);
  return Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
}
export function score(rows: Pick<Result, 'cpu' | 'won'>[]) {
  const counts = [0, 0, 0, 0];
  for (const r of rows) counts[(r.cpu ? 2 : 0) + (r.won ? 0 : 1)]!++;
  return scoreCounts(counts);
}
export function scoreCounts(counts: number[]) {
  const [ow, ol, cw, cl] = counts as [number, number, number, number];
  const cpu = Math.min(100, cw * 2 + cl);
  return { counts, cpu, points: ow * 10 + ol * 4 + cpu };
}
// A rank earned k months ago still supplies a floor of rank - k.
export function rankAt(totals: { m: number; points: number }[], m: number) {
  return totals.reduce((best, t) => (t.m > m ? best : Math.max(best, thresholds.filter((n) => n <= t.points).length - 1 - (m - t.m))), 0);
}
