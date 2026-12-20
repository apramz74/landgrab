import { DurableObject } from 'cloudflare:workers';
import type { Env } from './worker';
import { isDeviceId, deviceLabel } from './stats';
import { month, score, scoreCounts, rankAt, type Result } from './points';
import { owned, NAME_MAX } from './protocol';
import { begin, identity, type Flow } from './auth';
import type { WebAuthnCredential } from '@simplewebauthn/server';
type Account = { id: string; name: string; piece: string; joined: number };
export const cookie = (r: Request, k: string) =>
  r.headers
    .get('Cookie')
    ?.split(/; */)
    .find((v) => v.startsWith('__Host-' + k + '='))
    ?.split('=')[1] ?? '';
const session = (key: string) => '__Host-league=' + key + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + (key ? 15552000 : 0);
const nameOf = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, NAME_MAX) : 'Guest');
const uuid = () => crypto.randomUUID();
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export class League extends DurableObject<Env> {
  private db = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db.exec(`
 CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,subject TEXT UNIQUE,name TEXT,piece TEXT,joined INTEGER,credential TEXT);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid TEXT,expires INTEGER);
 CREATE TABLE IF NOT EXISTS flows(token TEXT PRIMARY KEY,data TEXT,expires INTEGER);
 CREATE TABLE IF NOT EXISTS devices(device TEXT PRIMARY KEY,uid TEXT,label TEXT);
 CREATE TABLE IF NOT EXISTS results(uid TEXT,game TEXT,m INTEGER,cpu INTEGER,won INTEGER,turns INTEGER,level TEXT,PRIMARY KEY(uid,game));
 CREATE INDEX IF NOT EXISTS standings ON results(m,uid);`);
  }
  private get<T extends Record<string, SqlStorageValue>>(query: string, ...args: SqlStorageValue[]) {
    return this.db.exec<T>(query, ...args).toArray()[0];
  }
  private user(token: string) {
    return this.get<Account>('SELECT a.id,name,piece,joined FROM accounts a JOIN sessions s ON s.uid=a.id WHERE token=? AND expires>?', token, Date.now());
  }
  // Only the preceding two months can still contribute a positive rank floor.
  private board(m: number, only?: string) {
    const rows = this.db.exec<{ uid: string; m: number; cpu: number; won: number; n: number }>(
      'SELECT uid,m,cpu,won,count(*) n FROM results WHERE m BETWEEN ? AND ? AND (? IS NULL OR uid=?) GROUP BY uid,m,cpu,won',
      m - 2,
      m,
      only ?? null,
      only ?? null,
    );
    const scores = new Map<string, Map<number, number[]>>();
    for (const r of rows) {
      const months = scores.get(r.uid) ?? new Map<number, number[]>();
      const counts = months.get(r.m) ?? [0, 0, 0, 0];
      counts[(r.cpu ? 2 : 0) + (r.won ? 0 : 1)] = r.n;
      months.set(r.m, counts);
      scores.set(r.uid, months);
    }
    return this.db
      .exec<Account>('SELECT id,name,piece,joined FROM accounts WHERE joined<=? AND (? IS NULL OR id=?) ORDER BY rowid', m, only ?? null, only ?? null)
      .toArray()
      .map((a) => {
        const months = scores.get(a.id) ?? new Map<number, number[]>();
        const rank = rankAt(
          Array.from(months, ([m, c]) => ({ m, points: scoreCounts(c).points })),
          m,
        );
        return {
          id: a.id,
          name: a.name,
          piece: owned(rank).some((piece) => piece === a.piece) ? a.piece : 'boat',
          rank,
          ...scoreCounts(months.get(m) ?? [0, 0, 0, 0]),
        };
      })
      .sort((a, b) => b.points - a.points)
      .map((a, i) => ({ ...a, place: i + 1 }));
  }
  private profile(uid: string) {
    const m = month();
    const row = this.board(m).find((r) => r.id === uid);
    if (!row) throw Error();
    const { id, ...me } = row;
    return json({ me, m });
  }
  accountId(token: string) {
    return this.user(token)?.id;
  }
  // Resolve names only for the private dashboard. Edits and deletion take effect immediately.
  statsNames(ids: string[]) {
    const names: Record<string, string> = {};
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const query = `SELECT id,name FROM accounts WHERE id IN (${chunk.map(() => '?').join(',')})`;
      for (const row of this.db.exec<{ id: string; name: string }>(query, ...chunk)) names[row.id] = row.name;
    }
    return names;
  }
  seat(token: string) {
    const a = this.user(token);
    if (!a) return null;
    return { id: a.id, rank: this.board(month(), a.id)[0]!.rank };
  }
  private owner(device: string) {
    return this.get<{ uid: string }>('SELECT uid FROM devices WHERE device=?', device)?.uid;
  }
  record(rows: Result[], claim?: string) {
    this.ctx.storage.transactionSync(() => {
      for (const r of rows) {
        const uid = r.account ?? claim;
        if (!uid || r.turns < 8 || !this.get('SELECT id FROM accounts WHERE id=?', uid)) continue;
        if (r.cpu && this.owner(r.device) !== uid) continue;
        this.db.exec('INSERT OR IGNORE INTO results VALUES(?,?,?,?,?,?,?)', uid, r.id, claim ? month() : month(r.at), r.cpu, r.won, r.turns, r.level);
      }
    });
  }
  private history(device: string) {
    return this.env.STATS.get(this.env.STATS.idFromName('global')).results(device);
  }
  async fetch(req: Request) {
    const url = new URL(req.url),
      op = url.pathname.slice('/api/account/'.length);
    try {
      if (req.method !== 'POST' || req.headers.get('Origin') !== url.origin || req.headers.get('Content-Type') !== 'application/json') return json({}, 403);
      const b: any = await req.json();
      const token = cookie(req, 'league'),
        a = this.user(token);
      if (op === 'begin') {
        if (b.provider !== 'passkey' || typeof b.signup !== 'boolean' || !isDeviceId(b.device)) return json({}, 400);
        const request = { signup: b.signup, name: nameOf(b.name), origin: url.origin };
        const opts = await begin(request);
        const f: Flow = {
          ...request,
          device: b.device,
          piece: owned(0).includes(b.piece) ? b.piece : 'boat',
          challenge: opts.challenge,
        };
        const key = uuid();
        this.db.exec('DELETE FROM flows WHERE expires<?', Date.now());
        this.db.exec('DELETE FROM sessions WHERE expires<?', Date.now());
        this.db.exec('INSERT INTO flows VALUES(?,?,?)', key, JSON.stringify(f), Date.now() + 300000);
        const res = json({ opts });
        res.headers.set('Set-Cookie', '__Host-flow=' + key + '; HttpOnly; Secure; Path=/; SameSite=Strict; Max-Age=300');
        return res;
      }
      if (op === 'verify') {
        const flow = this.get<{ data: string }>('DELETE FROM flows WHERE token=? AND expires>? RETURNING data', cookie(req, 'flow'), Date.now());
        if (!flow) throw Error();
        const f = JSON.parse(flow.data) as Flow;
        if (f.origin !== url.origin || !f.challenge) throw Error();
        const user = await identity(f, b.response, (id) => {
          const row = this.get<{ credential: string }>('SELECT credential FROM accounts WHERE subject=?', id);
          if (!row) return;
          const c = JSON.parse(row.credential);
          return { ...c, publicKey: new Uint8Array(c.publicKey) } as WebAuthnCredential;
        });
        const history = await this.history(f.device);
        const key = uuid();
        const accountId = this.ctx.storage.transactionSync(() => {
          const existing = this.get<{ id: string; joined: number }>('SELECT id,joined FROM accounts WHERE subject=?', user.id);
          let uid = existing?.id;
          if (!uid) {
            if (!f.signup) throw Error();
            uid = uuid();
            this.db.exec('INSERT INTO accounts(id,subject,name,piece,joined) VALUES(?,?,?,?,?)', uid, user.id, f.name, f.piece, month());
          } else if (f.signup) throw Error();
          this.db.exec(
            'UPDATE accounts SET credential=? WHERE id=?',
            JSON.stringify({ ...user.credential, publicKey: Array.from(user.credential.publicKey) }),
            uid,
          );
          this.db.exec('INSERT OR IGNORE INTO devices VALUES(?,?,?)', f.device, uid, deviceLabel(req.headers.get('User-Agent') ?? ''));
          if (this.owner(f.device) === uid) {
            // Past months count only in the account's first month. Current guest games can sync on a later login.
            this.record(
              history.filter((r) => !existing || existing.joined === month() || month(r.at) === month()),
              uid,
            );
          }
          this.db.exec('INSERT INTO sessions VALUES(?,?,?)', key, uid, Date.now() + 15552000000);
          return uid;
        });
        // Signup/login happens in place. Count this visit even if the player never reloads.
        this.ctx.waitUntil(this.env.STATS.get(this.env.STATS.idFromName('global')).record({
          t: 'visit', account: accountId, device: f.device, label: deviceLabel(req.headers.get('User-Agent') ?? ''),
          opening: isDeviceId(b.opening) ? b.opening : undefined,
        }).catch(() => {}));
        const res = this.profile(accountId);
        res.headers.set('Set-Cookie', session(key));
        return res;
      }
      if (op === 'me' && !a) {
        const rows = isDeviceId(b.device) && !this.owner(b.device) ? await this.history(b.device) : [];
        return json({ guest: score(rows) });
      }
      if (!a) return json({}, 401);
      if (op === 'logout' || op === 'delete') {
        if (op === 'delete') {
          this.ctx.storage.transactionSync(() => {
            for (const table of ['sessions', 'results', 'devices']) this.db.exec('DELETE FROM ' + table + ' WHERE uid=?', a.id);
            this.db.exec('DELETE FROM accounts WHERE id=?', a.id);
          });
        } else this.db.exec('DELETE FROM sessions WHERE token=?', token);
        const res = json({});
        res.headers.set('Set-Cookie', session(''));
        return res;
      }
      if (op === 'me') return this.profile(a.id);
      const m = month() - (op === 'board' && b.last ? 1 : 0);
      const rows = this.board(m),
        me = rows.find((r) => r.id === a.id);
      if (op === 'board')
        return json({
          rows: rows
            .filter((r) => r.place <= 50 || r === me)
            .map(({ name, rank, place, points, piece }) => ({ name, rank, place, points, piece, mine: place === me?.place })),
        });
      if (!me) throw Error();
      if (op === 'update') {
        if (b.piece && !owned(me.rank).includes(b.piece)) return json({}, 403);
        this.db.exec('UPDATE accounts SET name=?,piece=? WHERE id=?', b.name ? nameOf(b.name) : a.name, b.piece || a.piece, a.id);
        return json({});
      }
      return json({}, 404);
    } catch {
      return json({ error: 'Unable to complete request' }, 400);
    }
  }
}
