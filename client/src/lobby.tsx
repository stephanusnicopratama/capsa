import type { BoardRow } from "./types";
import { MusicButton } from "./music";

export function Lobby({
  nickname,
  code,
  mode,
  timer,
  board,
  purse,
  heldCode,
  error,
  connected,
  onNickname,
  onCode,
  onMode,
  onTimer,
  onCreate,
  onJoin,
  onRejoin,
}: {
  nickname: string;
  code: string;
  mode: "classic" | "capsa";
  timer: 10 | 20 | 30;
  board: BoardRow[];
  purse: { gold: number; level: number } | null;
  heldCode: string | null;
  error: string | null;
  connected: boolean;
  onNickname: (value: string) => void;
  onCode: (value: string) => void;
  onMode: (value: "classic" | "capsa") => void;
  onTimer: (value: 10 | 20 | 30) => void;
  onCreate: () => void;
  onJoin: () => void;
  onRejoin: () => void;
}) {
  return (
    <main className="lobby">
      <section className="felt-panel" aria-label="How the table works">
        <div className="medallion">
          <p className="eyebrow">Four seats</p>
          <h1>Capsa</h1>
          <p className="lede">First empty hand takes the round. 3♦ leads. A leftover 2♠ costs the most.</p>
        </div>
        <ol className="ladder">
          {["Straight", "Flush", "Full house", "Four of a kind", "Straight flush"].map((name, index) => (
            <li key={name}>
              <span>{index + 1}</span>
              {name}
            </li>
          ))}
        </ol>
        <p className="rule">One or two cards only beat the same shape. A later line beats every line above it.</p>
      </section>
      <section className="paper">
        <div className="sheet-top">
          <MusicButton />
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onCreate();
          }}
        >
          <label htmlFor="nick">Name at the table</label>
          <input
            id="nick"
            value={nickname}
            maxLength={16}
            autoComplete="off"
            onChange={(event) => onNickname(event.target.value)}
          />
          <fieldset>
            <legend>Rules</legend>
            <label className="choice">
              <input type="radio" name="mode" checked={mode === "capsa"} onChange={() => onMode("capsa")} />
              <span>
                <strong>Capsa</strong>
                Peek 15, Swap 25, Shift 40.
              </span>
            </label>
            <label className="choice">
              <input type="radio" name="mode" checked={mode === "classic"} onChange={() => onMode("classic")} />
              <span>
                <strong>Classic</strong>
                Same ladder. Skills off.
              </span>
            </label>
          </fieldset>
          <fieldset>
            <legend>Clock</legend>
            <div className="clocks">
              {[10, 20, 30].map((seconds) => (
                <label key={seconds} className={timer === seconds ? "clock on" : "clock"}>
                  <input
                    type="radio"
                    name="clock"
                    checked={timer === seconds}
                    onChange={() => onTimer(seconds as 10 | 20 | 30)}
                  />
                  {seconds}s
                </label>
              ))}
            </div>
          </fieldset>
          <button className="primary" type="submit" disabled={!connected}>
            Open a table
          </button>
        </form>
        <form
          className="join"
          onSubmit={(event) => {
            event.preventDefault();
            onJoin();
          }}
        >
          <label htmlFor="code">Table code</label>
          <div className="join-row">
            <input
              id="code"
              value={code}
              maxLength={6}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => onCode(event.target.value.toUpperCase())}
            />
            <button className="quiet" type="submit" disabled={!connected}>
              Sit down
            </button>
          </div>
        </form>
        {heldCode && (
          <button className="quiet block" type="button" onClick={onRejoin}>
            Seat still open at {heldCode}
          </button>
        )}
        {purse && (
          <p className="purse">
            {purse.gold} gold · level {purse.level}
          </p>
        )}
        <h2>Wins</h2>
        <ol className="board">
          {board.filter((row) => row.wins > 0).length === 0 && <li>No wins yet.</li>}
          {board
            .filter((row) => row.wins > 0)
            .map((row) => (
              <li key={`${row.nickname}-${row.wins}-${row.gold}`}>
                <span>{row.nickname}</span>
                <span>
                  {row.wins} {row.wins === 1 ? "win" : "wins"}
                </span>
              </li>
            ))}
        </ol>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!connected && !error && <p className="away">Reconnecting…</p>}
      </section>
    </main>
  );
}
