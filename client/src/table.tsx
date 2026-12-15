import { useEffect, useRef, useState } from "react";
import {
  beats,
  identify,
  SKILL_COST,
  suitGlyph,
  suitValue,
  type Card,
  type SeatView,
  type Suit,
} from "@big25/shared";
import { CardFace } from "./cards";
import { MusicButton } from "./music";

const PLACES = ["south", "west", "north", "east"] as const;
const PLAY_FROM = {
  south: { x: 0, y: 280, rot: -8 },
  north: { x: 0, y: -240, rot: 8 },
  west: { x: -300, y: 24, rot: -14 },
  east: { x: 300, y: 24, rot: 14 },
} as const;
const FACE = ["#c4622d", "#1f6b42", "#d4a017", "#8d3b3b"];
const SUIT_ROWS: Suit[] = ["D", "C", "H", "S"];
const RANK_LABELS = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2"];

type Arm = "peek" | "swap" | "shift" | null;

export function Table({
  view,
  peek,
  chat,
  error,
  onPlay,
  onPass,
  onReady,
  onLeave,
  onAddBot,
  onChat,
  onPeek,
  onSwap,
  onShift,
  onDismissPeek,
}: {
  view: SeatView;
  peek: { targetSeat: number; hand: Card[] } | null;
  chat: { nickname: string; text: string }[];
  error: string | null;
  onPlay: (cardIds: string[]) => void;
  onPass: () => void;
  onReady: () => void;
  onLeave: () => void;
  onAddBot: () => void;
  onChat: (text: string) => void;
  onPeek: (targetSeat: number) => void;
  onSwap: (cardId: string, targetSeat: number) => void;
  onShift: (cardId: string, targetCardId: string) => void;
  onDismissPeek: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [armed, setArmed] = useState<Arm>(null);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const cycle = useCyclePlays(view);
  const handKey = view.yourHand.map((item) => item.id).join(".");

  useEffect(() => {
    setSelected((prev) => prev.filter((id) => view.yourHand.some((item) => item.id === id)));
  }, [handKey, view.yourHand]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [view.log]);

  const hand = [...view.yourHand].sort((a, b) => a.rank - b.rank || suitValue(a.suit) - suitValue(b.suit));
  const chosen = hand.filter((item) => selected.includes(item.id));
  const mine = view.turn === view.you && view.phase === "playing";
  const playable = canPlay(view, chosen);
  const seconds = view.turnEndsAt === null ? null : Math.max(0, Math.ceil((view.turnEndsAt - now) / 1000));
  const seated = view.seats.filter((seat) => seat !== null).length;

  function toggle(id: string) {
    setSelected((prev) => {
      if (armed === "swap" || armed === "shift") return prev[0] === id ? [] : [id];
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 5) return prev;
      return [...prev, id];
    });
  }

  function chooseSeat(seat: number) {
    if (seat === view.you || !view.seats[seat]) return;
    if (armed === "peek") {
      onPeek(seat);
      setArmed(null);
      return;
    }
    if (armed === "swap" && chosen.length === 1) {
      onSwap(chosen[0].id, seat);
      setArmed(null);
      setSelected([]);
    }
  }

  const passed = passesSincePlay(view.log);
  const dealing = view.phase === "playing" && !view.openingDone && hand.length === 13;
  const trickCombo = view.trick ? identify(view.trick.cards) : null;
  const legal = legalCardIds(view, hand);
  const reason = rejectReason(view, chosen);
  const prompt = reason ?? promptFor(view, armed, chosen.length);

  function seatNode(place: (typeof PLACES)[number], index: number) {
    const seatIndex = (view.you + index) % 4;
    const seat = view.seats[seatIndex];
    const picking = armed === "peek" || (armed === "swap" && chosen.length === 1);
    const active = view.turn === seatIndex;
    return (
      <div key={place} className={`seat ${place} ${active ? "active" : ""}`}>
        {seat ? (
          <SeatPlate
            nickname={seat.nickname}
            level={seat.level}
            count={seat.cardCount}
            tone={FACE[seatIndex]}
            host={view.host === seatIndex}
            ready={seat.ready}
            away={!seat.connected}
            showReady={view.phase !== "playing"}
            seconds={active ? seconds : null}
            fraction={active && seconds !== null ? seconds / view.timerSeconds : null}
            passed={passed.has(seat.nickname)}
            you={seatIndex === view.you}
            gold={seatIndex === view.you ? view.yourGold : undefined}
            pick={picking && seatIndex !== view.you ? () => chooseSeat(seatIndex) : null}
          />
        ) : (
          <p className="empty-chair">
            <span />
            Empty
          </p>
        )}
      </div>
    );
  }

  return (
    <main className="room">
      <header className="mark">
        <p>
          Table <strong>{view.code}</strong>
        </p>
        <button
          type="button"
          className="texty"
          onClick={() => {
            void navigator.clipboard.writeText(view.code).then(
              () => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1200);
              },
              () => setCopied(false),
            );
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <p>{view.mode === "classic" ? "Classic" : "Big 2.5"} · {view.timerSeconds}s</p>
        <span className="spacer" />
        <MusicButton />
        {view.phase !== "playing" && view.seats.some((seat) => seat === null) && (
          <button type="button" className="quiet tiny" onClick={onAddBot}>
            Add a bot
          </button>
        )}
        <button type="button" className="texty" onClick={onLeave}>
          Stand up
        </button>
      </header>
      <section className="stage">
        <div className="board">
          <span className="splash nw" />
          <span className="splash ne" />
          <span className="splash sw" />
          <span className="splash se" />
          {PLACES.map((place, index) => seatNode(place, index))}
          <div className="pile">
            <div className="pile-banner">
              {playable && (
                <button type="button" className="stamp play" onClick={() => onPlay(chosen.map((item) => item.id))}>
                  Play
                </button>
              )}
              {mine && view.trick && (
                <button type="button" className="stamp pass" onClick={onPass}>
                  Pass
                </button>
              )}
              {!playable && !(mine && view.trick) && view.phase === "playing" && (
                <p className="stamp label">{trickCombo && trickCombo.kind !== "single" ? comboName(trickCombo.kind) : `${leadName(view)}'s turn`}</p>
              )}
              {view.phase === "lobby" && <p className="stamp label">{seated} of 4 seated</p>}
            </div>
            {cycle.length > 0 && (
              <div className="pile-heap">
                {cycle.map((play, playIndex) => {
                  const fresh = playIndex === cycle.length - 1;
                  const spot = stackSpot(playIndex, cycle.length);
                  const from = PLAY_FROM[PLACES[(play.seat - view.you + 4) % 4]];
                  const nickname = view.seats[play.seat]?.nickname ?? "";
                  return (
                    <div
                      key={play.key}
                      className={fresh ? "heap-play fresh" : "heap-play"}
                      title={nickname}
                      style={{
                        zIndex: playIndex + 1,
                        ["--x" as string]: `${spot.x}px`,
                        ["--y" as string]: `${spot.y}px`,
                        ["--from-x" as string]: `${from.x}px`,
                        ["--from-y" as string]: `${from.y}px`,
                        ["--from-rot" as string]: `${from.rot}deg`,
                      }}
                    >
                      <div className="heap-cards">
                        {play.cards.map((item, index) => {
                          const mid = (play.cards.length - 1) / 2;
                          return (
                            <div key={item.id} className="pile-card" style={{ ["--rot" as string]: `${(index - mid) * 3}deg`, zIndex: index }}>
                              <CardFace card={item} />
                            </div>
                          );
                        })}
                      </div>
                      {fresh && <p>{nickname}</p>}
                    </div>
                  );
                })}
              </div>
            )}
            {view.phase === "between" && view.scores && (
              <ol className="scores">
                {view.scores.map((line) => (
                  <li key={line.seat} className={line.winner ? "won" : ""}>
                    <span>{line.nickname}</span>
                    <span>{line.winner ? "wins" : `${line.points} pts`}</span>
                    <span>{line.goldDelta > 0 ? `+${line.goldDelta}` : line.goldDelta} gold</span>
                  </li>
                ))}
              </ol>
            )}
            {view.phase !== "playing" && (
              <button type="button" className="ready-stamp" onClick={onReady}>
                {view.seats[view.you]?.ready ? "Cancel" : "Ready"}
              </button>
            )}
          </div>
          <div className="hand">
            <p className={reason ? "status error" : "status"}>{view.phase === "playing" ? prompt : ""}</p>
            <div className={dealing ? "fan dealing" : "fan"}>
              {hand.map((item, index) => {
                const mid = (hand.length - 1) / 2;
                return (
                  <div
                    key={item.id}
                    className={`slot${selected.includes(item.id) ? " up" : ""}${legal && !legal.has(item.id) ? " dead" : ""}`}
                    style={{
                      ["--rot" as string]: `${(index - mid) * 3.2}deg`,
                      ["--i" as string]: String(index),
                    }}
                  >
                    <CardFace card={item} selected={selected.includes(item.id)} onClick={() => toggle(item.id)} />
                  </div>
                );
              })}
            </div>
            {view.phase === "playing" && view.mode === "big25" && (
              <div className="skills">
                {(["peek", "swap", "shift"] as const).map((skill) => {
                  const used = view.yourSkills[skill];
                  const broke = view.yourGold < SKILL_COST[skill];
                  const locked = !mine || !view.openingDone || used || broke;
                  return (
                    <button
                      key={skill}
                      type="button"
                      className={armed === skill ? "quiet on" : "quiet tiny"}
                      disabled={locked}
                      onClick={() => setArmed((current) => (current === skill ? null : skill))}
                    >
                      {label(skill)} {SKILL_COST[skill]}
                      {used ? " · used" : ""}
                    </button>
                  );
                })}
              </div>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
        <div className="talk">
          <div className="log" aria-live="polite" ref={logRef}>
            {view.log.length === 0 && <p>The table is quiet.</p>}
            {view.log.map((line, index) => (
              <p key={`${index}-${line}`}>{line}</p>
            ))}
          </div>
          <div className="chat">
            {chat.map((line, index) => (
              <p key={`${line.nickname}-${index}`}>
                <strong>{line.nickname}</strong> {line.text}
              </p>
            ))}
            <form
              className="chat-row"
              onSubmit={(event) => {
                event.preventDefault();
                const text = draft.trim();
                if (!text) return;
                onChat(text);
                setDraft("");
              }}
            >
              <label className="sr" htmlFor="chat">
                Say it at the table
              </label>
              <input
                id="chat"
                value={draft}
                maxLength={200}
                placeholder="Say it at the table"
                onChange={(event) => setDraft(event.target.value)}
              />
              <button type="submit" className="quiet tiny">
                Send
              </button>
            </form>
          </div>
        </div>
        {view.phase === "between" && view.yourLeftover.length > 0 && (
          <div className="leftover">
            <p>Left in your hand</p>
            <div className="fan compact">
              {view.yourLeftover.map((item) => (
                <CardFace key={item.id} card={item} />
              ))}
            </div>
          </div>
        )}
        {peek && (
          <div className="peek-strip">
            <p>
              {view.seats[peek.targetSeat]?.nickname
                ? `${view.seats[peek.targetSeat]?.nickname} is holding`
                : "They are holding"}
            </p>
            <div className="fan compact">
              {peek.hand.map((item) => (
                <CardFace key={item.id} card={item} />
              ))}
            </div>
            <button type="button" className="texty" onClick={onDismissPeek}>
              Hide
            </button>
          </div>
        )}
        {armed === "shift" && chosen.length === 1 && (
          <div className="picker" aria-label="Name a card">
            {SUIT_ROWS.map((suit) => (
              <div key={suit} className="picker-row">
                {RANK_LABELS.map((rank) => {
                  const id = `${rank}${suit}`;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={suit === "D" || suit === "H" ? "mini red" : "mini"}
                      disabled={id === chosen[0].id}
                      onClick={() => {
                        onShift(chosen[0].id, id);
                        setArmed(null);
                        setSelected([]);
                      }}
                    >
                      {rank}
                      {suitGlyph(suit)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function SeatPlate({
  nickname,
  level,
  count,
  tone,
  host,
  ready,
  away,
  showReady,
  seconds,
  fraction,
  passed,
  you,
  gold,
  pick,
}: {
  nickname: string;
  level: number;
  count: number;
  tone: string;
  host: boolean;
  ready: boolean;
  away: boolean;
  showReady: boolean;
  seconds: number | null;
  fraction: number | null;
  passed: boolean;
  you: boolean;
  gold?: number;
  pick: (() => void) | null;
}) {
  const tag = seatTag({ fraction, passed, away, showReady, host, ready });
  const body = (
    <>
      <span className={`tag ${tag}`}>{tag}</span>
      <strong>{nickname}</strong>
      <span className={fraction !== null ? "face live" : "face"} style={{ background: tone }}>
        {fraction !== null && <span className="ring" style={{ ["--p" as string]: String(fraction) }} />}
        <b>{initials(nickname)}</b>
      </span>
      <span className="level">Level {level}</span>
      {(gold !== undefined || count > 0) && (
        <span className="seat-foot">
          {gold !== undefined && (
            <span className="coin">
              <i />
              {gold}
            </span>
          )}
          {count > 0 && <em>{count}</em>}
          {seconds !== null && <em>{seconds}s</em>}
        </span>
      )}
    </>
  );
  const className = `plate ${away ? "away" : ""} ${you ? "you" : ""}`;
  if (!pick) return <div className={className}>{body}</div>;
  return (
    <button type="button" className={`${className} pick`} onClick={pick}>
      {body}
    </button>
  );
}

function seatTag({
  fraction,
  passed,
  away,
  showReady,
  host,
  ready,
}: {
  fraction: number | null;
  passed: boolean;
  away: boolean;
  showReady: boolean;
  host: boolean;
  ready: boolean;
}) {
  if (away) return "away";
  if (fraction !== null) return "thinking";
  if (passed) return "pass";
  if (showReady && host) return "owner";
  if (showReady && ready) return "ready";
  return "waiting";
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

type CyclePlay = { seat: number; cards: Card[]; key: string };

function stackSpot(index: number, total: number) {
  const depth = total - 1 - index;
  const oldest = Math.max(total - 1, 1);
  const step = Math.min(20, Math.floor(132 / oldest));
  return { x: -depth * Math.min(7, step), y: -depth * step };
}

function useCyclePlays(view: SeatView) {
  const [plays, setPlays] = useState<CyclePlay[]>([]);
  const key = view.trick ? `${view.trick.seat}:${view.trick.cards.map((item) => item.id).join(".")}` : "";
  if (view.phase !== "playing" || !view.trick) {
    if (plays.length > 0) setPlays([]);
    return [];
  }
  if (plays.some((play) => play.key === key)) return plays;
  const laid = { seat: view.trick.seat, cards: view.trick.cards.map((item) => ({ ...item })), key };
  const next = [...plays, laid];
  setPlays(next);
  return next;
}

function comboName(kind: string) {
  if (kind === "pair") return "Pair";
  if (kind === "straight") return "Straight";
  if (kind === "flush") return "Flush";
  if (kind === "full_house") return "Full house";
  if (kind === "quads") return "Four of a kind";
  if (kind === "straight_flush") return "Straight flush";
  return "Play";
}

function legalCardIds(view: SeatView, hand: Card[]) {
  if (view.phase !== "playing" || view.turn !== view.you) return null;
  const ok = new Set<string>();
  const sizes = view.trick ? [view.trick.cards.length] : [1, 2, 5];
  for (const size of sizes) {
    for (const cards of combinations(hand, size)) {
      const combo = identify(cards);
      if (!combo) continue;
      if (!view.openingDone && !cards.some((item) => item.id === "3D")) continue;
      if (view.trick) {
        const previous = identify(view.trick.cards);
        if (!previous || !beats(combo, previous)) continue;
      }
      for (const item of cards) ok.add(item.id);
    }
  }
  return ok;
}

function rejectReason(view: SeatView, chosen: Card[]) {
  if (view.phase !== "playing" || view.turn !== view.you || chosen.length === 0 || canPlay(view, chosen)) return null;
  if (!view.openingDone && !chosen.some((item) => item.id === "3D")) return "The first play includes the 3♦.";
  if (!identify(chosen)) return "Only 1, 2, or 5 cards, in a legal combination.";
  return "That does not beat the table.";
}

function combinations(items: Card[], size: number) {
  const found: Card[][] = [];
  const picked: Card[] = [];
  function walk(start: number) {
    if (picked.length === size) {
      found.push([...picked]);
      return;
    }
    for (let i = start; i <= items.length - (size - picked.length); i += 1) {
      picked.push(items[i]);
      walk(i + 1);
      picked.pop();
    }
  }
  if (size > 0 && size <= items.length) walk(0);
  return found;
}

function passesSincePlay(log: string[]) {
  const names = new Set<string>();
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const line = log[i];
    if (line.includes(" played ") || line.startsWith("Hand dealt")) break;
    if (line.endsWith(" passed")) names.add(line.slice(0, -" passed".length));
  }
  return names;
}

function canPlay(view: SeatView, selected: Card[]) {
  if (view.phase !== "playing" || view.turn !== view.you) return false;
  const combo = identify(selected);
  if (!combo) return false;
  if (!view.openingDone && !selected.some((item) => item.id === "3D")) return false;
  if (view.trick) {
    const previous = identify(view.trick.cards);
    if (!previous || !beats(combo, previous)) return false;
  }
  return true;
}

function promptFor(view: SeatView, armed: Arm, chosen: number) {
  if (armed === "peek") return "Click a seat to look.";
  if (armed === "swap") return chosen === 1 ? "Click the seat you want a card from." : "Choose one of your cards.";
  if (armed === "shift") return chosen === 1 ? "Name the card you want." : "Choose the card you will give.";
  if (view.phase === "playing" && view.turn === view.you && !view.openingDone) return "The first play includes the 3♦.";
  if (view.phase === "playing" && view.turn === view.you && !view.trick) return "Your lead.";
  if (view.phase === "playing" && view.turn === view.you) return "Beat the table or pass.";
  if (view.phase === "playing") return `${view.seats[view.turn ?? 0]?.nickname ?? "Someone"} to play.`;
  if (view.phase === "between") return "Ready up for the next hand.";
  return "Ready when the four of you are in.";
}

function leadName(view: SeatView) {
  if (view.turn === view.you) return "You";
  return view.seats[view.turn ?? 0]?.nickname ?? "Someone";
}

function label(skill: "peek" | "swap" | "shift") {
  if (skill === "peek") return "Peek";
  if (skill === "swap") return "Swap";
  return "Shift";
}
