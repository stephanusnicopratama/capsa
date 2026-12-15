import { describe, expect, it } from "vitest";
import { beats, card, identify } from "../src/index.js";

function cards(ids: string[]) {
  return ids.map((id) => card(id));
}

function kind(ids: string[]) {
  return identify(cards(ids))?.kind ?? null;
}

function doesBeat(next: string[], prev: string[]) {
  const a = identify(cards(next));
  const b = identify(cards(prev));
  if (!a || !b) throw new Error("illegal combo in assertion");
  return beats(a, b);
}

describe("combinations", () => {
  it("names singles and pairs and rejects the shapes this table does not play", () => {
    expect(kind(["3D"])).toBe("single");
    expect(kind(["9S", "9D"])).toBe("pair");
    expect(kind(["9S", "8S"])).toBeNull();
    expect(kind(["7D", "7C", "7H"])).toBeNull();
    expect(kind(["7D", "7C", "8H", "8S"])).toBeNull();
    expect(kind(["9D", "9C", "9H", "9S"])).toBeNull();
    expect(kind(["3D", "4C", "5H", "6S", "8D"])).toBeNull();
  });

  it("orders singles and pairs by rank, then suit", () => {
    expect(doesBeat(["2D"], ["AS"])).toBe(true);
    expect(doesBeat(["AS"], ["2D"])).toBe(false);
    expect(doesBeat(["3C"], ["3D"])).toBe(true);
    expect(doesBeat(["3D"], ["3C"])).toBe(false);
    expect(doesBeat(["9S", "9D"], ["9H", "9C"])).toBe(true);
    expect(doesBeat(["QH", "QD"], ["JS", "JH"])).toBe(true);
    expect(doesBeat(["9S"], ["9H", "9C"])).toBe(false);
    expect(doesBeat(["9H", "9C"], ["9S"])).toBe(false);
  });

  it("accepts the two low straights and rejects an ace in the middle", () => {
    expect(kind(["AD", "2C", "3H", "4S", "5D"])).toBe("straight");
    expect(kind(["2D", "3C", "4H", "5S", "6D"])).toBe("straight");
    expect(kind(["10D", "JH", "QC", "KS", "AD"])).toBe("straight");
    expect(kind(["KD", "AH", "2C", "3S", "4D"])).toBeNull();
    expect(doesBeat(["2D", "3C", "4H", "5S", "6D"], ["AD", "2C", "3H", "4S", "5D"])).toBe(true);
    expect(doesBeat(["AD", "KH", "QC", "JS", "10D"], ["2D", "3C", "4H", "5S", "6D"])).toBe(true);
    expect(doesBeat(["3S", "4D", "5H", "6C", "7S"], ["3D", "4C", "5H", "6S", "7D"])).toBe(true);
  });

  it("compares flushes by suit first, then by rank with the two high", () => {
    expect(kind(["2D", "4D", "6D", "8D", "10D"])).toBe("flush");
    expect(doesBeat(["2D", "4D", "6D", "8D", "10D"], ["AD", "KD", "QD", "JD", "9D"])).toBe(true);
    expect(doesBeat(["3S", "5S", "7S", "9S", "JS"], ["AH", "KH", "QH", "JH", "9H"])).toBe(true);
    expect(doesBeat(["AH", "KH", "QH", "JH", "9H"], ["3S", "5S", "7S", "9S", "JS"])).toBe(false);
  });

  it("ranks five-card categories, with twos high outside straights", () => {
    const straight = ["3D", "4C", "5H", "6S", "7D"];
    const flush = ["2H", "4H", "6H", "8H", "10H"];
    const fullAces = ["AD", "AC", "AH", "KS", "KD"];
    const fullTwos = ["2D", "2C", "2H", "3S", "3D"];
    const quadsAces = ["AD", "AC", "AH", "AS", "5D"];
    const quadsTwos = ["2D", "2C", "2H", "2S", "5C"];
    const wheelFlush = ["AD", "2D", "3D", "4D", "5D"];
    const sixFlush = ["2C", "3C", "4C", "5C", "6C"];

    expect(kind(fullTwos)).toBe("full_house");
    expect(kind(quadsTwos)).toBe("quads");
    expect(kind(wheelFlush)).toBe("straight_flush");
    expect(doesBeat(flush, straight)).toBe(true);
    expect(doesBeat(straight, flush)).toBe(false);
    expect(doesBeat(fullAces, flush)).toBe(true);
    expect(doesBeat(fullTwos, fullAces)).toBe(true);
    expect(doesBeat(quadsAces, fullTwos)).toBe(true);
    expect(doesBeat(quadsTwos, quadsAces)).toBe(true);
    expect(doesBeat(wheelFlush, quadsTwos)).toBe(true);
    expect(doesBeat(sixFlush, wheelFlush)).toBe(true);
    expect(doesBeat(["AH", "KH", "QH", "JH", "10H"], wheelFlush)).toBe(true);
  });
});
