import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  card,
  colorsOf,
  isAction,
  legalIntents,
  payableCards,
  wildsLostIf,
  viewFor,
  type CardId,
  type CpuLevel,
  type Intent,
  type PlayerId,
  type PlayerView,
  type SetId,
  type Color,
} from '@landgrab/engine';
import { threatLine } from '../game/describe';
import { DiscardSheet } from './Discard';
import { Notices } from './Notices';
import { YOU, useGame, type Notice, type Seat, type Settings } from '../game/store';
import type { Link } from '../game/online';
import { PlayerRow, Dots, MicIcon, Rail, Spotlight } from './Board';
import type { VoiceSnapshot } from '../game/voice';
import { CardPlay, SetButton, popupControlsH } from './CardPlay';
import { HandCard, MiniCard, Money, PieceIcon, Ph, cardName } from './cards';
import { MenuModal, SayNoModal, Setup } from './Modals';
import { WinnerModal } from './Winner';
import { useAccount, initialPiece } from './Accounts';
import { setMusicWanted } from '../game/music';
import { Peek, SeeTable } from './Peek';
import { Sheet } from './Sheet';
import { Pips, Tray } from './Tray';
import { useCardFlight } from './flight';
import { ReactButton, ReactionLayer, type ReactionEvent } from './Reactions';
import type { ReactionId } from '@landgrab/server';

type Mode =
  | { kind: 'idle' }
  | { kind: 'card'; cardId: CardId }
  | { kind: 'pick'; cardId: CardId; rent?: { setId: SetId; doubles: CardId[] } }
  | { kind: 'steal'; cardId: CardId; targetId: PlayerId; step: 'take' | 'give'; takeId?: CardId }
  | { kind: 'detail'; playerId: PlayerId }
  | { kind: 'rearrange'; cardId: CardId }
  /** Just looking at one table card, zoomed. */
  | { kind: 'view'; cardId: CardId; color?: Color };

const IDLE: Mode = { kind: 'idle' };
/** Plays of a hand card that use one of your plays: the card flies into its play dot. */
const PLAYS = new Set<Intent['type']>(['bank', 'playProperty', 'passGo', 'playBuilding', 'playRent', 'debtCollector', 'birthday', 'slyDeal', 'forcedDeal', 'dealBreaker']);

/** Playing against CPUs on this phone (phase 2). */
export function LocalApp({ onExit }: { onExit?: () => void }) {
  const g = useGame();
  const { me } = useAccount();
  const restart = () => g.start({ ...g.settings, piece: me?.piece ?? initialPiece(g.settings.piece) });
  const [home, setHome] = useState(!g.game);
  const state = g.game?.state;
  const view = useMemo(() => state && viewFor(state, YOU), [state]);
  const legal = useMemo(() => (state ? legalIntents(state, YOU) : []), [state]);
  if (home || !g.game || !view) {
    return (
      <div className="app">
        <Setup
          settings={g.settings}
          canResume={!!g.game && g.game.state.phase !== 'gameOver'}
          onResume={() => setHome(false)}
          onStart={(s) => {
            g.start(s);
            setHome(false);
          }}
          onBack={onExit}
        />
      </div>
    );
  }
  return (
    <Game
      t={{
        you: YOU,
        view,
        legal,
        seats: g.game.seats.map((s) => (s.id === YOU && me ? { ...s, rank: me.rank, name: me.name } : s)),
        act: g.act,
        notice: g.notice,
        settings: g.settings,
        setSettings: g.setSettings,
        cpuLevel: g.game.cpuLevel ?? 'easy',
        setCpuLevel: g.setCpuLevel,
        online: null,
        playAgain: restart,
        newGame: restart,
        goHome: () => setHome(true),
      }}
    />
  );
}

/** Everything the game screen needs, from a local game or an online room. */
export interface Table {
  you: PlayerId;
  /** Players in board order: you last. */
  view: PlayerView;
  legal: Intent[];
  seats: Seat[];
  act: (i: Intent) => void;
  notice: Notice | null;
  settings: Settings;
  setSettings: (s: Settings) => void;
  /** Practice games only: how well the CPUs play, and a way to change it mid-game. */
  cpuLevel?: CpuLevel;
  setCpuLevel?: (l: CpuLevel) => void;
  online: null | { code: string; host: boolean; hostName: string; link: Link; leave: () => void; voice: VoiceControls | null; reactions?: ReactionControls };
  /** After a win. Online, only the host can (it goes back to the lobby). */
  playAgain: (() => void) | null;
  newGame: (() => void) | null;
  goHome: () => void;
}

/** In-game reactions, online games only: what's come in (and what you sent), and sending one. */
export interface ReactionControls {
  list: ReactionEvent[];
  send: (r: ReactionId, fromRect?: DOMRect) => void;
}

/** Voice chat, online games only. */
export interface VoiceControls extends VoiceSnapshot {
  /** Everyone in voice, by the room (you included). */
  inVoice: ReadonlyMap<PlayerId, 'on' | 'muted'>;
  join: () => void;
  setMuted: (muted: boolean) => void;
  leave: () => void;
  clearError: () => void;
}

function MicButton({ v }: { v: VoiceControls }) {
  const st = v.status;
  const othersIn = [...v.inVoice.keys()].length > 0;
  return (
    <button
      className={`micBtn${st === 'on' ? ' on' : ''}${st === 'joining' ? ' joining' : ''}`}
      aria-label={st === 'off' ? 'Join voice chat' : st === 'muted' ? 'Unmute' : st === 'on' ? 'Mute' : 'Joining voice'}
      onClick={() => {
        if (st === 'off') v.join();
        else if (st === 'on') v.setMuted(true);
        else if (st === 'muted') v.setMuted(false);
      }}
    >
      <MicIcon size={15} color={st === 'on' ? '#fff' : '#1A1A1A'} muted={st === 'muted'} />
      {st === 'off' && othersIn && <span className="dot" />}
    </button>
  );
}

export function Game({ t }: { t: Table }) {
  const { view, legal, seats, you } = t;
  const g = t;
  const goHome = t.goHome;
  const YOU = you;
  const seatOf = (id: PlayerId): Seat => seats.find((s) => s.id === id)!;
  const nameOf = (id: PlayerId) => seatOf(id).name;

  const [mode, setMode] = useState<Mode>(IDLE);
  const [sel, setSel] = useState<Set<CardId>>(new Set());
  const [menu, setMenu] = useState(false);
  // Background music plays while a game is on screen (it starts on the first tap; Music in the menu turns it off).
  useEffect(() => {
    setMusicWanted(true);
    return () => setMusicWanted(false);
  }, []);
  const voice = t.online?.voice ?? null;
  // A quick note on each change: "You joined voice", "You're muted", "Mic on".
  const vs = voice?.status ?? 'off';
  const prevVs = useRef(vs);
  const [voiceFlash, setVoiceFlash] = useState<null | 'joined' | 'muted' | 'unmuted'>(null);
  useEffect(() => {
    const prev = prevVs.current;
    prevVs.current = vs;
    const k = vs === 'on' ? (prev === 'muted' ? 'unmuted' : 'joined') : vs === 'muted' ? 'muted' : null;
    setVoiceFlash(k);
    if (!k) return;
    const t = setTimeout(() => setVoiceFlash(null), 1600);
    return () => clearTimeout(t);
  }, [vs]);
  const voiceError = voice?.error ?? null;
  const clearVoiceError = voice?.clearError;
  useEffect(() => {
    if (!voiceError || !clearVoiceError) return;
    const t = setTimeout(clearVoiceError, 4000);
    return () => clearTimeout(t);
  }, [voiceError, clearVoiceError]);
  // The action screen currently swiped down to peek at the board, by its key (see `peek` below).
  const [tuckedKey, setTuckedKey] = useState<string | null>(null);
  const [laterPlace, setLaterPlace] = useState<Set<CardId>>(new Set());
  // The zoomed card shrinks on short screens so the popup's buttons always fit.
  const boardRef = useRef<HTMLDivElement>(null);
  const [boardW, setBoardW] = useState(390);
  const [boardH, setBoardH] = useState(500);
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setBoardW(el.clientWidth);
      setBoardH(el.clientHeight);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Detailed view: every player's table stacked; the rail marks whose is in view and jumps to it.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState<PlayerId | null>(null);
  const jumpTo = (id: PlayerId, smooth = true) => {
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-spot="${id}"]`);
    el?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  };
  const onBoardScroll = () => {
    const box = scrollRef.current;
    if (!box) return;
    const rail = box.querySelector<HTMLElement>('.rail');
    const line = box.getBoundingClientRect().top + (rail?.offsetHeight ?? 0) + 24;
    let cur: string | null = null;
    box.querySelectorAll<HTMLElement>('[data-spot]').forEach((el) => {
      if (el.getBoundingClientRect().top <= line) cur = el.dataset.spot!;
    });
    // At the bottom the last tables can't scroll up to the line; the last player is the one in view then.
    if (box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 4) cur = view.players[view.players.length - 1]!.id;
    setInView(cur);
  };
  // Measure the app itself: on iPhone Safari window.innerHeight can be taller than the space the app gets.
  const appH = () => boardRef.current?.closest<HTMLElement>('.app')?.clientHeight ?? window.innerHeight;
  const zoomW = (controlsH: number) => Math.max(84, Math.min(190, Math.floor((appH() - controlsH - 78) / 1.4)));

  const flight = useCardFlight(view.hand, view.config.playsPerTurn - view.playsLeft);
  // Someone else's play flies into their play dot too. Skip a notice that was already there when the screen opened.
  const seenNotice = useRef(t.notice?.id);
  useLayoutEffect(() => {
    const n = t.notice;
    if (!n || n.id === seenNotice.current) return;
    seenNotice.current = n.id;
    const ids = n.events.flatMap((e) =>
      e.type === 'banked' || e.type === 'propertyPlayed' ? (e.playerId !== YOU && e.playerId === view.currentPlayer ? [e.cardId] : [])
        : e.type === 'actionPlayed' ? (e.playerId !== YOU && e.playerId === view.currentPlayer ? e.cardIds : [])
        : [],
    );
    flight.launchOther(ids, view.config.playsPerTurn - view.playsLeft - ids.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.notice]);
  // A pick sheet that just finished slides away instead of vanishing.
  const [leaving, setLeaving] = useState<{ node: React.ReactNode; key: number } | null>(null);
  const act = (i: Intent) => {
    if (PLAYS.has(i.type) && 'cardId' in i) flight.launch(i.cardId);
    if (mode.kind === 'steal' && overlay) {
      const key = Date.now();
      setLeaving({ node: overlay, key });
      setTimeout(() => setLeaving((l) => (l?.key === key ? null : l)), 300);
    }
    g.act(i);
    setMode(IDLE);
    setSel(new Set());
  };

  const myTurn = view.currentPlayer === YOU;
  useEffect(() => {
    if (!g.settings.summary) jumpTo(view.currentPlayer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.currentPlayer, !g.settings.summary]);
  const pending = view.pending;
  const me = view.players.find((p) => p.id === YOU)!;
  const myTarget = pending?.targets.find((t) => t.playerId === YOU);
  const owe = myTarget?.stage === 'pay' ? myTarget.amount : null;
  const askAccept = legal.find((i): i is Extract<Intent, { type: 'accept' }> => i.type === 'accept');
  const askJsn = legal.find((i): i is Extract<Intent, { type: 'justSayNo' }> => i.type === 'justSayNo');
  const places = legal.filter((i): i is Extract<Intent, { type: 'placeReceived' }> => i.type === 'placeReceived');
  const discarding = view.phase === 'discard' && myTurn;
  const discardNeed = discarding ? view.hand.length - (view.config.handLimit ?? view.hand.length) : 0;
  const canPlayCards = myTurn && view.phase === 'play' && !pending;

  // Whoever the game is waiting on gets dots on their name tab.
  const deciding = new Set<PlayerId>();
  if (pending) {
    for (const t of pending.targets) {
      if (t.stage === 'respond') deciding.add(t.waitingOn === 'target' ? t.playerId : pending.actor);
      if (t.stage === 'pay') deciding.add(t.playerId);
    }
  }

  // Your turn ends by itself once the 3rd play has fully resolved (Adam). A short pause lets you see it land.
  // With an undo still possible it waits for End turn instead, so the last play can be taken back.
  const turnDone = myTurn && view.phase === 'play' && !pending && view.playsLeft === 0 && places.length === 0 && !view.winner && !view.canUndo;
  useEffect(() => {
    if (!turnDone) return;
    const t = setTimeout(() => {
      setMode(IDLE);
      g.act({ type: 'endTurn' });
    }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnDone, view.version]);

  // Drop a stale popup if its card left your hand.
  useEffect(() => {
    if ((mode.kind === 'card' || mode.kind === 'pick') && !view.hand.includes(mode.cardId)) setMode(IDLE);
  }, [view.hand, mode]);

  // ---------- banner ----------
  let white = false;
  let title: React.ReactNode;
  let right: React.ReactNode = null;
  const plays = (
    <>
      <Pips used={flight.dotsUsed} total={view.config.playsPerTurn} pop={flight.pop} />
      <span>
        {view.config.playsPerTurn - view.playsLeft}/{view.config.playsPerTurn}
      </span>
    </>
  );
  if (mode.kind === 'pick' || mode.kind === 'steal') {
    title = cardName(mode.cardId);
    right = (
      <button className="bannerBtn ghost" onClick={() => setMode(IDLE)} aria-label="Cancel">
        ✕
      </button>
    );
  } else if (pending && pending.actor === YOU) {
    title = 'Waiting';
    right = (
      <>
        <Pips used={flight.dotsUsed} total={view.config.playsPerTurn} pop={flight.pop} />
        <span className="chips">
          {pending.targets.map((t) => (
            <span key={t.playerId} className={`chip${t.stage === 'done' ? ' done' : ''}`}>
              <PieceIcon piece={seatOf(t.playerId).piece} size={13} color="#fff" fill="#1A1A1A" />
              {t.stage === 'done' ? '✓' : <Dots />}
            </span>
          ))}
        </span>
      </>
    );
  } else if (myTurn) {
    title = 'Your turn';
    right = (
      <>
        {plays}
        {view.canUndo && (
          <button className="bannerBtn ghost undoBtn" onClick={() => { setMode(IDLE); act({ type: 'undo' }); }} aria-label="Undo">
            <Ph name="undo" size={16} color="#fff" />
          </button>
        )}
        <button className="bannerBtn" onClick={() => act({ type: 'endTurn' })} disabled={!legal.some((i) => i.type === 'endTurn')}>
          End turn
        </button>
      </>
    );
  } else {
    white = true;
    const cur = seatOf(view.currentPlayer);
    title = (
      <>
        <span className="turnPiece"><PieceIcon piece={cur.piece} size={17} /></span>
        {cur.name}'s turn
      </>
    );
    right = plays;
  }

  // Reactions: the smiley leads the banner in every state (online games only).
  const reactions = t.online?.reactions;
  if (reactions) {
    title = (
      <>
        <ReactButton onSend={reactions.send} />
        {title}
      </>
    );
  }

  // ---------- picker ----------
  let picker: Parameters<typeof Tray>[0]['picker'] = null;
  const pickTargets = (m: Extract<Mode, { kind: 'pick' }>): Set<PlayerId> => {
    const out = new Set<PlayerId>();
    const owner = (cardId: CardId) => view.players.find((p) => p.sets.some((s) => s.cards.includes(cardId)))?.id;
    const setOwner = (setId: SetId) => view.players.find((p) => p.sets.some((s) => s.id === setId))?.id;
    for (const i of legal) {
      if (!('cardId' in i) || i.cardId !== m.cardId) continue;
      if (i.type === 'slyDeal' || i.type === 'forcedDeal') out.add(owner(i.takeCardId)!);
      if (i.type === 'dealBreaker') out.add(setOwner(i.setId)!);
      if (i.type === 'debtCollector') out.add(i.targetId);
      if (i.type === 'playRent' && i.targetId && m.rent && i.setId === m.rent.setId && (i.doubleRentIds?.length ?? 0) === m.rent.doubles.length) out.add(i.targetId);
    }
    return out;
  };
  if (mode.kind === 'steal') {
    // Behind the pick sheet the player cards stay put (the one you picked stays lit), so nothing jumps
    // underneath it while it slides up or away.
    picker = { seats: seats.filter((s) => s.id !== YOU).map((seat) => ({ seat, ok: seat.id === mode.targetId })), onPick: () => undefined };
  }
  if (mode.kind === 'pick') {
    const ok = pickTargets(mode);
    const action = card(mode.cardId);
    picker = {
      seats: seats.filter((s) => s.id !== YOU).map((seat) => ({ seat, ok: ok.has(seat.id) })),
      onPick: (targetId) => {
        if (action.kind === 'rent' && mode.rent) {
          act({ type: 'playRent', cardId: mode.cardId, setId: mode.rent.setId, targetId, doubleRentIds: mode.rent.doubles });
        } else if (action.kind === 'action' && action.action === 'debtCollector') {
          act({ type: 'debtCollector', cardId: mode.cardId, targetId });
        } else {
          setSel(new Set());
          setMode({ kind: 'steal', cardId: mode.cardId, targetId, step: 'take' });
        }
      },
    };
  }

  // ---------- overlays, most urgent first ----------
  let overlay: React.ReactNode = null;
  // Action screens can be swiped down to peek at the board (Adam): what the tucked bar says, its button,
  // and a key so a new action always opens in full.
  let peek: { key: string; bar: React.ReactNode; action: string } | null = null;
  let dim: 'none' | 'light' | 'dark' = 'none';
  // Card popups cover the whole screen, hand included, so they always have room.
  let full = false;
  const winner = view.winner;
  const showPlace = places.length > 0 && !owe && !askAccept && (myTurn || !places.every((p) => laterPlace.has(p.cardId)));

  if (winner) {
    overlay = (
      <WinnerModal
        seat={seatOf(winner)}
        you={winner === YOU}
        sets={view.players.find((p) => p.id === winner)?.sets ?? []}
        onAgain={t.playAgain}
        waitingFor={t.online && !t.online.host ? t.online.hostName : null}
        onHome={t.online ? t.online.leave : goHome}
        homeLabel={t.online ? 'Leave game' : 'Change players'}
      />
    );
  } else if (discarding) {
    peek = { key: `discard${view.turnNumber}`, bar: <span>Discard {discardNeed} {discardNeed === 1 ? 'card' : 'cards'}</span>, action: 'Back to discard' };
    overlay = <DiscardSheet key={view.turnNumber} hand={view.hand} need={discardNeed} onDiscard={(cardIds) => act({ type: 'discard', cardIds })} />;
  } else if (askAccept) {
    const iAmActor = pending!.actor === YOU;
    const other = iAmActor ? seatOf(askAccept.targetId ?? pending!.targets.find((t) => t.waitingOn === 'actor')!.playerId) : seatOf(pending!.actor);
    peek = {
      key: `jsn${pending!.actor}${pending!.cardIds.join()}${iAmActor ? 'a' : ''}`,
      bar: (
        <>
          <PieceIcon piece={other.piece} size={17} />
          <span>{iAmActor ? `${other.name} said no` : `${other.name}: ${cardName(pending!.cardIds[0]!)}`}</span>
        </>
      ),
      action: 'Back to answer',
    };
    overlay = (
      <SayNoModal
        seat={other}
        line={iAmActor ? `said no to your ${cardName(pending!.cardIds[0]!)}.` : threatLine(pending!, view.players, YOU)}
        onNo={() => askJsn && act(askJsn)}
        onLetGo={() => act(askAccept)}
      />
    );
  } else if (owe !== null) {
    const payable = payableCards(me);
    const total = [...sel].reduce((n, c) => n + card(c).value, 0);
    const enough = total >= owe || (sel.size === payable.length && payable.length > 0);
    peek = {
      key: `pay${pending!.actor}${pending!.cardIds.join()}`,
      bar: (
        <>
          <PieceIcon piece={seatOf(pending!.actor).piece} size={17} />
          <span>
            <b>{nameOf(pending!.actor)}</b> charges you <Money v={owe} />
          </span>
        </>
      ),
      action: 'Back to pay',
    };
    overlay = (
      <Sheet
        view={view}
        seats={seats}
        playerId={YOU}
        peekable
        modeBar={
          <>
            <PieceIcon piece={seatOf(pending!.actor).piece} size={15} color="#fff" fill="#1A1A1A" />
            <b>{nameOf(pending!.actor)}</b>
            <span>
              charges you <Money v={owe} />
            </span>
          </>
        }
        selectable={(c) => payable.includes(c)}
        selected={sel}
        onTap={(c) => setSel((s) => toggle(s, c))}
        onPileTap={(ids) =>
          setSel((s) => {
            const picked = ids.filter((id) => s.has(id));
            const next = new Set(s);
            if (picked.length === ids.length) ids.forEach((id) => next.delete(id));
            else next.add(ids.find((id) => !s.has(id))!);
            return next;
          })
        }
        footer={
          <>
          <WildWarning ids={wildsLostIf(me, [...sel])} />
          <div className="payBar">
            <span className="subtotal">
              <Money v={total} />
            </span>
            <button className="wide" disabled={!enough} onClick={() => act({ type: 'pay', cardIds: [...sel] })}>
              Pay
            </button>
          </div>
          </>
        }
      />
    );
  } else if (showPlace) {
    const cardId = places[0]!.cardId;
    const mine = places.filter((p) => p.cardId === cardId);
    const choices = groupPlacements(mine, (id) => me.sets.find((s) => s.id === id));
    full = true;
    peek = { key: `place${cardId}`, bar: <span>Place your new {cardName(cardId)}</span>, action: 'Back to card' };
    overlay = (
      <div className="popup" data-peek>
        <SeeTable floating />
        <div className="zoom">
          <HandCard id={cardId} w={zoomW(popupControlsH(choices.length, true))} />
        </div>
        <div className="question">Place your new card</div>
        <div className={`tiles${choices.length > 4 ? ' tight' : ''}`}>
          {choices.map(({ intent, set }) => (
            <SetButton key={`${intent.color}${intent.setId}`} color={intent.color} set={set} onClick={() => act(intent)} />
          ))}
        </div>
        {!myTurn && (
          <button className="link" onClick={() => setLaterPlace((s) => new Set([...s, cardId]))}>
            Later
          </button>
        )}
      </div>
    );
  } else if (mode.kind === 'card') {
    full = true;
    peek = { key: `card${mode.cardId}`, bar: <span>{cardName(mode.cardId)}</span>, action: 'Back to card' };
    overlay = (
      <CardPlay
        cardId={mode.cardId}
        view={view}
        zoomW={zoomW}
        legal={canPlayCards ? legal : []}
        act={act}
        pick={(rent) => {
          setMode({ kind: 'pick', cardId: mode.cardId, rent });
        }}
        close={() => setMode(IDLE)}
      />
    );
  } else if (mode.kind === 'pick') {
    dim = 'light';
  } else if (mode.kind === 'view') {
    full = true;
    overlay = (
      <div className="popup" onClick={() => setMode(IDLE)}>
        <div className="zoom">
          <HandCard id={mode.cardId} w={zoomW(popupControlsH(0, false))} asColor={mode.color} />
        </div>
        <button className="link">Close</button>
      </div>
    );
  } else if (mode.kind === 'rearrange') {
    const moves = legal.filter((i): i is Extract<Intent, { type: 'rearrange' }> => i.type === 'rearrange' && i.cardId === mode.cardId);
    const set = me.sets.find((s) => s.cards.includes(mode.cardId));
    const movesG = groupPlacements(moves, (id) => me.sets.find((s) => s.id === id));
    full = true;
    overlay = (
      <div className="popup" onClick={() => setMode(IDLE)}>
        <div className="zoom">
          <HandCard id={mode.cardId} w={zoomW(popupControlsH(movesG.length, true))} asColor={set?.color} />
        </div>
        <div className="question">Move to which set?</div>
        <div className={`tiles${movesG.length > 4 ? ' tight' : ''}`} onClick={(e) => e.stopPropagation()}>
          {movesG.map(({ intent, set: s }) => (
            <SetButton key={`${intent.color}${intent.setId}`} color={intent.color} set={s} onClick={() => act(intent)} />
          ))}
        </div>
        <button className="link">Cancel</button>
      </div>
    );
  } else if (mode.kind === 'detail') {
    overlay = (
      <Sheet
        view={view}
        seats={seats}
        playerId={mode.playerId}
        onSwitch={(id) => setMode({ kind: 'detail', playerId: id })}
        onClose={() => setMode(IDLE)}
        onFlip={(id) => setMode({ kind: 'rearrange', cardId: id })}
        canFlip={(id) => mode.playerId === YOU && card(id).kind === 'wild' && legal.some((i) => i.type === 'rearrange' && i.cardId === id)}
      />
    );
  } else if (mode.kind === 'steal') {
    peek = { key: `steal${mode.cardId}`, bar: <span>{cardName(mode.cardId)}</span>, action: 'Back to card' };
    overlay = stealSheet(mode);
  }

  function stealSheet(m: Extract<Mode, { kind: 'steal' }>) {
    const action = card(m.cardId);
    const kind = action.kind === 'action' ? action.action : '';
    const mine = legal.filter((i) => 'cardId' in i && i.cardId === m.cardId);
    const eligible = pickTargets({ kind: 'pick', cardId: m.cardId });
    const cancel = () => setMode(IDLE);
    if (kind === 'forcedDeal' && m.step === 'give') {
      const gives = new Set(mine.flatMap((i) => (i.type === 'forcedDeal' && i.takeCardId === m.takeId ? [i.giveCardId] : [])));
      return (
        <Sheet
          view={view}
          seats={seats}
          playerId={YOU}
          onSwitch={() => undefined}
          canSwitchTo={(id) => id === YOU}
          onClose={cancel}
          peekable
          modeBar={<b>Forced deal</b>}
          selectable={(c) => gives.has(c)}
          selected={sel}
          onTap={(c) => setSel(new Set([c]))}
          footer={
            <>
              <WildWarning ids={sel.size === 1 ? wildsLostIf(me, [...sel], [m.takeId!]) : []} />
              <button className="wide" disabled={sel.size !== 1} onClick={() => act({ type: 'forcedDeal', cardId: m.cardId, takeCardId: m.takeId!, giveCardId: [...sel][0]! })}>
                Give
              </button>
            </>
          }
        />
      );
    }
    const target = view.players.find((p) => p.id === m.targetId)!;
    let selectable: (c: CardId) => boolean;
    let onTap: (c: CardId) => void = (c) => setSel(new Set([c]));
    let footer: React.ReactNode;
    let selectedSetId: string | null = null;
    if (kind === 'dealBreaker') {
      const sets = new Set(mine.flatMap((i) => (i.type === 'dealBreaker' ? [i.setId] : [])));
      const setOf = (c: CardId) => target.sets.find((s) => s.cards.includes(c) || s.house === c || s.hotel === c);
      selectable = (c) => sets.has(setOf(c)?.id ?? '');
      onTap = (c) => {
        const s = setOf(c)!;
        setSel(new Set([...s.cards, ...(s.house ? [s.house] : []), ...(s.hotel ? [s.hotel] : [])]));
      };
      const chosen = [...sel].map(setOf)[0];
      selectedSetId = chosen?.id ?? null;
      footer = (
        <button className="wide" disabled={!chosen} onClick={() => act({ type: 'dealBreaker', cardId: m.cardId, setId: chosen!.id })}>
          Take set
        </button>
      );
    } else {
      const takes = new Set(mine.flatMap((i) => (i.type === 'slyDeal' || i.type === 'forcedDeal' ? [i.takeCardId] : [])));
      selectable = (c) => takes.has(c);
      const takeId = [...sel][0];
      footer =
        kind === 'forcedDeal' ? (
          <button
            className="wide"
            disabled={!takeId}
            onClick={() => {
              setSel(new Set());
              setMode({ ...m, step: 'give', takeId });
            }}
          >
            Next
          </button>
        ) : (
          <>
            <WildWarning ids={takeId ? wildsLostIf(me, [], [takeId]) : []} taking />
            <button className="wide" disabled={!takeId} onClick={() => act({ type: 'slyDeal', cardId: m.cardId, takeCardId: takeId! })}>
              Take
            </button>
          </>
        );
    }
    return (
      <Sheet
        view={view}
        seats={seats}
        playerId={m.targetId}
        onSwitch={(id) => {
          setSel(new Set());
          setMode({ ...m, targetId: id });
        }}
        canSwitchTo={(id) => eligible.has(id)}
        onClose={cancel}
        peekable
        modeBar={<b>{cardName(m.cardId)}</b>}
        selectable={selectable}
        selected={kind === 'dealBreaker' ? undefined : sel}
        selectedSetId={selectedSetId}
        stacked={kind === 'dealBreaker'}
        onTap={onTap}
        footer={footer}
      />
    );
  }

  const tucked = !!peek && tuckedKey === peek.key;
  // While peeking, the board is just for looking: a tap mustn't open something that replaces the action.
  const looking = tucked;

  const onCard = (id: CardId) => {
    if (looking) return;
    // Off your turn the hand is just for looking (Adam: tapping does nothing).
    if (!myTurn || discarding) return;
    const c = card(id);
    // Money and plain properties skip the popup (design proposal): one tap plays them.
    if (canPlayCards && view.playsLeft > 0) {
      if (c.kind === 'money') return act({ type: 'bank', cardId: id });
      if (c.kind === 'property') return act({ type: 'playProperty', cardId: id, color: c.color });
    }
    setMode({ kind: 'card', cardId: id });
  };

  const waitingOnOthers = !!pending && pending.actor === YOU;
  const cw = Math.floor((boardW - 24 - 3 * 8) / 4);

  return (
    <div className="app">
      <div className="boardWrap" ref={boardRef}>
        <div className="board" ref={scrollRef} onScroll={!g.settings.summary ? onBoardScroll : undefined}>
          {!g.settings.summary ? (
            <>
              <Rail players={view.players} seatOf={seatOf} current={view.currentPlayer} selected={inView ?? view.players[0]!.id} deciding={deciding} onSelect={(id) => jumpTo(id)} voice={voice ? { inVoice: voice.inVoice, talking: voice.talking } : undefined} />
              {view.players.map((p, i) => (
                <div key={p.id} data-spot={p.id} className="spotSection" >
                  <Spotlight
                    p={p}
                    seat={seatOf(p.id)}
                    cw={cw}
                    canFlip={p.id === YOU ? (id) => card(id).kind === 'wild' && legal.some((i) => i.type === 'rearrange' && i.cardId === id) : undefined}
                    onFlip={(id) => !looking && setMode({ kind: 'rearrange', cardId: id })}
                    onView={(id, color) => !looking && setMode({ kind: 'view', cardId: id, color })}
                    hidden={flight.hidden}
                    settling={flight.settling}
                  />
                </div>
              ))}
            </>
          ) : (
            view.players.map((p) => (
              <PlayerRow
                key={p.id}
                p={p}
                seat={seatOf(p.id)}
                turn={p.id === view.currentPlayer}
                deciding={deciding.has(p.id)}
                onTap={() => !looking && setMode({ kind: 'detail', playerId: p.id })}
              />
            ))
          )}
        </div>
        {voice && <MicButton v={voice} />}
        <button className="menuBtn" onClick={() => setMenu(true)} aria-label="Settings">
          <Ph name="gear" size={17} />
        </button>
        {dim !== 'none' && (
          <div className={`dim${dim === 'light' ? ' light' : ''}`} onClick={() => (mode.kind === 'card' ? setMode(IDLE) : undefined)} />
        )}
      </div>
      <Tray
        white={white}
        title={title}
        right={right}
        hand={view.hand}
        onCard={onCard}
        fadedAll={waitingOnOthers}
        ghost={mode.kind === 'card' || mode.kind === 'pick' ? mode.cardId : null}
        hidden={flight.leaving}
        picker={picker}
      />
      {full && !tucked && <div className="dim full" style={{ zIndex: 7 }} onClick={() => (mode.kind === 'card' ? setMode(IDLE) : undefined)} />}
      {peek ? (
        <Peek tucked={tucked} setTucked={(on) => setTuckedKey(on ? peek!.key : null)} bar={peek.bar} action={peek.action}>
          {overlay}
        </Peek>
      ) : (
        overlay
      )}
      {leaving && (
        <div className="leaving" key={leaving.key}>
          {leaving.node}
        </div>
      )}
      {flight.layer}
      {reactions && <ReactionLayer list={reactions.list} />}
      <Notices
        notice={g.notice}
        seatOf={seatOf}
        players={view.players}
        you={YOU}
        noPlaysHint={!!view.config.jsnUsesPlayOnOwnTurn && myTurn && view.playsLeft === 0 && view.hand.some((c) => isAction(c, 'justSayNo'))}
      />
      {t.online && t.online.link !== 'open' ? (
        <div className="linkPill">Reconnecting…</div>
      ) : voice?.error ? (
        <div className="linkPill err voicePill">{voice.error}</div>
      ) : voice && (voice.status === 'on' || voice.status === 'muted') && voice.reconnecting ? (
        <div className="linkPill voicePill">Voice reconnecting…</div>
      ) : voiceFlash ? (
        <div className="linkPill voicePill">
          <MicIcon size={11} color="#fff" muted={voiceFlash === 'muted'} />
          {voiceFlash === 'muted' ? 'You’re muted' : voiceFlash === 'joined' ? 'You joined voice' : 'Mic on'}
        </div>
      ) : null}
      {menu && (
        <MenuModal
          settings={g.settings}
          cpuLevel={t.online ? null : t.cpuLevel ?? null}
          onCpuLevel={t.setCpuLevel}
          online={t.online ? { code: t.online.code } : null}
          onLeaveVoice={
            voice && voice.status !== 'off'
              ? () => {
                  setMenu(false);
                  voice.leave();
                }
              : null
          }
          onSpeed={(ms) => g.setSettings({ ...g.settings, speed: ms })}
          onDetailed={(on) => g.setSettings({ ...g.settings, summary: !on })}
          onNew={
            t.newGame &&
            (() => {
              setMenu(false);
              t.newGame!();
            })
          }
          onHome={() => {
            setMenu(false);
            if (t.online) t.online.leave();
            else goHome();
          }}
          onClose={() => setMenu(false)}
        />
      )}
    </div>
  );
}

function toggle(s: Set<CardId>, c: CardId): Set<CardId> {
  const n = new Set(s);
  if (n.has(c)) n.delete(c);
  else n.add(c);
  return n;
}

/** One button per color: the fullest existing set with room, else a new set. */
function groupPlacements<T extends { color: import('@landgrab/engine').Color; setId?: SetId | 'new' }>(
  intents: T[],
  setById: (id: SetId) => import('@landgrab/engine').PropertySet | undefined,
): { intent: T; set?: import('@landgrab/engine').PropertySet }[] {
  const out: { intent: T; set?: import('@landgrab/engine').PropertySet }[] = [];
  const colors = [...new Set(intents.map((i) => i.color))];
  for (const color of colors) {
    const forColor = intents.filter((i) => i.color === color);
    const existing = forColor
      .filter((i) => i.setId && i.setId !== 'new')
      .map((i) => ({ intent: i, set: setById(i.setId as SetId) }))
      .sort((a, b) => (b.set?.cards.length ?? 0) - (a.set?.cards.length ?? 0));
    if (existing.length) out.push(...existing);
    else {
      const fresh = forColor.find((i) => i.setId === 'new');
      if (fresh) out.push({ intent: fresh });
    }
  }
  return out;
}


/**
 * A multicolor wild never stays on the table alone. Shown above a Pay, Give or Take button when that
 * choice would leave one of yours with no property to sit with, so it would go to the discard pile.
 */
function WildWarning({ ids, taking }: { ids: CardId[]; taking?: boolean }) {
  if (!ids.length) return null;
  const one = ids.length === 1;
  return (
    <div className="wildWarn" role="alert">
      <MiniCard id={ids[0]!} color={colorsOf(ids[0]!)[0]!} />
      <span>
        {taking
          ? <>You have no set for this wild card, so it <b>will be discarded</b>.</>
          : <>{one ? 'Your Property Wild Card' : `Your ${ids.length} Property Wild Cards`} would be left alone, so {one ? 'it' : 'they'} <b>will be discarded</b>.</>}
      </span>
    </div>
  );
}
