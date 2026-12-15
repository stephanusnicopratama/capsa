import { type Card, cardName, isStandardDeck, levelOf, validNickname } from "./cards.js";
import { beats, identify, lowestSingle } from "./combo.js";
import { handPenalty } from "./scoring.js";

export type Mode = "classic" | "capsa";
export type Phase = "lobby" | "playing" | "between";
export type TimerSeconds = 10 | 20 | 30;

export interface SkillFlags {
  peek: boolean;
  swap: boolean;
  shift: boolean;
}

export interface Seat {
  profileId: string;
  nickname: string;
  connected: boolean;
  ready: boolean;
  hand: Card[];
  leftover: Card[];
  gold: number;
  xp: number;
  wins: number;
  skills: SkillFlags;
}

export interface ScoreLine {
  seat: number;
  nickname: string;
  cardsLeft: number;
  deuces: number;
  points: number;
  goldDelta: number;
  xpDelta: number;
  winner: boolean;
}

export interface State {
  code: string;
  mode: Mode;
  timerSeconds: TimerSeconds;
  host: number;
  phase: Phase;
  seats: (Seat | null)[];
  turn: number | null;
  turnEndsAt: number | null;
  trick: { seat: number; cards: Card[] } | null;
  passes: number;
  openingDone: boolean;
  log: string[];
  winner: number | null;
  scores: ScoreLine[] | null;
}

export interface ProfileSnapshot {
  profileId: string;
  nickname: string;
  gold: number;
  xp: number;
  wins: number;
}

export type Action =
  | {
      type: "join";
      profileId: string;
      nickname: string;
      gold: number;
      xp: number;
      wins: number;
      now: number;
    }
  | { type: "disconnect"; profileId: string; now: number }
  | { type: "reconnect"; profileId: string; now: number }
  | { type: "leave"; profileId: string; now: number }
  | { type: "ready"; profileId: string; deck?: Card[]; now: number }
  | { type: "play"; profileId: string; cardIds: string[]; now: number }
  | { type: "pass"; profileId: string; now: number }
  | { type: "timeout"; now: number }
  | { type: "peek"; profileId: string; targetSeat: number; now: number }
  | {
      type: "swap";
      profileId: string;
      cardId: string;
      targetSeat: number;
      takenCardId: string;
      now: number;
    }
  | { type: "shift"; profileId: string; cardId: string; targetCardId: string; now: number };

export interface ReduceResult {
  ok: boolean;
  state: State;
  error?: string;
  peek?: { targetSeat: number; hand: Card[] };
  profiles?: ProfileSnapshot[];
}

export interface SeatView {
  code: string;
  mode: Mode;
  timerSeconds: TimerSeconds;
  phase: Phase;
  host: number;
  you: number;
  seats: (
    | {
        nickname: string;
        level: number;
        connected: boolean;
        ready: boolean;
        cardCount: number;
      }
    | null
  )[];
  yourHand: Card[];
  yourLeftover: Card[];
  yourGold: number;
  yourXp: number;
  yourSkills: SkillFlags;
  turn: number | null;
  turnEndsAt: number | null;
  trick: { seat: number; cards: Card[] } | null;
  openingDone: boolean;
  log: string[];
  winner: number | null;
  scores: ScoreLine[] | null;
}

const EMPTY_SKILLS = (): SkillFlags => ({ peek: false, swap: false, shift: false });

export function createRoom(opts: { code: string; mode: Mode; timerSeconds: TimerSeconds }): State {
  return {
    code: opts.code,
    mode: opts.mode,
    timerSeconds: opts.timerSeconds,
    host: 0,
    phase: "lobby",
    seats: [null, null, null, null],
    turn: null,
    turnEndsAt: null,
    trick: null,
    passes: 0,
    openingDone: false,
    log: [],
    winner: null,
    scores: null,
  };
}

export function reduce(state: State, action: Action): ReduceResult {
  switch (action.type) {
    case "join":
      return join(state, action);
    case "disconnect":
    case "leave":
      return drop(state, action.profileId, action.type);
    case "reconnect":
      return reconnect(state, action.profileId);
    case "ready":
      return ready(state, action);
    case "play":
      return play(state, action.profileId, action.cardIds, action.now);
    case "pass":
      return pass(state, action.profileId, action.now);
    case "timeout":
      return timeout(state, action.now);
    case "peek":
      return peek(state, action);
    case "swap":
      return swap(state, action);
    case "shift":
      return shift(state, action);
    default:
      return fail(state, "Bad action");
  }
}

export function project(state: State, seatIndex: number): SeatView {
  const you = state.seats[seatIndex] ?? null;
  return {
    code: state.code,
    mode: state.mode,
    timerSeconds: state.timerSeconds,
    phase: state.phase,
    host: state.host,
    you: seatIndex,
    seats: state.seats.map((seat) =>
      seat
        ? {
            nickname: seat.nickname,
            level: levelOf(seat.xp),
            connected: seat.connected,
            ready: seat.ready,
            cardCount: seat.hand.length,
          }
        : null,
    ),
    yourHand: copyCards(you?.hand ?? []),
    yourLeftover: copyCards(you?.leftover ?? []),
    yourGold: you?.gold ?? 0,
    yourXp: you?.xp ?? 0,
    yourSkills: you ? { ...you.skills } : EMPTY_SKILLS(),
    turn: state.turn,
    turnEndsAt: state.turnEndsAt,
    trick: state.trick ? { seat: state.trick.seat, cards: copyCards(state.trick.cards) } : null,
    openingDone: state.openingDone,
    log: [...state.log],
    winner: state.winner,
    scores: state.scores ? state.scores.map((line) => ({ ...line })) : null,
  };
}

function join(state: State, action: Extract<Action, { type: "join" }>): ReduceResult {
  if (!validNickname(action.nickname)) return fail(state, "Use 2–16 letters or numbers");
  if (state.phase === "playing") return fail(state, "Hand already started");
  if (seatOf(state, action.profileId) >= 0) return fail(state, "Already seated");
  const nicknameTaken = state.seats.some(
    (seat) => seat && seat.nickname.toLowerCase() === action.nickname.toLowerCase(),
  );
  if (nicknameTaken) return fail(state, "That name is taken at this table");
  const index = state.seats.findIndex((seat) => seat === null);
  if (index < 0) return fail(state, "Table is full");
  const next = clone(state);
  next.seats[index] = {
    profileId: action.profileId,
    nickname: action.nickname,
    connected: true,
    ready: false,
    hand: [],
    leftover: [],
    gold: action.gold,
    xp: action.xp,
    wins: action.wins,
    skills: EMPTY_SKILLS(),
  };
  pushLog(next, `${action.nickname} sat down`);
  return ok(next);
}

function drop(state: State, profileId: string, kind: "disconnect" | "leave"): ReduceResult {
  const index = seatOf(state, profileId);
  if (index < 0) return fail(state, "You are not at this table");
  const next = clone(state);
  const seat = next.seats[index];
  if (!seat) return fail(state, "You are not at this table");
  if (next.phase === "playing") {
    seat.connected = false;
    pushLog(next, `${seat.nickname} left the table`);
    return ok(next);
  }
  const wasHost = next.host === index;
  next.seats[index] = null;
  if (wasHost) next.host = nextHost(next);
  pushLog(next, `${seat.nickname} stood up`);
  return ok(next);
}

function reconnect(state: State, profileId: string): ReduceResult {
  const index = seatOf(state, profileId);
  if (index < 0) return fail(state, "You are not at this table");
  const next = clone(state);
  const seat = next.seats[index];
  if (!seat) return fail(state, "You are not at this table");
  seat.connected = true;
  pushLog(next, `${seat.nickname} is back`);
  return ok(next);
}

function ready(state: State, action: Extract<Action, { type: "ready" }>): ReduceResult {
  if (state.phase === "playing") return ok(state);
  const index = seatOf(state, action.profileId);
  if (index < 0) return fail(state, "You are not at this table");
  const seat = state.seats[index];
  if (!seat) return fail(state, "You are not at this table");
  const nextReady = !seat.ready;
  if (nextReady && tableWouldStart(state, index)) {
    if (!action.deck || !isStandardDeck(action.deck)) return fail(state, "Deck is not ready");
    const next = clone(state);
    const actor = next.seats[index];
    if (!actor) return fail(state, "You are not at this table");
    actor.ready = true;
    return deal(next, action.deck, action.now);
  }
  const next = clone(state);
  const actor = next.seats[index];
  if (!actor) return fail(state, "You are not at this table");
  actor.ready = nextReady;
  pushLog(next, nextReady ? `${actor.nickname} is ready` : `${actor.nickname} is not ready`);
  return ok(next);
}

function deal(state: State, deck: Card[], now: number): ReduceResult {
  const hands: Card[][] = [[], [], [], []];
  deck.forEach((item, index) => {
    hands[Math.floor(index / 13)].push({ ...item });
  });
  let leader = -1;
  for (let i = 0; i < 4; i += 1) {
    const seat = state.seats[i];
    if (!seat) return fail(state, "Table is not full");
    seat.hand = hands[i];
    seat.leftover = [];
    seat.ready = false;
    seat.skills = EMPTY_SKILLS();
    if (hands[i].some((item) => item.id === "3D")) leader = i;
  }
  if (leader < 0) return fail(state, "Deck is not ready");
  state.phase = "playing";
  state.turn = leader;
  state.turnEndsAt = deadline(state, now);
  state.trick = null;
  state.passes = 0;
  state.openingDone = false;
  state.winner = null;
  state.scores = null;
  const name = state.seats[leader]?.nickname ?? "Someone";
  pushLog(state, `Hand dealt. 3♦ is with ${name}.`);
  return ok(state);
}

function play(state: State, profileId: string, cardIds: string[], now: number): ReduceResult {
  if (state.phase !== "playing") return fail(state, "No hand in progress");
  const index = seatOf(state, profileId);
  if (index < 0 || state.turn !== index) return fail(state, "Not your turn");
  const seat = state.seats[index];
  if (!seat) return fail(state, "Not your turn");
  if (cardIds.length === 0 || new Set(cardIds).size !== cardIds.length) {
    return fail(state, "Only 1, 2, or 5 cards, in a legal combination");
  }
  const cards: Card[] = [];
  for (const id of cardIds) {
    const found = seat.hand.find((item) => item.id === id);
    if (!found) return fail(state, "Those cards are not in your hand");
    cards.push(found);
  }
  const combo = identify(cards);
  if (!combo) return fail(state, "Only 1, 2, or 5 cards, in a legal combination");
  if (!state.openingDone) {
    if (!cards.some((item) => item.id === "3D")) return fail(state, "Lead with the 3 of diamonds");
  } else if (state.trick) {
    const previous = identify(state.trick.cards);
    if (!previous || !beats(combo, previous)) return fail(state, "That does not beat the table");
  }
  const next = clone(state);
  const actor = next.seats[index];
  if (!actor) return fail(state, "Not your turn");
  const played = new Set(cardIds);
  actor.hand = actor.hand.filter((item) => !played.has(item.id));
  next.trick = { seat: index, cards: cards.map((item) => ({ ...item })) };
  next.passes = 0;
  next.openingDone = true;
  pushLog(next, `${actor.nickname} played ${cards.map(cardName).join(" ")}`);
  if (actor.hand.length === 0) return finish(next, index);
  advance(next, now);
  return ok(next);
}

function pass(state: State, profileId: string, now: number): ReduceResult {
  if (state.phase !== "playing") return fail(state, "No hand in progress");
  const index = seatOf(state, profileId);
  if (index < 0 || state.turn !== index) return fail(state, "Not your turn");
  if (!state.trick) return fail(state, "You have the lead");
  const next = clone(state);
  const actor = next.seats[index];
  if (!actor || !next.trick) return fail(state, "You have the lead");
  next.passes += 1;
  pushLog(next, `${actor.nickname} passed`);
  if (next.passes >= 3) {
    const leader = next.trick.seat;
    const leaderName = next.seats[leader]?.nickname ?? "Someone";
    next.trick = null;
    next.passes = 0;
    next.turn = leader;
    next.turnEndsAt = deadline(next, now);
    pushLog(next, `${leaderName} takes the lead`);
    return ok(next);
  }
  advance(next, now);
  return ok(next);
}

function timeout(state: State, now: number): ReduceResult {
  if (state.phase !== "playing" || state.turn === null) return fail(state, "No turn to time out");
  const seat = state.seats[state.turn];
  if (!seat || seat.hand.length === 0) return fail(state, "No turn to time out");
  if (!state.trick) {
    const low = lowestSingle(seat.hand);
    return play(state, seat.profileId, [low.id], now);
  }
  return pass(state, seat.profileId, now);
}

function peek(state: State, action: Extract<Action, { type: "peek" }>): ReduceResult {
  const gated = skillGate(state, action.profileId, "peek", 15);
  if (!gated.ok) return fail(state, gated.error);
  if (action.targetSeat === gated.seatIndex) return fail(state, "Pick another seat");
  const target = state.seats[action.targetSeat];
  if (!target || target.hand.length === 0) return fail(state, "Pick another seat");
  const next = clone(state);
  const actor = next.seats[gated.seatIndex];
  if (!actor) return fail(state, "Not your turn");
  actor.gold -= 15;
  actor.skills.peek = true;
  pushLog(next, `${actor.nickname} peeked at ${target.nickname}`);
  return {
    ok: true,
    state: next,
    peek: { targetSeat: action.targetSeat, hand: copyCards(target.hand) },
    profiles: [snapshot(actor)],
  };
}

function swap(state: State, action: Extract<Action, { type: "swap" }>): ReduceResult {
  const gated = skillGate(state, action.profileId, "swap", 25);
  if (!gated.ok) return fail(state, gated.error);
  if (action.targetSeat === gated.seatIndex) return fail(state, "Pick another seat");
  const target = state.seats[action.targetSeat];
  const actor = state.seats[gated.seatIndex];
  if (!actor || !target || target.hand.length === 0) return fail(state, "Pick another seat");
  if (!actor.hand.some((item) => item.id === action.cardId)) {
    return fail(state, "Those cards are not in your hand");
  }
  if (!target.hand.some((item) => item.id === action.takenCardId)) {
    return fail(state, "That card is not in their hand");
  }
  const next = clone(state);
  const nextActor = next.seats[gated.seatIndex];
  const nextTarget = next.seats[action.targetSeat];
  if (!nextActor || !nextTarget) return fail(state, "Pick another seat");
  exchange(nextActor, action.cardId, nextTarget, action.takenCardId);
  nextActor.gold -= 25;
  nextActor.skills.swap = true;
  pushLog(next, `${nextActor.nickname} swapped with ${nextTarget.nickname}`);
  return ok(next, [snapshot(nextActor)]);
}

function shift(state: State, action: Extract<Action, { type: "shift" }>): ReduceResult {
  const gated = skillGate(state, action.profileId, "shift", 40);
  if (!gated.ok) return fail(state, gated.error);
  const actor = state.seats[gated.seatIndex];
  if (!actor || !actor.hand.some((item) => item.id === action.cardId)) {
    return fail(state, "Those cards are not in your hand");
  }
  if (action.cardId === action.targetCardId || actor.hand.some((item) => item.id === action.targetCardId)) {
    return fail(state, "That card is already in your hand");
  }
  const holder = state.seats.findIndex((seat) => seat?.hand.some((item) => item.id === action.targetCardId));
  if (holder < 0 || holder === gated.seatIndex) return fail(state, "That card is not in a hand");
  const next = clone(state);
  const nextActor = next.seats[gated.seatIndex];
  const nextHolder = next.seats[holder];
  if (!nextActor || !nextHolder) return fail(state, "That card is not in a hand");
  exchange(nextActor, action.cardId, nextHolder, action.targetCardId);
  nextActor.gold -= 40;
  nextActor.skills.shift = true;
  pushLog(next, `${nextActor.nickname} shifted`);
  return ok(next, [snapshot(nextActor)]);
}

function finish(state: State, winner: number): ReduceResult {
  const penalties = state.seats.map((seat) => handPenalty(seat?.hand ?? []));
  const oppPoints = penalties.reduce((sum, row, index) => sum + (index === winner ? 0 : row.points), 0);
  const scores: ScoreLine[] = [];
  for (let i = 0; i < 4; i += 1) {
    const seat = state.seats[i];
    if (!seat) continue;
    const penalty = penalties[i];
    let goldDelta = 0;
    let xpDelta = 0;
    if (i === winner) {
      goldDelta = 10 + oppPoints;
      xpDelta = 20;
      seat.wins += 1;
    } else {
      goldDelta = -Math.min(seat.gold, penalty.points);
      xpDelta = -Math.min(seat.xp, penalty.deuces * 2);
    }
    seat.gold += goldDelta;
    seat.xp += xpDelta;
    seat.leftover = seat.hand.map((item) => ({ ...item }));
    seat.hand = [];
    seat.ready = false;
    seat.skills = EMPTY_SKILLS();
    scores.push({
      seat: i,
      nickname: seat.nickname,
      cardsLeft: seat.leftover.length,
      deuces: penalty.deuces,
      points: penalty.points,
      goldDelta,
      xpDelta,
      winner: i === winner,
    });
  }
  const profiles = state.seats.filter((seat): seat is Seat => seat !== null).map(snapshot);
  for (let i = 0; i < 4; i += 1) {
    const seat = state.seats[i];
    if (seat && !seat.connected) state.seats[i] = null;
  }
  if (!state.seats[state.host]) state.host = nextHost(state);
  state.phase = "between";
  state.turn = null;
  state.turnEndsAt = null;
  state.trick = null;
  state.passes = 0;
  state.winner = winner;
  state.scores = scores;
  const winnerName = scores.find((line) => line.winner)?.nickname ?? "Someone";
  pushLog(state, `${winnerName} wins the hand`);
  return ok(state, profiles);
}

function skillGate(
  state: State,
  profileId: string,
  skill: keyof SkillFlags,
  cost: number,
): { ok: true; seatIndex: number } | { ok: false; error: string } {
  if (state.mode !== "capsa") return { ok: false, error: "Skills are off at this table" };
  if (state.phase !== "playing") return { ok: false, error: "No hand in progress" };
  const seatIndex = seatOf(state, profileId);
  if (seatIndex < 0 || state.turn !== seatIndex) return { ok: false, error: "Not your turn" };
  if (!state.openingDone) return { ok: false, error: "Wait for the first play" };
  const seat = state.seats[seatIndex];
  if (!seat) return { ok: false, error: "Not your turn" };
  if (seat.skills[skill]) {
    const label = skill === "peek" ? "Peek" : skill === "swap" ? "Swap" : "Shift";
    return { ok: false, error: `Already used ${label} this round` };
  }
  if (seat.gold < cost) return { ok: false, error: "Not enough gold" };
  return { ok: true, seatIndex };
}

function exchange(actor: Seat, giveId: string, other: Seat, takeId: string) {
  const given = actor.hand.find((item) => item.id === giveId);
  const taken = other.hand.find((item) => item.id === takeId);
  if (!given || !taken) return;
  actor.hand = actor.hand.map((item) => (item.id === giveId ? { ...taken } : item));
  other.hand = other.hand.map((item) => (item.id === takeId ? { ...given } : item));
}

function tableWouldStart(state: State, toggling: number): boolean {
  for (let i = 0; i < 4; i += 1) {
    const seat = state.seats[i];
    if (!seat) return false;
    const ready = i === toggling ? true : seat.ready;
    if (!ready) return false;
  }
  return true;
}

function advance(state: State, now: number) {
  if (state.turn === null) return;
  state.turn = (state.turn + 1) % 4;
  state.turnEndsAt = deadline(state, now);
}

function deadline(state: State, now: number): number {
  return now + state.timerSeconds * 1000;
}

function nextHost(state: State): number {
  const index = state.seats.findIndex((seat) => seat !== null);
  return index < 0 ? 0 : index;
}

function seatOf(state: State, profileId: string): number {
  return state.seats.findIndex((seat) => seat?.profileId === profileId);
}

function pushLog(state: State, line: string) {
  state.log = [...state.log, line].slice(-12);
}

function snapshot(seat: Seat): ProfileSnapshot {
  return {
    profileId: seat.profileId,
    nickname: seat.nickname,
    gold: seat.gold,
    xp: seat.xp,
    wins: seat.wins,
  };
}

function copyCards(cards: Card[]): Card[] {
  return cards.map((item) => ({ ...item }));
}

function clone(state: State): State {
  return structuredClone(state);
}

function ok(state: State, profiles?: ProfileSnapshot[]): ReduceResult {
  return profiles ? { ok: true, state, profiles } : { ok: true, state };
}

function fail(state: State, error: string): ReduceResult {
  return { ok: false, state, error };
}
