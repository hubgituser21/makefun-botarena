# makefun-botarena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/hubgituser21/makefun-botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/hubgituser21/makefun-botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena: sealed-bid delivery duels between autonomous bots. Same seed, same duel, every loss explained.

![The arena: both envelopes open on order 22 of game 2, with the lead after every order below](screenshots/01-arena.png)

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in desktop Chrome. There is nothing to install or build: `game/` is plain HTML, CSS and
JavaScript modules, and any static file server can serve it. (Chrome does not load modules from a page opened by
double-click.) The app uses no library, no external font and no network request.

## The duel

- 30 delivery orders, each of 1 to 5 capacity units with a price ceiling of 8 to 28 points. Both bots start with 24 units.
- Each bot hands in one hidden whole-number bid, or passes. A unit costs 3 points.
- A bid is valid only above 3 × size, not above the ceiling, and with enough capacity left.
- The lowest valid bid wins. **Seat 1 wins equal bids.** With no valid bid, nobody gets the order.
- The winner spends the capacity and earns its bid minus the cost.
- The same 30 orders are played twice with the seats swapped, each bot starting again with 24 units. The higher total wins;
  equal totals are a draw.

## The bots

Ten built-in bots, all deterministic, each with its own postage stamp in the app:

| Bot | How it plays |
|---|---|
| Sprint | Volume: bids low on almost everything |
| Marge | Margin: waits for good orders and asks nearly full price |
| Taktik v1 | Adapts: the scarcer its capacity per order left, the pickier |
| Taktik v2 | As v1, but asks more, and undercuts on the richest orders |
| Zufall-fix | Seeded chance: any price from just above cost to the ceiling |
| Kolibri | Small parcels: big ones only once it has capacity to spare |
| Geduld | Patience: only bargains early, then the last 14 orders |
| Konter | Undercuts: expects bids at 60% of the room and goes one lower |
| Pendel | Swings: cheap on one order, dear on the next |
| Kalkül | Calculates: bids only if an order pays more than its units would later |

"Room" is the ceiling minus the cost: the most an order can earn.

## The screens

| Screen | What it does |
|---|---|
| Arena | Pick two bots and a seed, then play, pause and step. Both envelopes open together. The timeline shows who led after each of the 60 orders. |
| Replay | Reopen a duel from its seed, jump to any order, and read why it was won or lost and which bids would have won it instead. "Next loss" walks through a bot's losses. |
| Leaderboard | Round-robin of the built-in bots with league points, average score and wins against every other bot. Click a result to replay it. |
| Versions | Two versions of a bot against the same three rivals on the same seeds: the average, the change against each rival, and every order that went up or down. Click a result to replay it. |
| Developer | The bot interface, an editor for your own bot, and JSON export and import of duel logs. |

Keys: `1` to `5` switch screens, `Space` plays, the arrow keys step, `Home` and `End` jump.

## The bot interface

A bot is one function. It returns a whole number, or `null` to pass.

```js
function bid({ size, maxPrice, capacityLeft, ordersLeft }, random) {
  const cost = 3 * size;
  if (size > capacityLeft) return null;
  const room = maxPrice - cost;
  if (room < 5 * size) return null;
  return cost + Math.ceil(room * 0.6);
}
```

| Field | Meaning |
|---|---|
| `size` | units the order needs, 1 to 5 |
| `maxPrice` | the price ceiling, 8 to 28 |
| `capacityLeft` | your own units left |
| `ordersLeft` | orders left in this game, this one included (30 to 1) |
| `random()` | seeded number from 0 to 1: the same duel always draws the same numbers |

A bot that throws or returns anything else makes an invalid bid, with the reason in the log, and the duel goes on.

## Add a bot

**In the app:** open Developer, edit the code and press *Run duel*. *Save as v1* and *Save as v2* add it to every bot list, so
you can compare two versions of your own bot on the Versions screen. Custom bots run in a worker without clocks,
`Math.random` or network access, and an endless loop is stopped.

**In the source:** add an object with `id`, `name`, `style` and `bid` to `game/src/built-in-bots.js`. It joins every list and
the leaderboard. Its stamp is one line of SVG in the `drawings` list of `game/src/screens.js`; without one it gets the braces that custom bots use.

## Determinism

`playDuel(seed, botA, botB)` in `game/src/duel-engine.js` uses no clock and no `Math.random`. The duel log has one canonical
text, and its 32-bit hash is shown as 8 hex digits. Importing a log deals the orders again from the seed, referees every
recorded bid again and compares the hash; if both bots are built in, they also play the seed again. Replay does the
same for every duel it opens before it shows "verified".

```sh
node tools/check-rules.mjs 1 500   # a second referee checks every rule on seeds 1 to 500
node tools/standings.mjs 20        # the leaderboard and version comparison as text
node tools/capture.mjs             # the four screenshots, from the running app in headless Edge
```

`main.ts` hands the entry in: `MAKEFUN_OUTPUT_DIR=out node main.ts` writes `game/`, `screenshots/` and `dossier.json` to `out/`.

## License

MIT, see [LICENSE](LICENSE). `vendor/makefun-game.ts`, `serve.ts` and the dossier code in `main.ts` come from make.fun's starter kit (MIT).

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
