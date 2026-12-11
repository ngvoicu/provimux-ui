/**
 * "Not served" under the page's filters, and what the list says when a filter leaves it empty. With "Serve only
 * virtual models" on, one filter drives two lists: the cards (virtual models and what is served with them) and
 * "Not served". Both the section and the empty message read the one list made here, so the message never says
 * "no match" above rows that match. Pure.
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

/**
 * What the list says in place of its rows:
 * - `none`: nothing; rows are drawn, or no filter narrows the list;
 * - `no-models`: no account offers a model at all, served or not;
 * - `no-match`: a filter narrows the list and nothing matches it, served or not;
 * - `not-served`: a filter narrows the list and every match is under "Not served" (only virtual models are
 *   served, and none of the matches is one yet);
 * - `reading`: it would say "no model" or "no match", but a read that can still add names has not answered:
 *   an empty result is not known to be empty yet, so the list waits instead of saying so. "No match" waits
 *   for the routes and for what the gateway holds back; "no model" only for the latter, since the page
 *   without routes draws the configuration's own names and says at once when it has none.
 */
export type ModelsEmptyState = 'none' | 'no-models' | 'no-match' | 'not-served' | 'reading';

export interface ModelsEmptyInput {
  /** A search, "Served by" or a view narrows the list. */
  narrowed: boolean;
  /** "Serve only virtual models" is on: what is not a virtual model is under "Not served". */
  onlyVirtual: boolean;
  /** The cards before the filter, and how many pass it. */
  cards: number;
  cardsShown: number;
  /** "Not served" before the filter, and how many of it the filter lists. */
  notServed: number;
  notServedShown: number;
  /** The routes have not answered yet: the cards can still grow. */
  routesReading?: boolean;
  /** What the gateway holds back has not answered yet: "Not served" is not known. */
  notServedReading?: boolean;
}

export function modelsEmptyState(input: ModelsEmptyInput): ModelsEmptyState {
  const notServed = input.onlyVirtual ? input.notServed : 0;
  const notServedShown = input.onlyVirtual ? input.notServedShown : 0;
  if (input.cards === 0 && notServed === 0) return input.notServedReading ? 'reading' : 'no-models';
  if (!input.narrowed || input.cardsShown > 0) return 'none';
  if (notServedShown > 0) return 'not-served';
  return input.routesReading || input.notServedReading ? 'reading' : 'no-match';
}
