import { type Card, isDeuce } from "./cards.js";

export interface HandPenalty {
  points: number;
  deuces: number;
}

export function handPenalty(hand: Card[]): HandPenalty {
  let points = 0;
  let deuces = 0;
  for (const item of hand) {
    if (!isDeuce(item)) {
      points += 1;
      continue;
    }
    deuces += 1;
    points += item.suit === "S" ? 5 : 3;
  }
  return { points, deuces };
}
