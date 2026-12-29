import type {
  ProvimuxOtherModel,
  ProvimuxRefusedName,
  ProvimuxVirtualModel,
  ProvimuxVirtualModelAccount,
  ProvimuxVirtualModelsResponse,
} from './types';
import { readLogin, readRuleApplied } from './normalize';
import { dayOrMonth, isRec, list, num, str, time } from './primitives';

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

const readOtherModel = (value: unknown): ProvimuxOtherModel | null => {
  if (!isRec(value)) return null;
  const name = str(value.name);
  if (name === null) return null;
  return {
    name,
    accounts: list(value.accounts, readVirtualModelAccount),
    release_date: dayOrMonth(value.release_date),
  };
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
