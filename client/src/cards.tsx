import type { CSSProperties } from "react";
import type { Card } from "@big25/shared";
import { cardSpoken, rankLabel, suitGlyph } from "@big25/shared";

function face(card: Card) {
  const glyph = suitGlyph(card.suit);
  return (
    <>
      <span className="corner">
        {rankLabel(card.rank)}
        <i>{glyph}</i>
      </span>
      <span className="pip">{glyph}</span>
      <span className="corner foot">
        {rankLabel(card.rank)}
        <i>{glyph}</i>
      </span>
    </>
  );
}

export function CardFace({
  card,
  selected = false,
  onClick,
  style,
}: {
  card: Card;
  selected?: boolean;
  onClick?: () => void;
  style?: CSSProperties;
}) {
  const red = card.suit === "D" || card.suit === "H";
  const className = `card ${red ? "red" : "ink"} ${selected ? "selected" : ""}`;
  if (!onClick) {
    return (
      <div className={className} style={style} aria-label={cardSpoken(card)}>
        {face(card)}
      </div>
    );
  }
  return (
    <button type="button" className={className} style={style} onClick={onClick} aria-pressed={selected} aria-label={cardSpoken(card)}>
      {face(card)}
    </button>
  );
}

export function CardBack() {
  return <span className="back" aria-hidden="true" />;
}
