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
  ProvimuxReasoning,
  ProvimuxRecordedCooldown,
  ProvimuxRuleApplied,
} from './types';
import { bool, dayOrMonth, isRec, list, num, str, time } from './primitives';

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
    release_date: dayOrMonth(value.release_date),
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
