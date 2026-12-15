export const SUITS = ["D", "C", "H", "S"] as const;
export type Suit = (typeof SUITS)[number];

export const RANKS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;
export type Rank = (typeof RANKS)[number];

export interface Card {
  id: string;
  rank: Rank;
  suit: Suit;
}

const SUIT_GLYPH: Record<Suit, string> = { D: "♦", C: "♣", H: "♥", S: "♠" };
const SUIT_NAME: Record<Suit, string> = {
  D: "diamonds",
  C: "clubs",
  H: "hearts",
  S: "spades",
};

const RANK_LABEL: Record<Rank, string> = {
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
  15: "2",
};

const LABEL_RANK: Record<string, Rank> = {
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
  "2": 15,
};

export function suitValue(suit: Suit): number {
  return SUITS.indexOf(suit);
}

export function rankLabel(rank: Rank): string {
  return RANK_LABEL[rank];
}

export function suitGlyph(suit: Suit): string {
  return SUIT_GLYPH[suit];
}

export function cardName(card: Card): string {
  return `${rankLabel(card.rank)}${suitGlyph(card.suit)}`;
}

export function cardSpoken(card: Card): string {
  return `${rankLabel(card.rank)} of ${SUIT_NAME[card.suit]}`;
}

export function card(id: string): Card {
  const parsed = parseCardId(id);
  if (!parsed) throw new Error(`Bad card ${id}`);
  return parsed;
}

export function parseCardId(id: string): Card | null {
  const match = /^(10|[2-9JQKA])([DCHS])$/.exec(id);
  if (!match) return null;
  const rank = LABEL_RANK[match[1]];
  const suit = match[2] as Suit;
  if (!rank) return null;
  return { id: `${match[1]}${suit}`, rank, suit };
}

export function standardDeck(): Card[] {
  const cards: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      cards.push({ id: `${rankLabel(rank)}${suit}`, rank, suit });
    }
  }
  return cards;
}

export function isStandardDeck(deck: Card[]): boolean {
  if (deck.length !== 52) return false;
  const expected = new Set(standardDeck().map((c) => c.id));
  const seen = new Set<string>();
  for (const item of deck) {
    if (!item || seen.has(item.id) || !expected.has(item.id)) return false;
    const parsed = parseCardId(item.id);
    if (!parsed || parsed.rank !== item.rank || parsed.suit !== item.suit) return false;
    seen.add(item.id);
  }
  return seen.size === 52;
}

export function shuffleDeck(rng: () => number = Math.random): Card[] {
  const deck = standardDeck();
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function isDeuce(card: Card): boolean {
  return card.rank === 15;
}

export const SKILL_COST = { peek: 15, swap: 25, shift: 40 } as const;
export type SkillName = keyof typeof SKILL_COST;

export function levelOf(xp: number): number {
  return 1 + Math.floor(Math.max(0, xp) / 100);
}

export function validNickname(name: string): boolean {
  if (name.length < 2 || name.length > 16) return false;
  return /^[A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/.test(name);
}

export function validProfileId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}
