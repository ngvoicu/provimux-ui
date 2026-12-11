import type {
  ProvimuxSavingsBreakdown,
  ProvimuxSavingsDimension,
  ProvimuxSavingsKey,
  ProvimuxSavingsMetrics,
  ProvimuxSavingsPeriod,
  ProvimuxSavingsResponse,
  ProvimuxSavingsRow,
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
