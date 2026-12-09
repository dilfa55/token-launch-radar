# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/dilfa55/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/dilfa55/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Launch Radar ranks the pre-token protocols of the sealed DefiLlama snapshot by fitted implied value — what a token would be worth if the market priced the protocol like its live-token peers — and gives every protocol a concrete farm plan with costs and times.

## The model (radar-2-fitted)

The value is fitted from the snapshot itself, at run time, not chosen by hand:

1. **Size curve.** An ordinary least-squares fit of ln(market cap) on ln(TVL) over the snapshot's 119 live-token protocols (CEX excluded): `ln(mcap) = 7.788132 + 0.472076 x ln(TVL)`. Big protocols trade at a much smaller multiple of TVL than small ones, so a flat multiple would overvalue the giants.
2. **Category peer factor.** For each category, the median of its live peers' market cap against the curve, shrunk toward 1 with weight n / (n + 4) and clamped to [0.25, 4].
3. **Growth.** Seven-day TVL change, clamped to [-50, 100]%, multiplier `1 + growth / 100 x 0.5`.
4. **Maturity.** `0.6 + min(age_days, 1095) / 1095 x 0.4`; age is the days since DefiLlama first listed the protocol.

`implied = round(size_base x category_factor x growth_mult x maturity_mult)`

Validated, not just fitted: a deterministic 5-fold held-out check over the same 119 live-token protocols gives a median absolute log error of **1.21** for this model against **1.602** for a flat 0.25 x TVL baseline.

**Rank ranges by bootstrap.** The curve and the peer factors are refitted on 40 resamples (drawn with replacement, seeded, so two runs agree) of the live-token peers, and every row is rescored under each refit. Each row carries its rank's 10th-to-90th percentile across the refits: a narrow range holds its place whatever the peer sample, a wide one says the peers do not pin it down. The detail view of every protocol shows its range.

## The board

- **178 rows**: all 40 watchlist protocols (TVL >= $50M, no token on record) plus 138 rankable pre-token protocols below the floor.
- **Live-token protocols are set aside** with their market caps shown — they are the peers the curve is fitted on, never mixed into the ranking.
- **Farm plans**: six steps each, derived from the protocol's own record — its category sets the action, its TVL sets the capital ($50–$250), its age sets the hold (30–60 days), its chain sets the gas.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node 22+, standard library only, no network. The program reads the sealed snapshot, writes `board.json` + `data.js`, copies `dashboard/` and `screenshots/` to the output, and writes `dossier.json` with the vendored make.fun library. Both runs write the same bytes.

## The dashboard

`dashboard/` is a static page with no network: a sortable, filterable board with a watchlist badge and filter, a detail view per protocol (the model's own inputs, recomputed in the page and checked against `board.json`), a live-token view, and the fitted model with its held-out validation and peer-factor table. The three screenshots under `screenshots/` are real renders of this dashboard: the board, a protocol detail, and a filtered view.

Implied values are this entry's model. They are not a price, a prediction of a launch, or financial advice.
