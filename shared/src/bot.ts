import { type Card } from "./cards.js";
import { beats, identify, lowestSingle, type Combo } from "./combo.js";

/** Cards to play, or null to pass. Looks only at this hand and the cards on the table. */
export function botPlay(hand: Card[], trick: Card[] | null, openingDone: boolean): string[] | null {
  if (hand.length === 0) return null;
  if (!trick) {
    if (!openingDone) {
      const diamond = hand.find((item) => item.id === "3D");
      if (diamond) return [diamond.id];
    }
    return [lowestSingle(hand).id];
  }
  const previous = identify(trick);
  if (!previous) return null;
  let cheapest: Combo | null = null;
  for (const cards of combinations(hand, trick.length)) {
    const combo = identify(cards);
    if (!combo || !beats(combo, previous)) continue;
    if (!cheapest || cheaper(combo, cheapest)) cheapest = combo;
  }
  return cheapest ? cheapest.cards.map((item) => item.id) : null;
}

function cheaper(next: Combo, prev: Combo): boolean {
  if (next.category !== prev.category) return next.category < prev.category;
  const n = Math.max(next.key.length, prev.key.length);
  for (let i = 0; i < n; i += 1) {
    const a = next.key[i] ?? 0;
    const b = prev.key[i] ?? 0;
    if (a !== b) return a < b;
  }
  return false;
}

function combinations(cards: Card[], size: number): Card[][] {
  const found: Card[][] = [];
  const picked: Card[] = [];
  function walk(start: number) {
    if (picked.length === size) {
      found.push([...picked]);
      return;
    }
    for (let i = start; i <= cards.length - (size - picked.length); i += 1) {
      picked.push(cards[i]);
      walk(i + 1);
      picked.pop();
    }
  }
  if (size > 0 && size <= cards.length) walk(0);
  return found;
}
