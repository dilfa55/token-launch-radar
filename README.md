# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/dilfa55/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/dilfa55/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Launch Radar ranks the pre-token protocols of the sealed DefiLlama snapshot by fitted implied value — what a token would be worth if the market priced the protocol like its live-token peers — estimates each protocol's launch odds from the snapshot itself, and gives every protocol a concrete farm plan with costs, times and a budget total.

## The models (radar-4-calibrated)

Both models are fitted from the snapshot itself, at run time, not chosen by hand. No protocol name is special-cased.

**Implied value** — what a token would be worth if it launched:

1. **Robust size curve.** A Huber regression of ln(market cap) on ln(TVL) and ln(1 + chain count) over the snapshot's 119 live-token protocols (CEX excluded): `ln(mcap) = 7.584032 + 0.491916 x ln(TVL) + chain_coef x ln(1 + chains)`. Huber weights down-weight the wild outliers a plain least-squares fit chases. The slope well below 1 says big protocols trade at a much smaller multiple of TVL than small ones, so a flat multiple would overvalue the giants.
2. **Category peer factor.** For each category, the median of its live peers' market cap against the curve, shrunk toward 1 with weight n / (n + 8) and clamped to [0.6, 1.8]. Log-space shrinkage (n / (n + 16)) was re-tested against it on the held-out folds and lost on median error (1.252 vs 1.227), so the linear shrink stayed; both cores are scored in the dashboard's validation table.
3. **Growth.** Seven-day TVL change, clamped to [-50, 100]%, multiplier `1 + growth / 100 x 0.15` — deliberately small, because fitted on the live peers, seven-day growth carries almost no signal about market cap.
4. **Maturity.** `0.9 + min(age_days, 1095) / 1095 x 0.1`; age is the days since DefiLlama first listed the protocol.

`implied = round(size_base x category_factor x growth_mult x maturity_mult)`

**Launch odds** — how likely a token is to exist at all: a ridge logistic regression separating the snapshot's 702 non-CEX protocols into live-token and pre-token on size, age, seven-day growth, chain spread and the category's own shrunk live-token rate. **Expected value = odds x implied**, shown for every row and sortable, because the biggest implied value with poor odds is not the best farm.

Validated, not just fitted: a deterministic 5-fold held-out check (folds by slug order, each fold refitted) gives the value core a median absolute log error of **1.227** against **1.602** for a flat 0.25 x TVL baseline, with the simpler cores' errors stated in the dashboard beside it; the odds model holds out at **AUC 0.712**.

**Rank ranges by bootstrap.** The curve and the peer factors are refitted on 40 resamples (drawn with replacement, seeded, so two runs agree) of the live-token peers, and every row is rescored under each refit. Each row carries its rank's 10th-to-90th percentile across the refits: a narrow range holds its place whatever the peer sample, a wide one says the peers do not pin it down.

## The board

- **198 rows**: all 40 watchlist protocols (TVL >= $50M, no token on record), 138 rankable pre-token protocols below the floor, and 20 above the floor that the watchlist rule left out, flagged rather than hidden. There is no early-row cap.
- **Live-token protocols are set aside** with their market caps and mcap/TVL shown — they are the peers both models are fitted on, never mixed into the ranking.
- **Farm plans**: eight steps each, derived from the protocol's own record — its category sets the action, its TVL and launch odds set the capital ($25–$250), its age sets the hold (30–60 days), its chains set the gas and the second-network step — ending in a budget total of capital at risk, estimated gas and active time, with a stop rule if TVL falls a further 30% or withdrawals pause.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node 22+, standard library only, no network. The program reads the sealed snapshot, writes `board.json` + `data.js`, copies `dashboard/` and `screenshots/` to the output, and writes `dossier.json` with the vendored make.fun library. Both runs write the same bytes.

## The dashboard

`dashboard/` is a static page with no network: a sortable, filterable board (one-click presets, search, category, chain, watchlist-only, CSV export of the filtered board; sort by implied value, launch odds, expected value, TVL, growth or age), a detail view per protocol (both models' inputs, recomputed in the page and checked against `board.json`, a one-input-at-a-time sensitivity check, nearest live-token peers by TVL, the eight-step farm plan), a live-token view, a scatter of TVL against implied value, and the fitted models with their held-out validation tables. The three screenshots under `screenshots/` are real renders of this dashboard: the board, a protocol detail, and a filtered view.

Implied values and launch odds are this entry's models. They are not a price, a prediction of a launch, or financial advice.
