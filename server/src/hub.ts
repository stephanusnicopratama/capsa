import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import {
  botPlay,
  createRoom,
  project,
  reduce,
  shuffleDeck,
  validNickname,
  validProfileId,
  levelOf,
  type Action,
  type Card,
  type TimerSeconds,
} from "@capsa/shared";
import { openDb, type ProfileDb, type StoredProfile } from "./db.js";
import { originAllowed } from "./origins.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

interface Conn {
  socket: WebSocket;
  profileId: string | null;
  roomCode: string | null;
}

interface Room {
  state: ReturnType<typeof createRoom>;
  sockets: Map<string, WebSocket>;
  emptySince: number | null;
  bots: number;
}

export function startServer(opts: {
  port: number;
  host?: string;
  dbPath: string;
  shuffle?: () => Card[];
  now?: () => number;
  rng?: () => number;
}) {
  const db = openDb(opts.dbPath);
  const now = () => opts.now?.() ?? Date.now();
  const rng = () => opts.rng?.() ?? Math.random();
  const freshDeck = opts.shuffle ?? (() => shuffleDeck(rng));
  const rooms = new Map<string, Room>();
  const chatTimes = new Map<string, number[]>();

  const http = createServer((req, res) => {
    const origin = requestOrigin(req);
    if (origin && !originAllowed(origin)) {
      text(res, 403, "Forbidden");
      return;
    }
    if (req.method === "OPTIONS") {
      const headers = responseHeaders(origin, "text/plain; charset=utf-8");
      headers["access-control-allow-methods"] = "GET, OPTIONS";
      headers["access-control-allow-headers"] = "Content-Type";
      res.writeHead(204, headers);
      res.end();
      return;
    }
    if (req.method === "GET" && req.url === "/health") return text(res, 200, "ok", origin);
    if (req.method === "GET" && req.url === "/leaderboard") return json(res, 200, db.leaderboard(), origin);
    text(res, 404, "Not found", origin);
  });
  const wss = new WebSocketServer({
    server: http,
    path: "/ws",
    verifyClient: (info: { origin: string }) => originAllowed(info.origin || undefined),
  });

  wss.on("connection", (socket) => {
    const conn: Conn = { socket, profileId: null, roomCode: null };
    socket.on("message", (data) => {
      const raw = data.toString();
      if (raw.length > 4_000) return send(socket, { type: "error", message: "Bad message" });
      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object") throw new Error("bad");
        msg = parsed as Record<string, unknown>;
      } catch {
        return send(socket, { type: "error", message: "Bad message" });
      }
      handle(conn, msg);
    });
    socket.on("close", () => onClose(conn));
  });

  const timer = setInterval(() => tick(now()), 200);
  timer.unref?.();

  function handle(conn: Conn, msg: Record<string, unknown>) {
    switch (msg.type) {
      case "hello":
        return hello(conn, msg, true);
      case "create":
        return create(conn, msg);
      case "join":
        return join(conn, msg);
      case "ready":
        return ready(conn);
      case "play":
        return play(conn, msg);
      case "pass":
        return pass(conn);
      case "peek":
        return peek(conn, msg);
      case "swap":
        return swap(conn, msg);
      case "shift":
        return shift(conn, msg);
      case "leave":
        return leave(conn);
      case "chat":
        return chat(conn, msg);
      case "bot":
        return addBot(conn);
      default:
        send(conn.socket, { type: "error", message: "Bad message" });
    }
  }

  function hello(conn: Conn, msg: Record<string, unknown>, resume: boolean) {
    const profile = loadProfile(conn, msg);
    if (!profile) return;
    sendHello(conn, profile, resume);
  }

  function create(conn: Conn, msg: Record<string, unknown>) {
    const profile = loadProfile(conn, msg);
    if (!profile || !release(conn)) return;
    const mode = msg.mode === "classic" || msg.mode === "capsa" ? msg.mode : null;
    const timerSeconds = msg.timerSeconds;
    if (!mode || (timerSeconds !== 10 && timerSeconds !== 20 && timerSeconds !== 30)) {
      send(conn.socket, { type: "error", message: "Pick classic or capsa, and a 10, 20, or 30 second clock" });
      return;
    }
    const code = mintCode();
    const room: Room = {
      state: createRoom({ code, mode, timerSeconds: timerSeconds as TimerSeconds }),
      sockets: new Map(),
      emptySince: null,
      bots: 0,
    };
    rooms.set(code, room);
    bind(room, profile.id, conn);
    const result = commit(room, {
      type: "join",
      profileId: profile.id,
      nickname: profile.nickname,
      gold: profile.gold,
      xp: profile.xp,
      wins: profile.wins,
      now: now(),
    });
    if (!result.ok) {
      unbind(conn);
      rooms.delete(code);
      send(conn.socket, { type: "error", message: result.error ?? "Could not sit" });
    }
  }

  function join(conn: Conn, msg: Record<string, unknown>) {
    const profile = loadProfile(conn, msg);
    if (!profile) return;
    const code = String(msg.code ?? "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      send(conn.socket, { type: "error", message: "Room not found" });
      return;
    }
    const seated = room.state.seats.some((seat) => seat?.profileId === profile.id);
    if (seated) {
      if (conn.roomCode && conn.roomCode !== code && !release(conn)) return;
      const old = room.sockets.get(profile.id);
      bind(room, profile.id, conn);
      if (old && old !== conn.socket) old.close();
      const result = reduce(room.state, { type: "reconnect", profileId: profile.id, now: now() });
      if (result.ok) room.state = result.state;
      broadcast(room);
      return;
    }
    if (!release(conn)) return;
    if (room.state.phase === "playing") {
      send(conn.socket, { type: "error", message: "Hand already started" });
      return;
    }
    bind(room, profile.id, conn);
    const result = commit(room, {
      type: "join",
      profileId: profile.id,
      nickname: profile.nickname,
      gold: profile.gold,
      xp: profile.xp,
      wins: profile.wins,
      now: now(),
    });
    if (!result.ok) {
      unbind(conn);
      send(conn.socket, { type: "error", message: result.error ?? "Could not sit" });
    }
  }

  function ready(conn: Conn) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    const at = now();
    expireIfNeeded(room, at);
    const result = commit(room, { type: "ready", profileId: conn.profileId, deck: freshDeck(), now: at });
    if (!result.ok) send(conn.socket, { type: "error", message: result.error ?? "Not ready" });
  }

  function play(conn: Conn, msg: Record<string, unknown>) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    const at = now();
    expireIfNeeded(room, at);
    const cardIds = Array.isArray(msg.cardIds) ? msg.cardIds.filter((id): id is string => typeof id === "string") : [];
    const result = commit(room, { type: "play", profileId: conn.profileId, cardIds, now: at });
    if (!result.ok) send(conn.socket, { type: "error", message: result.error ?? "Could not play" });
  }

  function pass(conn: Conn) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    const at = now();
    expireIfNeeded(room, at);
    const result = commit(room, { type: "pass", profileId: conn.profileId, now: at });
    if (!result.ok) send(conn.socket, { type: "error", message: result.error ?? "Could not pass" });
  }

  function peek(conn: Conn, msg: Record<string, unknown>) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    const at = now();
    expireIfNeeded(room, at);
    if (typeof msg.targetSeat !== "number") {
      send(conn.socket, { type: "error", message: "Pick another seat" });
      return;
    }
    const result = commit(room, { type: "peek", profileId: conn.profileId, targetSeat: msg.targetSeat, now: at });
    if (!result.ok) send(conn.socket, { type: "error", message: result.error ?? "Could not peek" });
  }

  function swap(conn: Conn, msg: Record<string, unknown>) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    const at = now();
    expireIfNeeded(room, at);
    const targetSeat = msg.targetSeat;
    const cardId = msg.cardId;
    if (typeof targetSeat !== "number" || typeof cardId !== "string") {
      send(conn.socket, { type: "error", message: "Pick a card and a seat" });
      return;
    }
    const target = room.state.seats[targetSeat];
    const taken = target && target.hand.length > 0 ? target.hand[Math.floor(rng() * target.hand.length)] : undefined;
    const result = commit(room, {
      type: "swap",
      profileId: conn.profileId,
      cardId,
      targetSeat,
      takenCardId: taken?.id ?? "",
      now: at,
    });
    if (!result.ok) send(conn.socket, { type: "error", message: result.error ?? "Could not swap" });
  }

  function shift(conn: Conn, msg: Record<string, unknown>) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    const at = now();
    expireIfNeeded(room, at);
    if (typeof msg.cardId !== "string" || typeof msg.targetCardId !== "string") {
      send(conn.socket, { type: "error", message: "Name the card you want" });
      return;
    }
    const result = commit(room, {
      type: "shift",
      profileId: conn.profileId,
      cardId: msg.cardId,
      targetCardId: msg.targetCardId,
      now: at,
    });
    if (!result.ok) send(conn.socket, { type: "error", message: result.error ?? "Could not shift" });
  }

  function leave(conn: Conn) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    const at = now();
    expireIfNeeded(room, at);
    const profileId = conn.profileId;
    const result = reduce(room.state, { type: "leave", profileId, now: at });
    if (!result.ok) {
      send(conn.socket, { type: "error", message: result.error ?? "Could not leave" });
      return;
    }
    room.state = result.state;
    for (const profile of result.profiles ?? []) {
      if (!isBot(profile.profileId)) db.save(profile);
    }
    room.sockets.delete(profileId);
    conn.roomCode = null;
    broadcast(room);
    sweep(room, at);
    const profile = db.get(profileId);
    if (profile) sendHello(conn, profile, false);
  }

  function chat(conn: Conn, msg: Record<string, unknown>) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    const seat = room.state.seats.find((item) => item?.profileId === conn.profileId);
    if (!seat) return;
    const text = String(msg.text ?? "").trim();
    if (!text) {
      send(conn.socket, { type: "error", message: "Say something" });
      return;
    }
    if (text.length > 200) {
      send(conn.socket, { type: "error", message: "Keep it under 200 characters" });
      return;
    }
    const at = now();
    const recent = (chatTimes.get(conn.profileId) ?? []).filter((stamp) => at - stamp < 10_000);
    if (recent.length >= 5) {
      send(conn.socket, { type: "error", message: "Slow down" });
      return;
    }
    recent.push(at);
    chatTimes.set(conn.profileId, recent);
    const line = { type: "chat", nickname: seat.nickname, text, at };
    for (const socket of room.sockets.values()) send(socket, line);
  }

  function addBot(conn: Conn) {
    const room = roomOf(conn);
    if (!room || !conn.profileId) return;
    if (room.state.phase === "playing") {
      send(conn.socket, { type: "error", message: "Hand already started" });
      return;
    }
    const nickname = nextBotName(room);
    if (!nickname) {
      send(conn.socket, { type: "error", message: "Table is full" });
      return;
    }
    const profileId = `bot:${room.state.code}:${room.bots}`;
    room.bots += 1;
    const at = now();
    const joined = commit(room, {
      type: "join",
      profileId,
      nickname,
      gold: 100,
      xp: 0,
      wins: 0,
      now: at,
    });
    if (!joined.ok) {
      send(conn.socket, { type: "error", message: joined.error ?? "Could not sit" });
      return;
    }
    const readied = commit(room, { type: "ready", profileId, deck: freshDeck(), now: at });
    if (!readied.ok) send(conn.socket, { type: "error", message: readied.error ?? "Could not sit" });
  }

  function onClose(conn: Conn) {
    if (!conn.roomCode || !conn.profileId) return;
    const room = rooms.get(conn.roomCode);
    if (!room || room.sockets.get(conn.profileId) !== conn.socket) return;
    room.sockets.delete(conn.profileId);
    const result = reduce(room.state, { type: "disconnect", profileId: conn.profileId, now: now() });
    if (result.ok) room.state = result.state;
    broadcast(room);
    sweep(room, now());
  }

  function tick(at: number) {
    for (const room of [...rooms.values()]) {
      if (room.state.phase === "playing" && room.state.turnEndsAt !== null && at >= room.state.turnEndsAt) {
        commit(room, { type: "timeout", now: at });
      }
      actBots(room, at);
      readyBots(room, at);
      sweep(room, at);
    }
  }

  function readyBots(room: Room, at: number) {
    if (room.state.phase === "playing") return;
    for (const seat of room.state.seats) {
      if (!seat || seat.ready || !isBot(seat.profileId)) continue;
      const result = commit(room, { type: "ready", profileId: seat.profileId, deck: freshDeck(), now: at });
      if (!result.ok) return;
    }
  }

  function actBots(room: Room, at: number) {
    for (let step = 0; step < 4; step += 1) {
      if (room.state.phase !== "playing" || room.state.turn === null || room.state.turnEndsAt === null) return;
      const seat = room.state.seats[room.state.turn];
      if (!seat || !isBot(seat.profileId) || seat.hand.length === 0) return;
      const started = room.state.turnEndsAt - room.state.timerSeconds * 1000;
      if (at < started + 700) return;
      const cardIds = botPlay(seat.hand, room.state.trick?.cards ?? null, room.state.openingDone);
      const result = cardIds
        ? commit(room, { type: "play", profileId: seat.profileId, cardIds, now: at })
        : commit(room, { type: "pass", profileId: seat.profileId, now: at });
      if (!result.ok) return;
    }
  }

  function expireIfNeeded(room: Room, at: number) {
    if (room.state.phase !== "playing" || room.state.turnEndsAt === null) return;
    if (at < room.state.turnEndsAt) return;
    commit(room, { type: "timeout", now: at });
  }

  function commit(room: Room, action: Action) {
    const result = reduce(room.state, action);
    if (!result.ok) return result;
    room.state = result.state;
    for (const profile of result.profiles ?? []) {
      if (!isBot(profile.profileId)) db.save(profile);
    }
    for (const profileId of [...room.sockets.keys()]) {
      if (!room.state.seats.some((seat) => seat?.profileId === profileId)) room.sockets.delete(profileId);
    }
    broadcast(room);
    if (result.peek && "profileId" in action) {
      const socket = room.sockets.get(action.profileId);
      if (socket) send(socket, { type: "peek", targetSeat: result.peek.targetSeat, hand: result.peek.hand });
    }
    return result;
  }

  function broadcast(room: Room) {
    for (const [profileId, socket] of room.sockets) {
      const seat = room.state.seats.findIndex((item) => item?.profileId === profileId);
      if (seat < 0) continue;
      send(socket, { type: "state", view: project(room.state, seat) });
    }
  }

  function sweep(room: Room, at: number) {
    if (!rooms.has(room.state.code)) return;
    if (room.state.seats.every((seat) => seat === null)) {
      rooms.delete(room.state.code);
      return;
    }
    const humanHere = room.state.seats.some((seat) => seat?.connected && !isBot(seat.profileId));
    if (humanHere) {
      room.emptySince = null;
      return;
    }
    if (room.state.phase !== "playing") {
      rooms.delete(room.state.code);
      return;
    }
    if (room.emptySince === null) room.emptySince = at;
    else if (at - room.emptySince >= 120_000) rooms.delete(room.state.code);
  }

  function release(conn: Conn): boolean {
    if (!conn.roomCode || !conn.profileId) return true;
    const room = rooms.get(conn.roomCode);
    if (!room) {
      conn.roomCode = null;
      return true;
    }
    if (room.state.phase === "playing") {
      send(conn.socket, { type: "error", message: "Finish the hand or wait it out" });
      return false;
    }
    const result = reduce(room.state, { type: "leave", profileId: conn.profileId, now: now() });
    if (result.ok) room.state = result.state;
    room.sockets.delete(conn.profileId);
    conn.roomCode = null;
    broadcast(room);
    sweep(room, now());
    return true;
  }

  function bind(room: Room, profileId: string, conn: Conn) {
    room.sockets.set(profileId, conn.socket);
    conn.profileId = profileId;
    conn.roomCode = room.state.code;
  }

  function unbind(conn: Conn) {
    if (conn.roomCode && conn.profileId) rooms.get(conn.roomCode)?.sockets.delete(conn.profileId);
    conn.roomCode = null;
  }

  function roomOf(conn: Conn): Room | null {
    if (!conn.roomCode || !conn.profileId) {
      send(conn.socket, { type: "error", message: "Sit down first" });
      return null;
    }
    const room = rooms.get(conn.roomCode);
    if (!room || room.sockets.get(conn.profileId) !== conn.socket) {
      send(conn.socket, { type: "error", message: "Room not found" });
      return null;
    }
    return room;
  }

  function loadProfile(conn: Conn, msg: Record<string, unknown>): StoredProfile | null {
    const profileId = typeof msg.profileId === "string" ? msg.profileId : "";
    const nickname = typeof msg.nickname === "string" ? msg.nickname.trim() : "";
    if (!validProfileId(profileId)) {
      send(conn.socket, { type: "error", message: "Bad profile" });
      return null;
    }
    if (!validNickname(nickname)) {
      send(conn.socket, { type: "error", message: "Use 2–16 letters or numbers" });
      return null;
    }
    const profile = db.getOrCreate(profileId, nickname);
    conn.profileId = profile.id;
    return profile;
  }

  function sendHello(conn: Conn, profile: StoredProfile, resume: boolean) {
    send(conn.socket, {
      type: "hello",
      resume,
      profile: { ...profile, level: levelOf(profile.xp) },
      leaderboard: db.leaderboard(),
      heldCode: heldCode(profile.id),
    });
  }

  function heldCode(profileId: string): string | null {
    for (const [code, room] of rooms) {
      if (room.state.seats.some((seat) => seat?.profileId === profileId)) return code;
    }
    return null;
  }

  function mintCode(): string {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      let code = "";
      for (let i = 0; i < 6; i += 1) code += ALPHABET[Math.floor(rng() * ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
    throw new Error("Could not mint a table code");
  }

  return new Promise<{ port: number; db: ProfileDb; close: () => Promise<void> }>((resolve) => {
    http.listen(opts.port, opts.host ?? "127.0.0.1", () => {
      const address = http.address();
      const port = typeof address === "object" && address ? address.port : opts.port;
      resolve({
        port,
        db,
        close: () =>
          new Promise((done, reject) => {
            clearInterval(timer);
            wss.close((socketError) => {
              http.close((httpError) => {
                db.close();
                if (socketError || httpError) reject(socketError ?? httpError);
                else done();
              });
            });
          }),
      });
    });
  });
}

function isBot(profileId: string): boolean {
  return profileId.startsWith("bot:");
}

function nextBotName(room: Room): string | null {
  if (!room.state.seats.some((seat) => seat === null)) return null;
  const taken = new Set(room.state.seats.flatMap((seat) => (seat ? [seat.nickname.toLowerCase()] : [])));
  for (let n = 1; n <= 4; n += 1) {
    const name = `Bot ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
  return null;
}

function send(socket: WebSocket, payload: unknown) {
  if (socket.readyState !== socket.OPEN) return;
  socket.send(JSON.stringify(payload));
}

function requestOrigin(req: IncomingMessage): string | undefined {
  const origin = req.headers.origin;
  return typeof origin === "string" && origin ? origin : undefined;
}

function responseHeaders(origin: string | undefined, contentType: string): Record<string, string> {
  const headers: Record<string, string> = { "content-type": contentType };
  if (!origin) return headers;
  headers["access-control-allow-origin"] = origin;
  headers.vary = "Origin";
  return headers;
}

function text(res: ServerResponse, status: number, body: string, origin?: string) {
  res.writeHead(status, responseHeaders(origin, "text/plain; charset=utf-8"));
  res.end(body);
}

function json(res: ServerResponse, status: number, body: unknown, origin?: string) {
  res.writeHead(status, responseHeaders(origin, "application/json"));
  res.end(JSON.stringify(body));
}
