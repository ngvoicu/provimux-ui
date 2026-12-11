/**
 * The provider models that are not served, under the page's filters. With "Serve only virtual models" on, the
 * gateway serves no model under its own name, so such a model has no route: the search, "Served by" and the
 * "Learned" view read the accounts that offer it instead. The view's rows and its tab's count both come from
 * the one list made here (`viewRows`). Pure.
 */
import type { ProvimuxModelListsResponse } from '../../api/types';
import type { AliasEntry } from '../aliases/types';
import { learnedByIndex } from '../keyLists/keyLists';
import type { ModelsFilter } from './catalogFilter';
import { otherMatches, type OtherItem } from './onlyVirtualModelsAnswer';

/** What each key learned from its service's list, by its auth index: the names it serves them under. */
export type LearnedNames = ReadonlyMap<string, ReadonlyMap<string, string>>;

/**
 * Every key's learned names, its prefix included, as the cards' lines read them (`buildNames`). A held-back model
 * has no route to carry the "learned" mark, so "Not served" joins it from the key rows of the model lists.
 */
export function learnedNamesOf(
  lists: Pick<ProvimuxModelListsResponse, 'keys'> | null,
  entries: readonly AliasEntry[]
): LearnedNames {
  return learnedByIndex(lists, (index) => {
    const entry = entries.find((e) => e.store === 'api-key' && e.authIndexes.includes(index));
    return entry?.store === 'api-key' ? entry.prefix : null;
  });
}

/** A not-served model one of its keys learned by itself (the names of a key's list are compared in lower case). */
export const otherLearned = (item: Pick<OtherItem, 'key' | 'accounts'>, learned: LearnedNames) =>
  item.accounts.some(
    (account) =>
      account.kind === 'apikey' &&
      account.auth_index !== null &&
      learned.get(account.auth_index)?.has(item.key.toLowerCase()) === true
  );

/**
 * The models "Not served" lists under a filter: by the search and "Served by" in every case; under "Learned",
 * only what a key learned by itself. The other views ask about routes (several accounts, cooling down, a problem,
 * paid per token while subscribed), which a model that is not served does not have: they list none.
 */
export function notServedMatching(
  items: readonly OtherItem[],
  filter: ModelsFilter,
  entries: readonly AliasEntry[],
  learned: LearnedNames
): OtherItem[] {
  if (filter.view !== 'all' && filter.view !== 'learned') return [];
  return items.filter(
    (item) =>
      (filter.view === 'all' || otherLearned(item, learned)) && otherMatches(item, filter, entries)
  );
}
