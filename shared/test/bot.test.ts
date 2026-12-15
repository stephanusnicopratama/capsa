import { describe, expect, it } from "vitest";
import { botPlay, card, createRoom, reduce, standardDeck } from "../src/index.js";

function cards(ids: string[]) {
  return ids.map((id) => card(id));
}

function played(ids: string[] | null) {
  return ids ? [...ids].sort() : null;
}

describe("bot play", () => {
  it("leads the 3 of diamonds, then the lowest single", () => {
    const hand = cards(["2S", "3D", "4C"]);
    expect(botPlay(hand, null, false)).toEqual(["3D"]);
    expect(botPlay(hand, null, true)).toEqual(["3D"]);
    expect(botPlay(cards(["2S", "4C"]), null, true)).toEqual(["4C"]);
  });

  it("beats with the cheapest legal shape and passes when nothing beats the table", () => {
    const hand = cards(["4D", "4C", "2D", "2C", "9H", "9S", "5H"]);
    expect(played(botPlay(hand, cards(["3D", "3C"]), true))).toEqual(["4C", "4D"]);
    expect(played(botPlay(hand, cards(["AS"]), true))).toEqual(["2D"]);
    expect(botPlay(cards(["3D", "4C", "5H"]), cards(["2S"]), true)).toBeNull();
  });

  it("spends a straight before a straight flush", () => {
    const hand = cards(["4D", "5C", "6H", "7S", "8D", "9D", "10D", "JD", "QD", "KD"]);
    const trick = cards(["3D", "4C", "5H", "6S", "7D"]);
    expect(played(botPlay(hand, trick, true))).toEqual(["4D", "5C", "6H", "7S", "8D"]);
  });

  it("plays a full hand down to one winner", () => {
    const ids = ["human", "bot:AAAAAA:1", "bot:AAAAAA:2", "bot:AAAAAA:3"];
    const names = ["Nico", "Bot 1", "Bot 2", "Bot 3"];
    let state = createRoom({ code: "AAAAAA", mode: "capsa", timerSeconds: 10 });
    ids.forEach((profileId, index) => {
      const joined = reduce(state, {
        type: "join",
        profileId,
        nickname: names[index],
        gold: 100,
        xp: 0,
        wins: 0,
        now: 1_000,
      });
      expect(joined.ok).toBe(true);
      state = joined.state;
    });
    ids.forEach((profileId, index) => {
      const ready = reduce(state, {
        type: "ready",
        profileId,
        deck: index === 3 ? standardDeck() : undefined,
        now: 1_000,
      });
      expect(ready.ok).toBe(true);
      state = ready.state;
    });
    expect(state.phase).toBe("playing");

    for (let step = 0; step < 400 && state.phase === "playing"; step += 1) {
      const seat = state.seats[state.turn ?? -1];
      expect(seat).toBeTruthy();
      if (!seat) break;
      const choice = botPlay(seat.hand, state.trick?.cards ?? null, state.openingDone);
      const result = choice
        ? reduce(state, { type: "play", profileId: seat.profileId, cardIds: choice, now: 2_000 + step })
        : reduce(state, { type: "pass", profileId: seat.profileId, now: 2_000 + step });
      expect(result.ok, result.error).toBe(true);
      state = result.state;
    }
    expect(state.phase).toBe("between");
    expect(state.winner).not.toBeNull();
    const profiles = state.scores ?? [];
    expect(profiles).toHaveLength(4);
    expect(profiles.some((line) => line.winner)).toBe(true);
  });
});
