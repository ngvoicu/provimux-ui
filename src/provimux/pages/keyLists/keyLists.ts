/**
 * Self-refreshing key lists, as the console reads them (design key-model-lists.md 7): every API key's model
 * list refreshes itself from its service unless the key is set to a fixed list. This is the one place that
 * interprets the `keys` rows of GET /provimux/model-lists (read leniently in `api/normalize.ts`): whether the
 * server has them at all, each key's state in plain categories, the models a key learned by itself, and where
 * a learned model is also served by a subscription. The proxy part is under review; a change to the contract
 * lands here and in the reader, nowhere else. Pure.
 */
import type {
  ProvimuxLiveListFailure,
  ProvimuxModelListLogin,
  ProvimuxModelListKeyRow,
  ProvimuxModelListsResponse,
  ProvimuxModelRoute,
  ProvimuxModelRoutesResponse,
} from '../../api/types';
import type { PresenceStatus } from '../../presence';
import { LIVE_LIST_OLD_MS } from '../modelLists/logic';

/** A name as the console compares names: trimmed, lower case (aliases' `nameKey`). */
const key = (name: string): string => name.trim().toLowerCase();

/**
 * Whether the connected server has self-refreshing key lists: its model-lists answer carries `keys`. false
 * when it answers without them, or has no model-lists at all (404); null while that is not known (not read
 * yet, or the read failed). The console shows the fixed-list switch, a key's list state and OpenAI-compatible
 * exclusions only on true: a server without the change drops `fixed-models` on save.
 */
export function keyListsSupported(
  lists: Pick<ProvimuxModelListsResponse, 'keys'> | null,
  presence: PresenceStatus
): boolean | null {
  if (lists) return lists.keys !== null;
  return presence === 'unsupported' ? false : null;
}

/** The key rows by auth index. */
export function keyRowsByIndex(
  lists: Pick<ProvimuxModelListsResponse, 'keys'> | null
): Map<string, ProvimuxModelListKeyRow> {
  const rows = new Map<string, ProvimuxModelListKeyRow>();
  for (const row of lists?.keys ?? []) if (row.auth_index) rows.set(row.auth_index, row);
  return rows;
}

/** An account's key rows, in the order of its auth indexes (an OpenAI-compatible entry has one per key). */
export function keyRowsOf(
  rows: ReadonlyMap<string, ProvimuxModelListKeyRow>,
  authIndexes: readonly string[]
): ProvimuxModelListKeyRow[] {
  return authIndexes.flatMap((index) => {
    const row = rows.get(index);
    return row ? [row] : [];
  });
}

/**
 * A Gemini key on Google's own host without rows has no keys row: it keeps the row in `logins` it had before
 * key lists (key-model-lists.md 7.1, 14), with `live.supported` false when it is not asked. Read as a key's row:
 * its whole list is what it offers (no rows, so nothing is "learned" beyond them), and the reason it is not
 * asked comes from its own setting (`fixed`) or the server's switch (`liveListsOn`).
 */
export function keyRowOfLogin(
  login: ProvimuxModelListLogin,
  fixed: boolean,
  liveListsOn: boolean | null
): ProvimuxModelListKeyRow {
  const asked = login.live.supported;
  return {
    ...login,
    source: asked && login.source === 'live' ? 'live' : 'config',
    models: null,
    key: {
      type: 'gemini',
      name: 'gemini',
      fixed,
      not_asked: asked
        ? null
        : fixed
          ? 'fixed'
          : liveListsOn === false
            ? 'live_lists_off'
            : 'no_list_endpoint',
      configured_models: 0,
      unlisted_models: null,
      learned: [],
      unlisted: null,
    },
  };
}

/**
 * An account's rows: its keys rows; for a Gemini key without any (Google's own host, no rows), its logins row
 * read as a key's (`keyRowOfLogin`).
 */
export function accountKeyRows(
  lists: Pick<ProvimuxModelListsResponse, 'logins' | 'options'> | null,
  rows: ReadonlyMap<string, ProvimuxModelListKeyRow>,
  authIndexes: readonly string[],
  gemini: { fixed: boolean } | null
): ProvimuxModelListKeyRow[] {
  const own = keyRowsOf(rows, authIndexes);
  if (own.length || !gemini || !lists) return own;
  return lists.logins
    .filter((login) => login.auth_index !== null && authIndexes.includes(login.auth_index))
    .map((login) => keyRowOfLogin(login, gemini.fixed, lists.options.live_lists));
}

// --- a key's state ------------------------------------------------------------------------------------------

/**
 * A key's model list in the owner's categories:
 * - `live`: its service's list is held and added to its rows (refreshed when, how many it found and learned,
 *   which rows the service no longer lists, a newer fetch that failed);
 * - `waiting`: its service is asked, but no list is held yet (the first fetch has not finished, or failed):
 *   it offers its rows;
 * - `expired`: the list was not refreshed for 7 days and no longer counts: it offers its rows;
 * - `fixed`, `live-lists-off`, `no-list`: its service is not asked, and why; `not-asked` for a reason this
 *   console does not know.
 */
export type KeyListState =
  | {
      kind: 'live';
      fetchedAt: string | null;
      fromCache: boolean;
      fetching: boolean;
      /** Models its service listed. */
      listed: number | null;
      /** Models it offers that no row of its settings names. */
      learned: string[];
      /** Rows of its settings whose model the service no longer lists. */
      unlisted: string[];
      configured: number | null;
      /** A newer fetch that failed; the held list stays. */
      failure: ProvimuxLiveListFailure | null;
      /** Held for more than a day: its fetches have been failing for a while. */
      old: boolean;
    }
  | {
      kind: 'waiting';
      fetching: boolean;
      failure: ProvimuxLiveListFailure | null;
      configured: number | null;
    }
  | {
      kind: 'expired';
      fetchedAt: string | null;
      failure: ProvimuxLiveListFailure | null;
      configured: number | null;
    }
  | { kind: 'fixed'; configured: number | null }
  | { kind: 'live-lists-off'; configured: number | null }
  | { kind: 'no-list'; configured: number | null }
  | { kind: 'not-asked'; reason: string; configured: number | null };

export function keyListState(row: ProvimuxModelListKeyRow, nowMs: number): KeyListState {
  const configured = row.key.configured_models;
  const reason = row.key.not_asked;
  if (reason !== null) {
    if (reason === 'fixed') return { kind: 'fixed', configured };
    if (reason === 'live_lists_off') return { kind: 'live-lists-off', configured };
    if (reason === 'no_list_endpoint') return { kind: 'no-list', configured };
    return { kind: 'not-asked', reason, configured };
  }
  // A key that says it is fixed but is still asked cannot happen; the server's `not_asked` decides.
  const live = row.live;
  if (live.held && row.source === 'live') {
    const fetched = live.fetched_at === null ? NaN : Date.parse(live.fetched_at);
    const failure =
      live.last_failure && Number.isFinite(fetched) && Date.parse(live.last_failure.at) > fetched
        ? live.last_failure
        : null;
    return {
      kind: 'live',
      fetchedAt: live.fetched_at,
      fromCache: live.from_cache,
      fetching: live.fetching,
      listed: live.listed_models,
      learned: row.key.learned,
      unlisted: row.key.unlisted ?? [],
      configured,
      failure,
      old: Number.isFinite(fetched) && nowMs - fetched >= LIVE_LIST_OLD_MS,
    };
  }
  if (live.expired) {
    return { kind: 'expired', fetchedAt: live.fetched_at, failure: live.last_failure, configured };
  }
  return { kind: 'waiting', fetching: live.fetching, failure: live.last_failure, configured };
}

/** The models a key learned by itself, as its list says: none unless its list is in use. */
export const learnedOf = (row: ProvimuxModelListKeyRow): string[] =>
  row.source === 'live' ? row.key.learned : [];

// --- learned models, by the names clients send -----------------------------------------------------------------

/**
 * The names a key's learned models are served under: each id as its service lists it, and with the key's
 * prefix (`prefix/id`), since `learned` is given before the prefix. Compared as names are (trimmed, lower case).
 */
export function learnedNames(
  row: ProvimuxModelListKeyRow,
  prefix: string | null
): Map<string, string> {
  const names = new Map<string, string>();
  const p = prefix?.trim();
  for (const id of learnedOf(row)) {
    names.set(key(id), id);
    if (p) names.set(key(`${p}/${id}`), id);
  }
  return names;
}

/** Every key's learned names by its auth index, for the routes of a model page. */
export function learnedByIndex(
  lists: Pick<ProvimuxModelListsResponse, 'keys'> | null,
  prefixOf: (authIndex: string) => string | null
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const row of lists?.keys ?? []) {
    if (!row.auth_index) continue;
    const names = learnedNames(row, prefixOf(row.auth_index));
    if (names.size) out.set(row.auth_index, names);
  }
  return out;
}

// --- a learned model a subscription also serves --------------------------------------------------------------

/**
 * Who is tried first for a model a key learned and a subscription also serves (routes of higher priority are
 * tried first; equal priorities share the requests):
 * - `key-first`: the key, so its share is paid per token whenever it answers;
 * - `shared`: the key and a subscription at the same priority share the requests;
 * - `sub-first`: a subscription; the key only takes over when no subscription can answer;
 * - `unknown`: the server did not report a priority.
 */
export type OverlapOrder = 'key-first' | 'shared' | 'sub-first' | 'unknown';

export interface KeyOverlap {
  /** The name clients send (prefixed when the route is). */
  name: string;
  /** The model as the key's service lists it. */
  model: string;
  /** The subscriptions' routes for the name, highest priority first. */
  subscriptions: ProvimuxModelRoute[];
  keyPriority: number | null;
  /** The highest priority among the subscriptions. */
  subPriority: number | null;
  order: OverlapOrder;
}

/** Who goes first between a key's priority and the subscriptions' highest. */
export function overlapOrder(keyPriority: number | null, subPriority: number | null): OverlapOrder {
  if (keyPriority === null || subPriority === null) return 'unknown';
  return keyPriority > subPriority
    ? 'key-first'
    : keyPriority === subPriority
      ? 'shared'
      : 'sub-first';
}

/** Whether part of a model's requests is paid per token on the key while a subscription could serve it. */
export const paysPerToken = (order: OverlapOrder): boolean => order !== 'sub-first';

/**
 * The learned models of a key (its routes by `authIndexes`) that a subscription also serves now, from the
 * served routes. Risky ones first (`paysPerToken`), then by name.
 */
export function keyOverlaps(
  row: ProvimuxModelListKeyRow,
  prefix: string | null,
  authIndexes: readonly string[],
  routes: Pick<ProvimuxModelRoutesResponse, 'models'> | null
): KeyOverlap[] {
  const names = learnedNames(row, prefix);
  if (!names.size || !routes) return [];
  const own = new Set(authIndexes);
  const out: KeyOverlap[] = [];
  for (const model of routes.models) {
    const id = names.get(key(model.id));
    if (id === undefined) continue;
    const mine = model.routes.filter(
      (route) => route.kind === 'apikey' && route.auth_index !== null && own.has(route.auth_index)
    );
    const subs = model.routes.filter((route) => route.kind === 'oauth');
    if (!mine.length || !subs.length) continue;
    const priorities = subs.map((route) => route.priority);
    const subPriority = priorities.some((p) => p === null)
      ? null
      : Math.max(...(priorities as number[]));
    const keyPriority = mine[0].priority;
    out.push({
      name: model.id,
      model: id,
      subscriptions: [...subs].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)),
      keyPriority,
      subPriority,
      order: overlapOrder(keyPriority, subPriority),
    });
  }
  return out.sort(
    (a, b) =>
      Number(paysPerToken(b.order)) - Number(paysPerToken(a.order)) || a.name.localeCompare(b.name)
  );
}

/** The priority that puts a key below every subscription of its overlaps: one under the lowest needed. */
export function priorityBelow(overlaps: readonly KeyOverlap[]): number | null {
  const subs = overlaps
    .filter((overlap) => paysPerToken(overlap.order) && overlap.subPriority !== null)
    .map((overlap) => overlap.subPriority as number);
  return subs.length ? Math.min(...subs) - 1 : null;
}

// --- what a key can put behind a virtual model beyond its rows ------------------------------------------------

/** An API-key entry as the picker's gate reads it: the page's entry, without its secrets. */
export interface PickableKey {
  /** The page's id of the entry. */
  id: string;
  /** Every auth index a route of the entry can carry. */
  authIndexes: readonly string[];
  prefix: string | null;
  /** Rows of its settings name models. Without any it serves a built-in list, or its service's own. */
  hasRows: boolean;
  /** An OpenAI-compatible entry: without rows it serves its service's whole list, so a row only adds. */
  compatible: boolean;
  /**
   * A Gemini key, as the configuration read now says: its own list setting (`fixed-models`, to read its `logins`
   * row as a key's), and whether it talks to Google's own host (no base URL, or Google's). null for every other
   * family.
   */
  gemini: { fixed: boolean; googleHost: boolean } | null;
}

/** The reads the gate works from: all of them the Models page already holds. */
export interface PickableReads {
  /**
   * GET /provimux/model-lists, only as its latest read answered it: a page whose last read of the lists failed
   * passes null, never the answer before (it may describe a configuration that is gone).
   */
  lists: Pick<ProvimuxModelListsResponse, 'keys' | 'logins' | 'options'> | null;
  routes: Pick<ProvimuxModelRoutesResponse, 'models'> | null;
  /** The models the gateway holds back (`others` of GET /provimux/virtual-models), each with who offers it. */
  others?: ReadonlyArray<{
    name: string;
    accounts: ReadonlyArray<{ auth_index: string | null; kind: string | null }>;
  }> | null;
  /** The server's now: a list a day old counts as failing. */
  nowMs: number;
  /**
   * `models.live-lists` in the configuration read now (unset is on). false: no key without rows is offered
   * anything, whatever the lists say. Not given: the lists' own `options.live_lists` decides alone.
   */
  liveListsOn?: boolean | null;
}

/** Google's own host for a Gemini key: where its own list is read (key-model-lists.md 4). */
export const GOOGLE_GEMINI_HOST = 'generativelanguage.googleapis.com';

/** A name without the key's prefix (`team/gemini-3-pro` is `gemini-3-pro`): ids are given before the prefix. */
const unprefixed = (name: string, prefix: string | null): string => {
  const p = prefix?.trim();
  return p && name.startsWith(`${p}/`) ? name.slice(p.length + 1) : name;
};

/** A spelling with a thinking level (`gemini-3-pro(high)`): a way to ask for a model, not a model of its own. */
const withLevel = (name: string): boolean => name.endsWith(')') && name.includes('(');

/**
 * The models each API key offers beyond the rows of its settings that can go behind a virtual model, by the
 * entry's id: the ids as its service lists them, sorted. An entry with nothing to offer has no item.
 *
 * A key's first row replaces what it served without rows by "its rows, plus what its own service lists", and
 * the rest survives only while that list is held at the moment of the save. So a key's models beyond its rows
 * are offered only while its own list is held and in use (`keyListState(...).kind === 'live'`):
 *
 * - a key with rows: what it learned (`learnedOf`); one more row there only adds;
 * - an OpenAI-compatible entry without rows: what its keys learned; any state only adds there;
 * - a Gemini key on Google's own host without rows (it has a `logins` row and no `keys` row): every model its
 *   auth index serves or the gateway holds back, and only while that list is also healthy (not a day old, no
 *   newer fetch that failed), since a first row must not be written onto a list that is already failing;
 * - every other key without rows (Claude, Codex, xAI, Meta, a Gemini key with its own address, Interactions,
 *   Vertex), a key set to a fixed list, live lists off, and a server without key lists: nothing. Its first row
 *   would leave it with that row alone.
 *
 * A first row is checked twice: against the lists (a list held, in use and healthy, in the lists' latest
 * answer), and against the configuration read now, which the lists may lag behind: the key is a Gemini key on
 * Google's own host, not set to a fixed list, and `models.live-lists` is not off. A key that is not so now is
 * offered nothing, whatever an older answer of the lists said of it.
 */
export function pickableModels(
  keys: readonly PickableKey[],
  reads: PickableReads
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const { lists } = reads;
  if (!lists || lists.keys === null) return out;
  const rows = keyRowsByIndex(lists);
  const usable = (row: ProvimuxModelListKeyRow, healthy: boolean): boolean => {
    const state = keyListState(row, reads.nowMs);
    return state.kind === 'live' && (!healthy || (!state.old && state.failure === null));
  };
  const liveListsOn = reads.liveListsOn !== false && lists.options.live_lists !== false;
  for (const key of keys) {
    const own = keyRowsOf(rows, key.authIndexes);
    const models = new Set<string>();
    // A key without rows gets its first row from a pick: only the one case that keeps everything else it serves.
    const firstRow = !key.hasRows && !key.compatible;
    if (firstRow && !(key.gemini?.googleHost && !key.gemini.fixed && liveListsOn)) continue;
    if (own.length) {
      for (const row of own) {
        if (usable(row, firstRow)) for (const id of learnedOf(row)) models.add(id);
      }
    } else if (firstRow && key.gemini) {
      const held = accountKeyRows(lists, rows, key.authIndexes, key.gemini);
      if (held.length && held.every((row) => usable(row, true))) {
        for (const id of servedByKey(key, reads)) models.add(id);
      }
    }
    if (models.size) out.set(key.id, [...models].sort());
  }
  return out;
}

/** The ids a key's auth indexes serve now or the gateway holds back for them, without the key's prefix. */
function servedByKey(
  key: Pick<PickableKey, 'authIndexes' | 'prefix'>,
  reads: Pick<PickableReads, 'routes' | 'others'>
): Set<string> {
  const ids = new Set<string>();
  const mine = new Set(key.authIndexes);
  const add = (name: string) => {
    const id = unprefixed(name.trim(), key.prefix);
    if (id && !withLevel(id)) ids.add(id);
  };
  for (const model of reads.routes?.models ?? []) {
    const served = model.routes.some(
      (route) => route.kind === 'apikey' && route.auth_index !== null && mine.has(route.auth_index)
    );
    if (served) add(model.id);
  }
  for (const other of reads.others ?? []) {
    const offered = other.accounts.some(
      (account) =>
        account.kind === 'apikey' && account.auth_index !== null && mine.has(account.auth_index)
    );
    if (offered) add(other.name);
  }
  return ids;
}

/** An API-key entry as the name check reads it: the picker's, and the names its rows give as read. */
export interface OfferedKey extends Pick<PickableKey, 'id' | 'authIndexes' | 'prefix'> {
  /** The names the rows of its settings give, as read (lower case, without its prefix). */
  rowNames: ReadonlySet<string>;
}

/**
 * Every model each API key is known to serve by itself, beyond the names its rows give: what a virtual model's
 * name must not take on that key (rule 2: the gateway would answer the name with the row's model, and drop the
 * key's own). Unlike the gate, this errs wide: it reads every source the page holds, an older one included, so
 * a key keeps its protection while one read lags behind another. What its lists say it learned (whatever their
 * state), and what its auth indexes serve or the gateway holds back for them now, less the names its own rows give.
 * By entry id, sorted; an entry with nothing has no item.
 */
export function offeredModels(
  keys: readonly OfferedKey[],
  reads: Pick<PickableReads, 'routes' | 'others'> & {
    lists: Pick<ProvimuxModelListsResponse, 'keys'> | null;
  }
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const rows = keyRowsByIndex(reads.lists);
  for (const entry of keys) {
    const ids = servedByKey(entry, reads);
    for (const row of keyRowsOf(rows, entry.authIndexes)) {
      for (const id of row.key.learned) if (id.trim() && !withLevel(id.trim())) ids.add(id.trim());
    }
    const models = [...ids].filter((id) => !entry.rowNames.has(key(id)));
    if (models.length) out.set(entry.id, models.sort());
  }
  return out;
}
