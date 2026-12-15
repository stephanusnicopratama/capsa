# ADR-001: Big 2.5 multiplayer table

## Status

Accepted

## Context

Big Two (Cho Dai Di) is a four-player shedding game. The discontinued Viwawa portal shipped a mode called Big 2.5: the same table, plus three paid special moves (Shift, Swap, and a hand review). Public write-ups agree on the skeleton and disagree on the edges. Pendulab never published the gold prices, the exact deuce penalty, or the skill procedures.

This project is a new browser game that plays by those public rules. It is not the Viwawa service. The client does not use that name, its logo, or its avatar art. There is no real-money shop.

Sources used to freeze the rules:

- Viwawa's own description: classic Big Two, plus special moves that can reverse a bad deal. Classic mode existed so players could refuse skills.
- A player note that the table allows only 1, 2, or 5 cards (no standalone triple), allows the low straights `A-2-3-4-5` and `2-3-4-5-6`, and punishes deuces left in hand.
- A player note of the ladder Straight, then Flush, then Full House, then Four of a Kind, then Straight Flush; `3♦` leads; `2♠` is highest; suits run diamonds, clubs, hearts, spades.
- Pagat's Big Two comparison rules, used where the Viwawa notes are silent (pair tie-break, flush tie-break, straight top card).
- A launch note that Shift can turn the three of diamonds into the two of spades, and that Swap exists. A player note that a skill can change a card into a named card, and that another skill shows an opponent's hand. Both cost gold.

Where those sources disagree, the Decision section is the rule.

## Decision

### Stack

- npm workspaces under `big25/`: `shared`, `server`, `client`.
- `shared` is pure TypeScript: cards, combination identity, comparison, scoring, skills, and the room reducer. No sockets and no clock reads.
- `server` is one Node process. `ws` for sockets. `node:sqlite` for profiles and the win board. Rooms live in memory.
- `client` is Vite + React. It speaks only to this server.
- No Redis, no accounts, no passwords, no payments, no bots, no spectators.

### Authority

A pure reducer `(state, action) => result` is the only place a play, pass, timeout, ready, join, leave, disconnect, reconnect, or skill is accepted. The server rejects a malformed socket frame before the reducer. Chat and the leaderboard are not plays: the server handles them beside the reducer and never puts hidden cards into them.

The reducer does not call `Math.random` and does not read `Date.now`. The server supplies:

- `now` on every action
- a shuffled 52-card `deck` on the ready action that fills the table
- `takenCardId` on Swap, chosen uniformly from the target hand

The client never sends `takenCardId` or a deck. A `takenCardId` that is not in the target hand when the reducer runs fails the Swap and changes nothing.

The server owns the clock. Before it accepts a play, pass, or skill, if the phase is `playing` and `now >= turnEndsAt`, it dispatches timeout first and then handles the message only if the turn still belongs to that seat. The timeout action does not name a card. The reducer chooses the pass or the lowest single. Skills do not move `turnEndsAt`.

`project(state, seat)` is the only seat snapshot the server serializes. It includes that seat's hand, that seat's own leftover cards after a hand, the public trick, public scores as numbers, and the public log. It omits every other hand and every other leftover. A Peek result is a separate frame to the requesting socket only. It is not stored on the room and not broadcast.

Hidden hand cards leave the server only in that Peek frame. Cards already in the current trick are public table state because they were played. The public log may name cards that are in the current trick. It must not name cards still in a hand, including cards exchanged by Shift or Swap. Chat is its own frame (`nickname`, `text`) and the server never copies a hand into it. The log keeps the last 12 lines.

### Identity and economy

- Profile id is a canonical UUID (`8-4-4-4-12` hex). The server creates the row on first sight: **100 gold**, 0 XP, 0 wins. A later hello or join may change the nickname. It must not reset gold, XP, or wins.
- Nickname is 2–16 characters, letters, numbers, and single spaces. It must not start or end with a space. Nicknames are unique inside a room, case-insensitive. Gold is stored on the profile id.
- While a profile is seated, the seat's gold, XP, and wins are authoritative. The server writes them to SQLite after every accepted action that changes them. A reconnect rebinds the socket and must not reload SQLite over the seat.
- Level is `1 + floor(xp / 100)`. It is not stored.
- Gold and XP never go below 0. There is no gold cap. A winner is still paid the full point total when a loser is floored. Points are not a transfer; the +10 on a win is minted. Score lines report the raw points and the applied gold and XP deltas.

### Rooms

- Code: 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`. The server draws again on collision.
- `create` rejects a mode other than `classic` or `big25`, and a timer other than 10, 20, or 30 seconds.
- Exactly four seats. The creator is the host (seat 0). If the host leaves before a hand, the lowest occupied seat becomes host. The host has no extra move.
- Both modes use the ladder below. Classic rejects every skill.
- `turnEndsAt` is `now + timerSeconds * 1000` whenever the turn seat changes. It is the only clock that matters.
- Phase is `lobby`, `playing`, or `between`.
- All four seats occupied and all four Ready starts the deal at once. Ready toggles until then. Ready during `playing` is ignored. A deal whose deck is not exactly the 52 unique cards is rejected and the table stays unready.
- Join during `playing` is rejected. A fifth player is rejected. An unknown code is rejected. An invalid nickname or profile id is rejected and takes no seat.
- One profile occupies one seat. A second socket for that profile in that room rebinds the seat and closes the old socket.
- Lobby or between disconnect frees the seat immediately. Disconnect during `playing` keeps the seat, marks it disconnected, and the timer still runs. Disconnected seats are not skipped. Reconnect with the same profile id restores that seat and that hand.
- Explicit leave matches disconnect: frees the seat in lobby or between, holds it during a hand.
- When the hand ends: scores are computed, secret hands move to per-seat leftovers, phase becomes `between`, turn and trick clear, skills reset, Ready clears, disconnected seats are removed. Survivors must Ready again. A new deal needs four occupied seats and clears leftovers, winner, and scores.
- If every seat is empty, the room is deleted. If a hand is in progress and every socket is gone, the room is deleted after 2 minutes.
- Room chat: trimmed to 200 characters, empty rejected, 5 messages per profile per rolling 10 seconds. Chat is not written to SQLite.

### Normative card rules

**Pack.** 52 cards, 13 each. Deal order is fixed: deck slots 0–12 to seat 0, 13–25 to seat 1, 26–38 to seat 2, 39–51 to seat 3.

**Rank outside straights.** `3 < 4 < 5 < 6 < 7 < 8 < 9 < 10 < J < Q < K < A < 2`.

**Suits.** `♦ < ♣ < ♥ < ♠`.

**Lowest card** is `3♦`. **Highest card** is `2♠`.

**Legal plays are 1, 2, or 5 cards.** The card ids must all be in the actor's hand, with no duplicates. No standalone triple, no two pair, no four cards without a kicker. Identify five-card plays in this order: four of a kind, full house, straight flush, flush, straight. Anything else is illegal.

| Kind | Shape | Comparison key, high to low |
| --- | --- | --- |
| Single | one card | rank, then suit |
| Pair | two of the same rank | rank, then the higher suit in the pair |
| Straight | five consecutive ranks, mixed suits allowed | top rank, then the suit of that top card |
| Flush | five of one suit, not a straight | suit, then ranks from the top using the non-straight order (2 high) |
| Full house | three of one rank and two of another | the triple's rank (2 high). The pair is ignored |
| Four of a kind | four of one rank plus any kicker | the quad's rank (2 high). The kicker is ignored |
| Straight flush | straight and flush | the straight key. The top card's suit is the flush suit |

Five-card categories, low to high: straight, flush, full house, four of a kind, straight flush. A higher category beats any lower category, even when the lower category has higher ranks. Inside one category the key decides. Equal keys do not beat.

A single beats only a single. A pair beats only a pair. You may pass a trick you could beat. A pass on the lead, including the opening lead, is rejected.

Normative comparisons:

- `2♦` beats `A♠`. `3♣` beats `3♦`.
- `9♠ 9♦` beats `9♥ 9♣` because the spade is the higher suit in the pair.
- `♦ 2, 4, 6, 8, 10` beats `♦ A, K, Q, J, 9` because the two is the top flush rank. Neither set is a straight.
- `♠ 3, 5, 7, 9, J` beats `♥ A, K, Q, J, 9` because a higher suit wins a flush before ranks do. Neither set is a straight.
- Full house of twos beats a full house of aces.
- Four twos beats four aces.
- Straight flush `A-2-3-4-5` of diamonds beats four aces plus any kicker, and loses to straight flush `2-3-4-5-6` of clubs.

**Straights.** `2` ranks below `3`. `A` is high in `A-K-Q-J-10` and low in `A-2-3-4-5`. `A` cannot sit in the middle, so `K-A-2-3-4` is not a straight. `A-2-3-4-5` is the lowest straight; its top card is the `5`. `2-3-4-5-6` is the next; its top is the `6`. The highest straight is `A-K-Q-J-10`. The same top-card rule applies to straight flushes.

**Opening.** The seat that was dealt `3♦` leads. The first play may be any legal single, pair, or five-card combination that includes `3♦`. Skills are illegal until that play has been made, so `3♦` cannot be moved off the leader before the opening.

**Trick.** After a play, the other three must answer. Three passes clear the trick. The player who played it leads anything legal. A new lead is not a new opening; `3♦` is required only on the first play of the hand.

**Timeout.** The server dispatches timeout and the reducer resolves it. On a follow, timeout is a pass and increments the same pass count as a manual pass. On the lead, including the opening lead, the reducer plays that seat's lowest legal single (lowest rank, then lowest suit). On the opening lead that card is `3♦`, because nothing ranks lower and diamonds are the lowest suit.

**Finish.** Any legal play that empties the hand wins, including a lone `2♠`. A ban on finishing with `2♠` deadlocks a leader whose last card is `2♠`. The deuce pressure is the score, not a stuck turn.

**Scoring, applied once when the hand ends.**

- A leftover card that is not a deuce is 1 point.
- A leftover `2♦`, `2♣`, or `2♥` is 3 points.
- A leftover `2♠` is 5 points (3 for a deuce, plus 2).
- The winner gains `10 + the sum of the other three point totals` gold, gains 20 XP, and gains 1 win.
- Each loser loses their own point total in gold, and loses 2 XP per leftover deuce. `2♠` counts as one deuce for XP, not as two.
- Floors: gold and XP stop at 0. The winner's payment does not shrink when a loser is floored.
- Each public score line is `{ seat, nickname, cardsLeft, deuces, points, goldDelta, xpDelta, winner }`. `goldDelta` and `xpDelta` are the applied changes. The seat view also includes `yourLeftover`, the viewer's own leftover cards, and no one else's.

### Skills

Legal only in `big25`, only during `playing`, only on your turn, only after the opening play, only once each per hand, and only if that seat's gold covers the price. A skill does not end the turn and does not refresh the clock. A player who can pay may use all three on the same turn.

These attempts fail closed (gold, hands, and skill flags unchanged): wrong mode, phase is not `playing`, before the opening play, out of turn, that skill already used, cannot pay, target is yourself, target seat empty, target hand empty, offered card not in your hand, Shift target not currently in another hand.

- **Peek, 15 gold.** Name another occupied seat. The server sends `{ type: "peek", targetSeat, hand }` to the acting socket only. The public log says who looked at whom and does not list cards.
- **Swap, 25 gold.** The client names one of its cards and another occupied seat. The server draws one card uniformly from that hand and passes it in as `takenCardId`. The reducer swaps the two cards. The public log does not name them. Both players learn the result only from their own next hand.
- **Shift, 40 gold.** Choose one of your cards and name another card that is currently in someone else's hand. The reducer swaps those two cards. The pack stays unique because the cards exchange owners. The public log does not name them.

The launch anecdote (a last card, the three of diamonds, becomes the two of spades) describes the exchange, not a second opening rule. Under the opening rule above, `3♦` has already been played before any skill is legal, so it is not a Shift target after the opening. A last card can still be exchanged for `2♠` when someone else still holds `2♠`.

### Socket frames

Client to server: `hello`, `create`, `join`, `ready`, `play`, `pass`, `peek`, `swap`, `shift`, `leave`, `chat`.

Server to one socket: `hello` (profile + leaderboard), `state` (seat view), `peek` (hand), `error`.

Seat view fields: `code`, `mode`, `timerSeconds`, `phase`, `host`, `you`, `seats` (`nickname`, `level`, `connected`, `ready`, `cardCount`, or null), `yourHand`, `yourLeftover`, `yourGold`, `yourXp`, `yourSkills` (`peek`, `swap`, `shift` used flags), `turn`, `turnEndsAt`, `trick` (`seat`, `cards`) or null, `openingDone`, `log`, `winner`, `scores`.

`GET /leaderboard` returns the top 20 profiles by wins, then gold: nickname, wins, gold, level. `GET /health` returns ok.

## Consequences

- Rules bugs are fixed in `shared` and covered by Vitest. The server test checks fan-out: after the deal, a socket's messages do not contain another seat's card ids, and a Peek frame is absent from the other three sockets.
- Restarting the process drops rooms and keeps gold, XP, and wins.
- A copied profile id is a copied purse. That is acceptable for a casual table with no passwords.
- House numbers (starting gold, skill prices, deuce points, the +10 / +20 payout) are reconstructions. Changing them means editing this ADR first.

## Review

Reviewed against the plan checklist before any game code. Two draft holes failed the checklist and were closed in the Decision section above. Status moved to Accepted only after that.

| Check | Result |
| --- | --- |
| Hidden cards leave the server only in a Peek frame to the requester | Pass, after amendment. The draft copied every leftover hand onto the public score. That gave every socket another player's cards at the end of the hand. The score is now counts and points. `yourLeftover` is the viewer's own cards. Played trick cards stay public, which is the table, not a hidden hand. |
| Shift, Swap, and Peek need no new rule during implementation | Pass, after amendment. Swap's drawn card is an action input so the reducer stays pure, and a stale id fails closed. The clock does not refresh on a skill. The launch anecdote does not override the opening rule: `3♦` is played before skills exist, and Shift remains "exchange a held card for a named held card." |
| Triples, low straights, the `2♠` finish, and gold prices are explicit | Pass. No standalone triple in either mode. `A-2-3-4-5` and `2-3-4-5-6` are the two lowest straights. A lone `2♠` may win. Prices are 15 / 25 / 40 from a 100 gold start. `2♠` is 5 points and one deuce of XP. The first flush examples used straight-flush sets and were replaced with gapped suits so they illustrate flush comparison only. |
| Classic disables skills and keeps the ladder | Pass. |
| Timeout, disconnect, Ready, and the opening `3♦` have one outcome | Pass, after amendment. A follow timeout is the same pass as a button. A lead timeout is the lowest single, chosen by the reducer, and on the opening lead that is `3♦`. The opening play itself may be any legal combination that contains `3♦`. Disconnected seats are not skipped. Lobby disconnect frees the seat; a mid-hand disconnect holds it; round end drops it. Ready toggles, and only four occupied ready seats deal. |
| Gold and XP cannot go negative, and skills fail closed | Pass. Applied deltas floor at 0. The winner is still paid in full. The fail-closed list is in Skills. |
| The reducer is the only place a play is accepted | Pass. The server may only supply `now`, a deck, a drawn Swap card, and the decision that the clock expired. |
| No payments and no Viwawa assets | Pass. UI copy must not use that name, that logo, or those avatars. |
