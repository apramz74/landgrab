// Online play: home, joining by code or invite link, and the lobby (designs: /mnt/project-files/design/mp-*.png).
// Home: WHEEL & DEAL as letter cards, Host/Join as fanned action cards you swipe between.
// Join: a code pad, then the invitation (name, piece, join). Host: invite card + seated player cards.

import { flushSync } from 'react-dom';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import type { PlayerView } from '@landgrab/engine';
import { MAX_PLAYERS, MIN_PLAYERS } from '@landgrab/engine';
import { CODE_ALPHABET, CODE_LENGTH, NAME_MAX, isCode, type ReactionId, type RoomInfo, type RoomStatus, type RtcSignal } from '@landgrab/server';
import { useSettings, type Seat } from '../game/store';
import { deviceId } from '../game/stats';
import { createRoom, iceUrl, loadProfile, myRooms, roomStatus, saveProfile, useOnline, type Profile } from '../game/online';
import { Voice, type VoiceSnapshot } from '../game/voice';
import { COLOR_HEX, RAINBOW, PIECE_LIST, billTint, pieceOf, type Piece } from '../theme';
import { Game, type VoiceControls } from './App';
import type { ReactionEvent } from './Reactions';
import { BackBtn } from './Modals';
import { Ph, PieceIcon } from './cards';

const LOGO_BANDS = ['brown', 'lightBlue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkBlue'] as const;
/** Seat colors in the lobby, by join order. */
export const SEAT_COLORS = [COLOR_HEX.darkBlue, COLOR_HEX.pink, COLOR_HEX.green, COLOR_HEX.orange, COLOR_HEX.red, COLOR_HEX.lightBlue, COLOR_HEX.yellow];
const DARK_SEAT = new Set([COLOR_HEX.darkBlue, COLOR_HEX.pink, COLOR_HEX.green, COLOR_HEX.red]);

/** The name as two rows of little property cards, each with its own color band; the & card is a rainbow wild. */
const LOGO_ROWS: { c: string; band: string }[][] = [
  [...'WHEEL'].map((c, i) => ({ c, band: COLOR_HEX[LOGO_BANDS[i]!] })),
  [...'&DEAL'].map((c, i) => ({ c, band: c === '&' ? RAINBOW : COLOR_HEX[(['green', 'darkBlue', 'brown', 'lightBlue'] as const)[i - 1]!] })),
];
export function Logo() {
  return (
    <div className="logoCards" aria-label="Wheel & Deal">
      {LOGO_ROWS.map((row, r) => (
        <div key={r}>
          {row.map(({ c, band }, i) => (
            <span key={i} style={{ transform: `rotate(${(i + r) % 2 ? 2 : -2}deg)` }}>
              <i style={{ background: band }} />
              {c}
            </span>
          ))}
        </div>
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

/** Host and Join as two fanned cards. Drag the front card: it follows your finger at half speed and tilts a little.
 * A flick (or past 45px) sends it off to the side and behind, and the other card slides straight into front.
 * Tapping the card behind does the same; tapping the front card goes. No pop or bounce (Adam). */
const SIDE = [-1, 1] as const; // host leans left, join right
const DAMP = 0.5;
const EASE = 'cubic-bezier(.2,.8,.3,1)';
type Pose = { x: number; y: number; r: number };
const pose = (i: number, front: boolean): Pose => (front ? { x: SIDE[i]! * 18, y: 0, r: SIDE[i]! * 2 } : { x: SIDE[i]! * 54, y: 14, r: SIDE[i]! * 7 });
const tf = (p: Pose) => `translateX(${p.x}px) translateY(${p.y}px) rotate(${p.r}deg)`;
const dragged = (i: number, dx: number): Pose => {
  const r = pose(i, true);
  const m = dx * DAMP;
  return { x: r.x + m, y: 0, r: r.r + m / 16 };
};

function CardPicker({ onHost, onJoin, busy }: { onHost: () => void; onJoin: () => void; busy: boolean }) {
  const [front, setFront] = useState<0 | 1>(0);
  const refs = [useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null)];
  const anim = useRef(false);
  const drag = useRef<{ x: number; t: number; dx: number; on: boolean; id: number } | null>(null);
  const cards = [
    { key: 'host', el: <ActionCard title={busy ? '…' : 'HOST'} sub="START A GAME" tint={billTint(5)} icon="crown" />, go: onHost },
    { key: 'join', el: <ActionCard title="JOIN" sub="GOT A CODE?" tint={billTint(4)} icon="users" />, go: onJoin },
  ];
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** dx: how far the front card was dragged, or null for a tap on the card behind. */
  const fling = (dx: number | null) => {
    const f = front;
    const b = (1 - f) as 0 | 1;
    const F = refs[f]!.current;
    const B = refs[b]!.current;
    if (!F || !B || reduced) return setFront(b);
    anim.current = true;
    // A flick throws the card the way it was flicked. A tap on the card behind starts from rest and
    // sends the front card out on its own side, the side it lands on, so it never swings across.
    const dir = dx === null ? SIDE[f]! : Math.sign(dx) || SIDE[b]!;
    const out: Pose = dx === null ? { x: dir * 110, y: 0, r: dir * 9 } : { x: dir * 150, y: 0, r: dir * 12 };
    const from = dx === null ? pose(f, true) : dragged(f, dx);
    // Commit the swap first, so each card's own style is already its resting pose, then play the
    // motion over it with no fill. When the motion ends nothing is handed back: no swap, no jump.
    flushSync(() => setFront(b));
    F.style.zIndex = '';
    const opts = { duration: 360, easing: EASE };
    const a1 = F.animate(
      [
        { transform: tf(from), zIndex: 3 },
        { transform: tf(out), zIndex: 3, offset: 0.4 },
        { transform: tf(out), zIndex: 0, offset: 0.41 },
        { transform: tf(pose(f, false)), zIndex: 0 },
      ],
      opts,
    );
    const a2 = B.animate([{ transform: tf(pose(b, false)), zIndex: 2 }, { transform: tf(pose(b, true)), zIndex: 2 }], opts);
    Promise.all([a1.finished, a2.finished]).finally(() => {
      anim.current = false;
    });
  };

  const settleBack = (dx: number) => {
    const F = refs[front]!.current;
    if (!F) return;
    F.style.transform = tf(pose(front, true));
    if (!reduced) F.animate([{ transform: tf(dragged(front, dx)) }, { transform: tf(pose(front, true)) }], { duration: 200, easing: EASE });
  };

  return (
    <div className="fan">
      {cards.map((c, i) => {
        const isFront = i === front;
        return (
          <button
            key={c.key}
            ref={refs[i]}
            className={`fanCard${isFront ? ' front' : ''}`}
            style={{ transform: tf(pose(i, isFront)) }}
            aria-label={c.key === 'host' ? 'Host a game' : 'Join a game'}
            onPointerDown={(e) => {
              if (anim.current) return;
              drag.current = { x: e.clientX, t: Date.now(), dx: 0, on: isFront, id: e.pointerId };
              if (isFront) e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || !d.on || d.id !== e.pointerId) return;
              d.dx = e.clientX - d.x;
              e.currentTarget.style.transform = tf(dragged(i, d.dx));
              e.currentTarget.style.zIndex = '3';
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              drag.current = null;
              if (!d || anim.current) return;
              const dx = e.clientX - d.x;
              e.currentTarget.style.zIndex = '';
              if (!isFront) {
                if (Math.abs(dx) < 12) fling(null); // tapped the card behind
                return;
              }
              const fast = Date.now() - d.t < 250;
              if (Math.abs(dx) > 45 || (fast && Math.abs(dx) > 20)) return fling(dx);
              settleBack(dx);
              if (Math.abs(dx) < 12) c.go();
            }}
            onPointerCancel={() => {
              const d = drag.current;
              drag.current = null;
              if (d?.on) settleBack(d.dx);
            }}
          >
            {c.el}
          </button>
        );
      })}
    </div>
  );
}

type GameRow = { code: string; status?: RoomStatus };
const ORDER = (r: GameRow) => (!r.status ? 2 : r.status.waitingOn?.you ? 0 : r.status.state === 'playing' ? 1 : r.status.state === 'lobby' ? 2 : 3);

/** Every game you're seated in, with its status fetched from the server; games you've left or that expired drop off. */
function useMyGames(): GameRow[] {
  const [rows, setRows] = useState<GameRow[]>(() => myRooms().map((code) => ({ code })));
  useEffect(() => {
    let live = true;
    const load = () =>
      Promise.all(myRooms().map(async (code) => ({ code, status: await roomStatus(code) }))).then((all) => {
        if (!live) return;
        const kept = all.filter((r) => r.status !== null).map((r) => ({ code: r.code, status: r.status ?? undefined }));
        // Waiting on you first, then games in play, the lobby, finished; recent first within each.
        setRows(kept.map((r, i) => ({ r, i })).sort((x, y) => ORDER(x.r) - ORDER(y.r) || x.i - y.i).map((x) => x.r));
      });
    void load();
    const onShow = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  return rows;
}

function GameStatus({ s }: { s: RoomStatus }) {
  if (s.waitingOn?.you) return <span className="gameTag on">Your turn</span>;
  if (s.waitingOn) return <span className="gameTag"><span className="nm">{s.waitingOn.name}</span>'s turn</span>;
  if (s.state === 'lobby') return <span className="gameTag dashed">In lobby</span>;
  return <span className="gameTag">Game over</span>;
}

/** Overlapping piece badges, yours first. */
function PieceRow({ pieces }: { pieces: string[] }) {
  return (
    <span className="pieceRow">
      {pieces.map((p, i) => (
        <span key={i} className="pc" style={{ zIndex: pieces.length - i }}>
          <PieceIcon piece={p} size={13} />
        </span>
      ))}
    </span>
  );
}

/** The deck's full-size footprint (both cards with their lean, offset and hard shadow). */
const FAN_W = 340;
const FAN_H = 368;
/** Never smaller than this; on a short screen or with a long games list the page scrolls instead. */
const FAN_MIN = 0.5;
/** Up to full size, as the deck was before it had to share the page with the games list. */
const FAN_MAX = 1;
/** How much the deck can scale to fill its box: the box's height, or its width on a narrow, tall screen. */
function useFanScale(ref: RefObject<HTMLDivElement | null>) {
  const [s, setS] = useState(FAN_MIN);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setS(Math.max(FAN_MIN, Math.min(FAN_MAX, el.clientHeight / FAN_H, el.clientWidth / FAN_W)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return s;
}

export function Home({ onHost, onJoinCode, onRoom, onLocal }: { onHost: (code: string) => void; onJoinCode: () => void; onRoom: (code: string) => void; onLocal: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const games = useMyGames();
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
  // The Host/Join deck takes all the height the rest of the page leaves it and scales to fit (Adam: as big as it can be).
  const fanWrap = useRef<HTMLDivElement>(null);
  const scale = useFanScale(fanWrap);
  const small = games.length > 0;
  return (
    <div className={`setup home${small ? ' withGames' : ''}`}>
      <Logo />
      <div className="fanWrap" ref={fanWrap}>
        <div className="fanFit" style={{ transform: `scale(${scale})` }}>
          <CardPicker onHost={host} onJoin={onJoinCode} busy={busy} />
        </div>
      </div>
      {err && <div className="errNote">{err}</div>}
      {small && (
        <div className="myGames">
          <div className="label">Your games</div>
          <div className="gameRows">
            {games.map(({ code, status }) => (
              <button key={code} className="hard gameRow" onClick={() => onRoom(code)}>
                <span className="code">{code}</span>
                {status && <PieceRow pieces={status.pieces} />}
                {status && <GameStatus s={status} />}
              </button>
            ))}
          </div>
        </div>
      )}
      <button className="tertiary" onClick={onLocal}>
        <Ph name="robot" size={18} />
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
  const taken = new Set(room.seats.map((s) => pieceOf(s.piece)));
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
        <div className="seg pieces">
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

/** Voice needs the mic API, which browsers only give secure (https) pages. */
const canVoice = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof RTCPeerConnection !== 'undefined';
const OFF: VoiceSnapshot = { status: 'off', talking: new Set(), reconnecting: false, error: null };
const offSnapshot = () => OFF;
const noSubscribe = () => () => {};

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
    o.send({ t: 'join', name: p.name.trim(), piece: p.piece, device: deviceId() ?? undefined });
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

  // Voice chat: only while a game is on (not in the lobby), and only for a seated player.
  const playing = !!(o.you && room?.started && o.game);
  const you0 = o.you;
  const { sendQuiet, hooks } = o;
  const [voice, setVoice] = useState<Voice | null>(null);
  useEffect(() => {
    if (!playing || !you0 || !canVoice) return;
    const v = new Voice(you0, sendQuiet, () => iceUrl(code));
    Object.assign(hooks.current, { rtc: (from: string, data: RtcSignal) => v.signal(from, data), opened: () => v.reconnected() });
    const onVisible = () => {
      if (document.visibilityState === 'visible') void v.resumed();
    };
    document.addEventListener('visibilitychange', onVisible);
    setVoice(v);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      delete hooks.current.rtc;
      delete hooks.current.opened;
      v.dispose();
      setVoice(null);
    };
  }, [playing, you0, code, sendQuiet, hooks]);
  const inVoice = useMemo(() => new Map((room?.seats ?? []).filter((s) => s.voice).map((s) => [s.id, s.voice!] as const)), [room]);
  useEffect(() => voice?.update([...inVoice.keys()]), [voice, inVoice]);
  const voiceSnap = useSyncExternalStore(voice?.subscribe ?? noSubscribe, voice?.get ?? offSnapshot);
  const voiceControls: VoiceControls | null = useMemo(
    () =>
      voice && {
        ...voiceSnap,
        inVoice,
        join: () => void voice.join(),
        setMuted: (m: boolean) => voice.setMuted(m),
        leave: () => voice.leave(),
        clearError: () => voice.clearError(),
      },
    [voice, voiceSnap, inVoice],
  );

  // Reactions: others' arrive over the room connection; yours show at once (with where its button was, to fly from).
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const reactSeq = useRef(0);
  useEffect(() => {
    hooks.current.react = (from, r) => setReactions((l) => [...l.slice(-7), { key: ++reactSeq.current, from, r }]);
    return () => {
      delete hooks.current.react;
    };
  }, [hooks]);
  const sendReaction = (r: ReactionId, fromRect?: DOMRect) => {
    if (!you0 || !sendQuiet({ t: 'react', r })) return;
    setReactions((l) => [...l.slice(-7), { key: ++reactSeq.current, from: you0, r, fromRect }]);
  };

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
            o.send({ t: 'join', ...p, device: deviceId() ?? undefined });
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
          online: { code, host: isHost, hostName, link: o.link, leave: () => o.send({ t: 'leave' }), voice: voiceControls, reactions: { list: reactions, send: sendReaction } },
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
        await navigator.share({ title: 'Wheel & Deal', text: `Join my Wheel & Deal game: ${code}`, ...(url ? { url } : {}) });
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
