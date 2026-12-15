import { afterAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { card, standardDeck, type Card } from "@capsa/shared";
import { startServer } from "../src/hub.js";

const IDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
];
const NAMES = ["Ada", "Bea", "Cal", "Dee"];

function seat0(): Card[] {
  return ["3D", "4C", "5H", "6S", "7D", "8D", "9C", "10H", "JS", "QD", "KC", "KD", "2D"].map((id) => card(id));
}

function scriptedDeck(): Card[] {
  const first = seat0();
  const used = new Set(first.map((item) => item.id));
  return [...first, ...standardDeck().filter((item) => !used.has(item.id))];
}

function connect(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const messages: Array<Record<string, any>> = [];
  let pending: Array<() => void> = [];
  let seen = 0;
  const ready = new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
  ws.on("message", (buf) => {
    messages.push(JSON.parse(buf.toString()) as Record<string, any>);
    const waiters = pending;
    pending = [];
    waiters.forEach((fn) => fn());
  });
  return {
    messages,
    ready,
    send(data: unknown) {
      ws.send(JSON.stringify(data));
    },
    async waitFor(pred: (message: Record<string, any>) => boolean, timeout = 3000) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        for (let i = seen; i < messages.length; i += 1) {
          if (pred(messages[i])) {
            seen = i + 1;
            return messages[i];
          }
        }
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 30);
          pending.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      throw new Error(`timed out: ${JSON.stringify(messages.slice(-4))}`);
    },
    close() {
      ws.close();
    },
  };
}

function leaks(messages: Array<Record<string, any>>, forbidden: string[]) {
  const blob = messages
    .filter((message) => message.type !== "peek")
    .map((message) => JSON.stringify(message))
    .join("\n");
  return forbidden.filter((id) => blob.includes(`"${id}"`));
}

describe("four sockets", () => {
  const started = startServer({
    port: 0,
    dbPath: ":memory:",
    shuffle: scriptedDeck,
    now: () => 5_000_000,
    rng: () => 0,
  });

  afterAll(async () => {
    const server = await started;
    await server.close();
  });

  it("hides hands, finishes a round, and keeps a peek on one socket", async () => {
    const server = await started;
    const health = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(await health.text()).toBe("ok");

    const players = [0, 1, 2, 3].map(() => connect(server.port));
    await Promise.all(players.map((player) => player.ready));
    players[0].send({
      type: "create",
      profileId: IDS[0],
      nickname: NAMES[0],
      mode: "capsa",
      timerSeconds: 30,
    });
    const opened = await players[0].waitFor((message) => message.type === "state");
    const code = opened.view.code as string;
    expect(code).toHaveLength(6);

    const stranger = connect(server.port);
    await stranger.ready;
    stranger.send({
      type: "join",
      profileId: "55555555-5555-4555-8555-555555555555",
      nickname: "Eve",
      code: "ZZZZZZ",
    });
    const missing = await stranger.waitFor((message) => message.type === "error");
    expect(missing.message).toBe("Room not found");
    stranger.close();

    for (let i = 1; i < 4; i += 1) {
      players[i].send({ type: "join", profileId: IDS[i], nickname: NAMES[i], code });
      await players[i].waitFor((message) => message.type === "state");
    }
    for (const player of players) player.send({ type: "ready" });
    await Promise.all(
      players.map((player) => player.waitFor((message) => message.type === "state" && message.view.phase === "playing")),
    );

    const hands = players.map((player) => {
      const latest = [...player.messages].reverse().find((message) => message.type === "state");
      return (latest?.view.yourHand as Array<{ id: string }>).map((item) => item.id);
    });
    expect(hands[0]).toContain("3D");
    expect(hands.every((hand) => hand.length === 13)).toBe(true);
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        if (i === j) continue;
        expect(leaks(players[i].messages, hands[j])).toEqual([]);
      }
    }

    players[0].send({ type: "play", cardIds: ["3D", "4C", "5H", "6S", "7D"] });
    await players[1].waitFor((message) => message.type === "state" && message.view.turn === 1);
    players[1].send({ type: "pass" });
    await players[2].waitFor((message) => message.type === "state" && message.view.turn === 2);
    players[2].send({ type: "pass" });
    await players[3].waitFor((message) => message.type === "state" && message.view.turn === 3);
    players[3].send({ type: "pass" });
    await players[0].waitFor(
      (message) =>
        message.type === "state" &&
        message.view.turn === 0 &&
        message.view.trick === null &&
        message.view.yourHand.length === 8,
    );

    players[0].send({ type: "peek", targetSeat: 1 });
    const peeked = await players[0].waitFor((message) => message.type === "peek");
    expect(peeked.hand.map((item: { id: string }) => item.id)).toEqual(hands[1]);
    expect(players[1].messages.some((message) => message.type === "peek")).toBe(false);
    expect(players[2].messages.some((message) => message.type === "peek")).toBe(false);
    expect(players[3].messages.some((message) => message.type === "peek")).toBe(false);
    expect(leaks(players[0].messages, hands[1])).toEqual([]);
    expect(leaks(players[2].messages, hands[1])).toEqual([]);
    expect(leaks(players[3].messages, hands[1])).toEqual([]);

    players[0].send({ type: "play", cardIds: ["8D", "9C", "10H", "JS", "QD"] });
    await players[1].waitFor((message) => message.type === "state" && message.view.turn === 1 && message.view.trick);
    players[1].send({ type: "pass" });
    await players[2].waitFor((message) => message.type === "state" && message.view.turn === 2 && message.view.trick);
    players[2].send({ type: "pass" });
    await players[3].waitFor((message) => message.type === "state" && message.view.turn === 3 && message.view.trick);
    players[3].send({ type: "pass" });
    await players[0].waitFor(
      (message) =>
        message.type === "state" &&
        message.view.turn === 0 &&
        message.view.trick === null &&
        message.view.yourHand.length === 3,
    );

    players[0].send({ type: "play", cardIds: ["KC", "KD"] });
    await players[1].waitFor((message) => message.type === "state" && message.view.turn === 1 && message.view.trick);
    players[1].send({ type: "pass" });
    await players[2].waitFor((message) => message.type === "state" && message.view.turn === 2 && message.view.trick);
    players[2].send({ type: "pass" });
    await players[3].waitFor((message) => message.type === "state" && message.view.turn === 3 && message.view.trick);
    players[3].send({ type: "pass" });
    await players[0].waitFor(
      (message) => message.type === "state" && message.view.turn === 0 && message.view.yourHand.length === 1,
    );

    players[0].send({ type: "play", cardIds: ["2D"] });
    const finished = await players[0].waitFor((message) => message.type === "state" && message.view.phase === "between");
    expect(finished.view.winner).toBe(0);
    expect(finished.view.yourHand).toEqual([]);
    const board = (await (await fetch(`http://127.0.0.1:${server.port}/leaderboard`)).json()) as Array<{
      nickname: string;
      wins: number;
    }>;
    expect(board.find((row) => row.nickname === "Ada")?.wins).toBe(1);
    expect(leaks(players[2].messages, hands[1])).toEqual([]);

    players.forEach((player) => player.close());
  });
});

function botLeads(): Card[] {
  const deck = standardDeck();
  const diamond = deck.findIndex((item) => item.id === "3D");
  const parked = deck[13];
  deck[13] = deck[diamond];
  deck[diamond] = parked;
  return deck;
}

describe("bots", () => {
  const started = startServer({ port: 0, dbPath: ":memory:", shuffle: botLeads });
  const profileId = "55555555-5555-4555-8555-555555555555";

  afterAll(async () => {
    const server = await started;
    await server.close();
  });

  it("fills empty chairs, plays its own turn, and leaves the win list alone", async () => {
    const server = await started;
    const player = connect(server.port);
    await player.ready;
    player.send({ type: "create", profileId, nickname: "Nico", mode: "classic", timerSeconds: 10 });
    const opened = await player.waitFor((message) => message.type === "state");
    const code = opened.view.code as string;

    player.send({ type: "bot" });
    player.send({ type: "bot" });
    player.send({ type: "bot" });
    const filled = await player.waitFor(
      (message) =>
        message.type === "state" &&
        message.view.seats.filter((seat: { nickname: string; ready: boolean } | null) => seat?.ready && seat.nickname.startsWith("Bot ")).length === 3,
    );
    const names = filled.view.seats.map((seat: { nickname: string; ready: boolean } | null) =>
      seat ? `${seat.nickname}:${seat.ready}` : "empty",
    );
    expect(names).toContain("Bot 1:true");
    expect(names).toContain("Bot 2:true");
    expect(names).toContain("Bot 3:true");
    expect(filled.view.seats[filled.view.you].ready).toBe(false);
    expect(filled.view.phase).toBe("lobby");

    player.send({ type: "leave" });
    await player.waitFor((message) => message.type === "hello" && message.resume === false);
    player.send({ type: "join", profileId, nickname: "Nico", code });
    const missing = await player.waitFor((message) => message.type === "error");
    expect(missing.message).toBe("Room not found");

    player.send({ type: "create", profileId, nickname: "Nico", mode: "classic", timerSeconds: 10 });
    await player.waitFor((message) => message.type === "state");
    player.send({ type: "bot" });
    player.send({ type: "bot" });
    player.send({ type: "bot" });
    await player.waitFor(
      (message) =>
        message.type === "state" &&
        message.view.seats.filter((seat: { nickname: string; ready: boolean } | null) => seat?.ready && seat.nickname.startsWith("Bot ")).length === 3,
    );
    player.send({ type: "ready" });
    const dealt = await player.waitFor((message) => message.type === "state" && message.view.phase === "playing");
    expect(dealt.view.yourHand).toHaveLength(13);
    expect(dealt.view.turn).not.toBe(dealt.view.you);
    expect(JSON.stringify(dealt.view.seats)).not.toContain('"id"');

    const led = await player.waitFor((message) => message.type === "state" && message.view.trick, 4000);
    expect(led.view.trick.cards).toHaveLength(1);
    expect(led.view.trick.cards[0].id).toBe("3D");
    expect(led.view.log.some((line: string) => line.startsWith("Bot ") && line.includes("played"))).toBe(true);

    const board = (await (await fetch(`http://127.0.0.1:${server.port}/leaderboard`)).json()) as Array<{
      nickname: string;
    }>;
    expect(board.some((row) => row.nickname.startsWith("Bot "))).toBe(false);
    player.close();
  });
});
