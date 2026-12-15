import { describe, expect, it } from "vitest";
import {
  type Card,
  type State,
  card,
  createRoom,
  handPenalty,
  project,
  reduce,
  standardDeck,
} from "../src/index.js";

const IDS = ["p0", "p1", "p2", "p3"];
const NAMES = ["Ada", "Bea", "Cal", "Dee"];

function seat0Hand(): Card[] {
  return ["3D", "4C", "5H", "6S", "7D", "8D", "9C", "10H", "JS", "QD", "KC", "KD", "2D"].map(card);
}

function deckWith(first: Card[]): Card[] {
  const used = new Set(first.map((item) => item.id));
  return [...first, ...standardDeck().filter((item) => !used.has(item.id))];
}

function sit(gold = [100, 100, 100, 100], xp = [0, 0, 0, 0], mode: "classic" | "big25" = "big25") {
  let state = createRoom({ code: "TABLE1", mode, timerSeconds: 20 });
  for (let i = 0; i < 4; i += 1) {
    const joined = reduce(state, {
      type: "join",
      profileId: IDS[i],
      nickname: NAMES[i],
      gold: gold[i],
      xp: xp[i],
      wins: 0,
      now: 1,
    });
    expect(joined.ok, joined.error).toBe(true);
    state = joined.state;
  }
  return state;
}

function deal(state: State, deck = deckWith(seat0Hand()), now = 1_000) {
  let next = state;
  for (let i = 0; i < 4; i += 1) {
    const ready = reduce(next, { type: "ready", profileId: IDS[i], deck, now });
    expect(ready.ok, ready.error).toBe(true);
    next = ready.state;
  }
  return next;
}

function passThree(state: State, now: number) {
  let next = state;
  for (let i = 1; i <= 3; i += 1) {
    const passed = reduce(next, { type: "pass", profileId: IDS[i], now });
    expect(passed.ok, passed.error).toBe(true);
    next = passed.state;
  }
  return next;
}

function playIds(state: State, profileId: string, ids: string[], now: number) {
  const played = reduce(state, { type: "play", profileId, cardIds: ids, now });
  expect(played.ok, played.error).toBe(true);
  return played.state;
}

describe("table", () => {
  it("deals 13 cards, hides the other hands, and makes 3♦ lead", () => {
    const state = deal(sit());
    expect(state.phase).toBe("playing");
    expect(state.turn).toBe(0);
    expect(state.seats[0]?.hand).toHaveLength(13);
    expect(state.seats[0]?.hand.some((item) => item.id === "3D")).toBe(true);
    const view = project(state, 1);
    expect(view.yourHand).toHaveLength(13);
    expect(view.seats[0]?.cardCount).toBe(13);
    const hidden = JSON.stringify(view);
    for (const item of state.seats[0]?.hand ?? []) {
      expect(hidden.includes(`"${item.id}"`)).toBe(false);
    }
  });

  it("rejects an opening that omits 3♦ and a pass on the lead", () => {
    const state = deal(sit());
    const wrong = reduce(state, { type: "play", profileId: "p0", cardIds: ["4C"], now: 2_000 });
    expect(wrong.ok).toBe(false);
    expect(wrong.state).toBe(state);
    const passed = reduce(state, { type: "pass", profileId: "p0", now: 2_000 });
    expect(passed.error).toBe("You have the lead");
  });

  it("returns the lead after three passes", () => {
    let state = deal(sit());
    state = playIds(state, "p0", ["3D", "4C", "5H", "6S", "7D"], 2_000);
    state = passThree(state, 3_000);
    expect(state.trick).toBeNull();
    expect(state.turn).toBe(0);
    expect(state.openingDone).toBe(true);
  });

  it("plays 3♦ on an opening timeout and passes on a follow timeout", () => {
    const opened = deal(sit());
    const timed = reduce(opened, { type: "timeout", now: 30_000 });
    expect(timed.ok, timed.error).toBe(true);
    expect(timed.state.trick?.cards.map((item) => item.id)).toEqual(["3D"]);
    expect(timed.state.turn).toBe(1);
    const follow = reduce(timed.state, { type: "timeout", now: 60_000 });
    expect(follow.ok, follow.error).toBe(true);
    expect(follow.state.passes).toBe(1);
    expect(follow.state.turn).toBe(2);
  });

  it("does not skip a disconnected seat", () => {
    let state = deal(sit());
    state = playIds(state, "p0", ["3D"], 2_000);
    const left = reduce(state, { type: "disconnect", profileId: "p1", now: 2_100 });
    expect(left.ok).toBe(true);
    expect(left.state.seats[1]?.connected).toBe(false);
    expect(left.state.turn).toBe(1);
    const timed = reduce(left.state, { type: "timeout", now: 30_000 });
    expect(timed.ok, timed.error).toBe(true);
    expect(timed.state.passes).toBe(1);
    expect(timed.state.turn).toBe(2);
    expect(timed.state.seats[1]).not.toBeNull();
  });

  it("frees a lobby seat and drops a disconnected seat when the hand ends", () => {
    const lobby = sit();
    const stood = reduce(lobby, { type: "disconnect", profileId: "p3", now: 5 });
    expect(stood.state.seats[3]).toBeNull();
    expect(stood.state.host).toBe(0);

    let state = deal(sit());
    state = reduce(state, { type: "disconnect", profileId: "p3", now: 1_100 }).state;
    state = playIds(state, "p0", ["3D", "4C", "5H", "6S", "7D"], 2_000);
    state = passThree(state, 3_000);
    state = playIds(state, "p0", ["8D", "9C", "10H", "JS", "QD"], 4_000);
    state = passThree(state, 5_000);
    state = playIds(state, "p0", ["KC", "KD"], 6_000);
    state = passThree(state, 7_000);
    const ended = reduce(state, { type: "play", profileId: "p0", cardIds: ["2D"], now: 8_000 });
    expect(ended.ok, ended.error).toBe(true);
    expect(ended.state.winner).toBe(0);
    expect(ended.state.phase).toBe("between");
    expect(ended.state.seats[3]).toBeNull();
    expect(ended.state.seats[1]?.hand).toEqual([]);
    expect(ended.state.seats[1]?.leftover.length).toBeGreaterThan(0);
    const other = project(ended.state, 1);
    const ownIds = new Set(other.yourLeftover.map((item) => item.id));
    const blob = JSON.stringify(other);
    for (const item of ended.state.seats[2]?.leftover ?? []) {
      if (!ownIds.has(item.id)) expect(blob.includes(`"${item.id}"`)).toBe(false);
    }
  });

  it("pays the winner in full and floors a broke loser", () => {
    const deck = deckWith(seat0Hand());
    const hands = [0, 1, 2, 3].map((seat) => deck.slice(seat * 13, seat * 13 + 13));
    const oppPoints = hands.slice(1).reduce((sum, hand) => sum + handPenalty(hand).points, 0);
    let state = deal(sit([100, 1, 100, 100], [0, 0, 4, 0]), deck);
    state = playIds(state, "p0", ["3D", "4C", "5H", "6S", "7D"], 2_000);
    state = passThree(state, 3_000);
    state = playIds(state, "p0", ["8D", "9C", "10H", "JS", "QD"], 4_000);
    state = passThree(state, 5_000);
    state = playIds(state, "p0", ["KC", "KD"], 6_000);
    state = passThree(state, 7_000);
    const ended = reduce(state, { type: "play", profileId: "p0", cardIds: ["2D"], now: 8_000 });
    expect(ended.state.seats[0]?.gold).toBe(100 + 10 + oppPoints);
    expect(ended.state.seats[0]?.xp).toBe(20);
    expect(ended.state.seats[0]?.wins).toBe(1);
    expect(ended.state.seats[1]?.gold).toBe(0);
    const bea = ended.state.scores?.find((line) => line.seat === 1);
    expect(bea?.points).toBeGreaterThan(1);
    expect(bea?.goldDelta).toBe(-1);
    const calDeuces = handPenalty(hands[2]).deuces;
    expect(ended.state.seats[2]?.xp).toBe(4 - Math.min(4, calDeuces * 2));
    expect(ended.profiles?.find((row) => row.profileId === "p0")?.wins).toBe(1);
  });

  it("floors the deuce XP penalty", () => {
    const state = deal(sit());
    const crafted = structuredClone(state);
    crafted.openingDone = true;
    crafted.turn = 0;
    crafted.trick = null;
    crafted.seats[0]!.hand = [card("3C")];
    crafted.seats[1]!.hand = [card("2S"), card("4D")];
    crafted.seats[1]!.xp = 1;
    crafted.seats[2]!.hand = [card("5C")];
    crafted.seats[3]!.hand = [card("6C")];
    const ended = reduce(crafted, { type: "play", profileId: "p0", cardIds: ["3C"], now: 9_000 });
    expect(ended.ok, ended.error).toBe(true);
    expect(ended.state.seats[1]?.xp).toBe(0);
    const bea = ended.state.scores?.find((line) => line.seat === 1);
    expect(bea?.points).toBe(6);
    expect(bea?.deuces).toBe(1);
    expect(bea?.xpDelta).toBe(-1);
  });

  it("lets a lone 2♠ win", () => {
    const state = deal(sit());
    const crafted = structuredClone(state);
    crafted.openingDone = true;
    crafted.turn = 0;
    crafted.trick = null;
    crafted.seats[0]!.hand = [card("2S")];
    const ended = reduce(crafted, { type: "play", profileId: "p0", cardIds: ["2S"], now: 9_000 });
    expect(ended.ok, ended.error).toBe(true);
    expect(ended.state.winner).toBe(0);
    expect(ended.state.scores?.find((line) => line.seat === 0)?.winner).toBe(true);
  });

  it("charges skills once, after the opening, and only in big 2.5", () => {
    const early = deal(sit());
    expect(reduce(early, { type: "peek", profileId: "p0", targetSeat: 1, now: 2_000 }).error).toBe(
      "Wait for the first play",
    );
    let state = playIds(early, "p0", ["3D"], 2_000);
    state = passThree(state, 3_000);
    const peeked = reduce(state, { type: "peek", profileId: "p0", targetSeat: 1, now: 4_000 });
    expect(peeked.ok, peeked.error).toBe(true);
    expect(peeked.state.seats[0]?.gold).toBe(85);
    expect(peeked.peek?.hand.map((item) => item.id)).toEqual(state.seats[1]?.hand.map((item) => item.id));
    expect(JSON.stringify(project(peeked.state, 2)).includes(`"${peeked.peek?.hand[0]?.id}"`)).toBe(false);
    expect(reduce(peeked.state, { type: "peek", profileId: "p0", targetSeat: 2, now: 4_100 }).error).toMatch(
      /Already used Peek/,
    );

    const classic = deal(sit([100, 100, 100, 100], [0, 0, 0, 0], "classic"));
    const classicLead = passThree(playIds(classic, "p0", ["3D"], 2_000), 3_000);
    expect(reduce(classicLead, { type: "peek", profileId: "p0", targetSeat: 1, now: 4_000 }).error).toBe(
      "Skills are off at this table",
    );
  });

  it("swaps only the card the server named and shifts a named card", () => {
    let state = passThree(playIds(deal(sit()), "p0", ["3D"], 2_000), 3_000);
    const taken = state.seats[1]?.hand[0];
    expect(taken).toBeTruthy();
    const stale = reduce(state, {
      type: "swap",
      profileId: "p0",
      cardId: "4C",
      targetSeat: 1,
      takenCardId: "2S",
      now: 4_000,
    });
    expect(stale.ok).toBe(false);
    expect(stale.state.seats[0]?.gold).toBe(100);

    const swapped = reduce(state, {
      type: "swap",
      profileId: "p0",
      cardId: "4C",
      targetSeat: 1,
      takenCardId: taken!.id,
      now: 4_000,
    });
    expect(swapped.ok, swapped.error).toBe(true);
    expect(swapped.state.seats[0]?.hand.some((item) => item.id === taken!.id)).toBe(true);
    expect(swapped.state.seats[1]?.hand.some((item) => item.id === "4C")).toBe(true);
    expect(swapped.state.seats[0]?.gold).toBe(75);
    expect(swapped.state.turn).toBe(0);

    state = swapped.state;
    const holder = state.seats.findIndex((seat) => seat?.hand.some((item) => item.id === "2S"));
    expect(holder).toBeGreaterThan(0);
    const shifted = reduce(state, {
      type: "shift",
      profileId: "p0",
      cardId: "5H",
      targetCardId: "2S",
      now: 4_500,
    });
    expect(shifted.ok, shifted.error).toBe(true);
    expect(shifted.state.seats[0]?.hand.some((item) => item.id === "2S")).toBe(true);
    expect(shifted.state.seats[holder]?.hand.some((item) => item.id === "5H")).toBe(true);
    expect(shifted.state.seats[0]?.gold).toBe(35);
    expect(shifted.state.log.at(-1)).toBe("Ada shifted");
    expect(shifted.state.log.at(-1)?.includes("2S")).toBe(false);
  });

  it("rejects a shift the seat cannot afford or play out of turn", () => {
    const poor = passThree(playIds(deal(sit([30, 100, 100, 100])), "p0", ["3D"], 2_000), 3_000);
    const denied = reduce(poor, {
      type: "shift",
      profileId: "p0",
      cardId: "4C",
      targetCardId: "2S",
      now: 4_000,
    });
    expect(denied.error).toBe("Not enough gold");
    expect(denied.state).toBe(poor);
    const early = reduce(deal(sit()), { type: "peek", profileId: "p1", targetSeat: 0, now: 2_000 });
    expect(early.error).toBe("Not your turn");
  });

  it("rejects a bad deck without starting the hand", () => {
    let state = sit();
    for (let i = 0; i < 3; i += 1) {
      state = reduce(state, { type: "ready", profileId: IDS[i], now: 10 }).state;
    }
    const blocked = reduce(state, {
      type: "ready",
      profileId: "p3",
      deck: [card("3D")],
      now: 11,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.state.phase).toBe("lobby");
    expect(blocked.state.seats[3]?.ready).toBe(false);
  });
});
