import type {
  ProvimuxLimits,
  ProvimuxLiveListFailure,
  ProvimuxLogin,
  ProvimuxModel,
  ProvimuxModelListKey,
  ProvimuxModelListKeyModel,
  ProvimuxModelListKeyRow,
  ProvimuxModelListLogin,
  ProvimuxModelListModel,
  ProvimuxModelListsResponse,
  ProvimuxModelRoute,
  ProvimuxModelRoutesResponse,
  ProvimuxOtherModel,
  ProvimuxRequestedModels,
  ProvimuxReasoning,
  ProvimuxRefusedName,
  ProvimuxRecordedCooldown,
  ProvimuxRuleApplied,
  ProvimuxVirtualModel,
  ProvimuxVirtualModelAccount,
  ProvimuxVirtualModelsResponse,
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

/**
 * Reads the two endpoints' answers leniently (05-console-contract.md, section 4): unknown fields are dropped, a
 * missing or mistyped field becomes null (or an empty list), an unknown enum value is kept as it came. A row
 * without the one thing that identifies it (a model's id, a cooldown's time) is left out rather than invented.
 */

type Rec = Record<string, unknown>;

const isRec = (value: unknown): value is Rec =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const str = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** A time the console can compare: a string Date.parse understands. */
const time = (value: unknown): string | null => {
  const text = str(value);
  return text !== null && Number.isFinite(Date.parse(text)) ? text : null;
};

const list = <T>(value: unknown, read: (item: unknown) => T | null): T[] =>
  Array.isArray(value) ? value.map(read).filter((item): item is T => item !== null) : [];

export const readLogin = (value: unknown): ProvimuxLogin => {
  const rec = isRec(value) ? value : {};
  return { name: str(rec.name), email: str(rec.email), label: str(rec.label) };
};

export const readLimits = (value: unknown): ProvimuxLimits => {
  const rec = isRec(value) ? value : {};
  return { context: num(rec.context), output: num(rec.output) };
};

export const readReasoning = (value: unknown): ProvimuxReasoning | null => {
  if (!isRec(value)) return null;
  const levels = list(value.levels, str);
  let budget: ProvimuxReasoning['budget'] = null;
  if (isRec(value.budget)) {
    const min = num(value.budget.min);
    const max = num(value.budget.max);
    if (min !== null && max !== null) {
      budget = {
        min,
        max,
        zero_allowed: value.budget.zero_allowed === true,
        dynamic_allowed: value.budget.dynamic_allowed === true,
      };
    }
  }
  return { levels, budget };
};

export const readCooldown = (value: unknown): ProvimuxRecordedCooldown | null => {
  if (!isRec(value)) return null;
  const until = time(value.until);
  if (until === null) return null;
  return {
    scope: str(value.scope) ?? 'unknown',
    model: str(value.model),
    reason: str(value.reason) ?? 'unknown',
    until,
    http_status: num(value.http_status),
    backoff_level: num(value.backoff_level),
  };
};

export const readRoute = (value: unknown): ProvimuxModelRoute | null => {
  if (!isRec(value)) return null;
  return {
    auth_index: str(value.auth_index),
    provider: str(value.provider) ?? 'unknown',
    kind: str(value.kind),
    priority: num(value.priority),
    host: str(value.host),
    login: readLogin(value.login),
    limits: readLimits(value.limits),
    reasoning: readReasoning(value.reasoning),
    recorded_cooldown: readCooldown(value.recorded_cooldown),
  };
};

export const readModel = (value: unknown): ProvimuxModel | null => {
  if (!isRec(value)) return null;
  const id = str(value.id);
  if (id === null) return null;
  return {
    id,
    display_name: str(value.display_name),
    owned_by: str(value.owned_by),
    limits: readLimits(value.limits),
    routes: list(value.routes, readRoute),
  };
};

export const readModelRoutes = (value: unknown): ProvimuxModelRoutesResponse => {
  const rec = isRec(value) ? value : {};
  return {
    observed_at: time(rec.observed_at),
    models: list(rec.models, readModel),
    applied: readRuleApplied(rec.applied),
  };
};

export const readFailure = (value: unknown): ProvimuxLiveListFailure | null => {
  if (!isRec(value)) return null;
  const at = time(value.at);
  if (at === null) return null;
  return { at, category: str(value.category) ?? 'other', http_status: num(value.http_status) };
};

/*
 * Model lists (model-lists.md 5.5): a missing flag is false, a missing count or time null, a missing list empty;
 * an unknown source or state stays as it came, so the page can call it unknown.
 */

const fieldSource = (value: unknown): string | null => str(value);

export const readModelListModel = (value: unknown): ProvimuxModelListModel | null => {
  if (!isRec(value)) return null;
  const id = str(value.id);
  if (id === null) return null;
  const modalities = isRec(value.modalities) ? value.modalities : {};
  const sources = isRec(value.sources) ? value.sources : {};
  return {
    id,
    display_name: str(value.display_name),
    source: str(value.source) ?? 'unknown',
    learned: value.learned === true,
    values_for: str(value.values_for),
    limits: readLimits(value.limits),
    modalities: { input: list(modalities.input, str), output: list(modalities.output, str) },
    reasoning_levels: list(value.reasoning_levels, str),
    sources: {
      display_name: fieldSource(sources.display_name),
      context: fieldSource(sources.context),
      output: fieldSource(sources.output),
      input_modalities: fieldSource(sources.input_modalities),
      output_modalities: fieldSource(sources.output_modalities),
      reasoning_levels: fieldSource(sources.reasoning_levels),
    },
  };
};

export const readModelListLogin = (value: unknown): ProvimuxModelListLogin | null => {
  if (!isRec(value)) return null;
  const live = isRec(value.live) ? value.live : {};
  return {
    auth_index: str(value.auth_index),
    provider: str(value.provider) ?? 'unknown',
    login: readLogin(value.login),
    disabled: value.disabled === true,
    source: str(value.source) ?? 'unknown',
    live: {
      supported: live.supported === true,
      held: live.held === true,
      expired: live.expired === true,
      fetched_at: time(live.fetched_at),
      from_cache: live.from_cache === true,
      fetching: live.fetching === true,
      listed_models: num(live.listed_models),
      last_failure: readFailure(live.last_failure),
    },
    registered_models: num(value.registered_models),
    learned_models: num(value.learned_models),
    models: Array.isArray(value.models) ? list(value.models, readModelListModel) : null,
  };
};

export const readModelLists = (value: unknown): ProvimuxModelListsResponse => {
  const rec = isRec(value) ? value : {};
  const options = isRec(rec.options) ? rec.options : {};
  const builtIn = isRec(rec.built_in) ? rec.built_in : {};
  const readings = isRec(rec.readings) ? rec.readings : {};
  return {
    observed_at: time(rec.observed_at),
    options: {
      live_lists: bool(options.live_lists),
      published_lists: bool(options.published_lists),
    },
    built_in: {
      dataset_version: str(builtIn.dataset_version),
      generated_at: time(builtIn.generated_at),
    },
    readings: {
      state: str(readings.state) ?? 'unknown',
      dataset_version: str(readings.dataset_version),
      generated_at: time(readings.generated_at),
      fetched_at: time(readings.fetched_at),
      from_cache: readings.from_cache === true,
      last_failure: readFailure(readings.last_failure),
    },
    login_types: list(rec.login_types, str),
    logins: list(rec.logins, readModelListLogin),
    // A server before self-refreshing key lists sends no `keys`: null, never an empty list.
    keys: Array.isArray(rec.keys) ? list(rec.keys, readModelListKeyRow) : null,
  };
};

/*
 * Key model lists (key-model-lists.md 7.1): the same leniency. A row without its `key` object is not a key row
 * and is left out; a missing count is null, a missing list empty (`unlisted`: null, as with its count).
 */

const strings = (value: unknown): string[] => list(value, str);

export const readModelListKey = (value: unknown): ProvimuxModelListKey | null => {
  if (!isRec(value)) return null;
  return {
    type: str(value.type) ?? 'unknown',
    name: str(value.name) ?? '',
    fixed: value.fixed === true,
    not_asked: str(value.not_asked),
    configured_models: num(value.configured_models),
    unlisted_models: num(value.unlisted_models),
    learned: strings(value.learned),
    unlisted: Array.isArray(value.unlisted) ? strings(value.unlisted) : null,
  };
};

export const readModelListKeyModel = (value: unknown): ProvimuxModelListKeyModel | null => {
  const model = readModelListModel(value);
  if (model === null || !isRec(value)) return null;
  return { ...model, listed: bool(value.listed) };
};

export const readModelListKeyRow = (value: unknown): ProvimuxModelListKeyRow | null => {
  const row = readModelListLogin(value);
  if (row === null || !isRec(value)) return null;
  const key = readModelListKey(value.key);
  if (key === null) return null;
  return {
    ...row,
    models: Array.isArray(value.models) ? list(value.models, readModelListKeyModel) : null,
    key,
  };
};

/*
 * Savings (04-console-page.md section 6): a missing count or amount is 0 (the contract's "0 when"), a missing
 * rate, price or time is null, a missing list is empty, an unknown kind, source, match or basis stays as it came.
 */

const zero = (value: unknown): number => num(value) ?? 0;

/** A calendar day, YYYY-MM-DD, or null. */
const day = (value: unknown): string | null => {
  const text = str(value);
  return text !== null && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};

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

// --- GET /provimux/virtual-models ---------------------------------------------------------------------------

export const readVirtualModelAccount = (value: unknown): ProvimuxVirtualModelAccount | null => {
  if (!isRec(value)) return null;
  return {
    auth_index: str(value.auth_index),
    provider: str(value.provider) ?? 'unknown',
    kind: str(value.kind),
    priority: num(value.priority),
    host: str(value.host),
    login: readLogin(value.login),
  };
};

const readVirtualModel = (value: unknown): ProvimuxVirtualModel | null => {
  if (!isRec(value)) return null;
  const name = str(value.name);
  if (name === null) return null;
  return {
    name,
    set_by: list(value.set_by, str),
    accounts: num(value.accounts) ?? 0,
    copies: list(value.copies, (copy) => {
      if (!isRec(copy)) return null;
      const id = str(copy.id);
      return id === null ? null : { id, accounts: num(copy.accounts) ?? 0 };
    }),
  };
};

/**
 * The rule-applied marker. Without one (a gateway older than it), null: the page then cannot tell an answer
 * from before a write and reads again on its own clock. A generation that is not a number makes it unreadable too.
 */
export const readRuleApplied = (value: unknown): ProvimuxRuleApplied | null => {
  if (!isRec(value)) return null;
  const generation = num(value.generation);
  if (generation === null) return null;
  return {
    generation,
    config_etag: str(value.config_etag),
  };
};

const readOtherModel = (value: unknown): ProvimuxOtherModel | null => {
  if (!isRec(value)) return null;
  const name = str(value.name);
  if (name === null) return null;
  return { name, accounts: list(value.accounts, readVirtualModelAccount) };
};

const readRefusedName = (value: unknown): ProvimuxRefusedName | null => {
  if (!isRec(value)) return null;
  const name = str(value.name);
  const lastAt = time(value.last_at);
  if (name === null || lastAt === null) return null;
  return { name, requests: num(value.requests) ?? 0, last_at: lastAt };
};

/**
 * Virtual models and the state of models.only-virtual-models. A state the console cannot read is taken as off;
 * an unknown reason for not applying is kept as it came (the page then treats the switch as not applying).
 */
export const readVirtualModels = (value: unknown): ProvimuxVirtualModelsResponse => {
  const rec = isRec(value) ? value : {};
  const state = isRec(rec.only_virtual_models) ? rec.only_virtual_models : {};
  const refused = isRec(rec.refused) ? rec.refused : null;
  return {
    observed_at: time(rec.observed_at),
    only_virtual_models: {
      enabled: state.enabled === true,
      applies: state.applies !== false,
      not_applied: state.applies === false ? (str(state.not_applied) ?? 'unknown') : null,
    },
    applied: readRuleApplied(rec.applied),
    virtual_models: list(rec.virtual_models, readVirtualModel),
    keep_ignored: list(rec.keep_ignored, (item) => {
      if (!isRec(item) || typeof item.value !== 'string') return null;
      return { value: item.value, reason: str(item.reason) ?? 'unknown' };
    }),
    others: list(rec.others, readOtherModel),
    refused: refused
      ? {
          since: time(refused.since),
          names: list(refused.names, readRefusedName),
          truncated: refused.truncated === true,
        }
      : null,
  };
};
