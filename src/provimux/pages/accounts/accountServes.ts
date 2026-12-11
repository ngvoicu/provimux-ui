/**
 * What one account serves now, for "What it serves" in its sheet on Accounts: how many of its models are not
 * virtual models (served under their own name, or held back while "Serve only virtual models" is on) and how
 * many virtual models it answers. Counted from the gateway's two answers the way Models lists its rows under
 * "Served by" this account, so a number said here is the number of rows the sheet's link opens on. Pure.
 */
import type { ProvimuxModelRoutesResponse, ProvimuxVirtualModelsResponse } from '../../api/types';
import { nameKey } from '../models/catalog';
import {
  copyKeysOf,
  levelCopiesOf,
  othersOf,
  switchState,
} from '../models/onlyVirtualModelsAnswer';
import { readSetting, virtualModelKeys } from '../models/onlyVirtualModelsSetting';

export interface AccountServes {
  /** "Serve only virtual models" is on and applied: a model that is not a virtual model is held back. */
  onlyVirtual: boolean;
  /**
   * Its models that are not virtual models: the rows Provider models lists for it. Held back while the switch
   * is on, served under their own name otherwise.
   */
  provider: number;
  /**
   * The virtual models it answers (names set and names kept; while the switch is on, their copies under a
   * prefix too): the rows Virtual models lists for it.
   */
  virtual: number;
}

export interface AccountServesInput {
  /** The account's auth indexes: one for a login or a key, every key's for an OpenAI-compatible entry. */
  authIndexes: readonly string[];
  /** GET /provimux/virtual-models; null when it has not answered, or the gateway has no such answer. */
  answer: ProvimuxVirtualModelsResponse | null;
  /** GET /provimux/model-routes; null when the gateway does not say what it serves. */
  routes: Pick<ProvimuxModelRoutesResponse, 'models'> | null;
  /** The configuration as read: its `keep` joins the answer on a gateway that does not say which rule applies. */
  document: unknown;
}

/**
 * The counts, or null when they cannot be known: an answer is missing, or the account has no auth index. Never
 * zero in place of "not known": the sheet then says nothing of numbers.
 */
export function accountServes(input: AccountServesInput): AccountServes | null {
  const { answer, routes } = input;
  if (!answer || !routes || input.authIndexes.length === 0) return null;
  const indexes = new Set(input.authIndexes);
  const its = (list: ReadonlyArray<{ auth_index: string | null }>) =>
    list.some((route) => route.auth_index !== null && indexes.has(route.auth_index));

  const onlyVirtual = switchState(answer) === 'on';
  const virtualKeys = virtualModelKeys(answer, readSetting(input.document));
  const copies = copyKeysOf(answer);
  // A spelling with a thinking level is no name of its own: Models draws it on its name's row.
  const levels = levelCopiesOf(answer);

  let virtual = 0;
  let served = 0;
  for (const model of routes.models) {
    const key = nameKey(model.id);
    if (levels.has(key) || !its(model.routes)) continue;
    if (virtualKeys.has(key) || (onlyVirtual && copies.has(key))) virtual += 1;
    else served += 1;
  }
  if (!onlyVirtual) return { onlyVirtual, provider: served, virtual };
  // On, the gateway serves no model under its own name, so none has a route: it says who offers each.
  const held = othersOf(answer, virtualKeys, null).filter((other) => its(other.accounts));
  return { onlyVirtual, provider: held.length, virtual };
}
