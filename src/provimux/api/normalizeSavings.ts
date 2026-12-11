import type {
  ProvimuxRequestedModels,
  ProvimuxSavingsBreakdown,
  ProvimuxSavingsCoverageGap,
  ProvimuxSavingsCoveredAmount,
  ProvimuxSavingsDimension,
  ProvimuxSavingsKey,
  ProvimuxSavingsMetrics,
  ProvimuxSavingsModel,
  ProvimuxSavingsPrice,
  ProvimuxSavingsRecording,
  ProvimuxSavingsReference,
  ProvimuxSavingsRegime,
  ProvimuxSavingsResponse,
  ProvimuxSavingsRow,
  ProvimuxSavingsSnapshot,
  ProvimuxSavingsStamp,
  ProvimuxSavingsUnavailablePayload,
  ProvimuxSavingsUnitRates,
  ProvimuxSavingsValuation,
  ProvimuxSavingsValuations,
} from './types';
import { day, isRec, list, num, str, time, zero } from './primitives';

/*
 * Savings (04-console-page.md section 6): a missing count or amount is 0 (the contract's "0 when"), a missing
 * rate, price or time is null, a missing list is empty, an unknown kind, source, match or basis stays as it came.
 */

const readCoveredAmount = (value: unknown): ProvimuxSavingsCoveredAmount => {
  const rec = isRec(value) ? value : {};
  return {
    usd: zero(rec.usd),
    known_receipts: zero(rec.known_receipts),
  };
};

const readValuation = (value: unknown): ProvimuxSavingsValuation => {
  const rec = isRec(value) ? value : {};
  return {
    input: readCoveredAmount(rec.input),
    output: readCoveredAmount(rec.output),
    read: readCoveredAmount(rec.read),
    write: readCoveredAmount(rec.write),
    total: readCoveredAmount(rec.total),
    without_cache: readCoveredAmount(rec.without_cache),
    saved_by_caching: readCoveredAmount(rec.saved_by_caching),
  };
};

const readValuations = (value: unknown): ProvimuxSavingsValuations => {
  const rec = isRec(value) ? value : {};
  return {
    listed: readValuation(rec.listed),
    charged: readValuation(rec.charged),
    reference: readValuation(rec.reference),
  };
};

const readUnknownReasons = (value: unknown): Record<string, number> => {
  if (!isRec(value)) return {};
  const out: Record<string, number> = {};
  for (const [reason, count] of Object.entries(value)) {
    const n = num(count);
    if (reason !== '' && n !== null && n > 0) out[reason] = n;
  }
  return out;
};

export const readSavingsMetrics = (value: unknown): ProvimuxSavingsMetrics => {
  const rec = isRec(value) ? value : {};
  const tokens = isRec(rec.tokens) ? rec.tokens : {};
  const input = isRec(tokens.input) ? tokens.input : {};
  const output = isRec(tokens.output) ? tokens.output : {};
  const estimate = isRec(rec.estimate) ? rec.estimate : {};
  const reported = isRec(rec.reported_cost) ? rec.reported_cost : {};
  const uncached = zero(input.uncached);
  const cacheRead = zero(input.cache_read);
  const cacheWrite = zero(input.cache_write);
  return {
    requests: zero(rec.requests),
    failures: zero(rec.failures),
    tokens: {
      input: {
        uncached,
        cache_read: cacheRead,
        cache_write: cacheWrite,
        cache_write_5m: zero(input.cache_write_5m),
        cache_write_1h: zero(input.cache_write_1h),
        cache_write_30m: zero(input.cache_write_30m),
        cache_write_12h: zero(input.cache_write_12h),
        total: num(input.total) ?? uncached + cacheRead + cacheWrite,
      },
      output: { total: zero(output.total), reasoning: zero(output.reasoning) },
      unclassified: zero(tokens.unclassified),
    },
    cache_hit_rate: num(rec.cache_hit_rate),
    receipts: zero(rec.receipts),
    unknown_reasons: readUnknownReasons(rec.unknown_reasons),
    valuations: readValuations(rec.valuations),
    estimate: {
      cost_usd: zero(estimate.cost_usd),
      cost_without_cache_usd: zero(estimate.cost_without_cache_usd),
      saved_by_caching_usd: zero(estimate.saved_by_caching_usd),
      priced_requests: zero(estimate.priced_requests),
      unpriced_requests: zero(estimate.unpriced_requests),
      unpriced_tokens: zero(estimate.unpriced_tokens),
      floating_requests: zero(estimate.floating_requests),
    },
    reported_cost: {
      charge_nanodollars: zero(reported.charge_nanodollars),
      usd: zero(reported.usd),
      byok_upstream_nanodollars: zero(reported.byok_upstream_nanodollars),
      byok_upstream_usd: zero(reported.byok_upstream_usd),
      requests: zero(reported.requests),
    },
  };
};

export const readSavingsKey = (value: unknown): ProvimuxSavingsKey | null => {
  if (!isRec(value) || typeof value.id !== 'string') return null;
  return { id: value.id, tail: str(value.tail), name: str(value.name) };
};

const DIMENSIONS: ReadonlySet<string> = new Set([
  'day',
  'month',
  'kind',
  'provider',
  'host',
  'model',
  'key',
]);

export const readSavingsRow = (value: unknown): ProvimuxSavingsRow | null => {
  if (!isRec(value)) return null;
  const row: ProvimuxSavingsRow = readSavingsMetrics(value);
  const dayValue = day(value.day);
  if (dayValue !== null) row.day = dayValue;
  if (typeof value.month === 'string') row.month = value.month;
  if (typeof value.kind === 'string') row.kind = value.kind;
  if (typeof value.provider === 'string') row.provider = value.provider;
  if (typeof value.host === 'string') row.host = value.host;
  if (typeof value.model === 'string') row.model = value.model;
  const key = readSavingsKey(value.key);
  if (key !== null) row.key = key;
  return row;
};

export const readSavingsBreakdown = (value: unknown): ProvimuxSavingsBreakdown | null => {
  if (!isRec(value)) return null;
  const by = list(value.by, str).filter((dimension): dimension is ProvimuxSavingsDimension =>
    DIMENSIONS.has(dimension)
  );
  if (by.length === 0) return null;
  return { by, rows: list(value.rows, readSavingsRow), truncated: value.truncated === true };
};

const readSavingsUnitRates = (value: unknown): ProvimuxSavingsUnitRates | null => {
  if (!isRec(value)) return null;
  const cacheWrite: Record<string, number | null> = {};
  if (isRec(value.cache_write)) {
    for (const [ttl, rate] of Object.entries(value.cache_write)) {
      if (ttl !== '') cacheWrite[ttl] = num(rate);
    }
  }
  return {
    input: num(value.input),
    output: num(value.output),
    cache_read: num(value.cache_read),
    cache_write: cacheWrite,
  };
};

const readSavingsSnapshot = (value: unknown): ProvimuxSavingsSnapshot | null => {
  if (!isRec(value)) return null;
  return {
    contract_version: num(value.contract_version),
    dataset_version: str(value.dataset_version),
    generated_at: time(value.generated_at),
  };
};

const readSavingsReference = (value: unknown): ProvimuxSavingsReference | null => {
  if (!isRec(value)) return null;
  return {
    ref: str(value.ref),
    status: str(value.status) ?? 'unknown',
    reason: str(value.reason),
    rates: readSavingsUnitRates(value.rates),
  };
};

const readSavingsStamp = (value: unknown): ProvimuxSavingsStamp | null => {
  if (!isRec(value)) return null;
  return {
    source: str(value.source),
    date: str(value.date),
  };
};

export const readSavingsRegime = (value: unknown): ProvimuxSavingsRegime | null => {
  if (!isRec(value)) return null;
  return {
    entry: str(value.entry) ?? '',
    snapshot: readSavingsSnapshot(value.snapshot),
    billing: str(value.billing),
    billing_mode: str(value.billing_mode),
    basis: str(value.basis) ?? 'unknown',
    reference: readSavingsReference(value.reference),
    rates: readSavingsUnitRates(value.rates),
    stamp: readSavingsStamp(value.stamp),
  };
};

const readCoverageGap = (value: unknown): ProvimuxSavingsCoverageGap | null => {
  if (!isRec(value)) return null;
  const from = day(value.from);
  const to = day(value.to);
  if (from === null || to === null) return null;
  return { from, to };
};

export const readSavingsRecording = (value: unknown): ProvimuxSavingsRecording => {
  const rec = isRec(value) ? value : {};
  return {
    since: day(rec.since),
    persistent: rec.persistent === true,
    saved_at: time(rec.saved_at),
    folded_days: zero(rec.folded_days),
    pending_receipts: zero(rec.pending_receipts),
    rejected_submissions: zero(rec.rejected_submissions),
    coverage_gap: readCoverageGap(rec.coverage_gap),
    partial: rec.partial === true,
    integrity_error: rec.integrity_error === true,
  };
};

/** Decodes an HTTP 503 `{ error, recording }` Savings store outage payload, or returns null. */
export const readSavingsUnavailable = (error: unknown): ProvimuxSavingsUnavailablePayload | null => {
  if (!isRec(error)) return null;
  const status = num(error.status);
  const body = status === 503 ? error.data : isRec(error.recording) ? error : null;
  if (!isRec(body) || !isRec(body.recording)) return null;
  return {
    error: str(body.error) ?? 'savings store unreachable',
    recording: readSavingsRecording(body.recording),
  };
};

export const readSavingsPrice = (value: unknown): ProvimuxSavingsPrice | null => {
  if (!isRec(value)) return null;
  const input = num(value.input_per_mtok);
  const output = num(value.output_per_mtok);
  if (input === null || output === null) return null;
  const period = str(value.period);
  return {
    source: str(value.source) ?? 'unknown',
    id: str(value.id) ?? '',
    ...(period !== null ? { period } : {}),
    match: str(value.match) ?? 'unknown',
    basis: str(value.basis) ?? 'unknown',
    input_per_mtok: input,
    output_per_mtok: output,
    cache_read_per_mtok: num(value.cache_read_per_mtok),
    cache_write_per_mtok: num(value.cache_write_per_mtok),
    cache_write_1h_per_mtok: num(value.cache_write_1h_per_mtok),
    cache_write_30m_per_mtok: num(value.cache_write_30m_per_mtok),
    cache_write_12h_per_mtok: num(value.cache_write_12h_per_mtok),
  };
};

export const readSavingsModel = (value: unknown): ProvimuxSavingsModel | null => {
  if (!isRec(value)) return null;
  const model = str(value.model);
  if (model === null) return null;
  const provider = str(value.provider) ?? 'unknown';
  return {
    row_id: str(value.row_id) ?? `${provider}/${model}`,
    regime: readSavingsRegime(value.regime),
    provider,
    model,
    requests: zero(value.requests),
    tokens: zero(value.tokens),
    price: readSavingsPrice(value.price),
    unpriced_reasons: Array.isArray(value.unpriced_reasons)
      ? value.unpriced_reasons.filter(
          (reason): reason is string => typeof reason === 'string' && reason !== ''
        )
      : [],
  };
};

export const readSavings = (value: unknown): ProvimuxSavingsResponse => {
  const rec = isRec(value) ? value : {};
  const range = isRec(rec.range) ? rec.range : {};
  const prices = isRec(rec.prices) ? rec.prices : {};
  const providersDev = isRec(prices.providers_dev) ? prices.providers_dev : null;
  const today = day(rec.today) ?? '';
  return {
    observed_at: time(rec.observed_at),
    timezone: str(rec.timezone) ?? '',
    utc_offset_seconds: zero(rec.utc_offset_seconds),
    today,
    range: {
      period: str(range.period),
      from: day(range.from) ?? today,
      to: day(range.to) ?? today,
    },
    recording: readSavingsRecording(rec.recording),
    prices: {
      currency: str(prices.currency) ?? 'USD',
      rates: str(prices.rates),
      providers_dev: providersDev
        ? {
            url: str(providersDev.url) ?? '',
            dataset_version: str(providersDev.dataset_version),
            generated_at: time(providersDev.generated_at),
          }
        : null,
    },
    totals: readSavingsMetrics(rec.totals),
    breakdowns: list(rec.breakdowns, readSavingsBreakdown),
    models: list(rec.models, readSavingsModel),
    models_truncated: rec.models_truncated === true,
    reported_cost_hosts: list(rec.reported_cost_hosts, str),
    requested_models: readRequestedModels(rec.requested_models),
  };
};

/** `requested_models` (include=requested_models); null when the answer has none. Names are kept as they came. */
export const readRequestedModels = (value: unknown): ProvimuxRequestedModels | null => {
  if (!isRec(value)) return null;
  return {
    from: day(value.from),
    models: list(value.models, (item) => {
      if (!isRec(item)) return null;
      const model = str(item.model);
      return model === null ? null : { model, requests: zero(item.requests) };
    }),
    truncated: value.truncated === true,
  };
};
