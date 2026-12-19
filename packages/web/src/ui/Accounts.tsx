import { useState, useEffect, useContext, createContext, useCallback, useRef, type ReactNode } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { UserCircle, Lock, Trophy, AppleLogo, GoogleLogo, Scan } from '@phosphor-icons/react';
import { owned, rewardsFor, ranks, thresholds, NAME_MAX } from '@landgrab/server';
import { deviceId } from '../game/stats';
import { loadProfile } from '../game/online';
import { type Piece } from '../theme';
import { Ph, PieceIcon } from './cards';
import './accounts.css';

type Score = { counts: number[]; points: number; cpu: number };
type Row = { rank: number; name: string; piece: Piece; place: number; points: number; mine?: boolean };
type Data = { me?: Row & Score; guest?: Score; m?: number; apple?: boolean; google?: boolean };
type Page = 'signup' | 'login' | 'receipt' | 'account' | 'pieces' | 'board' | null;
const offline = ['single', 'demo'].includes(import.meta.env.MODE);
const Context = createContext<Data & { open: (page: Page, guest?: { name?: string; piece: Piece }) => void; refresh: () => Promise<void> }>({
  open: () => {},
  refresh: async () => {},
});
export const useAccount = () => useContext(Context);
const colors = ['#fff', '#1F9A4C', '#D7262E', '#EEC46A'];
const privacy = 'We store your name, email if shared, linked devices and game results. Your name, piece, rank and points appear on the board.';
async function api(op: string, body: object = {}) {
  const res = await fetch('/api/account/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw Error('Request failed');
  return res.json();
}
export function Accounts({ children }: { children: ReactNode }) {
  const [data, set] = useState<Data>({});
  const [page, open] = useState<Page>(location.search.includes('signin=failed') ? 'login' : null);
  const [error, fail] = useState(location.search.includes('signin=failed') ? 'Sign-in failed. Check your account or try again.' : '');
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    if (offline) return;
    const id = ++revision.current;
    try {
      const result = await api('me', { device: deviceId() });
      if (id === revision.current) set(result);
    } catch {
      /* Keep local play available offline. */
    }
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 120000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  const draft = useRef<{ name?: string; piece: Piece } | undefined>(undefined);
  const go = (p: Page, guest?: { name?: string; piece: Piece }) => {
    if (guest || !p) draft.current = guest;

    open(p);
    fail('');
  };
  const { me, guest } = data;
  const signup = page === 'signup';
  async function sign(provider: string) {
    fail('');
    try {
      const opts = await api('begin', { ...loadProfile(), ...draft.current, provider, signup, device: deviceId(), path: location.pathname });
      if (opts.url) {
        location.assign(opts.url);
        return;
      }
      const response = signup ? await startRegistration({ optionsJSON: opts.opts }) : await startAuthentication({ optionsJSON: opts.opts });
      await api('verify', { response });
      await refresh();
      go(null);
    } catch {
      fail('Couldn’t sign in. Try again or use your original sign-in method.');
    }
  }
  const sheet = signup || page === 'login';
  return (
    <Context.Provider value={{ ...data, open: go, refresh }}>
      {children}
      {page && (
        <div className={'league ' + (sheet ? 'authShade' : '')} onClick={() => go(null)}>
          <section className="accountPage" onClick={(e) => e.stopPropagation()}>
            <button className="accountBack" onClick={() => go(page === 'pieces' ? 'account' : null)}>
              ‹ {{ login: 'Log in', signup: 'Sign up', board: 'Leaderboard', account: 'Account', pieces: 'Your pieces', receipt: 'Home' }[page]}
            </button>
            {sheet && (
              <>
                <button className="ink" disabled={!data.apple} onClick={() => sign('apple')}>
                  <AppleLogo weight="fill" /> Sign in with Apple
                </button>
                <button onClick={() => sign('google')} disabled={!data.google}>
                  <GoogleLogo weight="bold" /> Sign in with Google
                </button>
                <button className="outline" onClick={() => sign('passkey')}>
                  <Scan /> Face ID · Passkey
                </button>
                {(!data.apple || !data.google) && <small>Greyed-out sign-in methods aren’t available yet.</small>}
                <small>{privacy}</small>
                <button className="plain" onClick={() => go(signup ? 'login' : 'signup')}>
                  {signup ? 'Already a member? Log in' : 'New here? Sign up'}
                </button>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            {page === 'receipt' && guest && <Receipt {...guest} />}
            {page === 'board' && <Board />}
            {me && page === 'account' && <Profile me={me} />}
            {me && page === 'pieces' && <Collection me={me} />}
          </section>
        </div>
      )}
    </Context.Provider>
  );
}
function RankIcon({ rank }: { rank: number }) {
  return rank ? <Ph name={['', 'house', 'hotel', 'crown'][rank]!} size={15} color="currentColor" /> : <UserCircle size={16} />;
}
export function Chip({ rank }: { rank: number }) {
  return (
    <b className="rankChip" style={{ background: colors[rank], color: rank === 1 || rank === 2 ? 'white' : '#171717' }}>
      <RankIcon rank={rank} />
      {ranks[rank]}
    </b>
  );
}
export const band = (rank?: number) => (rank ? { boxShadow: 'inset 0 5px ' + colors[rank] } : undefined);
function Mini({ row }: { row: Row }) {
  return (
    <span className="miniProfile">
      <span style={band(row.rank)}>
        <PieceIcon piece={row.piece} size={23} />
      </span>
      <b>{row.points} pts</b>
    </span>
  );
}
function Name({ row }: { row: Row }) {
  return (
    <>
      <Mini row={row} />
      <strong>
        {row.name}
        <small style={{ color: row.rank ? colors[row.rank] : '#333' }}>
          <RankIcon rank={row.rank} />
          {ranks[row.rank]}
        </small>
      </strong>
    </>
  );
}
export function Strip() {
  const { open, refresh, me, guest } = useAccount();
  useEffect(() => {
    const t = setTimeout(refresh, 450);
    return () => clearTimeout(t);
  }, [refresh]);
  if (offline) return null;
  return (
    <div className="league profileStrip">
      {me ? (
        <>
          <button className="plain" onClick={() => open('account')}>
            <Name row={me} />
          </button>
          <button className="lemon" onClick={() => open('board')}>
            <Trophy weight="fill" /> #{me.place}
          </button>
        </>
      ) : (
        <>
          <UserCircle size={31} style={{ border: '1px dashed', borderRadius: '50%' }} />
          <strong>{loadProfile().name || 'Guest'}</strong>
          <button className="plain" onClick={() => open('login')}>
            Log in
          </button>
          <button className="lemon" onClick={() => open(guest?.points ? 'receipt' : 'signup')}>
            {guest?.points ? guest.points + ' pts waiting' : 'Sign up'}
          </button>
        </>
      )}
    </div>
  );
}
function Pop({ label, title, children }: { label: ReactNode; title: string; children: ReactNode }) {
  const [show, toggle] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const rect = anchor.current?.getBoundingClientRect();
  // Keep the claim button clear when there is space above the stamp.
  const above = rect && (rect.top >= 300 || rect.top > innerHeight - rect.bottom);
  return (
    <>
      <button className="plain" ref={anchor} onClick={() => toggle(!show)}>
        {label}
      </button>
      {show && rect && (
        <div className="popDismiss" onClick={() => toggle(false)}>
          <div className="paper rankPop" style={above ? { bottom: innerHeight - rect.top + 10 } : { top: rect.bottom + 10 }} onClick={(e) => e.stopPropagation()}>
            <i
              style={{
                left: 'calc(50% + ' + (rect.left + rect.width / 2 - innerWidth / 2 - 7) + 'px)',
                ...(above ? { bottom: -8, transform: 'rotate(225deg)' } : { top: -8 }),
              }}
            />
            <button style={{ float: 'right' }} className="plain" onClick={() => toggle(false)}>
              ×
            </button>
            <b>{title}</b>
            {children}
          </div>
        </div>
      )}
    </>
  );
}
function Progress({ points, rank }: { points: number; rank: number }) {
  const next = rank + 1,
    target = thresholds[next];
  return (
    <div className="progress">
      <div className="acLine">
        {target ? (
          <>
            Next <Chip rank={next} />
          </>
        ) : (
          'Highest rank'
        )}
        <Pop label="ⓘ" title="How ranks work">
          <p>Points add up each month. Climb the steps.</p>
          <div className="stair">
            {ranks.map((r, i) => (
              <div key={r}>
                <div style={{ height: 54 + 16 * i, background: colors[i], color: i === 1 || i === 2 ? 'white' : 'black' }}>
                  <RankIcon rank={i} />
                  {r}
                  <br />
                  {thresholds[i]} pts
                </div>
                {rewardsFor(i).length} pieces
                <br />
                {i ? 'Tab band' : 'Monthly board'}
              </div>
            ))}
          </div>
        </Pop>
        {target && <small>{target - points} pts to go</small>}
      </div>
      {target && <Bar points={points} rank={next} />}
    </div>
  );
}
function Bar({ points, rank }: { points: number; rank: number }) {
  return (
    <div className="acBar">
      <div style={{ width: Math.min(100, (points * 100) / thresholds[rank]!) + '%', background: colors[rank] }} />
    </div>
  );
}
function Receipt({ counts, points, cpu }: Score) {
  const { open } = useAccount();
  const n = counts.reduce((a, b) => a + b, 0),
    rank = thresholds.filter((t) => points >= t).length - 1;
  const pieces = owned(rank).slice(owned().length);
  return (
    <>
      <h1>
        Your {n} {n === 1 ? 'game counts' : 'games count'}.
      </h1>
      <div className="paper receipt">
        {counts.map((c, i) =>
          c ? (
            <div key={i} className="acLine">
              {c} {i < 2 ? 'online' : 'CPU'} {i % 2 ? (c === 1 ? 'loss' : 'losses') : c === 1 ? 'win' : 'wins'} ×{[10, 4, 2, 1][i]}
              <b>{c * [10, 4, 2, 1][i]!} pts</b>
            </div>
          ) : null,
        )}
        {counts[2]! * 2 + counts[3]! > cpu && (
          <div className="acLine">
            CPU limit<b>−{counts[2]! * 2 + counts[3]! - cpu} pts</b>
          </div>
        )}
        <h2 className="acLine">
          Total <span>{points} pts</span>
        </h2>
        You earned
        <div className="acLine rewards">
          <div className="stamp" style={{ color: colors[rank] === '#fff' ? '#222' : colors[rank] }}>
            {ranks[rank]}
            <small>Rank earned</small>
          </div>
          <Pop
            label={
              <span className="seal">
                {pieces.length}
                <small>New pieces</small>
              </span>
            }
            title={'You unlocked ' + pieces.length + ' pieces'}
          >
            <div className="acGrid">
              {pieces.map((p) => (
                <PieceIcon key={p} piece={p} size={28} />
              ))}
            </div>
          </Pop>
        </div>
        <Progress points={points} rank={rank} />
        <div className="barcode" />
      </div>
      <button className="lemon" onClick={() => open('signup')}>
        Sign up to claim
      </button>
    </>
  );
}
async function update(body: object, refresh: () => Promise<void>) {
  try {
    await api('update', body);
    await refresh();
    return true;
  } catch {
    alert('Couldn’t save your changes.');
    return false;
  }
}
function Profile({ me }: { me: Row & Score }) {
  const { open, refresh, m } = useAccount();
  const date = new Date(2000, m! % 12, 1);
  async function exit(op: string) {
    if (op === 'delete' && !confirm('Permanently delete your account and all league points?')) return;
    try {
      await api(op);
      open(null);
      await refresh();
    } catch {
      alert('Please try again.');
    }
  }
  return (
    <>
      <div className="paper">
        <div className="acLine">
          <Name row={me} />
          <button className="plain" onClick={() => open('board')}>
            #{me.place} · {date.toLocaleString('en', { month: 'long' })}
          </button>
        </div>
        <Progress {...me} />
      </div>
      <button className="lemon" onClick={() => open('pieces')}>
        Your pieces{' '}
        {owned(me.rank)
          .slice(-4)
          .map((p) => (
            <span className="disc" key={p}>
              <PieceIcon piece={p} />
            </span>
          ))}{' '}
        ›
      </button>
      <button
        onClick={() => {
          const name = prompt('Player name', me.name)?.trim();
          if (name) update({ name: name.slice(0, NAME_MAX) }, refresh);
        }}
      >
        Edit name
      </button>
      <button onClick={() => exit('logout')}>Sign out</button>
      <small>{privacy}</small>
      <button className="plain" onClick={() => exit('delete')}>
        Delete account
      </button>
    </>
  );
}
function Board() {
  const [last, switchTo] = useState(false);
  const [rows, set] = useState<Row[]>();
  useEffect(() => {
    let active = true;
    set(undefined);
    api('board', { last })
      .then((r) => {
        if (active) set(r.rows);
      })
      .catch(() => {
        if (active) alert('Couldn’t load standings.');
      });
    return () => {
      active = false;
    };
  }, [last]);
  return (
    <>
      <div className="acLine">
        {['This month', 'Last month'].map((s, i) => (
          <button key={s} className={last === !!i ? 'ink' : ''} onClick={() => switchTo(!!i)}>
            {s}
          </button>
        ))}
      </div>
      <div className="standings">
        {!rows
          ? 'Loading…'
          : !rows.length
            ? 'No standings yet.'
            : rows.map((r) => (
                <div key={r.place} className={'acLine standing ' + (r.mine ? 'mine' : '')}>
                  #{r.place}
                  <PieceIcon piece={r.piece} size={22} />
                  <strong>{r.name}</strong>
                  <Chip rank={r.rank} />
                  <b>{r.points} pts</b>
                </div>
              ))}
      </div>
    </>
  );
}
function Tiles({
  pieces,
  pick,
  select,
  taken,
  locked = false,
}: {
  pieces: readonly Piece[];
  pick: Piece;
  select: (p: Piece) => void;
  taken?: Set<Piece>;
  locked?: boolean;
}) {
  const { me } = useAccount();
  return (
    <div className={pieces.length % 5 === 0 ? 'acGrid fiveAcross' : 'acGrid'}>
      {pieces.map((p) => (
        <button key={p} className={pick === p ? 'ink' : ''} aria-label={p} aria-pressed={pick === p} disabled={locked || taken?.has(p)} onClick={() => select(p)}>
          <PieceIcon piece={p} size={25} color={pick === p ? 'white' : '#222'} />
          {me?.piece === p && <small>Default</small>}
          {locked && <Lock size={12} weight="fill" />}
        </button>
      ))}
    </div>
  );
}
function Collection({ me }: { me: Row }) {
  const { refresh } = useAccount();
  return (
    <>
      Tap one to make it your default.
      {[-1, 0, 1, 2, 3].map((i) => (
        <div key={i}>
          {i < 0 ? <b>Starter</b> : <Chip rank={i} />}
          {i > me.rank && (
            <>
              <small style={{ float: 'right' }}>{thresholds[i]! - me.points} pts to go</small>
              <Bar points={me.points} rank={i} />
            </>
          )}
          <Tiles pieces={rewardsFor(i)} pick={me.piece} locked={i > me.rank} select={(piece) => update({ piece }, refresh)} />
        </div>
      ))}
    </>
  );
}
const signupBonus = rewardsFor(0);
const iconName = (p: Piece) => p.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

export function Picker({ piece, choose, taken, name }: { piece: Piece; choose: (p: Piece) => void; taken?: Set<Piece>; name?: string }) {
  const { me, open, refresh } = useAccount();
  const [pick, set] = useState<Piece>();
  const [save, check] = useState(false);
  const pieces = owned(me?.rank);
  if (!me)
    return (
      <div className="league">
        <b>Your icon</b>
        <Tiles pieces={pieces} pick={piece} select={choose} taken={taken} />
        {!offline && (
          <button className="iconOffer" onClick={() => open('signup', { name: name || loadProfile().name, piece })}>
            <span className="offerBadge">
              <Ph name="hourglass" size={15} color="white" /> Sign-up bonus
            </span>
            <span className="offerReward">
              Unlock {signupBonus.length} icons
              <span className="offerIcons" aria-hidden="true">
                {signupBonus.map((p) => (
                  <PieceIcon key={p} piece={p} size={22} />
                ))}
              </span>
            </span>
            <span className="offerAction">
              Sign up <span aria-hidden="true">›</span>
            </span>
          </button>
        )}
      </div>
    );
  return (
    <div className="league">
      <button
        className="iconChoice"
        aria-haspopup="dialog"
        onClick={() => {
          check(false);
          set(piece);
        }}
      >
        <span className="iconPreview">
          <PieceIcon piece={piece} size={30} color="white" />
        </span>
        <span className="iconLabel">
          <small>This game</small>
          {iconName(piece)}
        </span>
        <span className="changeIcon">
          Change icon <span aria-hidden="true">›</span>
        </span>
      </button>
      {pick && (
        <div className="authShade" onClick={() => set(undefined)}>
          <section
            className="accountPage iconSheet"
            role="dialog"
            aria-modal="true"
            aria-label="Icon for this game"
            onKeyDown={(e) => {
              if (e.key === 'Escape') set(undefined);
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="acLine">
              <h2>Icon for this game</h2>
              <button className="plain" aria-label="Close" autoFocus onClick={() => set(undefined)}>
                <Ph name="x" size={20} />
              </button>
            </div>
            <Tiles
              pieces={pieces}
              pick={pick}
              select={(p) => {
                set(p);
                check(false);
              }}
              taken={taken}
            />
            <label className="iconDefault">
              <input type="checkbox" disabled={pick === me.piece} checked={pick === me.piece || save} onChange={(e) => check(e.target.checked)} />
              {pick === me.piece ? iconName(pick) + ' is your default' : 'Make ' + iconName(pick) + ' my default'}
            </label>
            <button
              className="lemon"
              disabled={taken?.has(pick)}
              onClick={async () => {
                if (save && pick !== me.piece && !(await update({ piece: pick }, refresh))) return;
                choose(pick);
                set(undefined);
              }}
            >
              <PieceIcon piece={pick} size={22} /> Use {iconName(pick)}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
export function initialPiece(p: Piece) {
  return owned().includes(p) ? p : 'boat';
}
