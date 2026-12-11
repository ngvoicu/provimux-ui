import type { ProvimuxModelListLogin, ProvimuxModelRoute } from '../../api/types';
import { isBlocking } from '../aliases/draft';
import type { AliasEntry, AliasRow, RowIssue } from '../aliases/types';
import { overlapOrder, type OverlapOrder } from '../keyLists/keyLists';
import type { LineState, RouteLine } from './catalog';
import { providerOfEntry } from './catalogReads';

/** Lines tried: neither removed, ignored, shadowed nor turned off. */
export const tried = (line: RouteLine) =>
  line.state !== 'removed' && !line.off && !isBlocking(line.issue) && line.issue !== 'shadowed';

/**
 * The account behind a line, as Accounts counts them: a login (by its auth index); an API key, or an
 * OpenAI-compatible entry with all its keys (by the page's entry); else what the line has.
 */
export const accountOf = (line: RouteLine): string =>
  line.access === 'sub' && line.authIndex
    ? `login:${line.authIndex}`
    : line.entryId
      ? `entry:${line.entryId}`
      : `index:${line.authIndex ?? line.key}`;

/**
 * The accounts a name is sent to (`NameItem.accounts`). Where the proxy says what it serves, a row it does
 * not serve now (`idle`: a model the key excludes, a login type no login of which offers it) is not one.
 */
export const accountsOf = (lines: readonly RouteLine[], servedKnown: boolean): number =>
  new Set(
    lines.filter((line) => tried(line) && !(servedKnown && line.state === 'idle')).map(accountOf)
  ).size;

/**
 * Ranks the tried lines by priority, highest first. When the priority of a tried line is not known (a
 * proxy that does not report it), no line of the name is ranked: a partial order would mislead. Where the
 * proxy says what it serves, a row it does not serve now (`idle`) has no place in the order; another model
 * of a pool is drawn on its route's line and has none of its own.
 */
export function rank(lines: RouteLine[], servedKnown: boolean): RouteLine[] {
  const inOrder = (l: RouteLine) =>
    tried(l) && l.poolOf === null && !(servedKnown && l.state === 'idle');
  const unknown = lines.some((l) => inOrder(l) && l.priority === null);
  const priorities = unknown
    ? []
    : [
        ...new Set(lines.filter((l) => inOrder(l) && l.priority !== null).map((l) => l.priority!)),
      ].sort((a, b) => b - a);
  const counts = new Map<number, number>();
  for (const line of lines) {
    if (inOrder(line) && line.priority !== null) {
      counts.set(line.priority, (counts.get(line.priority) ?? 0) + 1);
    }
  }
  const ranked = lines.map((line) =>
    !unknown && inOrder(line) && line.priority !== null
      ? {
          ...line,
          rank: priorities.indexOf(line.priority) + 1,
          sharesRank: (counts.get(line.priority) ?? 0) > 1,
        }
      : { ...line, rank: null, sharesRank: false }
  );
  const order = (line: RouteLine) => (line.state === 'removed' ? 3 : line.rank === null ? 2 : 1);
  return ranked
    .map((line, index) => ({ line, index }))
    .sort(
      (a, b) =>
        order(a.line) - order(b.line) ||
        (a.line.rank ?? 0) - (b.line.rank ?? 0) ||
        a.index - b.index
    )
    .map(({ line }) => line);
}

/**
 * A model a key learned that a subscription also serves: between the first such key and the first
 * subscription, who is tried first, by their priorities. null when no tried line of a learned key and no tried
 * subscription line meet.
 */
export function paidOverlap(tried: readonly RouteLine[]): OverlapOrder | null {
  const learned = tried.filter((line) => line.learned && line.access === 'api');
  const subs = tried.filter((line) => line.access === 'sub');
  if (!learned.length || !subs.length) return null;
  const top = (lines: readonly RouteLine[]) =>
    lines.some((line) => line.priority === null)
      ? null
      : Math.max(...lines.map((line) => line.priority as number));
  return overlapOrder(top(learned), top(subs));
}

export const channelOf = (entry: AliasEntry) => (entry.store === 'login' ? entry.channel : '');

/** A login type's priority when its logins agree on one; null otherwise. */
export function loginPriority(routes: readonly ProvimuxModelRoute[]): number | null {
  const values = [...new Set(routes.map((route) => route.priority))];
  return values.length === 1 ? values[0] : null;
}

/** The upstream model of a route the configuration does not state: the name itself. */
export const upstreamOfServed = (_route: ProvimuxModelRoute, id: string) => id;

export function pendingLine(
  row: AliasRow,
  entry: AliasEntry,
  options: {
    state: LineState;
    issue: RowIssue | undefined;
    priority: number | null;
    priorityEdited: boolean;
    logins: readonly ProvimuxModelRoute[];
    listByIndex: Map<string, ProvimuxModelListLogin>;
    /** An API key's host as its routes report it, by auth index (a key without a base URL has one too). */
    keyHosts: Map<string, string>;
    off: boolean;
  }
): RouteLine {
  const login = entry.store === 'login' ? (options.logins[0] ?? null) : null;
  const one = options.logins.length === 1;
  return {
    key: `row-${row.id}`,
    rowId: row.id,
    alias: row.alias,
    entryId: entry.id,
    access: entry.store === 'login' ? 'sub' : 'api',
    provider: providerOfEntry(entry),
    host: entry.store === 'api-key' ? entry.host : null,
    account:
      entry.store === 'api-key'
        ? (entry.host ??
          entry.authIndexes.map((index) => options.keyHosts.get(index)).find(Boolean) ??
          entry.keyPreview)
        : one && login
          ? (login.login.email ?? login.login.label ?? login.login.name)
          : null,
    keyName: null,
    loginFile: one && login ? login.login.name : null,
    authIndex: entry.store === 'api-key' ? entry.authIndex : (one && login?.auth_index) || null,
    upstream: row.upstream.trim(),
    priority: options.priority,
    priorityEdited: options.priorityEdited,
    estimated: null,
    detail: null,
    reasoning: null,
    rank: null,
    sharesRank: false,
    cooldown: null,
    list: one && login?.auth_index ? (options.listByIndex.get(login.auth_index) ?? null) : null,
    state: options.state,
    issue: options.issue,
    off: options.off,
    learned: false,
    poolOf: null,
  };
}
