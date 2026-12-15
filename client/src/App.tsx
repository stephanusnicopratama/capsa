import { useEffect, useRef, useState } from "react";
import { validNickname, validProfileId, type Card, type SeatView } from "@capsa/shared";
import { Lobby } from "./lobby";
import { healthUrl, leaderboardUrl, pageHasServer, socketUrl } from "./origin";

const NO_SERVER = "No game server on this site yet.";
import { Table } from "./table";
import type { BoardRow, HelloProfile } from "./types";

interface ChatLine {
  nickname: string;
  text: string;
}

function readStored(name: string): string | null {
  const current = localStorage.getItem(`capsa.${name}`);
  if (current !== null) return current;
  const previous = localStorage.getItem(`big25.${name}`);
  if (previous !== null) localStorage.setItem(`capsa.${name}`, previous);
  return previous;
}

function profileId(): string {
  const existing = readStored("profileId");
  if (existing && validProfileId(existing)) return existing;
  const next = crypto.randomUUID();
  localStorage.setItem("capsa.profileId", next);
  return next;
}

export function App() {
  const id = useState(profileId)[0];
  const socketRef = useRef<WebSocket | null>(null);
  const [nickname, setNickname] = useState(() => readStored("nickname") ?? "");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"classic" | "capsa">("capsa");
  const [timer, setTimer] = useState<10 | 20 | 30>(20);
  const [view, setView] = useState<SeatView | null>(null);
  const [profile, setProfile] = useState<HelloProfile | null>(null);
  const [board, setBoard] = useState<BoardRow[]>([]);
  const [heldCode, setHeldCode] = useState<string | null>(null);
  const [peek, setPeek] = useState<{ targetSeat: number; hand: Card[] } | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [error, setError] = useState<string | null>(() =>
    pageHasServer() ? null : NO_SERVER,
  );
  const [connected, setConnected] = useState(false);
  const roomRef = useRef<string | null>(null);

  function send(data: unknown) {
    const socket = socketRef.current;
    if (!pageHasServer()) {
      setError(NO_SERVER);
      return;
    }
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError("Reconnecting…");
      return;
    }
    socket.send(JSON.stringify(data));
  }

  useEffect(() => {
    if (!pageHasServer()) return;
    let socket: WebSocket | null = null;
    let stopped = false;
    let retry = 0;
    const connect = () => {
      if (stopped) return;
      let url: string;
      try {
        url = socketUrl();
      } catch (err) {
        setConnected(false);
        setError(err instanceof Error ? err.message : "Server address is invalid");
        return;
      }
      socket = new WebSocket(url);
      socketRef.current = socket;
      socket.onopen = () => {
        if (socketRef.current !== socket) return;
        setConnected(true);
        const stored = readStored("nickname") ?? "";
        if (validNickname(stored)) {
          socket?.send(JSON.stringify({ type: "hello", profileId: id, nickname: stored }));
        }
      };
      socket.onclose = () => {
        if (socketRef.current !== socket) return;
        socketRef.current = null;
        setConnected(false);
        if (!stopped) retry = window.setTimeout(connect, 800);
      };
      socket.onmessage = (event) => {
        if (socketRef.current !== socket) return;
        const message = JSON.parse(String(event.data)) as Record<string, any>;
        if (message.type === "hello") {
          setProfile(message.profile as HelloProfile);
          setBoard((message.leaderboard as BoardRow[]) ?? []);
          setHeldCode((message.heldCode as string | null) ?? null);
          if (message.resume && message.heldCode) {
            socket?.send(
              JSON.stringify({
                type: "join",
                profileId: id,
                nickname: message.profile.nickname,
                code: message.heldCode,
              }),
            );
          } else if (!message.resume) {
            setView(null);
            setPeek(null);
            setChat([]);
            roomRef.current = null;
          }
          return;
        }
        if (message.type === "state") {
          const next = message.view as SeatView;
          if (roomRef.current !== next.code) setChat([]);
          roomRef.current = next.code;
          setView(next);
          setError(null);
          return;
        }
        if (message.type === "peek") {
          setPeek({ targetSeat: message.targetSeat as number, hand: message.hand as Card[] });
          return;
        }
        if (message.type === "chat") {
          setChat((prev) => [...prev, { nickname: message.nickname as string, text: message.text as string }].slice(-40));
          return;
        }
        if (message.type === "error") setError(String(message.message ?? "Something went wrong"));
      };
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      socket?.close();
    };
  }, [id]);

  useEffect(() => {
    if (view?.phase !== "playing") setPeek(null);
  }, [view?.phase]);

  useEffect(() => {
    if (!pageHasServer()) return;
    let boardUrl: string;
    let statusUrl: string;
    try {
      boardUrl = leaderboardUrl();
      statusUrl = healthUrl();
    } catch {
      return;
    }
    fetch(boardUrl)
      .then((response) => response.json())
      .then((rows: BoardRow[]) => setBoard(rows))
      .catch(() => undefined);
    fetch(statusUrl).catch(() => undefined);
  }, [view?.phase]);

  function remember(name: string) {
    const trimmed = name.trim();
    if (!validNickname(trimmed)) {
      setError("Use 2–16 letters or numbers");
      return null;
    }
    localStorage.setItem("capsa.nickname", trimmed);
    setError(null);
    return trimmed;
  }

  return view ? (
    <Table
      view={view}
      peek={peek}
      chat={chat}
      error={error}
      onPlay={(cardIds) => send({ type: "play", cardIds })}
      onPass={() => send({ type: "pass" })}
      onReady={() => send({ type: "ready" })}
      onLeave={() => send({ type: "leave" })}
      onAddBot={() => send({ type: "bot" })}
      onChat={(text) => send({ type: "chat", text })}
      onPeek={(targetSeat) => send({ type: "peek", targetSeat })}
      onSwap={(cardId, targetSeat) => send({ type: "swap", cardId, targetSeat })}
      onShift={(cardId, targetCardId) => send({ type: "shift", cardId, targetCardId })}
      onDismissPeek={() => setPeek(null)}
    />
  ) : (
    <Lobby
      nickname={nickname}
      code={code}
      mode={mode}
      timer={timer}
      board={board}
      purse={profile ? { gold: profile.gold, level: profile.level } : null}
      heldCode={heldCode}
      error={error}
      connected={connected}
      onNickname={setNickname}
      onCode={setCode}
      onMode={setMode}
      onTimer={setTimer}
      onCreate={() => {
        const name = remember(nickname);
        if (!name) return;
        send({ type: "create", profileId: id, nickname: name, mode, timerSeconds: timer });
      }}
      onJoin={() => {
        const name = remember(nickname);
        if (!name) return;
        const table = code.trim().toUpperCase();
        if (table.length !== 6) {
          setError("Enter the 6-character table code.");
          return;
        }
        send({ type: "join", profileId: id, nickname: name, code: table });
      }}
      onRejoin={() => {
        const name = remember(nickname || profile?.nickname || "");
        if (!name || !heldCode) return;
        send({ type: "join", profileId: id, nickname: name, code: heldCode });
      }}
    />
  );
}
