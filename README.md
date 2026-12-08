# Token Launch Radar

![make.fun](https://make.fun/badge/token-radar-01.svg)
![rank](https://make.fun/badge/token-radar-01/muhammadfouronetwo-cell/makefun-token-radar/rank.svg)
![reward](https://make.fun/badge/token-radar-01/muhammadfouronetwo-cell/makefun-token-radar/reward.svg)

Entry for the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01).

The radar reads the sealed DefiLlama snapshot and ranks 192 pre-token protocols by an implied launch value built only from the snapshot's own figures:

```
implied value = TVL × category multiple × momentum (7-day TVL change) × maturity (time run with no token) × chain breadth
```

- **Category multiple** — the median market-cap-to-TVL ratio of the protocols in that category whose token already trades, so each pre-token protocol is priced the way the market priced its launched peers.
- **Momentum** — moves the value between 0.80× and 1.30× from the protocol's 7-day TVL change.
- **Maturity** — between 0.85× and 1.15× from how long the protocol has run with no token recorded.
- **Chain breadth** — up to +15% for multi-chain protocols.

The board carries all 40 watchlist protocols (TVL at or above $50M, no token recorded, not a wrapped or staked product) and fills to 192 rows with the strongest pre-token protocols below that floor — the floor is where the house's reading started, not where this radar stops. Every row carries a concrete farm plan with working capital, steps, cost and duration.

## Layout

- `main.ts` — entrypoint: reads `/input/snapshot.json`, writes `/output/board.json`, the dashboard data, copies `dashboard/` and `screenshots/`, and writes `/output/dossier.json`.
- `lib/model.ts` — the value model and farm-plan builder.
- `dashboard/` — the static dashboard (board, per-protocol detail view, filters, sorting); renders offline from the generated `data.js`.
- `screenshots/` — the board, a protocol detail view, and a filtered view.
- `vendor/makefun-board.ts` — the vendored make.fun dossier library.

## Run locally

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22.18 or later, standard library only.
