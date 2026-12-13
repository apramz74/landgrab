// Online play: home, joining by code or invite link, and the lobby (designs: /mnt/project-files/design/mp-*.png).
// Home: LANDGRAB as letter cards, Host/Join as fanned action cards you swipe between.
// Join: a code pad, then the invitation (name, piece, join). Host: invite card + seated player cards.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PlayerView } from '@landgrab/engine';
import { MAX_PLAYERS, MIN_PLAYERS } from '@landgrab/engine';
import { CODE_ALPHABET, CODE_LENGTH, NAME_MAX, isCode, type RoomInfo } from '@landgrab/server';
import { useSettings, type Seat } from '../game/store';
import { createRoom, lastRoom, loadProfile, saveProfile, useOnline, type Profile } from '../game/online';
import { COLOR_HEX, PIECE_LIST, billTint, pieceOf, type Piece } from '../theme';
import { Game } from './App';
import { BackBtn } from './Modals';
import { Ph, PieceIcon } from './cards';

const LOGO_BANDS = ['brown', 'lightBlue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkBlue'] as const;
/** Seat colors in the lobby, by join order. */
export const SEAT_COLORS = [COLOR_HEX.darkBlue, COLOR_HEX.pink, COLOR_HEX.green, COLOR_HEX.orange, COLOR_HEX.red];
const DARK_SEAT = new Set([COLOR_HEX.darkBlue, COLOR_HEX.pink, COLOR_HEX.green, COLOR_HEX.red]);

/** The name as a hand of little property cards, each with its own color band. */
export function Logo() {
  return (
    <div className="logoCards" aria-label="Landgrab">
      {[...'LANDGRAB'].map((c, i) => (
        <span key={i} style={{ transform: `rotate(${i % 2 ? 2 : -2}deg)` }}>
          <i style={{ background: COLOR_HEX[LOGO_BANDS[i]!] }} />
          {c}
        </span>
      ))}
    </div>
  );
}

function ActionCard({ title, sub, tint, icon }: { title: string; sub: string; tint: string; icon: string }) {
  return (
    <div className="actCard" style={{ background: tint }}>
      <div className="frame" />
      <div className="sub">{sub}</div>
      <div className="ring">
        <Ph name={icon} size={44} />
        {title}
      </div>
    </div>
  );
}

/** Host and Join as two fanned cards: the front one is tappable, swipe (or tap the back one) to switch. */
function CardPicker({ onHost, onJoin, busy }: { onHost: () => void; onJoin: () => void; busy: boolean }) {
  const [front, setFront] = useState<0 | 1>(0);
  const start = useRef<number | null>(null);
  const cards = [
    { key: 'host', el: <ActionCard title={busy ? '…' : 'HOST'} sub="START A GAME" tint={billTint(5)} icon="crown" />, go: onHost },
    { key: 'join', el: <ActionCard title="JOIN" sub="GOT A CODE?" tint={billTint(4)} icon="users" />, go: onJoin },
  ];
  return (
    <div
      className="fan"
      onTouchStart={(e) => (start.current = e.touches[0]!.clientX)}
      onTouchEnd={(e) => {
        const dx = e.changedTouches[0]!.clientX - (start.current ?? 0);
        start.current = null;
        if (Math.abs(dx) > 40) setFront((f) => (f ? 0 : 1));
      }}
    >
      {cards.map((c, i) => {
        const isFront = i === front;
        const side = i === 0 ? -1 : 1; // host leans left, join right
        return (
          <button
            key={c.key}
            className={`fanCard${isFront ? ' front' : ''}`}
            style={{ transform: isFront ? `translateX(${side * 18}px) rotate(${side * 2}deg)` : `translateX(${side * 54}px) translateY(14px) rotate(${side * 7}deg)` }}
            onClick={() => (isFront ? c.go() : setFront(i as 0 | 1))}
            aria-label={c.key === 'host' ? 'Host a game' : 'Join a game'}
          >
            {c.el}
          </button>
        );
      })}
    </div>
  );
}

export function Home({ onHost, onJoinCode, onRoom, onLocal }: { onHost: (code: string) => void; onJoinCode: () => void; onRoom: (code: string) => void; onLocal: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const back = lastRoom();
  const host = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      onHost(await createRoom());
    } catch {
      setErr("Couldn't reach the game server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="setup home">
      <Logo />
      <div style={{ flex: 1 }} />
      <CardPicker onHost={host} onJoin={onJoinCode} busy={busy} />
      <div style={{ flex: 1 }} />
      {err && <div className="errNote">{err}</div>}
      {back && (
        <button className="link dark" onClick={() => onRoom(back)}>
          Back to game {back}
        </button>
      )}
      <button className="link dark" onClick={onLocal}>
        Practice vs CPU
      </button>
    </div>
  );
}

/** Code boxes with a letter pad (no I or O), so the phone keyboard never covers anything. */
export function JoinCode({ onCode, onBack }: { onCode: (code: string) => void; onBack: () => void }) {
  const [code, setCode] = useState('');
  return (
    <div className="setup">
      <BackBtn onClick={onBack} />
      <div className="logo small">Join a game</div>
      <div>
        <div className="label">Type the code</div>
        <CodeTiles code={code} slots />
      </div>
      <div className="pad">
        {[...CODE_ALPHABET].map((c) => (
          <button key={c} onClick={() => setCode((s) => (s.length < CODE_LENGTH ? s + c : s))}>
            {c}
          </button>
        ))}
        <button className="del" onClick={() => setCode((s) => s.slice(0, -1))} aria-label="Delete">
          ⌫
        </button>
      </div>
      <div style={{ flex: 1 }} />
      <button className="hard black" disabled={!isCode(code)} onClick={() => onCode(code)}>
        Join
      </button>
    </div>
  );
}

function CodeTiles({ code, slots = false, small = false }: { code: string; slots?: boolean; small?: boolean }) {
  const n = slots ? CODE_LENGTH : code.length;
  return (
    <div className={`codeIn static${small ? ' small' : ''}`}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={`codeTile${code[i] ? '' : ' empty'}${slots && i === code.length ? ' cur' : ''}`}>
          {code[i] ?? ''}
        </span>
      ))}
    </div>
  );
}

function Center({ children, onHome }: { children: ReactNode; onHome: () => void }) {
  return (
    <div className="setup">
      <BackBtn onClick={onHome} />
      <div className="centerMsg">{children}</div>
    </div>
  );
}

function names(list: string[]): string {
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/** Joining from a link or a typed code: the invitation card, then your name and piece. */
function Invitation({ room, code, profile, setProfile, canJoin, onJoin, onBack }: { room: RoomInfo; code: string; profile: Profile; setProfile: (p: Profile) => void; canJoin: boolean; onJoin: (p: Profile) => void; onBack: () => void }) {
  const taken = new Set(room.seats.map((s) => s.piece));
  const piece = taken.has(profile.piece) ? PIECE_LIST.find((p) => !taken.has(p))! : profile.piece;
  const host = room.seats.find((s) => s.id === room.hostId);
  const fresh = room.seats.length === 0; // you're the host of a brand-new game
  return (
    <div className="setup invite">
      <BackBtn onClick={onBack} />
      <div className="inviteCard tilt">
        <div className="inner">
          <div className="kicker">{fresh ? 'Your new game' : "You're invited"}</div>
          {host && (
            <div className="hostLine">
              <PieceIcon piece={host.piece} size={24} />
              {host.name}&apos;s game
            </div>
          )}
          <CodeTiles code={code} small />
          {room.seats.length > 0 && (
            <div className="whoIn">
              <span className="stack">
                {room.seats.map((s) => (
                  <span key={s.id} className="pc">
                    <PieceIcon piece={s.piece} size={15} />
                  </span>
                ))}
              </span>
              {names(room.seats.map((s) => s.name))} {room.seats.length === 1 ? 'is' : 'are'} in
            </div>
          )}
        </div>
      </div>
      <div>
        <div className="label">Your name</div>
        <input className="textIn" value={profile.name} maxLength={NAME_MAX} placeholder="Name" onChange={(e) => setProfile({ ...profile, name: e.target.value })} autoComplete="given-name" />
      </div>
      <div>
        <div className="label">Your piece</div>
        <div className="seg">
          {PIECE_LIST.map((p: Piece) => {
            const on = piece === p;
            return (
              <button key={p} className={on ? 'on' : ''} disabled={taken.has(p)} onClick={() => setProfile({ ...profile, piece: p })} aria-label={p} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <PieceIcon piece={p} size={24} color={on ? '#fff' : '#1A1A1A'} />
              </button>
            );
          })}
        </div>
      </div>
      <div style={{ flex: 1 }} />
      <button className="hard black" disabled={!profile.name.trim() || !canJoin} onClick={() => onJoin({ name: profile.name.trim(), piece })}>
        {fresh ? 'Create game' : 'Join game'}
      </button>
    </div>
  );
}

export function OnlineApp({ code, onHome, autoJoin = false }: { code: string; onHome: () => void; autoJoin?: boolean }) {
  const o = useOnline(code);
  const { settings, setSettings } = useSettings();
  const [profile, setProfile] = useState<Profile>(loadProfile);
  const room = o.room;

  useEffect(() => {
    if (o.link === 'gone') onHome();
  }, [o.link, onHome]);
  useEffect(() => {
    if (!o.error) return;
    const t = setTimeout(o.clearError, 3500);
    return () => clearTimeout(t);
  }, [o.error, o.clearError]);

  // Hosting with a saved name and piece: take the first seat straight away, no form.
  const joined = useRef(false);
  const saved = useRef(loadProfile()); // what was saved before this visit, not what's being typed
  useEffect(() => {
    const p = saved.current;
    if (!autoJoin || joined.current || o.link !== 'open' || !room || o.you || room.seats.length > 0 || !p.name.trim()) return;
    joined.current = true;
    o.send({ t: 'join', name: p.name.trim(), piece: p.piece });
  }, [autoJoin, o, room]);

  const seats: Seat[] = useMemo(
    () => (room?.seats ?? []).map((s) => ({ id: s.id, name: s.name, piece: pieceOf(s.piece), cpu: s.cpu, offline: !s.online })),
    [room],
  );
  // Board order: everyone after you in turn order, you at the bottom (as in the CPU game).
  const view: PlayerView | null = useMemo(() => {
    const v = o.game?.view;
    if (!v) return null;
    const i = v.players.findIndex((p) => p.id === v.you);
    return { ...v, players: [...v.players.slice(i + 1), ...v.players.slice(0, i + 1)] };
  }, [o.game]);

  const errorPill = o.error && <div className="linkPill err">{o.error}</div>;

  if (o.link === 'notFound') {
    return (
      <div className="app">
        <Center onHome={onHome}>
          <div className="logo small">No game {code}</div>
          <p>Check the code with whoever invited you. Games are cleared after a week without play.</p>
        </Center>
      </div>
    );
  }
  if (!room) {
    return (
      <div className="app">
        <Center onHome={onHome}>
          <div className="logo small">{o.link === 'retrying' ? 'Reconnecting…' : 'Connecting…'}</div>
        </Center>
      </div>
    );
  }

  const you = o.you;
  const isHost = !!you && room.hostId === you;
  const hostName = room.seats.find((s) => s.id === room.hostId)?.name ?? 'the host';

  if (!you) {
    if (room.started || room.seats.length >= MAX_PLAYERS) {
      return (
        <div className="app">
          <Center onHome={onHome}>
            <div className="logo small">{room.started ? 'Already playing' : 'Game is full'}</div>
            <p>{room.started ? `Game ${code} started without you. Ask ${hostName} to start a new one.` : `Game ${code} has ${MAX_PLAYERS} players already.`}</p>
          </Center>
        </div>
      );
    }
    return (
      <div className="app">
        <Invitation
          room={room}
          code={code}
          profile={profile}
          setProfile={setProfile}
          canJoin={o.link === 'open'}
          onJoin={(p) => {
            saveProfile(p);
            o.send({ t: 'join', ...p });
          }}
          onBack={onHome}
        />
        {errorPill}
      </div>
    );
  }

  if (!room.started || !view || !o.game) {
    return (
      <div className="app">
        <Lobby room={room} you={you} code={code} send={o.send} onHome={onHome} />
        {o.link !== 'open' && <div className="linkPill">Reconnecting…</div>}
        {errorPill}
      </div>
    );
  }

  return (
    <>
      <Game
        key={code}
        t={{
          you,
          view,
          legal: o.game.legal,
          seats,
          act: (intent) => o.send({ t: 'act', intent, version: o.game!.view.version }),
          notice: o.notice,
          settings,
          setSettings,
          online: { code, host: isHost, hostName, link: o.link, leave: () => o.send({ t: 'leave' }) },
          playAgain: isHost ? () => o.send({ t: 'again' }) : null,
          newGame: null,
          goHome: onHome,
        }}
      />
      {errorPill}
    </>
  );
}

function Lobby({ room, you, code, send, onHome }: { room: RoomInfo; you: string; code: string; send: ReturnType<typeof useOnline>['send']; onHome: () => void }) {
  const isHost = room.hostId === you;
  const [shared, setShared] = useState<string | null>(null);
  const hostName = room.seats.find((s) => s.id === room.hostId)?.name;
  const alone = room.seats.length < 2;

  // Send link opens the phone's own share menu; without one, the link is copied.
  const invite = async () => {
    const url = location.origin.startsWith('http') ? `${location.origin}/${code}` : '';
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Landgrab', text: `Join my Landgrab game: ${code}`, ...(url ? { url } : {}) });
        return;
      }
      await navigator.clipboard.writeText(url || code);
      setShared('Link copied');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setShared(url ? `Share this link: ${url}` : `Share the code ${code}`);
    }
  };
  useEffect(() => {
    if (!shared) return;
    const t = setTimeout(() => setShared(null), 4000);
    return () => clearTimeout(t);
  }, [shared]);

  const sendBtn = (
    <button className="sendBtn" onClick={invite}>
      <Ph name="share" size={16} />
      Send link
    </button>
  );
  return (
    <div className="setup lobby">
      <BackBtn onClick={onHome} />
      {alone ? (
        <div className="inviteCard">
          <div className="inner">
            <div className="kicker">Invite friends</div>
            <CodeTiles code={code} />
            {sendBtn}
          </div>
        </div>
      ) : (
        <div className="inviteStrip">
          <div>
            <div className="kicker">Game code</div>
            <div className="code">{code}</div>
          </div>
          {sendBtn}
        </div>
      )}
      {shared && <div className="waitNote">{shared}</div>}
      <div>
        <div className="label">
          Players {room.seats.length}/{MAX_PLAYERS}
        </div>
        <div className="seatGrid">
          {room.seats.map((s, i) => {
            const c = SEAT_COLORS[i % SEAT_COLORS.length]!;
            return (
              <div key={s.id} className="seatCard">
                <div className="band" style={{ background: c, color: DARK_SEAT.has(c) ? '#fff' : '#1A1A1A' }}>
                  {s.name}
                </div>
                <span className="pc">
                  <PieceIcon piece={s.piece} size={42} />
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div style={{ flex: 1 }} />
      <div className="lobbyFoot">
        {isHost ? (
          <button className="hard black" disabled={room.seats.length < MIN_PLAYERS} onClick={() => send({ t: 'start' })}>
            Start
          </button>
        ) : (
          <div className="waitNote big">Waiting for {hostName} to start…</div>
        )}
      </div>
    </div>
  );
}
