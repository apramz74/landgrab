import { useState, useEffect, useContext, createContext, useCallback, useRef, type ReactNode } from 'react';
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { UserCircle, Lock, Trophy, Trash } from '@phosphor-icons/react';
import { owned, rewardsFor, ranks, thresholds, NAME_MAX, PIECES, RING } from '@landgrab/server';
import { deviceId, opening } from '../game/stats';
import { loadProfile } from '../game/online';
import { cardBg, type Piece } from '../theme';
import { Ph, PieceIcon } from './cards';
import './accounts.css';

type Score = { counts: number[]; points: number; cpu: number };
type Row = { rank: number; name: string; piece: Piece; place: number; points: number; mine?: boolean };
type Data = { me?: Row & Score; guest?: Score; m?: number };
type Page = 'receipt' | 'account' | 'pieces' | 'board' | null;
const offline = ['single', 'demo'].includes(import.meta.env.MODE);
type AccountActions = {
  open: (page: Page) => void;
  refresh: () => Promise<void>;
  authenticate: (action: 'signup' | 'login', guest?: { name?: string; piece: Piece }) => Promise<void>;
  pending: boolean;
};
const Context = createContext<Data & AccountActions>({
  open: () => {},
  refresh: async () => {},
  authenticate: async () => {},
  pending: false,
});
export const useAccount = () => useContext(Context);
const colors = ['#fff', '#1F9A4C', '#D7262E', '#EEC46A'];
const privacy = 'We save your player name, linked devices, visits and game results. Your name, icon, rank and points appear on the leaderboard.';
async function api(op: string, body: object = {}) {
  const res = await fetch('/api/account/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw Error('Request failed');
  return res.json();
}
export function Accounts({ children }: { children: ReactNode }) {
  const [data, set] = useState<Data>({});
  const [page, setPage] = useState<Page>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  function open(next: Page) {
    setNotice('');
    setPage(next);
  }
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
  const { me, guest } = data;
  const authenticate: AccountActions['authenticate'] = async (action, profile) => {
    if (pending || me || offline) return;
    if (!browserSupportsWebAuthn()) {
      setNotice('Passkeys are unavailable here. Open the game in a browser that supports passkeys or keep playing as a guest.');
      return;
    }
    const signup = action === 'signup';
    setPending(true);
    setNotice('');
    try {
      const { opts } = await api('begin', { ...loadProfile(), ...profile, provider: 'passkey', signup, device: deviceId() });
      const response = signup ? await startRegistration({ optionsJSON: opts }) : await startAuthentication({ optionsJSON: opts });
      const account = await api('verify', { response, opening });
      // A focus event when the native prompt closes can start a stale guest refresh.
      ++revision.current;
      set(account);
      setPage(null);
    } catch (error) {
      if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
        setNotice(
          signup ? 'Sign-up skipped. You can keep playing as a guest.' : 'Login skipped. Use the device or password manager where you saved your passkey.',
        );
      } else {
        setNotice(
          signup ? 'Couldn’t finish signing up. Try again or log in if your passkey was saved.' : 'Couldn’t log in. Try again with your saved passkey.',
        );
      }
    } finally {
      setPending(false);
    }
  };
  return (
    <Context.Provider value={{ ...data, open, refresh, authenticate, pending }}>
      {children}
      {notice && (
        <div className="passkeyNotice" role="status">
          {notice}
        </div>
      )}
      {page && (
        <div className="league accountOverlay" onClick={() => open(null)}>
          <section className="accountPage" onClick={(e) => e.stopPropagation()}>
            <button className="accountBack" onClick={() => open(page === 'pieces' ? 'account' : null)}>
              ‹ {{ board: 'Leaderboard', account: 'Account', pieces: 'Your pieces', receipt: 'Home' }[page]}
            </button>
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
/** The settings menu's account card: who you are (or Guest), with the same pieces and icons as the home strip. */
export function MenuAccount({ before }: { before: () => void }) {
  const { open, refresh, me, guest, authenticate, pending } = useAccount();
  useEffect(() => {
    refresh();
  }, [refresh]);
  if (offline) return null;
  const go = (page: Page) => {
    before();
    open(page);
  };
  return (
    <div className="league menuAccount">
      {me ? (
        <>
          <button className="plain" onClick={() => go('account')}>
            <Name row={me} />
          </button>
          <button className="lemon" onClick={() => go('board')}>
            <Trophy weight="fill" /> #{me.place}
          </button>
        </>
      ) : (
        <>
          <UserCircle size={38} style={{ flex: 'none', border: '1px dashed', borderRadius: '50%' }} />
          <strong>
            {loadProfile().name || 'Guest'}
            <small>Save your stats</small>
          </strong>
          <button className="lemon" disabled={pending} onClick={() => (guest?.points ? go('receipt') : authenticate('signup'))}>
            {guest?.points ? guest.points + ' pts waiting' : 'Sign up'}
          </button>
        </>
      )}
    </div>
  );
}
export function Strip() {
  const { open, refresh, me, guest, authenticate, pending } = useAccount();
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
          <button className="plain" disabled={pending} onClick={() => authenticate('login')}>
            Log in
          </button>
          <button className="lemon" disabled={pending} onClick={() => (guest?.points ? open('receipt') : authenticate('signup'))}>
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
          <div
            className="paper rankPop"
            style={above ? { bottom: innerHeight - rect.top + 10 } : { top: rect.bottom + 10 }}
            onClick={(e) => e.stopPropagation()}
          >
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
  const { authenticate, pending } = useAccount();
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
      <button className="lemon" disabled={pending} onClick={() => authenticate('signup')}>
        Sign up to claim
      </button>
      <small>{privacy}</small>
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
          <button className="plain monthPlace" onClick={() => open('board')}>
            <span>#{me.place}</span>
            <small>{date.toLocaleString('en', { month: 'long' })}</small>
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
      <section className="accountPrivacy" aria-label="Account privacy">
        <div>
          <Lock weight="fill" size={20} aria-hidden />
          <div>
            <b>Saved to your account</b>
            <small>Player name, linked devices, visits and game results</small>
          </div>
        </div>
        <div>
          <Trophy weight="fill" size={20} aria-hidden />
          <div>
            <b>Visible on the leaderboard</b>
            <small>Name, icon, rank and points</small>
          </div>
        </div>
      </section>
      <button className="deleteAccount" onClick={() => exit('delete')}>
        <Trash weight="bold" size={17} aria-hidden /> Delete account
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
  ring = false,
  locked = false,
}: {
  pieces: readonly Piece[];
  pick: Piece;
  select: (p: Piece) => void;
  taken?: Set<string>;
  ring?: boolean;
  locked?: boolean;
}) {
  const { me } = useAccount();
  return (
    <div className={pieces.length % 5 === 0 ? 'acGrid fiveAcross' : 'acGrid'}>
      {pieces.map((p) => (
        <button
          key={p}
          className={pick === p ? 'ink' : ''}
          aria-label={p}
          aria-pressed={pick === p}
          disabled={locked || taken?.has(ring ? RING + p : p)}
          onClick={() => select(p)}
        >
          <PieceIcon piece={ring ? RING + p : p} size={25} color={pick === p ? 'white' : '#222'} />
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

const lockedIcons = PIECES.slice(owned().length);
const streamColors = ['#c4afec', '#ff9685', '#ffe443', '#92d9b7', '#98c5f9', '#f1a6da', '#abe6ab', '#f6c974'];

// The same strip repeats twice. Moving exactly one strip per cycle hides the loop boundary.
const iconStrip = (
  <div className="streamStrip">
    {lockedIcons.map((p, i) => (
      <span key={p} style={{ background: cardBg('#fff', { bg: streamColors[i % streamColors.length]!, h: 13 }) }}>
        <i style={{ background: streamColors[i % streamColors.length] }} />
        <PieceIcon piece={p} size={23} />
      </span>
    ))}
  </div>
);

function IconOffer({ onSignup }: { onSignup: () => void }) {
  const { pending } = useAccount();
  return (
    <div className="iconOffer">
      <div className="streamWindow" aria-hidden="true">
        <div className="streamTrack" style={{ animationDuration: lockedIcons.length * 1.08 + 's' }}>
          {iconStrip}
          {iconStrip}
        </div>
      </div>
      <h2>Unlock more icons</h2>
      <div>Earn {lockedIcons.length - signupBonus.length} as you rank up</div>
      <button className="lemon" disabled={pending} onClick={onSignup}>
        Sign up
      </button>
      <div className="iconBonus">
        <span aria-hidden="true">
          <Ph name="gift" color="white" size={23} />
        </span>
        <div>
          <small>Limited-time sign-up bonus</small>Get {signupBonus.length} icons instantly
        </div>
      </div>
    </div>
  );
}

// A game choice is local. Only save a new default when the player confirms the game.
export function useGameIcon(piece: Piece, choose: (p: Piece) => void, taken?: Set<string>, name?: string, ring = false) {
  const { me, authenticate, refresh } = useAccount();
  const [preferred, setPreferred] = useState<Piece>();
  const [saving, setSaving] = useState(false);
  const save = preferred === piece && me && piece !== me.piece;
  async function confirm(start: () => void) {
    if (saving) return;
    if (save) {
      setSaving(true);
      const ok = await update({ piece }, refresh);
      setSaving(false);
      if (!ok) return;
    }
    start();
  }
  const picker = (
    <div className="league gameIcons">
      <div className="acLine">
        <h2>{me ? 'Choose an icon' : 'Your icon'}</h2>
        {me && <b>{iconName(piece)}</b>}
      </div>
      <Tiles
        pieces={owned(me?.rank)}
        pick={piece}
        select={(p) => {
          setPreferred(undefined);
          choose(p);
        }}
        taken={taken}
        ring={ring}
      />
      {me && piece !== me.piece && (
        <label className="iconDefault">
          <input type="checkbox" checked={!!save} onChange={(e) => setPreferred(e.target.checked ? piece : undefined)} />
          Make {iconName(piece)} my default
        </label>
      )}
      {!me && !offline && <IconOffer onSignup={() => authenticate('signup', { name: name || loadProfile().name, piece })} />}
    </div>
  );
  return { picker, confirm, saving };
}
export function initialPiece(p: Piece) {
  return owned().includes(p) ? p : 'boat';
}
