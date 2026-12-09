// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol
// is pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed
// into the ranked board.
//
// Implied value is FITTED from the snapshot itself, at run time, by one function of the snapshot's
// own figures. Nothing about it is a hardcoded list of names or a fixed multiple:
//
//   1. Size curve. Over the snapshot's live-token protocols (market cap and TVL both recorded,
//      CEX excluded), an ordinary least-squares fit of ln(market cap) on ln(TVL). A protocol's
//      size-curve base is exp(intercept + slope x ln(TVL)). The slope the sealed snapshot gives is
//      well below 1: big protocols trade at a much smaller multiple of TVL than small ones, so a
//      flat multiple would overvalue the giants and undervalue the small.
//   2. Category peer factor. For each category, the median of (market cap / size-curve base) over
//      that category's live-token protocols, shrunk toward 1 with weight n / (n + 4) and clamped to
//      [0.25, 4]. A category with one live peer barely moves the base; a category with many peers
//      speaks. A category with no live peer gets a factor of 1.
//   3. Growth. change_7d clamped to [-50, 100] per cent; multiplier 1 + growth / 100 x 0.5.
//   4. Maturity. 0.6 + min(age_days, 1095) / 1095 x 0.4; age is the days since DefiLlama first
//      listed the protocol, the record of how long it has run with no token. Unknown age uses 365.
//
//   implied = max(1, round(size_base x category_factor x growth_mult x maturity_mult))
//
// The fit's own numbers are validated inside the program: a deterministic 5-fold held-out check
// over the same live-token protocols (folds by slug order, no randomness) reports the median
// absolute log error of the fitted model against a flat 0.25 x TVL baseline, and the dashboard
// states both. The fitted intercept, slope and category factors are rounded before scoring, and
// the dashboard carries those same rounded numbers, so the page recomputes every row's implied
// value exactly as board.json carries it.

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

/** The model's constants: the fitted curve and the fixed growth/maturity weights. */
export interface ModelConstants {
  /** ln(market cap) = intercept + slope x ln(TVL), fitted at run time from the snapshot. */
  intercept: number;
  slope: number;
  /** Live-token protocols the curve was fitted on. */
  n_fit: number;
  /** Category peer factors, shrunk toward 1 and clamped to [0.25, 4]. */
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

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2-fitted';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 210;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Growth and maturity weights: fixed, stated in the dashboard, the same for every row. */
export const GROWTH_WEIGHT = 0.5;
export const GROWTH_FLOOR = -50;
export const GROWTH_CAP = 100;
export const MATURITY_FLOOR = 0.6;
export const MATURITY_RANGE = 0.4;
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
  age_days: number | null;
  implied_value_usd: number;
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
  age_days: number | null;
  implied_value_usd: number;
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

/** The held-out validation the program runs on the snapshot's live-token protocols. */
export interface HeldOut {
  folds: number;
  n_fit: number;
  fitted_median_abs_log_err: number;
  baseline_median_abs_log_err: number;
}

/** One row's rank range across the bootstrap refits: the 10th and 90th percentile ranks. */
export interface RankRange {
  low: number;
  high: number;
}

/** How many bootstrap refits the rank ranges come from, and their fixed seed. */
export const BOOTSTRAP_REPS = 40;
export const BOOTSTRAP_SEED = 20261209;

/** Everything the dashboard needs: the board, the live set, the fitted model, its validation. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  heldout: HeldOut;
  bootstrap_reps: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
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

/** The live-token protocols the curve is fitted on: a market cap and a TVL, not a CEX. */
export function fitSet(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

/**
 * The size curve from a list of live-token protocols: ordinary least squares of ln(market cap) on
 * ln(TVL). With fewer than 10 peers the slope is 1 and the intercept is the log of the median
 * multiple, so the curve degrades to the global median multiple instead of a noisy fit.
 */
export function fitSizeCurve(peers: SnapshotProtocol[]): { intercept: number; slope: number } {
  if (peers.length < 10) {
    const multiple = median(peers.map((p) => p.mcap_usd! / p.tvl_usd));
    return { intercept: round6(Math.log(Math.max(multiple, 1e-9))), slope: 1 };
  }
  const xs = peers.map((p) => Math.log(p.tvl_usd));
  const ys = peers.map((p) => Math.log(p.mcap_usd!));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) * (xs[i]! - mx);
  }
  const slope = sxx === 0 ? 1 : sxy / sxx;
  return { intercept: round6(my - slope * mx), slope: round6(slope) };
}

/** The size-curve base of one TVL under a fitted curve. */
export function sizeBase(tvlUsd: number, fit: { intercept: number; slope: number }): number {
  return Math.exp(fit.intercept + fit.slope * Math.log(Math.max(tvlUsd, 1)));
}

/**
 * Category peer factors: for each category, the median of (market cap / size-curve base) over that
 * category's live-token protocols, shrunk toward 1 with weight n / (n + 4), clamped to [0.25, 4],
 * rounded to 4 places. The rounded factors are the ones scoring uses, so the dashboard's recompute
 * matches board.json exactly.
 */
export function fitCategoryFactors(peers: SnapshotProtocol[], fit: { intercept: number; slope: number }): Record<string, number> {
  const byCategory = new Map<string, number[]>();
  for (const p of peers) {
    const ratio = p.mcap_usd! / sizeBase(p.tvl_usd, fit);
    const key = p.category ?? 'Other';
    const list = byCategory.get(key);
    if (list) list.push(ratio);
    else byCategory.set(key, [ratio]);
  }
  const factors: Record<string, number> = {};
  for (const [key, ratios] of [...byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const w = ratios.length / (ratios.length + 4);
    const f = w * median(ratios) + (1 - w) * 1;
    factors[key] = round4(Math.min(4, Math.max(0.25, f)));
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
 * on the other four fifths. Reports the median absolute log error of the fitted model and of a flat
 * 0.25 x TVL baseline, so the dashboard can state how much the fit buys.
 */
export function heldOutCheck(peers: SnapshotProtocol[]): HeldOut {
  const folds = 5;
  const fittedErrs: number[] = [];
  const baselineErrs: number[] = [];
  for (let f = 0; f < folds; f++) {
    const test = peers.filter((_, i) => i % folds === f);
    const train = peers.filter((_, i) => i % folds !== f);
    const fit = fitSizeCurve(train);
    const factors = fitCategoryFactors(train, fit);
    for (const p of test) {
      const pred = sizeBase(p.tvl_usd, fit) * categoryFactor(p, factors);
      fittedErrs.push(Math.abs(Math.log(pred / p.mcap_usd!)));
      baselineErrs.push(Math.abs(Math.log((p.tvl_usd * 0.25) / p.mcap_usd!)));
    }
  }
  return {
    folds,
    n_fit: peers.length,
    fitted_median_abs_log_err: fittedErrs.length > 0 ? round3(median(fittedErrs)) : 0,
    baseline_median_abs_log_err: baselineErrs.length > 0 ? round3(median(baselineErrs)) : 0,
  };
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
 * Rank ranges by bootstrap: refit the size curve and the category factors on resamples (drawn with
 * replacement, same size) of the live-token peers, rescore every board row under each refit, and
 * take the 10th and 90th percentile of each row's ranks across the refits. A row whose range is
 * narrow holds its place whatever the peer sample; a wide range says the peers do not pin it down.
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
    const refit: ModelConstants = { ...model, intercept: curve.intercept, slope: curve.slope, category_factors: factors };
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

/** The fitted model of one snapshot: curve, category factors and held-out validation. */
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

/** The three multipliers and the implied value one protocol gets under a fitted `model`. */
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
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const base = sizeBase(protocol.tvl_usd, model);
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
 * Whether a protocol is one the early radar may rank: pre-token, and not a wrapped, staked or
 * bridged product of a protocol whose token already trades, by the same rule the watchlist uses.
 * The watchlist itself is the floor and is always included whatever this says.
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

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the watchlist floor, by TVL, capped. Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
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
    age_days: s.age,
    implied_value_usd: s.implied,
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
    farm_steps: farmSteps(s.p, s.age).map(stepText),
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

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** What one transaction costs on a chain: Ethereum mainnet is dear, the L2s are cheap. */
function gasFor(chain: string): string {
  if (chain === 'Ethereum') return 'about $6 to $12 of gas';
  if (chain === 'Bitcoin' || chain === 'Bittensor') return 'about $2 to $5 of network fees';
  return 'about $0.50 to $2 of gas';
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa') || c.includes('basis')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('payment')) return `Send $${capital} through ${name} on ${chain} and keep the receipt.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${name}'s chain and use it in one app there.`;
  if (c.includes('governance')) return `Deposit $${capital} into ${name}'s staking or voting position on ${chain} and keep it staked.`;
  if (c.includes('ai')) return `Deposit $${capital} into ${name} on ${chain} and run one agent task a week.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's weekly qualifying action: the habit that keeps the wallet active. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Borrow a small amount against the supply and repay it within the same week, so the position shows both sides of the market.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'Swap a small amount through the pool and add or remove a little liquidity, so the wallet shows trading as well as holding.';
  if (c.includes('bridge')) return 'Bridge a small amount back, or to a second chain the protocol supports, and use the funds on the other side.';
  if (c.includes('staking') || c.includes('restak')) return 'Top up the stake by a small amount and check the rewards or points balance the protocol shows.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return 'Open and close one small hedged position, keeping the margin deposit in place.';
  if (c.includes('prediction')) return 'Settle one small market position and open the next, keeping the balance funded.';
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return 'Move a small slice of the vault deposit into a second vault the protocol lists.';
  if (c.includes('stable')) return 'Mint or redeem a small amount of the stable asset and hold the rest.';
  if (c.includes('rwa') || c.includes('basis')) return 'Add a small amount to the yield position and check the accrued yield the protocol reports.';
  if (c.includes('insurance')) return 'Review the cover terms and renew or extend a small slice of cover.';
  if (c.includes('payment')) return 'Send one more small payment through the protocol and keep the receipt.';
  if (c.includes('chain')) return 'Use the chain for one small transaction a week, such as a swap or a transfer, and keep the wallet active.';
  if (c.includes('governance')) return 'Vote on one proposal a week, or delegate the vote, and keep the position staked.';
  return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and ${gasFor(chain)}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p),
      cost: `${gasFor(chain)} a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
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
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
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
  const board = buildBoard(snapshot, model);
  const ranges = bootstrapRankRanges(board, snapshot, model);
  for (const row of board) {
    const range = ranges.get(row.slug);
    if (range !== undefined) {
      row.rank_low = range.low;
      row.rank_high = range.high;
    }
  }
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    heldout,
    bootstrap_reps: BOOTSTRAP_REPS,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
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
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
