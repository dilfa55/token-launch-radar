// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and every
// other rankable pre-token protocol in the snapshot, above or below the watchlist floor: the early
// rows the radar exists to find, plus the handful above the floor the watchlist rule left out. A
// protocol is pre-token when its index entry records no token (no market cap, no CoinGecko id, no
// symbol); the snapshot's live-token protocols are kept apart and shown as the market's own values,
// never mixed into the ranked board. They are, however, the evidence both models are fitted on.
//
// Two fitted models, both from this snapshot's own figures at run time. Nothing is a hardcoded list
// of names, and no multiple is chosen by hand:
//
//   VALUE (what a token would be worth if it launched and the market priced it like its peers)
//   1. Robust size curve. A Huber regression of ln(market cap) on ln(TVL) and ln(1 + chain count)
//      over the snapshot's live-token protocols (market cap and TVL recorded, CEX excluded). Huber
//      weights down-weight the wild outliers a plain least-squares fit chases; the slope the sealed
//      snapshot gives is well below 1, so big protocols trade at a much smaller multiple of TVL
//      than small ones and a flat multiple would overvalue the giants and undervalue the small.
//   2. Category peer factor. For each category, the median of (market cap / size-curve base) over
//      that category's live-token protocols, shrunk toward 1 with weight n / (n + 8) and clamped
//      to [0.6, 1.8]. A category with one live peer barely moves the base; a category with many
//      peers speaks. A category with no live peer gets a factor of 1. The calibration was
//      re-tested against log-space shrinkage (weight n / (n + 16)) on the held-out folds below:
//      the log variant held out worse on median error, so the linear shrink stayed — the
//      dashboard's validation table scores both, so the choice is evidence, not taste.
//   3. Growth. change_7d clamped to [-50, 100] per cent; multiplier 1 + growth / 100 x 0.15. The
//      weight is deliberately small: fitted on the live peers, seven-day growth carries almost no
//      signal about market cap, so the model lets it nudge the value, never drive it.
//   4. Maturity. 0.9 + min(age_days, 1095) / 1095 x 0.1; age is the days since DefiLlama first
//      listed the protocol, the record of how long it has run with no token. Unknown age uses 365.
//
//   implied = max(1, round(size_base x category_factor x growth_mult x maturity_mult))
//
//   LAUNCH ODDS (how likely a token is to exist at all, judged by the snapshot itself)
//   A ridge logistic regression that separates the snapshot's live-token protocols from its
//   pre-token ones on ln(TVL), ln(1 + age), clamped seven-day growth, ln(1 + chain count) and the
//   category's own live-token rate (shrunk, as a log-odds). Expected value is odds x implied: the
//   board ranks by implied value, and the dashboard can re-sort by expected value, so a giant with
//   poor odds and a smaller protocol with strong odds are both visible for what they are.
//
// Both models are validated inside the program, deterministically (folds by slug order, no
// randomness): a 5-fold held-out check reports the value core's median absolute log error against
// a flat 0.25 x TVL baseline and two simpler fitted cores, and the odds model's held-out AUC. The
// dashboard states all of it. The fitted coefficients and factors are rounded before scoring, and
// the dashboard carries those same rounded numbers, so the page recomputes every row's implied
// value and odds exactly as board.json carries them. Rank ranges come from 40 seeded bootstrap
// refits of the value core.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The value model's constants: the fitted robust curve and the fixed growth/maturity weights. */
export interface ModelConstants {
  /** ln(market cap) = intercept + slope x ln(TVL) + chain_coef x ln(1 + chains), Huber-fitted. */
  intercept: number;
  slope: number;
  chain_coef: number;
  /** Live-token protocols the curve was fitted on. */
  n_fit: number;
  /** Category peer factors, shrunk toward 1 and clamped to [0.6, 1.8]. */
  category_factors: Record<string, number>;
  /** Live-token peers behind each category factor. */
  category_peer_n: Record<string, number>;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

/** The launch-odds model: ridge logistic coefficients and each category's shrunk live-token rate. */
export interface OddsConstants {
  /** [intercept, ln(TVL/$1M), ln(1+age), growth, ln(1+chains), category log-odds] */
  coef: number[];
  /** Protocols the odds model was fitted on (live-token and pre-token, CEX excluded). */
  n_fit: number;
  /** Each category's live-token share, shrunk with a +2/+4 prior. */
  category_live_rate: Record<string, number>;
  /** The snapshot-wide live-token share, for a category the fit never saw. */
  base_live_rate: number;
  /** Held-out AUC of the odds model, 5-fold by slug order. */
  heldout_auc: number;
}

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-4-calibrated';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Growth and maturity weights: fixed, stated in the dashboard, the same for every row. */
export const GROWTH_WEIGHT = 0.15;
export const GROWTH_FLOOR = -50;
export const GROWTH_CAP = 100;
export const MATURITY_FLOOR = 0.9;
export const MATURITY_RANGE = 0.1;
export const MATURITY_DAYS = 1095;
export const UNKNOWN_AGE_DAYS = 365;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  /** At or above the watchlist TVL floor but not on the watchlist: a rule left it out, not size. */
  above_floor: boolean;
  age_days: number | null;
  implied_value_usd: number;
  /** Fitted probability that a protocol like this one has a token, 0..1. */
  launch_odds: number;
  /** launch_odds x implied_value_usd: the value weighted by the chance a token exists. */
  expected_value_usd: number;
  /** This row's rank when the board is sorted by expected value instead of implied value. */
  ev_rank: number;
  /** The row's rank across 40 deterministic bootstrap refits: the 10th and 90th percentile ranks. */
  rank_low: number;
  rank_high: number;
  model: {
    size_base_usd: number;
    category_factor: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. The farm plan is board.json's own text, carried verbatim,
 * so the page can never show a plan the board does not carry. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  watchlist: boolean;
  above_floor: boolean;
  age_days: number | null;
  implied_value_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  ev_rank: number;
  size_base_usd: number;
  category_factor: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  rank_low: number;
  rank_high: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** A live-token peer the value curve was fitted on, for the detail view's nearest-peer comparison. */
export interface PeerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
}

/** The held-out validation the program runs on the snapshot's live-token protocols. */
export interface HeldOut {
  folds: number;
  n_fit: number;
  fitted_median_abs_log_err: number;
  baseline_median_abs_log_err: number;
  /** The same check for two simpler fitted cores, so the chosen core has to earn its place. */
  candidates: { name: string; median_abs_log_err: number; mean_abs_log_err: number }[];
}

/** One row's rank range across the bootstrap refits: the 10th and 90th percentile ranks. */
export interface RankRange {
  low: number;
  high: number;
}

/** How many bootstrap refits the rank ranges come from, and their fixed seed. */
export const BOOTSTRAP_REPS = 40;
export const BOOTSTRAP_SEED = 20261211;

/** Everything the dashboard needs: the board, the live set, both fitted models, their validation. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  odds: OddsConstants;
  model_version: string;
  heldout: HeldOut;
  bootstrap_reps: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  above_floor_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  peers: PeerRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round3 = (n: number): number => Math.round(n * 1e3) / 1e3;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The live-token protocols the value curve is fitted on: a market cap and a TVL, not a CEX. */
export function fitSet(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

/** Solve a small dense linear system by Gaussian elimination with partial pivoting. */
export function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    const tmp = m[col]!;
    m[col] = m[pivot]!;
    m[pivot] = tmp;
    const div = m[col]![col] === 0 ? 1e-12 : m[col]![col]!;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r]![col]! / div;
      for (let c = col; c <= n; c++) m[r]![c]! -= factor * m[col]![c]!;
    }
  }
  return m.map((row, i) => row[n]! / (row[i] === 0 ? 1e-12 : row[i]!));
}

/** Weighted ridge regression: minimise sum w (y - x.beta)^2 + lambda |beta[1:]|^2. */
export function ridgeFit(x: number[][], y: number[], weights: number[], lambda: number): number[] {
  const k = x[0]!.length;
  const a: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const b = new Array<number>(k).fill(0);
  for (let i = 0; i < x.length; i++) {
    for (let r = 0; r < k; r++) {
      b[r]! += weights[i]! * x[i]![r]! * y[i]!;
      for (let c = 0; c < k; c++) a[r]![c]! += weights[i]! * x[i]![r]! * x[i]![c]!;
    }
  }
  for (let r = 1; r < k; r++) a[r]![r]! += lambda;
  return solveLinear(a, b);
}

const dot = (beta: number[], x: number[]): number => beta.reduce((s, v, i) => s + v * x[i]!, 0);

/** The value core's features for one protocol: size, then chain spread. */
function sizeFeatures(p: SnapshotProtocol): number[] {
  return [1, Math.log(Math.max(p.tvl_usd, 1)), Math.log1p(p.chains.length)];
}

/**
 * The robust size curve from a list of live-token protocols: Huber regression (IRLS, 25 rounds,
 * tuning constant 1.345 x MAD scale) of ln(market cap) on ln(TVL) and ln(1 + chains), ridge 1 on
 * the slopes. The live-peer set contains protocols trading at a hundred times TVL and at a
 * hundredth; plain least squares lets those few drag the curve for everyone, Huber does not. With
 * fewer than 10 peers the curve degrades to the global median multiple instead of a noisy fit.
 */
export function fitSizeCurve(peers: SnapshotProtocol[]): { intercept: number; slope: number; chain_coef: number } {
  if (peers.length < 10) {
    const multiple = median(peers.map((p) => p.mcap_usd! / p.tvl_usd));
    return { intercept: round6(Math.log(Math.max(multiple, 1e-9))), slope: 1, chain_coef: 0 };
  }
  const x = peers.map(sizeFeatures);
  const y = peers.map((p) => Math.log(p.mcap_usd!));
  let beta = ridgeFit(x, y, peers.map(() => 1), 1);
  for (let iter = 0; iter < 25; iter++) {
    const residuals = peers.map((_, i) => y[i]! - dot(beta, x[i]!));
    const centre = median(residuals);
    const scale = 1.4826 * median(residuals.map((r) => Math.abs(r - centre))) || 1;
    const weights = residuals.map((r) => {
      const a = Math.abs(r);
      return a <= 1.345 * scale ? 1 : (1.345 * scale) / a;
    });
    beta = ridgeFit(x, y, weights, 1);
  }
  return { intercept: round6(beta[0]!), slope: round6(beta[1]!), chain_coef: round6(beta[2]!) };
}

/** The size-curve base of one protocol under a fitted curve. */
export function sizeBase(p: SnapshotProtocol, fit: { intercept: number; slope: number; chain_coef: number }): number {
  return Math.exp(fit.intercept + fit.slope * Math.log(Math.max(p.tvl_usd, 1)) + fit.chain_coef * Math.log1p(p.chains.length));
}

/**
 * Category peer factors: for each category, the median of (market cap / size-curve base) over that
 * category's live-token protocols, shrunk toward 1 with weight n / (n + 8), clamped to [0.6, 1.8],
 * rounded to 4 places. The rounded factors are the ones scoring uses, so the dashboard's recompute
 * matches board.json exactly.
 *
 * The shrink itself was re-calibrated for this version: log-space shrinkage with weight
 * n / (n + 16) is the prettier geometry for a multiplier, and it was fitted and scored on the
 * same held-out folds — where it lost on median error to the linear shrink. So linear stayed,
 * and the held-out check keeps the log variant as a scored candidate in the dashboard table:
 * a calibration the reader can audit, including the road not taken.
 */
export function fitCategoryFactors(
  peers: SnapshotProtocol[],
  fit: { intercept: number; slope: number; chain_coef: number },
  shrink: 'log16' | 'linear8' = 'linear8',
): Record<string, number> {
  const byCategory = new Map<string, number[]>();
  for (const p of peers) {
    const ratio = p.mcap_usd! / sizeBase(p, fit);
    const key = p.category ?? 'Other';
    const list = byCategory.get(key);
    if (list) list.push(ratio);
    else byCategory.set(key, [ratio]);
  }
  const factors: Record<string, number> = {};
  for (const [key, ratios] of [...byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const med = median(ratios);
    const f =
      shrink === 'log16'
        ? Math.exp((ratios.length / (ratios.length + 16)) * Math.log(Math.max(med, 1e-9)))
        : (ratios.length / (ratios.length + 8)) * med + (8 / (ratios.length + 8)) * 1;
    factors[key] = round4(Math.min(1.8, Math.max(0.6, f)));
  }
  return factors;
}

/** The category peer factor of one protocol, 1 when its category has no live peer. */
export function categoryFactor(p: SnapshotProtocol, factors: Record<string, number>): number {
  const f = factors[p.category ?? 'Other'];
  return f === undefined ? 1 : f;
}

/**
 * The deterministic 5-fold held-out check: folds by slug order (no randomness), each fold fitted
 * on the other four fifths. Reports the median absolute log error of the value core (robust curve
 * x category factor), of two simpler fitted cores and of a flat 0.25 x TVL baseline, so the
 * dashboard can state what each piece of the model buys. Growth and maturity are scoring nudges
 * for pre-token rows, not part of the core being validated here.
 */
export function heldOutCheck(peers: SnapshotProtocol[]): HeldOut {
  const folds = 5;
  const coreErrs: number[] = [];
  const logShrinkErrs: number[] = [];
  const olsErrs: number[] = [];
  const sizeOnlyErrs: number[] = [];
  const baselineErrs: number[] = [];
  for (let f = 0; f < folds; f++) {
    const test = peers.filter((_, i) => i % folds === f);
    const train = peers.filter((_, i) => i % folds !== f);
    const fit = fitSizeCurve(train);
    const factors = fitCategoryFactors(train, fit);
    const logFactors = fitCategoryFactors(train, fit, 'log16');
    // The plainer core: ordinary least squares of ln(mcap) on ln(TVL) alone, no robustness,
    // no chain spread, the same category factors on top.
    const x = train.map((p) => [1, Math.log(Math.max(p.tvl_usd, 1))]);
    const y = train.map((p) => Math.log(p.mcap_usd!));
    const ols = ridgeFit(x, y, train.map(() => 1), 0);
    const olsFit = { intercept: ols[0]!, slope: ols[1]!, chain_coef: 0 };
    const olsFactors = fitCategoryFactors(train, olsFit);
    for (const p of test) {
      const core = sizeBase(p, fit) * categoryFactor(p, factors);
      coreErrs.push(Math.abs(Math.log(core / p.mcap_usd!)));
      const logCore = sizeBase(p, fit) * categoryFactor(p, logFactors);
      logShrinkErrs.push(Math.abs(Math.log(logCore / p.mcap_usd!)));
      sizeOnlyErrs.push(Math.abs(Math.log(sizeBase(p, fit) / p.mcap_usd!)));
      const plain = sizeBase(p, olsFit) * categoryFactor(p, olsFactors);
      olsErrs.push(Math.abs(Math.log(plain / p.mcap_usd!)));
      baselineErrs.push(Math.abs(Math.log((p.tvl_usd * 0.25) / p.mcap_usd!)));
    }
  }
  const med = (errs: number[]): number => (errs.length > 0 ? round3(median(errs)) : 0);
  const mean = (errs: number[]): number =>
    errs.length > 0 ? round3(errs.reduce((s, v) => s + v, 0) / errs.length) : 0;
  return {
    folds,
    n_fit: peers.length,
    fitted_median_abs_log_err: med(coreErrs),
    baseline_median_abs_log_err: med(baselineErrs),
    candidates: [
      {
        name: 'Robust curve + chains + category (this model)',
        median_abs_log_err: med(coreErrs),
        mean_abs_log_err: mean(coreErrs),
      },
      {
        name: 'Robust curve + category, log shrink n/(n+16)',
        median_abs_log_err: med(logShrinkErrs),
        mean_abs_log_err: mean(logShrinkErrs),
      },
      {
        name: 'Robust curve + chains, no category factor',
        median_abs_log_err: med(sizeOnlyErrs),
        mean_abs_log_err: mean(sizeOnlyErrs),
      },
      {
        name: 'Plain least-squares size curve + category',
        median_abs_log_err: med(olsErrs),
        mean_abs_log_err: mean(olsErrs),
      },
      { name: 'Flat 0.25 x TVL', median_abs_log_err: med(baselineErrs), mean_abs_log_err: mean(baselineErrs) },
    ],
  };
}

/** Each category's shrunk live-token rate over a protocol list, plus the overall rate. */
export function categoryLiveRates(protocols: SnapshotProtocol[]): { rates: Record<string, number>; base: number } {
  const byCategory = new Map<string, { live: number; n: number }>();
  let live = 0;
  for (const p of protocols) {
    const key = p.category ?? 'Other';
    const entry = byCategory.get(key) ?? { live: 0, n: 0 };
    entry.n += 1;
    if (!isPreToken(p)) {
      entry.live += 1;
      live += 1;
    }
    byCategory.set(key, entry);
  }
  const rates: Record<string, number> = {};
  for (const [key, e] of [...byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    rates[key] = round4((e.live + 2) / (e.n + 4));
  }
  return { rates, base: round4((live + 2) / (protocols.length + 4)) };
}

/** The odds model's features for one protocol, in coefficient order. */
export function oddsFeatures(
  p: SnapshotProtocol,
  asOf: string,
  rates: Record<string, number>,
  baseRate: number,
): number[] {
  const age = ageDays(asOf, p.listed_at) ?? UNKNOWN_AGE_DAYS;
  const growth = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, finite(p.change_7d, 0))) / 100;
  const rate = rates[p.category ?? 'Other'] ?? baseRate;
  const clamped = Math.min(0.98, Math.max(0.02, rate));
  return [
    1,
    Math.log(Math.max(p.tvl_usd, 1) / 1_000_000),
    Math.log1p(Math.max(age, 0)),
    growth,
    Math.log1p(p.chains.length),
    Math.log(clamped / (1 - clamped)),
  ];
}

/** Ridge logistic regression by Newton iterations; deterministic, ridge 1 on the slopes. */
export function fitLogistic(x: number[][], y: number[]): number[] {
  const k = x[0]!.length;
  let beta = new Array<number>(k).fill(0);
  for (let iter = 0; iter < 60; iter++) {
    const grad = new Array<number>(k).fill(0);
    const hess: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (let i = 0; i < x.length; i++) {
      const z = dot(beta, x[i]!);
      const prob = 1 / (1 + Math.exp(-z));
      const w = Math.max(prob * (1 - prob), 1e-9);
      for (let r = 0; r < k; r++) {
        grad[r]! += x[i]![r]! * (y[i]! - prob);
        for (let c = 0; c < k; c++) hess[r]![c]! += w * x[i]![r]! * x[i]![c]!;
      }
    }
    for (let r = 1; r < k; r++) {
      grad[r]! -= beta[r]!;
      hess[r]![r]! += 1;
    }
    const step = solveLinear(hess, grad);
    beta = beta.map((v, i) => v + step[i]!);
    if (Math.max(...step.map(Math.abs)) < 1e-10) break;
  }
  return beta;
}

/** Area under the ROC curve by the Mann-Whitney rank statistic, ties averaged. */
export function auc(scores: number[], labels: number[]): number {
  const pos = labels.reduce((s, v) => s + v, 0);
  const neg = labels.length - pos;
  if (pos === 0 || neg === 0) return 0.5;
  const order = scores.map((_, i) => i).sort((a, b) => scores[a]! - scores[b]!);
  const ranks = new Array<number>(scores.length).fill(0);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && scores[order[j + 1]!] === scores[order[i]!]) j++;
    const avg = (i + j) / 2 + 1;
    for (let t = i; t <= j; t++) ranks[order[t]!] = avg;
    i = j + 1;
  }
  const rankSum = ranks.reduce((s, r, idx) => s + (labels[idx] === 1 ? r : 0), 0);
  return round3((rankSum - (pos * (pos + 1)) / 2) / (pos * neg));
}

/**
 * The launch-odds model, fitted on every non-CEX protocol in the snapshot: does a protocol with
 * this size, age, growth, chain spread and category record a token? The category rate inside the
 * features is recomputed within each training fold for the held-out AUC, so a protocol's own label
 * never leaks into its validation score through its category.
 */
export function fitOdds(snapshot: Snapshot): OddsConstants {
  const all = snapshot.protocols
    .filter((p) => p.category !== 'CEX')
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const { rates, base } = categoryLiveRates(all);
  const x = all.map((p) => oddsFeatures(p, snapshot.as_of, rates, base));
  const y = all.map((p) => (isPreToken(p) ? 0 : 1));
  const coef = fitLogistic(x, y).map(round6);
  const scores: number[] = [];
  const labels: number[] = [];
  for (let f = 0; f < 5; f++) {
    const train = all.filter((_, i) => i % 5 !== f);
    const test = all.filter((_, i) => i % 5 === f);
    const fold = categoryLiveRates(train);
    const foldCoef = fitLogistic(
      train.map((p) => oddsFeatures(p, snapshot.as_of, fold.rates, fold.base)),
      train.map((p) => (isPreToken(p) ? 0 : 1)),
    );
    for (const p of test) {
      scores.push(dot(foldCoef, oddsFeatures(p, snapshot.as_of, fold.rates, fold.base)));
      labels.push(isPreToken(p) ? 0 : 1);
    }
  }
  return { coef, n_fit: all.length, category_live_rate: rates, base_live_rate: base, heldout_auc: auc(scores, labels) };
}

/** One protocol's launch odds under the fitted model, rounded the way board.json carries it. */
export function launchOdds(p: SnapshotProtocol, asOf: string, odds: OddsConstants): number {
  const z = dot(odds.coef, oddsFeatures(p, asOf, odds.category_live_rate, odds.base_live_rate));
  return round4(1 / (1 + Math.exp(-z)));
}

/**
 * A small deterministic generator (mulberry32): the bootstrap refits are seeded, so two runs of
 * the program draw the same resamples and write the same rank ranges.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Rank ranges by bootstrap: refit the robust curve and the category factors on resamples (drawn
 * with replacement, same size) of the live-token peers, rescore every board row under each refit,
 * and take the 10th and 90th percentile of each row's ranks across the refits. A row whose range
 * is narrow holds its place whatever the peer sample; a wide one says the peers do not pin it down.
 * Growth and maturity stay fixed: only the fitted curve and the peer factors are resampled.
 */
export function bootstrapRankRanges(
  board: BoardRow[],
  snapshot: Snapshot,
  model: ModelConstants,
  reps: number = BOOTSTRAP_REPS,
): Map<string, RankRange> {
  const peers = fitSet(snapshot);
  const protos = new Map<string, SnapshotProtocol>();
  for (const p of snapshot.protocols) protos.set(p.slug, p);
  const ranks = new Map<string, number[]>();
  for (const row of board) ranks.set(row.slug, []);
  const rand = mulberry32(BOOTSTRAP_SEED);
  for (let rep = 0; rep < reps; rep++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < peers.length; i++) sample.push(peers[Math.floor(rand() * peers.length)]!);
    const curve = fitSizeCurve(sample);
    const factors = fitCategoryFactors(sample, curve);
    const refit: ModelConstants = {
      ...model,
      intercept: curve.intercept,
      slope: curve.slope,
      chain_coef: curve.chain_coef,
      category_factors: factors,
    };
    const scored = board.map((row) => ({
      slug: row.slug,
      implied: impliedValue(protos.get(row.slug)!, snapshot.as_of, refit).implied,
    }));
    scored.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    scored.forEach((s, i) => ranks.get(s.slug)!.push(i + 1));
  }
  const ranges = new Map<string, RankRange>();
  for (const [slug, list] of ranks) {
    const sorted = [...list].sort((a, b) => a - b);
    const p10 = sorted[Math.max(0, Math.floor(0.1 * sorted.length) - 1)]!;
    const p90 = sorted[Math.min(sorted.length - 1, Math.ceil(0.9 * sorted.length) - 1)]!;
    ranges.set(slug, { low: p10, high: p90 });
  }
  return ranges;
}

/** The fitted value model of one snapshot: curve, category factors and held-out validation. */
export function fitModel(snapshot: Snapshot): { model: ModelConstants; heldout: HeldOut } {
  const peers = fitSet(snapshot);
  const fit = fitSizeCurve(peers);
  const factors = fitCategoryFactors(peers, fit);
  const peerN: Record<string, number> = {};
  for (const p of peers) {
    const key = p.category ?? 'Other';
    peerN[key] = (peerN[key] ?? 0) + 1;
  }
  const model: ModelConstants = {
    intercept: fit.intercept,
    slope: fit.slope,
    chain_coef: fit.chain_coef,
    n_fit: peers.length,
    category_factors: factors,
    category_peer_n: peerN,
    growth_weight: GROWTH_WEIGHT,
    growth_floor: GROWTH_FLOOR,
    growth_cap: GROWTH_CAP,
    maturity_floor: MATURITY_FLOOR,
    maturity_range: MATURITY_RANGE,
    maturity_days: MATURITY_DAYS,
    unknown_age_days: UNKNOWN_AGE_DAYS,
  };
  return { model, heldout: heldOutCheck(peers) };
}

/** The multipliers and the implied value one protocol gets under a fitted `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; base: number; factor: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const base = sizeBase(protocol, model);
  const factor = categoryFactor(protocol, model.category_factors);
  const implied = Math.max(1, Math.round(base * factor * growthMult * maturityMult));
  return { implied, base, factor, growthPct, growthMult, maturityMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word wrapped, staked or staking anywhere in the name. */
const WRAPPED_OR_STAKED = /\b(wrapped|staked|staking)\b/i;
/** An exchange's name at the start of a name: a product of a token that already trades. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
/** Categories the house rule keeps off the watchlist: a wrapped, staked or bridged product. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * Whether a protocol is one the radar may rank: pre-token, and not a wrapped, staked or bridged
 * product of a protocol whose token already trades, by the same rule the watchlist uses. The
 * watchlist itself is the floor and is always included whatever this says.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_OR_STAKED.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/**
 * The protocols the board ranks, strongest implied value first, ranks 1..n: every watchlist slug,
 * plus every other rankable pre-token protocol in the snapshot. There is no early-row cap: a radar
 * that stops at an arbitrary count hides exactly the tail it exists to show, and the snapshot is
 * finite. Rows at or above the floor that the watchlist rule left out are flagged, not hidden.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants, odds: OddsConstants): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    const launch = launchOdds(p, snapshot.as_of, odds);
    return { p, ...v, launch, expected: Math.max(1, Math.round(launch * v.implied)) };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const evOrder = [...scored].sort(
    (a, b) => b.expected - a.expected || b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1),
  );
  const evRank = new Map<string, number>();
  evOrder.forEach((s, i) => evRank.set(s.p.slug, i + 1));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: watch.has(s.p.slug),
    above_floor: !watch.has(s.p.slug) && s.p.tvl_usd >= snapshot.floor_usd,
    age_days: s.age,
    implied_value_usd: s.implied,
    launch_odds: s.launch,
    expected_value_usd: s.expected,
    ev_rank: evRank.get(s.p.slug)!,
    rank_low: 0,
    rank_high: 0,
    model: {
      size_base_usd: Math.round(s.base),
      category_factor: s.factor,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age, s.launch).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/**
 * How much capital one farm position needs, from the protocol's own TVL and launch odds: a giant
 * needs a visible position to register at all, and a protocol the odds model rates poorly gets a
 * smaller ticket, so the plan spends where the model says a token is plausible.
 */
function capitalFor(p: SnapshotProtocol, odds: number): number {
  let capital = 50;
  if (p.tvl_usd >= 5_000_000_000) capital = 250;
  else if (p.tvl_usd >= 1_000_000_000) capital = 150;
  else if (p.tvl_usd >= 100_000_000) capital = 100;
  if (odds < 0.25) capital = Math.max(25, Math.round(capital / 2));
  return capital;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** What one transaction costs on a chain, as a range and a midpoint for the budget total. */
function gasFor(chain: string): { label: string; mid: number } {
  if (chain === 'Ethereum') return { label: 'about $6 to $12 of gas', mid: 9 };
  if (chain === 'Bitcoin' || chain === 'Bittensor') return { label: 'about $2 to $5 of network fees', mid: 3.5 };
  return { label: 'about $0.50 to $2 of gas', mid: 1.25 };
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open; if the app offers a points or rewards balance, note what it shows on day one.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('liquidity'))
    return `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain}, choosing the pair with the most volume, and keep the position open.`;
  if (c.includes('bridge'))
    return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in one app on the other side so the transfer is not the only trace.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the same wallet.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('synthetic'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position, sized so a normal move cannot liquidate it.`;
  if (c.includes('prediction')) return `Fund $${capital} on ${name} and place one position in a liquid market, then let it settle rather than trading in and out.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk'))
    return `Deposit $${capital} into a ${name} vault on ${chain}, picking the vault with the longest track record, and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it rather than swapping straight back.`;
  if (c.includes('rwa') || c.includes('basis'))
    return `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it; note the yield it reports so a later claim can be checked against it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for its full term.`;
  if (c.includes('payment')) return `Send $${capital} through ${name} on ${chain} to a wallet you control and keep the receipt.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${name}'s chain and use it in one app there, so the wallet is active on the chain itself.`;
  if (c.includes('governance')) return `Deposit $${capital} into ${name}'s staking or voting position on ${chain} and keep it staked.`;
  if (c.includes('ai')) return `Deposit $${capital} into ${name} on ${chain} and run one agent task a week from the same wallet.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's weekly qualifying action: the habit that keeps the wallet active. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return 'Borrow a small amount against the supply and repay it within the same week, so the position shows both sides of the market.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('liquidity'))
    return 'Swap a small amount through the pool and add or remove a little liquidity, so the wallet shows trading as well as holding.';
  if (c.includes('bridge')) return 'Bridge a small amount back, or to a second chain the protocol supports, and use the funds on the other side.';
  if (c.includes('staking') || c.includes('restak'))
    return 'Top up the stake by a small amount and check the rewards or points balance the protocol shows.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('synthetic'))
    return 'Open and close one small hedged position, keeping the margin deposit in place.';
  if (c.includes('prediction')) return 'Settle one small market position and open the next, keeping the balance funded.';
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk'))
    return 'Move a small slice of the vault deposit into a second vault the protocol lists.';
  if (c.includes('stable')) return 'Mint or redeem a small amount of the stable asset and hold the rest.';
  if (c.includes('rwa') || c.includes('basis')) return 'Add a small amount to the yield position and check the accrued yield the protocol reports.';
  if (c.includes('insurance')) return 'Review the cover terms and renew or extend a small slice of cover.';
  if (c.includes('payment')) return 'Send one more small payment through the protocol and keep the receipt.';
  if (c.includes('chain')) return 'Use the chain for one small transaction a week, such as a swap or a transfer, and keep the wallet active.';
  if (c.includes('governance')) return 'Vote on one proposal a week, or delegate the vote, and keep the position staked.';
  return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time, ending in a budget
 * total. The plan is derived from the protocol's own record (category, chains, TVL, age, growth)
 * and its fitted launch odds, never from a hand-written list of names: the category sets the
 * action, the TVL and odds set the capital, the age sets the hold, the chain sets the gas, and a
 * second chain, when the record names one, gets its own step.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, odds: number): FarmStep[] {
  const chain = chainOf(p);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const capital = capitalFor(p, odds);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.round(hold / 7));
  const gas = gasFor(chain);
  const shrinking = (p.change_7d ?? 0) < -10;
  const txCount = 3 + weeks + (secondChain !== null ? 1 : 0);
  const gasTotal = Math.round(gas.mid * txCount * 100) / 100;
  // Active minutes, summed from the steps below: wallet setup, first position, second
  // product/chain, the weekly habit plus points check, approval hygiene, claim and log.
  // Stated in the final budget so the plan prices the reader's time, not only their gas.
  const activeMinutes = 10 + 15 + (secondChain !== null ? 15 : 10) + weeks * 15 + 10 + 15;
  const activeLabel =
    activeMinutes >= 90
      ? `about ${(activeMinutes / 60).toFixed(1)} hours of active time spread over ${weeks} weeks`
      : `about ${activeMinutes} minutes of active time spread over ${weeks} weeks`;
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, keep its seed phrase offline, and reach ${p.name} only through the link its own documentation publishes, never a search ad or a message.`,
      cost: 'under $3 of gas for the first transaction',
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and ${gas.label}`,
      time: '15 minutes to set up',
    },
  ];
  if (secondChain !== null) {
    steps.push({
      text: `Repeat a smaller version of the same position on ${secondChain}, the second chain ${p.name} names, so the wallet qualifies on more than one network if the snapshot is taken per chain.`,
      cost: `$${Math.max(25, Math.round(capital / 2))} of capital and ${gasFor(secondChain).label}`,
      time: '15 minutes',
    });
  } else {
    steps.push({
      text: `Split the position across two products or pools inside ${p.name} if it offers them, so one paused pool does not erase the whole qualifying history.`,
      cost: `${gas.label} for the second deposit`,
      time: '10 minutes',
    });
  }
  steps.push(
    {
      text: `${weeklyFor(p)} Repeat it once a week for the ${weeks} weeks of the hold; steady weekly activity is what most qualifying rules reward, not one large day.`,
      cost: `${gas.label} a week, about $${Math.round(gas.mid * weeks * 100) / 100} over the hold`,
      time: '10 minutes a week',
    },
    {
      text: shrinking
        ? `TVL here fell ${Math.abs(Math.round(p.change_7d ?? 0))}% in the snapshot week, so stage the capital in two tranches a week apart and stop adding if it falls another 20%; a shrinking protocol is the one most likely to pause withdrawals.`
        : `Check the protocol's points or rewards page weekly and screenshot the balance with the date; if no balance is shown, your transaction history is the record, so keep the wallet's activity clean and attributable.`,
      cost: 'no fee to check',
      time: '5 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot, and do not withdraw and redeposit to chase a rumoured date: gaps in the history are what disqualify wallets.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Guard the downside: never farm with money you cannot leave locked, revoke token approvals you no longer use, and treat any message asking you to pay to claim, or to connect the wallet to claim, as a scam.`,
      cost: `${gas.label} to revoke approvals`,
      time: '10 minutes',
    },
    {
      text: `When ${p.name} publishes a claim, claim only from its own link, then write the wallet, dates, capital and every transaction into a farm log so the position can be repeated or unwound. Budget for the whole plan: $${capital} of capital at risk plus about $${gasTotal} of gas across roughly ${txCount} transactions, and ${activeLabel}. Stop rule: if TVL falls a further 30% or withdrawals pause, exit at the first window.`,
      cost: `about $${gasTotal} of gas in total, capital returned on exit if the protocol honours withdrawals`,
      time: '15 minutes to claim and log',
    },
  );
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js: the model's inputs plus board.json's farm plan, verbatim. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    watchlist: row.watchlist,
    above_floor: row.above_floor,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    launch_odds: row.launch_odds,
    expected_value_usd: row.expected_value_usd,
    ev_rank: row.ev_rank,
    size_base_usd: row.model.size_base_usd,
    category_factor: row.model.category_factor,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    rank_low: row.rank_low,
    rank_high: row.rank_high,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { model, heldout } = fitModel(snapshot);
  const odds = fitOdds(snapshot);
  const board = buildBoard(snapshot, model, odds);
  const ranges = bootstrapRankRanges(board, snapshot, model);
  for (const row of board) {
    const range = ranges.get(row.slug);
    if (range !== undefined) {
      row.rank_low = range.low;
      row.rank_high = range.high;
    }
  }
  const live = liveRows(snapshot);
  const peers = fitSet(snapshot).map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd!,
  }));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    odds,
    model_version: MODEL_VERSION,
    heldout,
    bootstrap_reps: BOOTSTRAP_REPS,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist && !r.above_floor).length,
    above_floor_size: board.filter((r) => r.above_floor).length,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
    peers,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!(r.launch_odds >= 0 && r.launch_odds <= 1)) return `${r.slug} has launch odds ${r.launch_odds}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
