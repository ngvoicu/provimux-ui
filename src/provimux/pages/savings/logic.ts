import type {
  ProvimuxSavingsBreakdown,
  ProvimuxSavingsDimension,
  ProvimuxSavingsKey,
  ProvimuxSavingsMetrics,
  ProvimuxSavingsModel,
  ProvimuxSavingsPeriod,
  ProvimuxSavingsRegime,
  ProvimuxSavingsResponse,
  ProvimuxSavingsRow,
  ProvimuxSavingsUnitRates,
  ProvimuxSavingsValuation,
  ProvimuxSavingsValuations,
} from '../../api/types';

/**
 * What the Savings page derives from one answer, as pure functions (design: Provimux
 * `.github/provimux/design/savings/04-console-page.md`). The page never computes a date range itself: the period
 * goes to the server as it is, and "today", the range and the zone come back in the answer.
 */

/** The periods the page offers, in this order; the endpoint's values, sent as they are. Default: this month. */
export const SAVINGS_PERIODS: readonly ProvimuxSavingsPeriod[] = [
  'today',
  '7d',
  '30d',
  'month',
  'last_month',
  'year',
  'all',
];
export const DEFAULT_PERIOD: ProvimuxSavingsPeriod = 'month';

export const isSavingsPeriod = (value: unknown): value is ProvimuxSavingsPeriod =>
  typeof value === 'string' && (SAVINGS_PERIODS as readonly string[]).includes(value);

/** A breakdown by its `by`, never by its position in the answer. */
export function findBreakdown(
  data: Pick<ProvimuxSavingsResponse, 'breakdowns'>,
  by: readonly ProvimuxSavingsDimension[]
): ProvimuxSavingsBreakdown | null {
  return (
    data.breakdowns.find(
      (breakdown) =>
        breakdown.by.length === by.length && breakdown.by.every((d, index) => d === by[index])
    ) ?? null
  );
}

/** A kind as the page shows it: a subscription, an API key, or "other" (`unknown` and any kind it does not know). */
export type SavingsAccess = 'oauth' | 'apikey' | 'other';
export const accessOfKind = (kind: string | undefined): SavingsAccess =>
  kind === 'oauth' ? 'oauth' : kind === 'apikey' ? 'apikey' : 'other';

const ZERO_VALUATION = (): ProvimuxSavingsValuation => ({
  input: { usd: 0, known_receipts: 0 },
  output: { usd: 0, known_receipts: 0 },
  read: { usd: 0, known_receipts: 0 },
  write: { usd: 0, known_receipts: 0 },
  total: { usd: 0, known_receipts: 0 },
  without_cache: { usd: 0, known_receipts: 0 },
  saved_by_caching: { usd: 0, known_receipts: 0 },
});

const ZERO_VALUATIONS = (): ProvimuxSavingsValuations => ({
  listed: ZERO_VALUATION(),
  charged: ZERO_VALUATION(),
  reference: ZERO_VALUATION(),
});

const VALUATION_FIELDS: readonly (keyof ProvimuxSavingsValuation)[] = [
  'input',
  'output',
  'read',
  'write',
  'total',
  'without_cache',
  'saved_by_caching',
];

const ZERO_METRICS = (): ProvimuxSavingsMetrics => ({
  requests: 0,
  failures: 0,
  tokens: {
    input: {
      uncached: 0,
      cache_read: 0,
      cache_write: 0,
      cache_write_5m: 0,
      cache_write_1h: 0,
      cache_write_30m: 0,
      cache_write_12h: 0,
      total: 0,
    },
    output: { total: 0, reasoning: 0 },
    unclassified: 0,
  },
  cache_hit_rate: null,
  receipts: 0,
  unknown_reasons: {},
  valuations: ZERO_VALUATIONS(),
  estimate: {
    cost_usd: 0,
    cost_without_cache_usd: 0,
    saved_by_caching_usd: 0,
    priced_requests: 0,
    unpriced_requests: 0,
    unpriced_tokens: 0,
    floating_requests: 0,
  },
  reported_cost: {
    charge_nanodollars: 0,
    usd: 0,
    byok_upstream_nanodollars: 0,
    byok_upstream_usd: 0,
    requests: 0,
  },
});

/** Sums of the counters and amounts of rows (the hit rate is recomputed from the sums). */
function sumMetrics(rows: readonly ProvimuxSavingsMetrics[]): ProvimuxSavingsMetrics {
  const sum = ZERO_METRICS();
  for (const row of rows) {
    sum.requests += row.requests;
    sum.failures += row.failures;
    const input = sum.tokens.input;
    input.uncached += row.tokens.input.uncached;
    input.cache_read += row.tokens.input.cache_read;
    input.cache_write += row.tokens.input.cache_write;
    input.cache_write_5m += row.tokens.input.cache_write_5m;
    input.cache_write_1h += row.tokens.input.cache_write_1h;
    input.cache_write_30m += row.tokens.input.cache_write_30m;
    input.cache_write_12h += row.tokens.input.cache_write_12h;
    input.total += row.tokens.input.total;
    sum.tokens.output.total += row.tokens.output.total;
    sum.tokens.output.reasoning += row.tokens.output.reasoning;
    sum.tokens.unclassified += row.tokens.unclassified;
    sum.receipts += row.receipts;
    for (const [reason, count] of Object.entries(row.unknown_reasons)) {
      sum.unknown_reasons[reason] = (sum.unknown_reasons[reason] ?? 0) + count;
    }
    for (const bucket of ['listed', 'charged', 'reference'] as const) {
      for (const field of VALUATION_FIELDS) {
        sum.valuations[bucket][field].usd += row.valuations[bucket][field].usd;
        sum.valuations[bucket][field].known_receipts +=
          row.valuations[bucket][field].known_receipts;
      }
    }
    for (const key of Object.keys(sum.estimate) as Array<keyof typeof sum.estimate>) {
      sum.estimate[key] += row.estimate[key];
    }
    sum.reported_cost.charge_nanodollars += row.reported_cost.charge_nanodollars;
    sum.reported_cost.usd += row.reported_cost.usd;
    sum.reported_cost.byok_upstream_nanodollars += row.reported_cost.byok_upstream_nanodollars;
    sum.reported_cost.byok_upstream_usd += row.reported_cost.byok_upstream_usd;
    sum.reported_cost.requests += row.reported_cost.requests;
  }
  sum.cache_hit_rate =
    sum.tokens.input.total > 0 ? sum.tokens.input.cache_read / sum.tokens.input.total : null;
  return sum;
}

/** The `group=kind` rows, as subscription, API key and other (unknown kinds summed). Null without that breakdown. */
export function byAccess(
  data: Pick<ProvimuxSavingsResponse, 'breakdowns'>
): Record<SavingsAccess, ProvimuxSavingsMetrics> | null {
  const breakdown = findBreakdown(data, ['kind']);
  if (!breakdown) return null;
  const groups: Record<SavingsAccess, ProvimuxSavingsRow[]> = { oauth: [], apikey: [], other: [] };
  for (const row of breakdown.rows) groups[accessOfKind(row.kind)].push(row);
  return {
    oauth: sumMetrics(groups.oauth),
    apikey: sumMetrics(groups.apikey),
    other: sumMetrics(groups.other),
  };
}

/** One part of the headline: its amount covers its priced requests only. */
export interface HeadlinePart {
  /** estimate.saved_by_caching_usd of the part's rows. */
  saved: number;
  requests: number;
  /** Requests with a price; `saved` covers these only. */
  priced: number;
}

export interface Headline {
  /** totals.estimate.saved_by_caching_usd */
  total: number;
  /** The part on API-key requests (money that would have been paid); null without the kind breakdown. */
  apikey: HeadlinePart | null;
  /** The part on subscription requests (quota, valued at list price); null without the kind breakdown. */
  oauth: HeadlinePart | null;
  /** The part on requests of another kind; null when there is none. */
  other: HeadlinePart | null;
}

const partOf = (metrics: ProvimuxSavingsMetrics): HeadlinePart => ({
  saved: metrics.estimate.saved_by_caching_usd,
  requests: metrics.requests,
  priced: metrics.estimate.priced_requests,
});

/**
 * Whether a part's amount can be shown: `none` when it has requests and none priced (no amount: "not valued",
 * never $0.00), `partial` when some are priced (the amount names how many it covers), `empty` without requests.
 * Review T-121, finding 3.
 */
export const partValue = (part: Pick<HeadlinePart, 'requests' | 'priced'>) =>
  part.requests === 0
    ? 'empty'
    : part.priced >= part.requests
      ? 'known'
      : part.priced === 0
        ? 'none'
        : 'partial';

/** Item 1: money saved by caching, and its two parts from the `kind` rows. A missing breakdown shows the total alone. */
export function headlineOf(data: ProvimuxSavingsResponse): Headline {
  const access = byAccess(data);
  return {
    total: data.totals.estimate.saved_by_caching_usd,
    apikey: access ? partOf(access.apikey) : null,
    oauth: access ? partOf(access.oauth) : null,
    other: access && access.other.requests > 0 ? partOf(access.other) : null,
  };
}

export interface ApiKeyCost {
  /** API-key requests in the period. */
  requests: number;
  /** What the providers reported, in dollars; not an estimate. */
  reportedUsd: number;
  /** API-key requests whose answer carried a cost. */
  reportedRequests: number;
  /** The estimate of the API-key requests that have a price, at list prices. */
  estimateUsd: number;
  /** API-key requests with a price: the estimate covers these only. */
  pricedRequests: number;
  /** The estimate for the API-key requests on hosts that reported no cost at all; null without that breakdown. */
  unreported: { requests: number; pricedRequests: number; estimateUsd: number } | null;
}

/** Item 4: what the API keys really cost, and the estimate for what no provider reported. */
export function apiKeyCostOf(data: ProvimuxSavingsResponse): ApiKeyCost | null {
  const access = byAccess(data);
  if (!access) return null;
  const apikey = access.apikey;
  const hosts = findBreakdown(data, ['kind', 'provider', 'host']);
  let unreported: ApiKeyCost['unreported'] = null;
  if (hosts) {
    const rows = hosts.rows.filter(
      (row) => accessOfKind(row.kind) === 'apikey' && row.reported_cost.requests === 0
    );
    unreported = {
      requests: rows.reduce((sum, row) => sum + row.requests, 0),
      pricedRequests: rows.reduce((sum, row) => sum + row.estimate.priced_requests, 0),
      estimateUsd: rows.reduce((sum, row) => sum + row.estimate.cost_usd, 0),
    };
  }
  return {
    requests: apikey.requests,
    reportedUsd: apikey.reported_cost.usd,
    reportedRequests: apikey.reported_cost.requests,
    estimateUsd: apikey.estimate.cost_usd,
    pricedRequests: apikey.estimate.priced_requests,
    unreported,
  };
}

/** A host as people know it: openrouter.ai is OpenRouter. */
export const hostName = (host: string): string =>
  host === 'openrouter.ai' || host.endsWith('.openrouter.ai') ? 'OpenRouter' : host;

export type KeyLabel =
  | { kind: 'name'; text: string }
  | { kind: 'tail'; text: string }
  | { kind: 'id'; text: string }
  | { kind: 'none' }
  | { kind: 'other' };

/**
 * A client key, never more than 4 characters of it: its name when the server sends one, its last 4 characters,
 * the first 4 of its id when it has no tail, "no key", or "other keys" for the rows folded at the row limit.
 */
export function keyLabel(key: ProvimuxSavingsKey | undefined): KeyLabel {
  if (!key || key.id === '') return { kind: 'none' };
  if (key.id === '~other') return { kind: 'other' };
  if (key.name) return { kind: 'name', text: key.name };
  if (key.tail) return { kind: 'tail', text: key.tail.slice(-4) };
  return { kind: 'id', text: key.id.slice(0, 4) };
}

/** Item 5: the hit rate, or null for "no input yet" (never 0%). */
export const hitRateOf = (metrics: ProvimuxSavingsMetrics): number | null =>
  metrics.tokens.input.total > 0 ? metrics.cache_hit_rate : null;

/* ---------- states (04-console-page.md section 4) ---------- */

export type SavingsState =
  | 'nothing_recorded'
  | 'nothing_in_period'
  | 'integrity_error'
  | 'partial_coverage'
  | 'pending_receipts'
  | 'unpriced'
  | 'floating'
  | 'no_prices_held'
  | 'negative_saving'
  | 'not_persistent'
  | 'folded_days';

const DAY_MS = 86_400_000;

/**
 * Where the prices come from: `providers_dev` (readings snapshot on `prices.providers_dev` or per-regime
 * snapshots / recorded v1 entries), or `none` when no prices are held yet.
 */
export type PriceSource = 'providers_dev' | 'none';

export function priceSourceOf(
  data: Pick<ProvimuxSavingsResponse, 'prices' | 'models'>
): PriceSource {
  const providersDev = data.prices.providers_dev;
  if (providersDev?.dataset_version) return 'providers_dev';
  if (
    data.models.some(
      (model) => model.regime?.snapshot != null || model.price?.source === 'providers.dev'
    )
  ) {
    return 'providers_dev';
  }
  return 'none';
}

/** The answer comes from a gateway that prices by entry, whatever it holds now. */
export const pricesByEntry = (data: Pick<ProvimuxSavingsResponse, 'prices'>): boolean =>
  data.prices.providers_dev !== null;

/** Every state of the answer the page has something to say about, in the order it says it. */
export function savingsStates(data: ProvimuxSavingsResponse): SavingsState[] {
  const recordingStates: SavingsState[] = [];
  if (data.recording.integrity_error) recordingStates.push('integrity_error');
  if (
    data.recording.partial ||
    data.recording.coverage_gap !== null ||
    data.recording.rejected_submissions > 0
  ) {
    recordingStates.push('partial_coverage');
  }
  if (data.recording.pending_receipts > 0) recordingStates.push('pending_receipts');

  if (data.recording.since === null) {
    const states: SavingsState[] = ['nothing_recorded', ...recordingStates];
    if (!data.recording.persistent) states.push('not_persistent');
    return states;
  }
  const states: SavingsState[] = [...recordingStates];
  const { totals } = data;
  if (totals.requests === 0) states.push('nothing_in_period');
  // Only when nothing at all can be valued: no dataset held and no request priced.
  if (priceSourceOf(data) === 'none' && totals.estimate.priced_requests === 0) {
    states.push('no_prices_held');
  }
  if (totals.estimate.unpriced_requests > 0) states.push('unpriced');
  if (totals.estimate.floating_requests > 0) states.push('floating');
  if (totals.estimate.saved_by_caching_usd < 0) states.push('negative_saving');
  if (!data.recording.persistent) states.push('not_persistent');
  if (data.recording.folded_days > 0) states.push('folded_days');
  return states;
}

/** Whether a unit-rates block holds at least one numeric rate. */
export function unitRatesPresent(rates: ProvimuxSavingsUnitRates | null | undefined): boolean {
  if (!rates) return false;
  return (
    rates.input !== null ||
    rates.output !== null ||
    rates.cache_read !== null ||
    Object.values(rates.cache_write).some((value) => value !== null)
  );
}

/** Whether a model row has either a legacy v1 price or a v2 regime with known rates. */
export function modelIsPriced(model: ProvimuxSavingsModel): boolean {
  if (model.price !== null) return true;
  if (!model.regime) return false;
  return (
    unitRatesPresent(model.regime.rates) || unitRatesPresent(model.regime.reference?.rates)
  );
}

/** Models without a price or known regime rates, most tokens first. `~other` is left out. */
export function unpricedModels(data: ProvimuxSavingsResponse): ProvimuxSavingsModel[] {
  return data.models
    .filter((model) => !modelIsPriced(model) && model.model !== '~other')
    .sort((a, b) => b.tokens - a.tokens);
}

/** The reasons a model or receipt is unpriced/unknown, as known words keys or `unknown`. */
export type UnpricedReason =
  | 'no_entry'
  | 'no_price'
  | 'prices_not_held'
  | 'no_reading'
  | 'no_complete_listed_price'
  | 'ambiguous_token_breakdown'
  | 'unknown_write_partition'
  | 'unclassified_text_partition'
  | 'unknown_billing_mode'
  | 'unknown_reference'
  | 'unknown';

const KNOWN_REASONS: ReadonlySet<string> = new Set<UnpricedReason>([
  'no_entry',
  'no_price',
  'prices_not_held',
  'no_reading',
  'no_complete_listed_price',
  'ambiguous_token_breakdown',
  'unknown_write_partition',
  'unclassified_text_partition',
  'unknown_billing_mode',
  'unknown_reference',
]);

export function reasonWordKey(reason: string): UnpricedReason {
  return KNOWN_REASONS.has(reason) ? (reason as UnpricedReason) : 'unknown';
}

export function unpricedReasonsOf(
  model: Pick<ProvimuxSavingsModel, 'unpriced_reasons'>
): UnpricedReason[] {
  const out: UnpricedReason[] = [];
  for (const reason of model.unpriced_reasons ?? []) {
    const word = reasonWordKey(reason);
    if (!out.includes(word)) out.push(word);
  }
  return out;
}

/** Non-zero unknown reason counts on v2 receipts, highest count first then alphabetical. */
export function unknownReasonEntries(
  metrics: Pick<ProvimuxSavingsMetrics, 'unknown_reasons'>
): Array<[string, number]> {
  return Object.entries(metrics.unknown_reasons)
    .filter(([, count]) => count > 0)
    .sort(([aKey, aCount], [bKey, bCount]) => bCount - aCount || aKey.localeCompare(bKey));
}

/** The displayable rates of a v2 regime: direct rates first, else API-equivalent reference rates. */
export function regimeDisplayRates(
  regime: ProvimuxSavingsRegime
): { rates: ProvimuxSavingsUnitRates; fromReference: boolean } | null {
  if (unitRatesPresent(regime.rates) && regime.rates) {
    return { rates: regime.rates, fromReference: false };
  }
  if (unitRatesPresent(regime.reference?.rates) && regime.reference?.rates) {
    return { rates: regime.reference.rates, fromReference: true };
  }
  return null;
}

/** Whether the answer says rates are conditional (captured per receipt in Savings v2). */
export const isConditionalRates = (data: Pick<ProvimuxSavingsResponse, 'prices'>): boolean =>
  data.prices.rates === 'conditional';

/** The server's zone: its name, or its offset when the name is `Local` (or missing). */
export function zoneLabel(data: Pick<ProvimuxSavingsResponse, 'timezone' | 'utc_offset_seconds'>) {
  if (data.timezone && data.timezone !== 'Local') return data.timezone;
  const total = Math.round(data.utc_offset_seconds / 60);
  const sign = total < 0 ? '-' : '+';
  const abs = Math.abs(total);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** Recording began inside the range: the numbers cover only part of it. */
export const recordedSinceInRange = (data: ProvimuxSavingsResponse): boolean =>
  data.recording.since !== null && data.recording.since > data.range.from;

/**
 * How much of the period the amounts cover. With any request unpriced, an amount is the sum over the priced
 * requests only: not a lower bound, since an unpriced request can be worth less than nothing (a cache write costs
 * more than plain input). Review T-112, finding 3.
 */
export interface Coverage {
  priced: number;
  requests: number;
  /** Some requests have a price and some do not. */
  partial: boolean;
}

export const coverageOf = (metrics: ProvimuxSavingsMetrics): Coverage => ({
  priced: metrics.estimate.priced_requests,
  requests: metrics.requests,
  partial: metrics.estimate.priced_requests > 0 && metrics.estimate.unpriced_requests > 0,
});

/**
 * The estimates are at base rates (long-context tiers not applied), as the answer says in `prices.rates`. Only
 * `base` is known; an absent or unknown value says nothing about tiers.
 */
export const isBaseRates = (data: Pick<ProvimuxSavingsResponse, 'prices'>): boolean =>
  data.prices.rates === 'base';

/** A string key with `_base` when the answer says the rates are base. */
export const ratesKey = (key: string, data: Pick<ProvimuxSavingsResponse, 'prices'>): string =>
  isBaseRates(data) ? `${key}_base` : key;

/* ---------- the copy line (04-console-page.md section 5) ---------- */

/** Rounded down: whole dollars from $100, cents below. Never more than the page says. */
export function floorAmount(amount: number): number {
  if (amount >= 100) return Math.floor(amount + 1e-9);
  return Math.floor(amount * 100 + 1e-6) / 100;
}

/** "$1,429" from $100, "$42.18" below: always English, always rounded down. */
export function copyAmount(amount: number): string {
  const value = floorAmount(amount);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: value >= 100 ? 0 : 2,
    maximumFractionDigits: value >= 100 ? 0 : 2,
  }).format(value);
}

export type CopyBlock = 'nothing_priced' | 'negative' | 'under_cent';

/** Why there is no line to copy, or null when there is one. */
export function copyBlock(data: ProvimuxSavingsResponse): CopyBlock | null {
  const { estimate } = data.totals;
  if (estimate.priced_requests === 0) return 'nothing_priced';
  if (estimate.saved_by_caching_usd < 0) return 'negative';
  if (floorAmount(estimate.saved_by_caching_usd) < 0.01) return 'under_cent';
  return null;
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

const PERIOD_WORDS: ReadonlySet<string> = new Set([
  'today',
  'yesterday',
  '7d',
  '30d',
  'month',
  'last_month',
  'year',
  'all',
]);

/** The period's words in the line; a period the page does not know reads "so far". */
/**
 * Why there is no line to copy, in words. With some requests unpriced, a negative or tiny amount covers only the
 * priced ones, so the reason says so and claims nothing for the period: the rest can change its sign (review
 * T-124, finding 3: −$0.2125 on 1 of 4 became +$0.1295 on 4 of 4).
 */
export function copyBlockText(
  data: ProvimuxSavingsResponse,
  block: CopyBlock,
  t: Translate,
  language: string
): string {
  const coverage = coverageOf(data.totals);
  if (coverage.partial && block !== 'nothing_priced') {
    return t(`provimux.savings.copy.block_partial.${block}`, {
      priced: formatCount(coverage.priced, language),
      requests: formatCount(coverage.requests, language),
    });
  }
  return t(`provimux.savings.copy.block.${block}`);
}

export const periodWordKey = (period: string | null): string =>
  `provimux.savings.copy.period.${period !== null && PERIOD_WORDS.has(period) ? period : 'all'}`;

/**
 * The line, in English (`t` is the English translator), or null with the reason. It names no key, host, model or
 * account: only the amount and the period. The amount includes subscription requests valued at list price, so the
 * line says what caching was worth, never what it saved (owner, 2026-11-20).
 */
export function copyLine(
  data: ProvimuxSavingsResponse,
  t: Translate
): { line: string; block: null } | { line: null; block: CopyBlock } {
  const block = copyBlock(data);
  if (block) return { line: null, block };
  const coverage = coverageOf(data.totals);
  const english = (value: number) => new Intl.NumberFormat('en-US').format(value);
  return {
    line: t(
      ratesKey(
        coverage.partial ? 'provimux.savings.copy.line_partial' : 'provimux.savings.copy.line',
        data
      ),
      {
        amount: copyAmount(data.totals.estimate.saved_by_caching_usd),
        period: t(periodWordKey(data.range.period)),
        priced: english(coverage.priced),
        requests: english(coverage.requests),
        interpolation: { escapeValue: false },
      }
    ),
    block: null,
  };
}

/* ---------- days (group=day) ---------- */

export interface DayPoint {
  /** YYYY-MM-DD, or YYYY-MM when the range is long and days are summed by month. */
  label: string;
  requests: number;
  /** Requests with a price; `saved` covers these only. */
  priced: number;
  saved: number;
}

/** A day's value is known when every request has a price, partial when some do, unknown when none do. */
export const dayValue = (point: DayPoint): 'known' | 'partial' | 'none' =>
  point.requests === 0 || point.priced === point.requests
    ? 'known'
    : point.priced === 0
      ? 'none'
      : 'partial';

const dayToMs = (value: string): number => {
  const [y, m, d] = value.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const msToDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/**
 * The trend's values: a day with requests and none priced has no value (null, drawn as a gap), never a point
 * at zero; a partial day is its priced requests' amount, as in the daily table. Review T-121, finding 4.
 */
export const trendValues = (points: readonly DayPoint[]): Array<number | null> =>
  points.map((point) => (dayValue(point) === 'none' ? null : point.saved));

/** Beyond this many days, the chart sums days by month. */
export const MAX_DAY_BARS = 62;

/**
 * Every day of the answer's range, oldest first, with zeros where the answer has no row (days without requests
 * are missing in it). The range is the answer's `from` and `to`, never the browser's date. Null without `group=day`.
 */
export function dayPoints(data: ProvimuxSavingsResponse): DayPoint[] | null {
  const breakdown = findBreakdown(data, ['day']);
  if (!breakdown) return null;
  const byDay = new Map<string, ProvimuxSavingsRow>();
  for (const row of breakdown.rows) if (row.day) byDay.set(row.day, row);
  const from = dayToMs(data.range.from);
  const to = dayToMs(data.range.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  const days: DayPoint[] = [];
  // Calendar days in UTC arithmetic: no day of 23 or 25 hours, whatever the browser's zone.
  for (let ms = from; ms <= to; ms += DAY_MS) {
    const label = msToDay(ms);
    const row = byDay.get(label);
    days.push({
      label,
      requests: row?.requests ?? 0,
      priced: row ? row.estimate.priced_requests : 0,
      saved: row?.estimate.saved_by_caching_usd ?? 0,
    });
  }
  if (days.length <= MAX_DAY_BARS) return days;
  const months: DayPoint[] = [];
  for (const point of days) {
    const label = point.label.slice(0, 7);
    const last = months[months.length - 1];
    if (last && last.label === label) {
      last.requests += point.requests;
      last.priced += point.priced;
      last.saved += point.saved;
    } else {
      months.push({ ...point, label });
    }
  }
  return months;
}

/* ---------- dates ---------- */

/** A calendar day of the answer (YYYY-MM-DD), as the page shows it. */
export function formatDay(day: string, language: string, withYear = true): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  try {
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(language, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
    });
  } catch {
    return day;
  }
}

/** A moment (the price list's fetch), as the page shows it: date and time in the reader's zone. */
export function formatDate(ms: number, language: string): string {
  try {
    return new Date(ms).toLocaleString(language, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ms).toISOString();
  }
}

/* ---------- numbers ---------- */

/** Money in the page's language; amounts under a cent are "under $0.01", never $0.00. */
export function formatMoney(amount: number, language: string, t: Translate): string {
  const format = (value: number) => {
    try {
      return new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' }).format(value);
    } catch {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
    }
  };
  if (amount > 0 && amount < 0.01)
    return t('provimux.savings.under_cent', { amount: format(0.01) });
  if (amount < 0 && amount > -0.01)
    return t('provimux.savings.under_cent_negative', { amount: format(0.01) });
  return format(amount);
}

/** Token counts shortened for reading (1.2M); the exact number goes in a title. */
export function formatCompact(value: number, language: string): string {
  try {
    return new Intl.NumberFormat(language, {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return String(value);
  }
}

export function formatCount(value: number, language: string): string {
  try {
    return new Intl.NumberFormat(language).format(value);
  } catch {
    return String(value);
  }
}

export function formatRate(rate: number, language: string): string {
  try {
    return new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 }).format(
      rate
    );
  } catch {
    return `${Math.round(rate * 1000) / 10}%`;
  }
}

/** Dollars per million tokens, as the price list publishes them. */
export function formatPerMtok(value: number | null, language: string): string | null {
  if (value === null) return null;
  try {
    return new Intl.NumberFormat(language, {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 4,
    }).format(value);
  } catch {
    return `$${value}`;
  }
}
