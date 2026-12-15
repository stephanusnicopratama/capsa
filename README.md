# Capsa

Four-seat browser shedding game. Empty your hand first. The seat dealt 3♦ leads, and a legal play is 1, 2, or 5 cards.

Capsa mode adds three skills. Each can be used once per hand, on your turn, after the opening play:

- Peek, 15 gold
- Swap, 25 gold
- Shift, 40 gold

Classic uses the same ladder with skills off.

## Run

```bash
npm install
npm test
npm run dev
```

`npm run dev` starts the server on port 8787 and the client on port 5173. Vite proxies `/ws`, `/leaderboard`, and `/health` to the server.

`npm start` runs the server only.

## Layout

- `shared` — cards, combinations, scoring, skills, and the room reducer
- `server` — WebSocket rooms and SQLite profiles
- `client` — Vite and React
