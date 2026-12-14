/**
 * Provimux's two console endpoints (PUI-13/14), as the console reads them. Contract: Provimux
 * `.github/provimux/design/pui13/openapi.yaml` and `05-console-contract.md`, section 5.
 *
 * The server only adds fields. The console ignores fields it does not know, reads a missing field as null and keeps
 * an enum value it does not know as it came (the pages show it as unknown, never as an error).
 */

/** RFC 3339 in UTC, with the fraction of a second that was recorded. Compare as times, never as strings. */
export type Timestamp = string;

export interface ProvimuxLogin {
  /** Auth file name, only for a login the credentials page lists under a file. */
  name: string | null;
  /** Account email, under the same condition as name. */
  email: string | null;
  /** A login's label, or a configured key's: the OpenAI-compatible entry's name, or "<provider>-apikey". */
  label: string | null;
}

export interface ProvimuxLimits {
  /** Context window in tokens; null when not known. */
  context: number | null;
  /** Largest output in tokens; null when not known. */
  output: number | null;
}

export interface ProvimuxReasoning {
  /** Discrete effort levels; empty for a budget-only model. */
  levels: string[];
  budget: { min: number; max: number; zero_allowed: boolean; dynamic_allowed: boolean } | null;
}

export type ProvimuxCooldownReason =
  | 'quota'
  | 'credential_quota'
  | 'transient_rate_limit'
  | 'transient_error'
  | 'unauthorized'
  | 'payment_required'
  | 'not_found'
  | 'model_not_supported'
  | 'invalid_grant'
  | 'cloudflare_challenge'
  | 'unknown'
  | (string & {});

/** A cooldown as the auth manager recorded it: a timer with a reason code, not an availability verdict. */
export interface ProvimuxRecordedCooldown {
  scope: 'credential' | 'model' | (string & {});
  /** The model the cooldown is recorded under (scope "model"); null for "credential". */
  model: string | null;
  reason: ProvimuxCooldownReason;
  until: Timestamp;
  http_status: number | null;
  backoff_level: number | null;
}

export interface ProvimuxModelRoute {
  /** Joins with auth_index of GET /credentials and auth-index of GET /config. */
  auth_index: string | null;
  provider: string;
  /** "oauth" = subscription login (green), "apikey" = API key (amber). */
  kind: 'oauth' | 'apikey' | (string & {}) | null;
  /** null when the server did not say (never 0 by default). */
  priority: number | null;
  /** Host of an API key's base URL. */
  host: string | null;
  login: ProvimuxLogin;
  limits: ProvimuxLimits;
  reasoning: ProvimuxReasoning | null;
  recorded_cooldown: ProvimuxRecordedCooldown | null;
}

export interface ProvimuxModel {
  id: string;
  display_name: string | null;
  owned_by: string | null;
  /**
   * When its provider released the model: a day (`2026-11-09`), or a month (`2026-06`) where the source states no
   * day. Left out by a gateway that does not send it, and for a model none of whose routes names a providers.dev
   * entry; null once read.
   */
  release_date?: string | null;
  /** What all routes agree on; null where they do not or none declares it. */
  limits: ProvimuxLimits;
  /** Highest priority first. Not a prediction of which route a request gets. */
  routes: ProvimuxModelRoute[];
}

export interface ProvimuxModelRoutesResponse {
  observed_at: Timestamp | null;
  models: ProvimuxModel[];
  /** Which rule of models.only-virtual-models the answer reflects; null from a gateway without the marker. */
  applied?: ProvimuxRuleApplied | null;
}

export interface ProvimuxLiveListFailure {
  at: Timestamp;
  /** http_status, credentials, invalid_response, network or other. */
  category: string;
  http_status: number | null;
}

/*
 * Model lists: GET /v8/management/provimux/model-lists. Contract: Provimux
 * `.github/provimux/design/pui13/openapi.yaml` (ModelListsResponse) and `design/model-lists.md` section 5.5. Per
 * login, which source decides its models (its vendor's live list, the published list, the built-in list or none),
 * plus the held providers.dev `readings` snapshot status and config API keys.
 */

/** Which source decides a login's models now; another value is unknown to this console. */
export type ProvimuxModelListSource = 'live' | 'published' | 'built-in' | 'none' | (string & {});

export interface ProvimuxModelListLive {
  /** The vendor has a list and this login is asked. */
  supported: boolean;
  /** A list of this account is held and not older than 7 days. */
  held: boolean;
  /** A list of this account is held but was not refreshed for 7 days, so the login no longer uses it. */
  expired: boolean;
  fetched_at: Timestamp | null;
  /** Read from the disk cache at start, not fetched again yet. */
  from_cache: boolean;
  fetching: boolean;
  listed_models: number | null;
  last_failure: ProvimuxLiveListFailure | null;
}

/** "live" (the vendor's list stated it), "built-in" (the catalog did), or null: no source states it. */
export type ProvimuxFieldSource = 'live' | 'built-in' | (string & {}) | null;

export interface ProvimuxModelListModel {
  id: string;
  display_name: string | null;
  /** live, built-in, provimux (added by Provimux itself), other (config, plugin, alias). */
  source: string;
  /** The vendor's list names it and the catalog lacks it. */
  learned: boolean;
  /**
   * What limits, modalities and reasoning_levels are: "requests_sent_upstream", the values the gateway registered
   * (the vendor's list or the built-in catalog) and uses for the requests it sends. Never providers.dev's values or
   * the model's limits. null: a gateway that does not say.
   */
  values_for: string | null;
  limits: ProvimuxLimits;
  modalities: { input: string[]; output: string[] };
  reasoning_levels: string[];
  sources: {
    display_name: ProvimuxFieldSource;
    context: ProvimuxFieldSource;
    output: ProvimuxFieldSource;
    input_modalities: ProvimuxFieldSource;
    output_modalities: ProvimuxFieldSource;
    reasoning_levels: ProvimuxFieldSource;
  };
}

export interface ProvimuxModelListLogin {
  auth_index: string | null;
  provider: string;
  login: ProvimuxLogin;
  disabled: boolean;
  source: ProvimuxModelListSource;
  live: ProvimuxModelListLive;
  registered_models: number | null;
  /** Models it serves that the catalog lacks. */
  learned_models: number | null;
  /** Filled only when asked for this login. */
  models: ProvimuxModelListModel[] | null;
}

export interface ProvimuxModelListsReadingsStatus {
  /** held, none or off; another value is unknown. */
  state: string;
  dataset_version: string | null;
  generated_at: Timestamp | null;
  fetched_at: Timestamp | null;
  from_cache: boolean;
  last_failure: ProvimuxLiveListFailure | null;
}

export interface ProvimuxModelListsResponse {
  observed_at: Timestamp | null;
  options: { live_lists: boolean | null; published_lists: boolean | null };
  built_in: { dataset_version: string | null; generated_at: Timestamp | null };
  readings: ProvimuxModelListsReadingsStatus;
  login_types: string[];
  logins: ProvimuxModelListLogin[];
  /**
   * Config API keys whose model list refreshes itself or could (key-model-lists.md 7.1). null: the server sent
   * no `keys` (a Provimux before self-refreshing key lists): the console then hides the key lists' switch and
   * state, since such a server drops `fixed-models` on save.
   */
  keys: ProvimuxModelListKeyRow[] | null;
}

/*
 * Key model lists: the `keys` array of GET /v8/management/provimux/model-lists. Contract: Provimux
 * `.github/provimux/design/pui13/openapi.yaml` (ModelListKeyRow, ModelListKey, ModelListKeyModel) and
 * `design/key-model-lists.md` section 7.1. The console reads it in `normalize.ts` and interprets it in
 * `pages/keyLists/keyLists.ts`, nowhere else.
 */

/** Why a key's service is not asked for its list; another value is unknown to this console. */
export type ProvimuxKeyNotAsked = 'fixed' | 'live_lists_off' | 'no_list_endpoint' | (string & {});

export interface ProvimuxModelListKey {
  /** openai-compatibility, claude, codex, xai, meta, gemini, interactions or vertex; another is unknown. */
  type: string;
  /** An OpenAI-compatible entry's name (lower case), else the key type. */
  name: string;
  /** The key's entry says `fixed-models: true`. */
  fixed: boolean;
  /** null: its service is asked. */
  not_asked: ProvimuxKeyNotAsked | null;
  /** Rows of its `models` in config.yaml. */
  configured_models: number | null;
  /** Rows whose model the held list does not name; null without a list in use. */
  unlisted_models: number | null;
  /** Ids the key offers that no row names, as its service lists them (before the entry's prefix). */
  learned: string[];
  /** The rows counted by `unlisted_models`, by name as written; null with it. */
  unlisted: string[] | null;
}

export interface ProvimuxModelListKeyModel extends ProvimuxModelListModel {
  /** The held list names it; null without a held list. */
  listed: boolean | null;
}

/** A logins row's fields for one config API key, plus `key`. */
export interface ProvimuxModelListKeyRow extends Omit<ProvimuxModelListLogin, 'models'> {
  /** Filled only when asked for this key (`?auth_index=`). */
  models: ProvimuxModelListKeyModel[] | null;
  key: ProvimuxModelListKey;
}

/*
 * Savings (T-108): GET /v8/management/provimux/savings. Contract: Provimux `.github/provimux/design/savings/`
 * (`openapi.yaml`, `04-console-page.md` section 6). Daily totals of the server's zone, valued at list prices.
 */

/** A calendar day of the server's zone, YYYY-MM-DD. */
export type ProvimuxDay = string;

/** The `period` values the endpoint takes; the page offers all but `yesterday`. */
export type ProvimuxSavingsPeriod =
  'today' | 'yesterday' | '7d' | '30d' | 'month' | 'last_month' | 'year' | 'all';

export interface ProvimuxSavingsCoveredAmount {
  /** Sum of known receipt amounts in US dollars. Cache savings can be negative. */
  usd: number;
  known_receipts: number;
}

export interface ProvimuxSavingsValuation {
  input: ProvimuxSavingsCoveredAmount;
  output: ProvimuxSavingsCoveredAmount;
  read: ProvimuxSavingsCoveredAmount;
  write: ProvimuxSavingsCoveredAmount;
  total: ProvimuxSavingsCoveredAmount;
  without_cache: ProvimuxSavingsCoveredAmount;
  saved_by_caching: ProvimuxSavingsCoveredAmount;
}

export interface ProvimuxSavingsValuations {
  listed: ProvimuxSavingsValuation;
  charged: ProvimuxSavingsValuation;
  reference: ProvimuxSavingsValuation;
}

export interface ProvimuxSavingsUnitRates {
  input: number | null;
  output: number | null;
  cache_read: number | null;
  cache_write: Record<string, number | null>;
}

export interface ProvimuxSavingsSnapshot {
  contract_version: number | null;
  dataset_version: string | null;
  generated_at: Timestamp | null;
}

export interface ProvimuxSavingsReference {
  ref: string | null;
  status: 'known' | 'unknown' | (string & {});
  reason: string | null;
  rates: ProvimuxSavingsUnitRates | null;
}

export interface ProvimuxSavingsStamp {
  source: string | null;
  date: string | null;
}

export interface ProvimuxSavingsRegime {
  entry: string;
  snapshot: ProvimuxSavingsSnapshot | null;
  billing: string | null;
  billing_mode: string | null;
  basis: string;
  reference: ProvimuxSavingsReference | null;
  rates: ProvimuxSavingsUnitRates | null;
  stamp: ProvimuxSavingsStamp | null;
}

export interface ProvimuxSavingsCoverageGap {
  from: ProvimuxDay;
  to: ProvimuxDay;
}

export interface ProvimuxSavingsRecording {
  since: ProvimuxDay | null;
  persistent: boolean;
  saved_at: Timestamp | null;
  folded_days: number;
  pending_receipts: number;
  rejected_submissions: number;
  coverage_gap: ProvimuxSavingsCoverageGap | null;
  partial: boolean;
  integrity_error: boolean;
}

/** HTTP 503 payload when a configured local Bolt store cannot be read. */
export interface ProvimuxSavingsUnavailablePayload {
  error: string;
  recording: ProvimuxSavingsRecording;
}

export interface ProvimuxSavingsMetrics {
  requests: number;
  failures: number;
  tokens: {
    input: {
      uncached: number;
      cache_read: number;
      cache_write: number;
      cache_write_5m: number;
      cache_write_1h: number;
      cache_write_30m: number;
      cache_write_12h: number;
      total: number;
    };
    output: { total: number; reasoning: number };
    unclassified: number;
  };
  /** 0..1; null when there are no input tokens. */
  cache_hit_rate: number | null;
  /** V2 receipts represented in these metrics. */
  receipts: number;
  /** V2 receipt counts per reason a routing fact, rate or monetary result is missing. */
  unknown_reasons: Record<string, number>;
  /** V2 per-component monetary valuations with known-receipt coverage. */
  valuations: ProvimuxSavingsValuations;
  /** Estimates at list prices. Amounts can be negative. */
  estimate: {
    cost_usd: number;
    cost_without_cache_usd: number;
    saved_by_caching_usd: number;
    priced_requests: number;
    unpriced_requests: number;
    unpriced_tokens: number;
    /** Priced with today's list because their day recorded no price. */
    floating_requests: number;
  };
  /** Charges an upstream reported; not an estimate. Integral nanodollars preserved verbatim. */
  reported_cost: {
    charge_nanodollars: number;
    usd: number;
    byok_upstream_nanodollars: number;
    byok_upstream_usd: number;
    requests: number;
  };
}

export interface ProvimuxSavingsKey {
  /** 16 hex characters; '' = no client key; '~other' = folded rows. */
  id: string;
  /** The key's last 4 characters, only for keys of 16 characters or more. */
  tail: string | null;
  /** Reserved; null in this version. */
  name: string | null;
}

export type ProvimuxSavingsDimension =
  'day' | 'month' | 'kind' | 'provider' | 'host' | 'model' | 'key';

/** The metrics of one combination; only the dimensions named in `by` are present. */
export interface ProvimuxSavingsRow extends ProvimuxSavingsMetrics {
  day?: ProvimuxDay;
  /** YYYY-MM */
  month?: string;
  kind?: 'oauth' | 'apikey' | 'unknown' | (string & {});
  provider?: string;
  /** '' for a login and for a key on its provider's own address. */
  host?: string;
  /** '~other' for folded rows. */
  model?: string;
  key?: ProvimuxSavingsKey;
}

export interface ProvimuxSavingsBreakdown {
  by: ProvimuxSavingsDimension[];
  rows: ProvimuxSavingsRow[];
  truncated: boolean;
}

export interface ProvimuxSavingsPrice {
  /** `providers.dev` for entry-priced v1 rows; another string is shown as other. */
  source: 'providers.dev' | (string & {});
  /** The entry the price was taken from, e.g. claude-subscription/claude-opus-5-5. */
  id: string;
  /** Optional price period timestamp for v1 rows whose price changed within the range. */
  period?: string | null;
  /** `entry`: the entry the row's answers named. */
  match: 'entry' | (string & {});
  basis: 'recorded' | 'current' | 'mixed' | (string & {});
  /** US dollars per million tokens. */
  input_per_mtok: number;
  output_per_mtok: number;
  cache_read_per_mtok: number | null;
  cache_write_per_mtok: number | null;
  cache_write_1h_per_mtok: number | null;
  cache_write_30m_per_mtok: number | null;
  cache_write_12h_per_mtok: number | null;
}

export interface ProvimuxSavingsModel {
  /** Stable opaque ID of the model-price group and its recorded pricing regime. */
  row_id: string;
  /** Recorded v2 pricing regime; null on legacy v1 rows. */
  regime: ProvimuxSavingsRegime | null;
  provider: string;
  model: string;
  requests: number;
  tokens: number;
  /** Legacy v1 price projection; null on v2 rows (whose regime is in `regime`) and unpriced rows. */
  price: ProvimuxSavingsPrice | null;
  /**
   * Why requests of the model have no price, sorted; an unknown value is kept as it is.
   * Empty when every request is priced, and from a gateway that does not say.
   */
  unpriced_reasons: string[];
}

export interface ProvimuxSavingsResponse {
  /** The contract's Timestamp; null only when a server sent none (read leniently). */
  observed_at: Timestamp | null;
  timezone: string;
  utc_offset_seconds: number;
  today: ProvimuxDay;
  range: { period: string | null; from: ProvimuxDay; to: ProvimuxDay };
  recording: ProvimuxSavingsRecording;
  prices: {
    currency: 'USD' | (string & {});
    /** `base` (v1 base list rates) or `conditional` (v2 rates captured per receipt); null if omitted. */
    rates: 'base' | 'conditional' | (string & {}) | null;
    /**
     * The providers.dev dataset whose readings price the rows; `dataset_version` is null when
     * no single catalog covers the range (per-group v2 snapshots appear under `models[].regime`).
     */
    providers_dev: {
      url: string;
      dataset_version: string | null;
      generated_at: Timestamp | null;
    } | null;
  };
  totals: ProvimuxSavingsMetrics;
  /** In the order of the request's `group` values. */
  breakdowns: ProvimuxSavingsBreakdown[];
  models: ProvimuxSavingsModel[];
  models_truncated: boolean;
  reported_cost_hosts: string[];
  /**
   * Requests by the name the client sent (`include=requested_models`): an alias under the alias,
   * a prefixed name with its prefix. null when not asked for, or from a gateway without it.
   */
  requested_models: ProvimuxRequestedModels | null;
}

/** The Models page's 30 days of use: the savings answer, and the days before `requested_models.from` by model. */
export interface ProvimuxModelUsage extends ProvimuxSavingsResponse {
  /** The range's days before the requested names start, grouped by model; absent or null when not needed. */
  before?: ProvimuxSavingsBreakdown | null;
  /** Those days were needed and could not be read. */
  before_failed?: boolean;
}

export interface ProvimuxRequestedModels {
  /** The first day of the range that has requested names; the days before count only in the rows. null: none. */
  from: ProvimuxDay | null;
  /** Most requests first; `~other` holds the names folded past a day's limit. */
  models: Array<{ model: string; requests: number }>;
  /** More than 2000 names: the rest are left out. */
  truncated: boolean;
}

// --- GET /provimux/virtual-models (models.only-virtual-models) ----------------------------------------------

/** One account that offers a model name, identified as a route of /provimux/model-routes is. */
export interface ProvimuxVirtualModelAccount {
  auth_index: string | null;
  provider: string;
  /** "oauth" = a subscription login, "apikey" = an API key. */
  kind: 'oauth' | 'apikey' | (string & {}) | null;
  priority: number | null;
  /** The host of an API key's base URL; null for a login. */
  host: string | null;
  login: ProvimuxLogin;
}

/** What made a name a virtual model: an alias row or `models.only-virtual-models.keep`. */
export type ProvimuxVirtualModelSetBy = 'alias' | 'keep' | (string & {});

export interface ProvimuxVirtualModel {
  /** As written where it was set, trimmed; compared exactly (`GPT-5.5` and `gpt-5.5` are two names). */
  name: string;
  set_by: ProvimuxVirtualModelSetBy[];
  /** Enabled accounts that register it now; 0 when nothing answers it. */
  accounts: number;
  /**
   * The ids served through the virtual model that are not its bare name: under an account's prefix
   * ("team-a/opus"), or with a thinking suffix an account registers as an id ("opus(high)").
   */
  copies: Array<{ id: string; accounts: number }>;
}

/**
 * Which rule of models.only-virtual-models the gateway serves now. A write's answer reflects it once
 * `config_etag` matches the write's ETag.
 */
export interface ProvimuxRuleApplied {
  generation: number;
  config_etag: string | null;
}

export interface ProvimuxOtherModel {
  /** As a client sends it, namespace and prefix included. */
  name: string;
  /** Highest priority first. */
  accounts: ProvimuxVirtualModelAccount[];
  /** When its provider released the model, as `ProvimuxModel.release_date`: a day or a month, or left out. */
  release_date?: string | null;
}

export interface ProvimuxRefusedName {
  name: string;
  requests: number;
  last_at: Timestamp;
}

export interface ProvimuxVirtualModelsResponse {
  observed_at: Timestamp | null;
  only_virtual_models: {
    enabled: boolean;
    /** false: the gateway does not decide names itself (Home); nothing is held back. */
    applies: boolean;
    /** Why it does not apply: 'home', or a reason this console does not know. */
    not_applied: 'home' | (string & {}) | null;
  };
  /**
   * The rule the answer describes: the one applied now, which after a write stays the one before it until every
   * account has registered again. null from a gateway without the marker.
   */
  applied: ProvimuxRuleApplied | null;
  /** Every virtual model configured by the owner. Sorted by name. */
  virtual_models: ProvimuxVirtualModel[];
  /** `keep` entries the gateway ignores: a pattern, empty, or `auto` (`reserved`). The value as written. */
  keep_ignored: Array<{ value: string; reason: 'pattern' | 'empty' | 'reserved' | (string & {}) }>;
  /** Every other model an enabled account offers: held back while the switch is on, served otherwise. */
  others: ProvimuxOtherModel[];
  /** Requests refused because the name is held back; null while the switch is off or does not apply. */
  refused: {
    since: Timestamp | null;
    /** Most recent first. */
    names: ProvimuxRefusedName[];
    /** More than 256 names were refused; the rest are not counted. */
    truncated: boolean;
  } | null;
}
