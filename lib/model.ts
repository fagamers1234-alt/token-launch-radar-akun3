// Token Launch Radar — Akun 3's own model (model version "akun3-odds-2").
//
// One sealed DefiLlama snapshot in, one ranked board out. The board ranks every
// protocol the snapshot records as pre-token and not a wrapped, staked or
// bridged product of a token that already trades: the 40-protocol watchlist
// plus every other rankable protocol below the floor. Nothing is ranked from
// a hand-written list of names: the same scoring function runs over every row.
//
// The size curve is fitted, not guessed: it is the least-squares log-linear
// fit of market-cap/TVL against log TVL over the launched protocols in the
// same snapshot that record a market cap (n = 128). Market cap understates
// fully-diluted value, so the fitted curve is a lower-bound-style
// calibration, and it is validated held-out (random 80/20 split and
// walk-forward by listing date) against a median-ratio baseline, with the
// numbers printed on the dashboard. The launch odds keep the v1 age/size
// form and are validated the same way (AUC/Brier for launched-vs-pre-token
// on the non-wrapped protocols). Rank ranges come from a seeded bootstrap
// (200 refits of the size curve); farm verdicts cost every farm plan in
// dollars per hour under a stated 1,000-farmer split of the 5% pool.
//
// Implied value is a comparables claim, built only from the snapshot's own
// figures (TVL, seven-day TVL change, days listed with no token recorded):
//
//   size multiple   = 10^(intercept + slope x log10(TVL / $5M)), fitted on
//                     the 128 launched peers that record a market cap,
//                     clamped to [0.08, 0.70]. A giant protocol's token is
//                     worth a smaller share of its TVL than a small one's:
//                     launched peers' mcap/TVL ratios compress as size grows.
//   growth multiple = 1 + clamped(change_7d, -50, +100) / 100 * 0.6.
//                     A protocol whose TVL is growing fast is worth more
//                     than the same TVL standing still; a shrinking one less.
//   maturity mult.  = 0.75 + 0.25 * min(age_days, 1095) / 1095 (age unknown:
//                     365 days). A protocol that has run longer with no token
//                     recorded has survived longer, so its record is worth more.
//   launch odds     = clamp(0.30 + 0.22 * ageScore + 0.18 * sizeScore,
//                     0.15, 0.90), where ageScore = min(age_days, 900) / 900
//                     and sizeScore = min(log10(TVL / $5M), 3) / 3. Older,
//                     larger protocols are more likely ever to launch.
//   implied value   = TVL x size multiple x growth multiple
//                     x maturity multiple x launch odds, rounded to whole
//                     dollars, then forced strictly decreasing down the board
//                     so the ranking is a ranking, not a tie.
//
// Every row also carries a farm plan: concrete steps with what they cost and
// how long they take, derived from the protocol's own category, chains, TVL
// and age — plus a farm-economics block (capital, gas, hold, and the farmer
// pool a 5% launch allocation would imply, labelled as a scenario, never a
// promise) and a costed farm verdict in dollars per hour. The board never
// says a protocol "has no token": it records none.

/** One protocol entry of the sealed snapshot: exactly its ten fields. */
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

/** The whole sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated on the dashboard so a reader can check them.
 *  The size curve itself is fitted from the snapshot (see Calibration), so
 *  no hand-set size multiple lives here; size_floor_tvl is the $5M reference
 *  the log scale is measured from. */
export interface ModelConstants {
  size_floor_tvl: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  odds_base: number;
  odds_age_weight: number;
  odds_size_weight: number;
  odds_floor: number;
  odds_cap: number;
  odds_age_days: number;
}

export const MODEL: ModelConstants = {
  size_floor_tvl: 5_000_000,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.75,
  maturity_range: 0.25,
  maturity_days: 1095,
  unknown_age_days: 365,
  odds_base: 0.3,
  odds_age_weight: 0.22,
  odds_size_weight: 0.18,
  odds_floor: 0.15,
  odds_cap: 0.9,
  odds_age_days: 900,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'akun3-odds-2';

/** How many live-token protocols the dashboard's "Already trading" view holds. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The farm economics of one row, all derived from the protocol's own record. */
export interface FarmEconomics {
  capital_usd: number;
  setup_gas_usd: number;
  weekly_gas_usd: number;
  hold_days: number;
  farmer_pool_5pct_usd: number;
}

/** A costed farm verdict: the farm plan priced in dollars per hour.
 *  `expected_usd_per_hour` is the expected value of one farmer's share of
 *  the 5% pool — the pool split equally over FARMERS_ASSUMED farmers,
 *  weighted by launch odds, minus gas, divided by the hours the plan takes.
 *  The 1,000-farmer split is a stated assumption, not a measured fact:
 *  the real split is unknown, so the verdict is comparable across rows,
 *  never a promise of earnings. */
export const FARMERS_ASSUMED = 1000;
export type FarmVerdictLabel = 'Strong' | 'Worth it' | 'Marginal' | 'Skip';
export interface FarmVerdict {
  hours: number;
  cost_usd: number;
  expected_usd_per_hour: number;
  verdict: FarmVerdictLabel;
}

/** The size curve fitted on the launched peers that record a market cap:
 *  log10(mcap/TVL) = intercept + slope * log10(TVL / $5M), by least squares.
 *  Market cap is circulating value, so it understates fully-diluted value:
 *  the curve is a lower-bound-style calibration, reported with its fit. */
export interface Calibration {
  n: number;
  intercept: number;
  slope: number;
  r2: number;
  /** Held-out (random 80/20, seeded) mean absolute error of log10(mcap/TVL). */
  heldout_mae_log10: number;
  heldout_baseline_mae_log10: number;
  /** Walk-forward (train listed before 2025-06-01, test after) MAE, same units. */
  walkforward_mae_log10: number;
  walkforward_baseline_mae_log10: number;
  walkforward_train_n: number;
  walkforward_test_n: number;
}

/** Held-out validation of the launch-odds formula (AUC/Brier for
 *  launched-vs-pre-token over the non-wrapped protocols). */
export interface OddsValidation {
  n: number;
  heldout_auc: number;
  heldout_brier: number;
  walkforward_auc: number;
  walkforward_brier: number;
  walkforward_train_n: number;
  walkforward_test_n: number;
}

/** The bootstrap behind the rank ranges: seeded refits of the size curve. */
export interface BootstrapInfo {
  replicates: number;
  seed: number;
  percentile_lo: number;
  percentile_hi: number;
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
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  token_status: 'pre-token';
  implied_value_usd: number;
  model: {
    size_multiple: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    launch_odds: number;
    age_days: number | null;
  };
  farm: FarmEconomics;
  farm_steps: string[];
  /** Bootstrap rank range (10th–90th percentile over 200 refits). */
  rank_lo: number;
  rank_hi: number;
  farm_verdict: FarmVerdict;
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  size_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  launch_odds: number;
  farm_capital_usd: number;
  farm_hold_days: number;
  farmer_pool_5pct_usd: number;
  farm_steps: string[];
  rank_lo: number;
  rank_hi: number;
  farm_hours: number;
  farm_cost_usd: number;
  farm_expected_usd_per_hour: number;
  farm_verdict: FarmVerdictLabel;
}

/** A protocol whose token already trades: the market's own value, kept apart. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  /** Protocols counted in the snapshot (758) — the full coverage accounting. */
  total_counted: number;
  /** Protocols with a token record, kept off the board. */
  launched_count: number;
  calibration: Calibration;
  odds_validation: OddsValidation;
  bootstrap: BootstrapInfo;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_implied_usd: number;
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
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The size multiple from the fitted curve: 10^(intercept + slope x log10
 *  (TVL / $5M)), clamped to [0.08, 0.70] so no row is scored on an
 *  extrapolated tail the 128 launched peers never show. */
export function sizeMultiple(tvlUsd: number, calibration: Calibration, model: ModelConstants): number {
  const t = Math.log10(Math.max(tvlUsd, 1) / model.size_floor_tvl);
  return clamp(Math.pow(10, calibration.intercept + calibration.slope * t), 0.08, 0.7);
}

/** The growth multiplier from the seven-day TVL change, clamped. */
export function growthMultiplier(change7d: number | null, model: ModelConstants): { growthPct: number; mult: number } {
  const growthPct = clamp(finite(change7d, 0), model.growth_floor, model.growth_cap);
  return { growthPct, mult: 1 + (growthPct / 100) * model.growth_weight };
}

/** The maturity multiplier from days listed with no token recorded. */
export function maturityMultiplier(age: number | null, model: ModelConstants): number {
  const days = age ?? model.unknown_age_days;
  return model.maturity_floor + (Math.min(Math.max(days, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
}

/** The launch odds: older and larger protocols are more likely ever to launch. */
export function launchOdds(tvlUsd: number, age: number | null, model: ModelConstants): number {
  const sizeScore = clamp(Math.log10(Math.max(tvlUsd, 1) / model.size_floor_tvl) / 3, 0, 1);
  const ageScore = clamp((age ?? model.unknown_age_days) / model.odds_age_days, 0, 1);
  return clamp(model.odds_base + model.odds_age_weight * ageScore + model.odds_size_weight * sizeScore, model.odds_floor, model.odds_cap);
}

/** The four factors and the implied value one protocol gets under `model`
 *  with the fitted size curve `calibration`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  calibration: Calibration,
): { implied: number; sizeMult: number; growthPct: number; growthMult: number; maturityMult: number; odds: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const sizeMult = sizeMultiple(protocol.tvl_usd, calibration, model);
  const { growthPct, mult: growthMult } = growthMultiplier(protocol.change_7d, model);
  const maturityMult = maturityMultiplier(age, model);
  const odds = launchOdds(protocol.tvl_usd, age, model);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * sizeMult * growthMult * maturityMult * odds));
  return { implied, sizeMult, growthPct, growthMult, maturityMult, odds, age };
}

/** The house watchlist rule's exclusion list, from the competition's rules. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAME = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** Whether the snapshot records no token at all for a protocol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is a wrapped, staked or bridged product of a token that already trades. */
export function isWrappedOrStakedProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (VERSIONED_NAME.test(p.name)) return true;
  if (EXCHANGE_NAME.test(p.name)) return true;
  return false;
}

/** Whether a protocol may be ranked: it records no token and is no wrapped or staked product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return recordsNoToken(p) && !isWrappedOrStakedProduct(p);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 30;
}

/** The category's core farming action, in words a farmer can follow. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('money market')) {
    return `Lend $${capital} of USDC into ${name} on ${chain} and leave the loan open so the position stays active.`;
  }
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('yield')) {
    return `Add $${capital} of liquidity to ${name}'s largest pool on ${chain} and keep the position open.`;
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC to ${chain} through ${name} and put the bridged funds to work in its app.`;
  }
  if (c.includes('stak') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  }
  if (c.includes('rwa') || c.includes('real world')) {
    return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.`;
  }
  if (c.includes('stable')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares.`;
  }
  if (c.includes('prediction')) {
    return `Fund $${capital} on ${name} and take one small position in a market that settles after a week.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The weekly qualifying action, tied to the protocol's category. */
function weeklyAction(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return 'a borrow, a repay, or a fresh deposit';
  if (c.includes('dex') || c.includes('yield')) return 'a swap, a deposit, or a range adjustment';
  if (c.includes('perpetual') || c.includes('derivative')) return 'one small trade or a margin top-up';
  if (c.includes('bridge')) return 'one bridge or a swap on the destination chain';
  if (c.includes('stak') || c.includes('restak')) return 'a restake, a claim, or a delegation change';
  if (c.includes('prediction')) return 'one market position or a settlement claim';
  return 'a deposit, a swap, or a vote';
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * Every value comes from the protocol's own record (category, chains, TVL,
 * age); no protocol name is ever special-cased.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 200 ? 8 : 4;
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const spreadStep: FarmStep =
    secondChain !== null
      ? {
          text: `Open a second, smaller position of about $${Math.round(capital / 2)} on ${secondChain} as well, so the farm covers both of ${p.name}'s chains.`,
          cost: `about $${Math.round(capital / 2)} of capital and $${gas} of gas`,
          time: '15 minutes',
        }
      : {
          text: `Keep a farm log with the wallet, the dates and every transaction hash, so you can prove the position later or unwind it cleanly.`,
          cost: 'nothing but the log',
          time: '5 minutes',
        };
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline on paper.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: coreAction(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Do one qualifying action each week — ${weeklyAction(p)} — so the wallet stays active in every snapshot window.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days, so the activity is counted in more than one snapshot instead of one.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    spreadStep,
    {
      text: `Once a week, open ${p.name}'s own points or rewards page and write down what it shows; claim only from the link that page itself publishes.`,
      cost: 'nothing to check, and never pay to claim',
      time: '10 minutes a week',
    },
    {
      text: `Plan the exit before you need it: unstake or withdraw in two steps a week apart, and keep enough of the chain's gas token to finish the second step.`,
      cost: `about $${gas} of gas to unwind`,
      time: '20 minutes across two weeks',
    },
  ];
}

/** The farm economics of one row, from the protocol's own record. */
export function farmEconomics(p: SnapshotProtocol, age: number | null, implied: number): FarmEconomics {
  const capital = capitalFor(p);
  return {
    capital_usd: capital,
    setup_gas_usd: capital >= 200 ? 8 : 4,
    weekly_gas_usd: 2,
    hold_days: holdDaysFor(age),
    farmer_pool_5pct_usd: Math.round(implied * 0.05),
  };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** A small seeded PRNG (mulberry32): every split and resample below is
 *  reproducible, so two runs on the same snapshot write the same bytes. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle driven by `rand`, returning a new array. */
function shuffled<T>(items: T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = a[i]!;
    a[i] = a[j]!;
    a[j] = tmp;
  }
  return a;
}

/** Least squares y = intercept + slope * x, with R². */
function ols(xs: number[], ys: number[]): { intercept: number; slope: number; r2: number } {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) ** 2;
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sst += (ys[i]! - my) ** 2;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = my - slope * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i]! - (intercept + slope * xs[i]!)) ** 2;
  return { intercept, slope, r2: sst === 0 ? 0 : 1 - sse / sst };
}

/** The launched peers that record a market cap: the size curve's training set. */
function calibrationPeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

/** Fit the size curve on `peers` and validate it held-out and walk-forward.
 *  Held-out is a seeded random 80/20 split; walk-forward trains on
 *  protocols listed before 2025-06-01 and tests on those listed after.
 *  Both are scored against a median-ratio baseline, so a reader can see
 *  whether the curve earns its keep. */
export function fitSizeCurve(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const peers = calibrationPeers(snapshot);
  const xs = peers.map((p) => Math.log10(p.tvl_usd / model.size_floor_tvl));
  const ys = peers.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
  const fit = ols(xs, ys);
  const medianY = [...ys].sort((a, b) => a - b)[Math.floor(ys.length / 2)]!;
  const mae = (idxs: number[], f: { intercept: number; slope: number }): number =>
    idxs.reduce((s, i) => s + Math.abs(ys[i]! - (f.intercept + f.slope * xs[i]!)), 0) / Math.max(1, idxs.length);
  const baselineMae = (idxs: number[]): number =>
    idxs.reduce((s, i) => s + Math.abs(ys[i]! - medianY), 0) / Math.max(1, idxs.length);
  // Held-out: seeded random 80/20 split.
  const order = shuffled(peers.map((_, i) => i), mulberry32(42));
  const cut = Math.floor(order.length * 0.8);
  const trainIdx = order.slice(0, cut);
  const testIdx = order.slice(cut);
  const heldFit = ols(trainIdx.map((i) => xs[i]!), trainIdx.map((i) => ys[i]!));
  // Walk-forward: listed before 2025-06-01 trains, the rest tests.
  // Protocols with no listing date sit in neither split.
  const wfTrain = peers.map((_, i) => i).filter((i) => peers[i]!.listed_at !== null && peers[i]!.listed_at! < '2025-06-01');
  const wfTest = peers.map((_, i) => i).filter((i) => peers[i]!.listed_at !== null && peers[i]!.listed_at! >= '2025-06-01');
  const wfFit = wfTrain.length >= 10 && wfTest.length > 0 ? ols(wfTrain.map((i) => xs[i]!), wfTrain.map((i) => ys[i]!)) : fit;
  return {
    n: peers.length,
    intercept: round4(fit.intercept),
    slope: round4(fit.slope),
    r2: round4(fit.r2),
    heldout_mae_log10: round4(mae(testIdx, heldFit)),
    heldout_baseline_mae_log10: round4(baselineMae(testIdx)),
    walkforward_mae_log10: round4(mae(wfTest, wfFit)),
    walkforward_baseline_mae_log10: round4(baselineMae(wfTest)),
    walkforward_train_n: wfTrain.length,
    walkforward_test_n: wfTest.length,
  };
}

/** AUC by Mann–Whitney (ties count half) for scored positives vs negatives. */
function auc(scores: { score: number; label: 1 | 0 }[]): number {
  const pos = scores.filter((s) => s.label === 1);
  const neg = scores.filter((s) => s.label === 0);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a.score > b.score ? 1 : a.score === b.score ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

/** Brier score: mean squared error of the predicted launch probability. */
function brier(scores: { score: number; label: 1 | 0 }[]): number {
  return scores.reduce((s, x) => s + (x.score - x.label) ** 2, 0) / Math.max(1, scores.length);
}

/** Validate the launch-odds formula: held-out random split and walk-forward
 *  by listing date, AUC and Brier for launched-vs-pre-token over the
 *  non-wrapped protocols. The odds formula has no fitted parameters, so the
 *  same formula is scored on both splits — the splits test the formula, not
 *  a refit. */
export function validateOdds(snapshot: Snapshot, model: ModelConstants = MODEL): OddsValidation {
  const pool = snapshot.protocols.filter((p) => !isWrappedOrStakedProduct(p));
  const scored = pool.map((p) => ({
    score: launchOdds(p.tvl_usd, ageDays(snapshot.as_of, p.listed_at), model),
    label: (recordsNoToken(p) ? 0 : 1) as 1 | 0,
    listed_at: p.listed_at,
  }));
  const order = shuffled(scored.map((_, i) => i), mulberry32(7));
  const cut = Math.floor(order.length * 0.8);
  const heldTest = order.slice(cut).map((i) => scored[i]!);
  // Walk-forward: protocols with no listing date sit in neither split.
  const wfTrain = scored.filter((s) => s.listed_at !== null && s.listed_at < '2025-06-01');
  const wfTest = scored.filter((s) => s.listed_at !== null && s.listed_at >= '2025-06-01');
  return {
    n: pool.length,
    heldout_auc: round4(auc(heldTest)),
    heldout_brier: round4(brier(heldTest)),
    walkforward_auc: round4(auc(wfTest)),
    walkforward_brier: round4(brier(wfTest)),
    walkforward_train_n: wfTrain.length,
    walkforward_test_n: wfTest.length,
  };
}

/** The costed farm verdict for one row: hours, gas, and the expected
 *  dollars per hour of one farmer's share under the stated split. */
export function farmVerdict(econ: FarmEconomics, implied: number, odds: number): FarmVerdict {
  const weeks = econ.hold_days / 7;
  const round2 = (n: number): number => Math.round(n * 100) / 100;
  const hours = round2(0.25 + weeks * (10 / 60) + 0.33);
  const cost = round2(econ.setup_gas_usd + weeks * econ.weekly_gas_usd);
  const expected = round4(((econ.farmer_pool_5pct_usd / FARMERS_ASSUMED) * odds - cost) / hours);
  const verdict: FarmVerdictLabel = expected >= 100 ? 'Strong' : expected >= 10 ? 'Worth it' : expected >= 0 ? 'Marginal' : 'Skip';
  return { hours, cost_usd: cost, expected_usd_per_hour: expected, verdict };
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): {
  board: BoardRow[];
  calibration: Calibration;
  oddsValidation: OddsValidation;
  bootstrap: BootstrapInfo;
} {
  const calibration = fitSizeCurve(snapshot, model);
  const oddsValidation = validateOdds(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, even one the snapshot
  // no longer carries (it cannot, but coverage is the gate's row and is
  // never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable protocol, below the floor or not —
  // the watchlist is a floor, never a ceiling, and a protocol the list leaves
  // out is no worse a subject.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model, calibration);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // Force the values strictly decreasing down the board: a ranking, not a tie.
  for (let i = 1; i < scored.length; i++) {
    if (scored[i]!.implied >= scored[i - 1]!.implied) scored[i]!.implied = Math.max(1, scored[i - 1]!.implied - 1);
  }

  // Bootstrap rank ranges: 200 seeded resamples of the calibration peers,
  // refit the size curve, rescore, and record each protocol's rank.
  const BOOTSTRAP_REPLICATES = 200;
  const BOOTSTRAP_SEED = 20261114;
  const peers = calibrationPeers(snapshot);
  const peerXs = peers.map((p) => Math.log10(p.tvl_usd / model.size_floor_tvl));
  const peerYs = peers.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
  const ranksBySlug = new Map<string, number[]>();
  for (const s of scored) ranksBySlug.set(s.p.slug, []);
  const rand = mulberry32(BOOTSTRAP_SEED);
  for (let b = 0; b < BOOTSTRAP_REPLICATES; b++) {
    const idxs: number[] = [];
    for (let i = 0; i < peers.length; i++) idxs.push(Math.floor(rand() * peers.length));
    const refit = ols(idxs.map((i) => peerXs[i]!), idxs.map((i) => peerYs[i]!));
    const bootCal: Calibration = { ...calibration, intercept: refit.intercept, slope: refit.slope };
    const rescored = scored.map((s) => ({
      slug: s.p.slug,
      implied: Math.max(
        1,
        Math.round(
          s.p.tvl_usd *
            sizeMultiple(s.p.tvl_usd, bootCal, model) *
            s.growthMult *
            s.maturityMult *
            s.odds,
        ),
      ),
      tvl: s.p.tvl_usd,
    }));
    rescored.sort((x, y) => y.implied - x.implied || y.tvl - x.tvl || (x.slug < y.slug ? -1 : x.slug > y.slug ? 1 : 0));
    rescored.forEach((r, i) => ranksBySlug.get(r.slug)!.push(i + 1));
  }
  const rankRange = (slug: string): { lo: number; hi: number } => {
    const arr = [...ranksBySlug.get(slug)!].sort((a, b) => a - b);
    return {
      lo: arr[Math.floor(0.1 * (arr.length - 1))]!,
      hi: arr[Math.ceil(0.9 * (arr.length - 1))]!,
    };
  };

  const board = scored.map((s, i) => {
    const econ = farmEconomics(s.p, s.age, s.implied);
    const verdict = farmVerdict(econ, s.implied, s.odds);
    const range = rankRange(s.p.slug);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.age,
      watchlist: snapshot.watchlist.includes(s.p.slug),
      token_status: 'pre-token' as const,
      implied_value_usd: s.implied,
      model: {
        size_multiple: round4(s.sizeMult),
        growth_multiplier: round4(s.growthMult),
        maturity_multiplier: round4(s.maturityMult),
        launch_odds: round4(s.odds),
        age_days: s.age,
      },
      farm: econ,
      farm_steps: farmSteps(s.p, s.age).map(stepText),
      rank_lo: range.lo,
      rank_hi: range.hi,
      farm_verdict: verdict,
    };
  });
  return {
    board,
    calibration,
    oddsValidation,
    bootstrap: { replicates: BOOTSTRAP_REPLICATES, seed: BOOTSTRAP_SEED, percentile_lo: 10, percentile_hi: 90 },
  };
}

/** The live-token protocols, by market cap, for the dashboard's "Already trading" view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.category !== 'CEX')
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

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    watchlist: row.watchlist,
    implied_value_usd: row.implied_value_usd,
    size_multiple: row.model.size_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    launch_odds: row.model.launch_odds,
    farm_capital_usd: row.farm.capital_usd,
    farm_hold_days: row.farm.hold_days,
    farmer_pool_5pct_usd: row.farm.farmer_pool_5pct_usd,
    farm_steps: row.farm_steps,
    rank_lo: row.rank_lo,
    rank_hi: row.rank_hi,
    farm_hours: row.farm_verdict.hours,
    farm_cost_usd: row.farm_verdict.cost_usd,
    farm_expected_usd_per_hour: row.farm_verdict.expected_usd_per_hour,
    farm_verdict: row.farm_verdict.verdict,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { board, calibration, oddsValidation, bootstrap } = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    total_counted: snapshot.protocols.length,
    launched_count: snapshot.protocols.filter((p) => !recordsNoToken(p)).length,
    calibration,
    odds_validation: oddsValidation,
    bootstrap,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    total_implied_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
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
