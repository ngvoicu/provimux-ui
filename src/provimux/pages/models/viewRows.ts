/**
 * The rows of the Models page's three views (design models-page.md): Provider models, Virtual models and
 * Excluded. Every name of the page is in exactly one of the first two; the search, "Served by" and "Show" are
 * the page's, so they narrow all three, and each view's count is the number of rows it lists. One list feeds
 * both a view and its count, so a count never disagrees with its rows; and a view with no match says which
 * other view holds them. Pure.
 */
import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import type { ProvimuxModelListsResponse, ProvimuxModelRoutesResponse } from '../../api/types';
import type { AliasEntry } from '../aliases/types';
import { ruleMatchesQuery, type ExcludedModel, type Place } from '../excluded/exclusions';
import { MODELS_VIEWS, type ModelsView, type ViewCounts } from './address';
import type { NameItem } from './catalog';
import { lineProviderKeys, matches, sections, type ModelsFilter } from './catalogFilter';
import { providerOfEntry } from './catalogReads';
import { notServedMatching, type LearnedNames } from './notServedFilter';
import { byUse, type OtherItem } from './onlyVirtualModelsAnswer';
import { keepable } from './onlyVirtualModelsSetting';

/** The DOM id of a view's tab, and of the one panel the tabs show their view in. */
export const viewTabId = (view: ModelsView) => `pmx-models-tab-${view}`;
export const VIEW_PANEL_ID = 'pmx-models-panel';

// --- which view a name is in -----------------------------------------------------------------------------

export interface NamesInput {
  /** Every name of the page (`buildNames`). */
  items: readonly NameItem[];
  /** "Serve only virtual models" is on: what is not a virtual model is not served. */
  onlyVirtual: boolean;
  /** Served with a virtual model: its copies under an account's prefix, and its spellings with a level. */
  alsoServed: ReadonlySet<string>;
  /** Of them, the spellings with a thinking level: drawn on their name's card, never rows of their own. */
  levelKeys: ReadonlySet<string>;
  /** Every model the gateway says is not a virtual model (`othersOf`), with the accounts that offer it. */
  others: readonly OtherItem[];
}

/** Every name of the page, each in one list. */
export interface NamesByView {
  /** Virtual models: the names an alias row gives, and the models kept under their own name. */
  virtual: NameItem[];
  /** While only virtual models are served: virtual models under an account's prefix, served as they are. */
  copies: NameItem[];
  /** Provider models while every model is served: each with its routes. */
  provider: NameItem[];
  /** Provider models while only virtual models are served: none is served, each with who offers it. */
  notServed: OtherItem[];
}

/**
 * Where each name stands. A virtual model is in Virtual models whatever the gateway still says of it (a name
 * just made over a model's own name is still among its `others` until it applies the change), so no name is
 * listed twice.
 */
export function namesByView(input: NamesInput): NamesByView {
  const rows = input.items.filter((item) => !input.levelKeys.has(item.key));
  const virtual = rows.filter((item) => item.virtual || item.fresh);
  const rest = rows.filter((item) => !item.virtual && !item.fresh);
  if (!input.onlyVirtual) return { virtual, copies: [], provider: rest, notServed: [] };
  const own = new Set(virtual.map((item) => item.key));
  const notServed = input.others.filter(
    (other) => !own.has(other.key) && !input.alsoServed.has(other.key)
  );
  const listed = new Set(notServed.map((other) => other.key));
  for (const item of rest) {
    if (listed.has(item.key) || input.alsoServed.has(item.key)) continue;
    notServed.push({
      key: item.key,
      name: item.name,
      requests: item.requests,
      released: item.released,
      accounts: [],
    });
  }
  return {
    virtual,
    copies: rest.filter((item) => input.alsoServed.has(item.key)),
    provider: [],
    notServed: notServed.sort(byUse),
  };
}

// --- the rows under the page's filters -------------------------------------------------------------------

export interface ViewRowsInput extends NamesInput {
  filter: ModelsFilter;
  entries: readonly AliasEntry[];
  /** What each key learned by itself, for "Learned" on a model that is not served (it has no route). */
  learned: LearnedNames;
  /** The rows a "Serve here" switch was pressed on, as they were then: they stay where they are. */
  heldCards?: ReadonlyMap<string, NameItem>;
  heldOthers?: ReadonlyMap<string, OtherItem>;
}

export interface ViewRows {
  /** Virtual models, as `sections` orders them; then, only virtual models served, their copies, by use. */
  virtual: NameItem[];
  copies: NameItem[];
  /** Provider models with their routes: used in 30 days, most used first; then every other one, by name. */
  used: NameItem[];
  rest: NameItem[];
  /** Provider models that are not served (only virtual models are): used ones, most used first; then the rest. */
  notServedUsed: OtherItem[];
  notServedRest: OtherItem[];
  /**
   * Rows kept in their place after a "Serve here" switch though no account offers the model any more: drawn,
   * and left out of every count.
   */
  ghosts: ReadonlySet<string>;
  /** How many rows Virtual models and Provider models list under the filters, and with no filter at all. */
  shown: Pick<ViewCounts, 'virtual' | 'provider'>;
  totals: Pick<ViewCounts, 'virtual' | 'provider'>;
}

const usedInPeriod = (item: { requests: number | null }) => (item.requests ?? 0) > 0;

export const isNarrowed = (filter: ModelsFilter): boolean =>
  filter.query.trim() !== '' || filter.provider !== 'all' || filter.view !== 'all';

/**
 * Where a filter set by one press away from the list (a settings card's "Show the models…") is shown: the
 * view on screen when it holds a match, otherwise the first view that does; null when none does, and the
 * view stays. A filter typed or picked in the bar never moves the view: its counts are right there.
 */
export function viewHolding(found: ViewCounts, onScreen: ModelsView | null): ModelsView | null {
  if (onScreen !== null && found[onScreen] > 0) return onScreen;
  return MODELS_VIEWS.find((view) => found[view] > 0) ?? null;
}

/** The rows Virtual models and Provider models draw, and their counts. */
export function viewRows(input: ViewRowsInput): ViewRows {
  const { filter, entries } = input;
  const names = namesByView(input);
  const heldCards = input.heldCards ?? new Map<string, NameItem>();
  const heldOthers = input.heldOthers ?? new Map<string, OtherItem>();
  const read = new Set(input.items.map((item) => item.key));
  const ghosts = new Set<string>();

  // A held row passes a filter it passed when its switch was pressed: an account it has lost since is the one
  // the owner is looking at.
  const passes = (item: NameItem) => {
    const held = heldCards.get(item.key);
    return matches(item, filter, entries) || (held ? matches(held, filter, entries) : false);
  };
  const virtual = sections(names.virtual.filter(passes)).virtual;
  // A copy is not a virtual model by itself (no alias row gives it): most used first, as the used ones are.
  const copies = names.copies
    .filter(passes)
    .sort((a, b) => (b.requests ?? 0) - (a.requests ?? 0) || a.name.localeCompare(b.name));

  let provider: NameItem[] = [];
  let notServed: OtherItem[] = [];
  if (!input.onlyVirtual) {
    // A held card the reads have lost: drawn without its routes (the proxy serves none).
    const lost = [...heldCards.values()]
      .filter((held) => !read.has(held.key))
      .map((held): NameItem => ({
        ...held,
        lines: [],
        accounts: 0,
        problems: [],
        edited: false,
        learned: false,
        paid: null,
      }));
    for (const ghost of lost) ghosts.add(ghost.key);
    provider = [...names.provider, ...lost].filter(passes);
  } else {
    const listed = new Set([...names.notServed.map((other) => other.key), ...read]);
    const lost = [...heldOthers.values()]
      .filter((held) => !listed.has(held.key))
      .map((held): OtherItem => ({ ...held, accounts: [] }));
    for (const ghost of lost) ghosts.add(ghost.key);
    const all = lost.length ? [...names.notServed, ...lost].sort(byUse) : names.notServed;
    if (!isNarrowed(filter)) notServed = all;
    else {
      const passing = new Set(
        [
          ...notServedMatching(all, filter, entries, input.learned),
          ...notServedMatching([...heldOthers.values()], filter, entries, input.learned),
        ].map((item) => item.key)
      );
      notServed = all.filter((item) => passing.has(item.key));
    }
  }

  const counted = (list: ReadonlyArray<{ key: string }>) =>
    list.filter((item) => !ghosts.has(item.key)).length;
  const { used, rest } = sections(provider);
  return {
    virtual,
    copies,
    used,
    rest,
    notServedUsed: notServed.filter(usedInPeriod),
    notServedRest: notServed.filter((item) => !usedInPeriod(item)),
    ghosts,
    shown: {
      virtual: virtual.length + copies.length,
      provider: counted(provider) + counted(notServed),
    },
    totals: {
      virtual: names.virtual.length + names.copies.length,
      provider: names.provider.length + names.notServed.length,
    },
  };
}

// --- excluded models under the page's filters ------------------------------------------------------------

/**
 * Which login type each subscription's auth index belongs to, from the routes and the model lists: "Served by"
 * can name one login, and an exclusion of its type takes the model out of it too.
 */
export function loginChannels(
  routes: Pick<ProvimuxModelRoutesResponse, 'models'> | null,
  lists: Pick<ProvimuxModelListsResponse, 'logins'> | null
): Map<string, string> {
  const channels = new Map<string, string>();
  for (const model of routes?.models ?? []) {
    for (const route of model.routes) {
      if (route.kind === 'oauth' && route.auth_index) {
        channels.set(route.auth_index, normalizeOAuthProviderKey(route.provider));
      }
    }
  }
  for (const login of lists?.logins ?? []) {
    if (login.auth_index && !channels.has(login.auth_index)) {
      channels.set(login.auth_index, normalizeOAuthProviderKey(login.provider));
    }
  }
  return channels;
}

/** The "Served by" values a place of exclusions answers to: those of the accounts it takes a model out of. */
export function placeProviderKeys(
  place: Place,
  entries: readonly AliasEntry[],
  channels: ReadonlyMap<string, string>
): string[] {
  if (place.kind === 'key') {
    return lineProviderKeys(
      {
        provider: providerOfEntry(place.entry),
        access: 'api',
        entryId: place.entry.id,
        authIndex: place.entry.authIndex,
        host: place.entry.host,
      },
      entries
    );
  }
  const keys = new Set(['logins', `login:${place.type}`, `id:${place.type}`]);
  for (const [index, channel] of channels) {
    if (channel === place.type) keys.add(`account:${index}`);
  }
  return [...keys];
}

/** What the search reads of a place besides its rule: the service, the key's family, host and entry name. */
const placeWords = (place: Place): Array<string | null> =>
  place.kind === 'logins'
    ? [place.type, place.service]
    : [place.entry.family, place.entry.host, place.entry.groupName, place.service];

/**
 * The excluded models the view lists under the page's search and "Served by", each with only the exclusions of
 * the places the filter names. The search finds a rule by its text, by a model it takes out (`claude-*` answers
 * `claude-opus-4-1`), and by its place. A rule has no route, so the "Show" views, which ask about routes, list
 * none: the view then says where the matches are.
 */
export function excludedMatching(
  items: readonly ExcludedModel[],
  filter: ModelsFilter,
  entries: readonly AliasEntry[],
  channels: ReadonlyMap<string, string>
): ExcludedModel[] {
  if (filter.view !== 'all') return [];
  const query = filter.query.trim();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.flatMap((item) => {
    const exclusions =
      filter.provider === 'all'
        ? item.exclusions
        : item.exclusions.filter((exclusion) =>
            placeProviderKeys(exclusion.place, entries, channels).includes(filter.provider)
          );
    if (!exclusions.length) return [];
    if (words.length && !ruleMatchesQuery(item.rule, query)) {
      const text = [item.rule, ...exclusions.flatMap((exclusion) => placeWords(exclusion.place))]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!words.every((word) => text.includes(word))) return [];
    }
    return [{ ...item, exclusions }];
  });
}

// --- a view with no row ----------------------------------------------------------------------------------

/**
 * What a view says in place of its rows:
 * - `none`: nothing, it has rows;
 * - `reading`: a read that can still add names has not answered, so an empty result is not known to be empty;
 * - `no-models`: no account offers a model at all;
 * - `empty`: the view has no row though nothing narrows it (no virtual model yet; nothing excluded);
 * - `no-match`: the filters leave it empty.
 * `elsewhere` names the other views that list rows now, with how many: the way out, in one press.
 */
export type ViewEmptyKind = 'none' | 'reading' | 'no-models' | 'empty' | 'no-match';

export interface ViewEmptyState {
  kind: ViewEmptyKind;
  elsewhere: Array<{ view: ModelsView; count: number }>;
}

export interface ViewEmptyInput {
  view: ModelsView;
  /** A search, "Served by" or a "Show" view narrows the page. */
  narrowed: boolean;
  /** The rows the view draws, the ones held in place after a switch included. */
  drawn: number;
  /** How many rows each view lists under the filters. */
  shown: ViewCounts;
  /** How many names accounts offer at all, virtual models or not, with no filter. */
  models: number;
  /** A read that can still add rows has not answered yet: the routes, what the gateway holds back, a list. */
  reading?: boolean;
  /**
   * Of those reads, the one of what the gateway holds back. "No model yet" waits for it alone: without the
   * routes the page draws the configuration's own names, and says at once when it has none.
   */
  heldBackReading?: boolean;
}

export function viewEmptyState(input: ViewEmptyInput): ViewEmptyState {
  if (input.drawn > 0) return { kind: 'none', elsewhere: [] };
  if (input.view !== 'excluded') {
    if (input.heldBackReading) return { kind: 'reading', elsewhere: [] };
    if (input.models === 0) return { kind: 'no-models', elsewhere: [] };
    if (input.reading) return { kind: 'reading', elsewhere: [] };
  }
  const elsewhere = MODELS_VIEWS.filter((view) => view !== input.view && input.shown[view] > 0).map(
    (view) => ({ view, count: input.shown[view] })
  );
  return { kind: input.narrowed ? 'no-match' : 'empty', elsewhere };
}

// --- a key just added, while only virtual models are served ------------------------------------------------

/**
 * "Served by" names an account (or a kind of them) none of whose models is served: only virtual models are,
 * and none of its models is one yet. The view says so once, above the rows, with one button that keeps them all.
 */
export interface NothingServedYet {
  /** The models the view lists for it now. */
  count: number;
  /** Of them, the names one write can keep (`keepBody` takes the same ones). */
  keep: string[];
}

export function nothingServedYet(input: ViewRowsInput, rows: ViewRows): NothingServedYet | null {
  if (!input.onlyVirtual || input.filter.provider === 'all') return null;
  const listed = [...rows.notServedUsed, ...rows.notServedRest].filter(
    (item) => !rows.ghosts.has(item.key)
  );
  if (!listed.length) return null;
  // Whatever else narrows the page, the claim is about the account: none of its models is served.
  const ofAccount = viewRows({
    ...input,
    filter: { query: '', provider: input.filter.provider, view: 'all' },
    heldCards: undefined,
    heldOthers: undefined,
  });
  if (ofAccount.shown.virtual > 0) return null;
  return {
    count: listed.length,
    keep: listed.filter((item) => !item.unoffered && keepable(item.name)).map((item) => item.name),
  };
}
