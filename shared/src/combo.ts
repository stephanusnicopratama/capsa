import { type Card, type Rank, suitValue } from "./cards.js";

export type ComboKind =
  | "single"
  | "pair"
  | "straight"
  | "flush"
  | "full_house"
  | "quads"
  | "straight_flush";

export interface Combo {
  kind: ComboKind;
  cards: Card[];
  category: number;
  key: number[];
}

const CATEGORY = {
  straight: 1,
  flush: 2,
  full_house: 3,
  quads: 4,
  straight_flush: 5,
} as const;

function lexGreater(a: number[], b: number[]): boolean {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv;
  }
  return false;
}

function lowStraightValue(rank: Rank): number {
  return rank === 15 ? 2 : rank;
}

function straightKey(cards: Card[]): { top: number; topSuit: number } | null {
  if (new Set(cards.map((c) => c.rank)).size !== 5) return null;
  const ranks = new Set(cards.map((c) => c.rank));
  const wheel = [14, 15, 3, 4, 5];
  if (wheel.every((rank) => ranks.has(rank as Rank))) {
    const topCard = cards.find((c) => c.rank === 5);
    if (!topCard) return null;
    return { top: 5, topSuit: suitValue(topCard.suit) };
  }
  const values = cards.map((c) => lowStraightValue(c.rank)).sort((a, b) => a - b);
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] !== values[i - 1] + 1) return null;
  }
  const top = values[values.length - 1];
  const topCard = cards.find((c) => lowStraightValue(c.rank) === top);
  if (!topCard) return null;
  return { top, topSuit: suitValue(topCard.suit) };
}

function sameSuit(cards: Card[]): Card["suit"] | null {
  const suit = cards[0]?.suit;
  if (!suit) return null;
  return cards.every((c) => c.suit === suit) ? suit : null;
}

export function identify(cards: Card[]): Combo | null {
  if (cards.length === 1) {
    const [only] = cards;
    return {
      kind: "single",
      cards,
      category: 0,
      key: [only.rank, suitValue(only.suit)],
    };
  }
  if (cards.length === 2) {
    if (cards[0].rank !== cards[1].rank) return null;
    return {
      kind: "pair",
      cards,
      category: 0,
      key: [cards[0].rank, Math.max(suitValue(cards[0].suit), suitValue(cards[1].suit))],
    };
  }
  if (cards.length !== 5) return null;

  const groups = new Map<number, number>();
  for (const item of cards) groups.set(item.rank, (groups.get(item.rank) ?? 0) + 1);
  const shapes = [...groups.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  if (shapes[0]?.[1] === 4) {
    return { kind: "quads", cards, category: CATEGORY.quads, key: [shapes[0][0]] };
  }
  if (shapes[0]?.[1] === 3 && shapes[1]?.[1] === 2) {
    return { kind: "full_house", cards, category: CATEGORY.full_house, key: [shapes[0][0]] };
  }

  const straight = straightKey(cards);
  const flush = sameSuit(cards);
  if (straight && flush) {
    return {
      kind: "straight_flush",
      cards,
      category: CATEGORY.straight_flush,
      key: [straight.top, straight.topSuit],
    };
  }
  if (flush) {
    const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
    return { kind: "flush", cards, category: CATEGORY.flush, key: [suitValue(flush), ...ranks] };
  }
  if (straight) {
    return { kind: "straight", cards, category: CATEGORY.straight, key: [straight.top, straight.topSuit] };
  }
  return null;
}

export function beats(next: Combo, prev: Combo): boolean {
  if (next.cards.length !== prev.cards.length) return false;
  if (next.cards.length === 5) {
    if (next.category !== prev.category) return next.category > prev.category;
    return lexGreater(next.key, prev.key);
  }
  if (next.kind !== prev.kind) return false;
  return lexGreater(next.key, prev.key);
}

export function lowestSingle(hand: Card[]): Card {
  if (hand.length === 0) throw new Error("Empty hand");
  return [...hand].sort((a, b) => a.rank - b.rank || suitValue(a.suit) - suitValue(b.suit))[0];
}
