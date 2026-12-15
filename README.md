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

## Play together

GitHub Pages serves the client at <https://stephanusnicopratama.github.io/capsa/>. Pages cannot run the game server. Until `VITE_SERVER_ORIGIN` is a public origin both browsers can reach, that site loads the UI and two friends cannot sit at the same table. `http://127.0.0.1:8787` is not that origin.

Run the server on a host both players can reach:

```bash
HOST=0.0.0.0 npm start
```

Set the GitHub Actions variable `VITE_SERVER_ORIGIN` to that server's origin, such as `https://play.example.com`, with no path, then rerun the Pages workflow. The client uses it for `/ws`, `/leaderboard`, and `/health`. Both players open the Pages URL above.

Leave `VITE_SERVER_ORIGIN` unset for local play. `npm run dev` still proxies those paths to `127.0.0.1:8787`.

## Layout

- `shared` — cards, combinations, scoring, skills, and the room reducer
- `server` — WebSocket rooms and SQLite profiles
- `client` — Vite and React
