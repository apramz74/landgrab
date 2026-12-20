import { createRequire } from 'node:module';
import { vi } from 'vitest';
import type { Env } from '../src/worker';
import { Stats } from '../src/statsStore';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(protected ctx: DurableObjectState) {}
  },
}));

// Exercise the real storage queries with SQLite, without a Cloudflare account.
export function database() {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec(q: string, ...args: unknown[]) {
      if (q.includes('CREATE TABLE IF NOT EXISTS campaigns')) return db.exec(q);
      const rows = db.prepare(q).all(...args);
      return Object.assign(rows, { rowsWritten: db.prepare('SELECT changes() AS n').get().n, toArray: () => rows, one: () => rows[0] });
    },
  };
  return { db, open: () => new Stats({ storage: { sql } } as unknown as DurableObjectState, {} as Env) };
}
