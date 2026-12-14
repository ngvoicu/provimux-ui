/**
 * "Serve here": for one provider model, each account that offers it and whether that account serves it, with a
 * switch that writes the exclusion (design models-page.md, section 6: the same places and the same request).
 *
 * - A line is a place the configuration has: one API key, one OpenAI-compatible entry (all its keys), or every
 *   subscription of a login type. Two logins of one type are one line.
 * - Where the switch stands is read from the configuration's rules, never from the routes: a route goes a
 *   moment after its exclusion is written, and a login with a list in its own file keeps its own. So a place
 *   that excludes the model is a line of its row although no route is left, and turning it back on is the same
 *   switch.
 * - The lines are in an order a write cannot change (`placeOrder`, then the place's id).
 *
 * The gateway takes excluded models out before it gives them a prefix (`applyExcludedModels` runs before
 * `applyModelPrefixes`): the rule is the model as the account's service lists it. What else it takes depends on
 * the place (`service_models.go`):
 *
 * - every subscription of a login type: the rule runs before the logins' aliases too, so the model goes under
 *   every name, a virtual model's included;
 * - one API key, or an OpenAI-compatible entry: the key's rows are its models already, each under the name it
 *   gives (`{ name: X, alias: V }` is the model `V`, sent upstream as `X`), and an exclusion matches that name. So
 *   it stops the key serving `X` under its own name, and every virtual model that sends `X` to the key keeps
 *   doing so. The page says so, and never promises more (`serveImpact`). Pure.
 */
import { matchesExcludedRule } from '@/components/excludedModels';
import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import type { ProvimuxVirtualModelAccount } from '../../api/types';
import type { AliasEntry } from '../aliases/types';
import {
  isPattern,
  placeOrder,
  ruleKey,
  type ExclusionState,
  type Place,
} from '../excluded/exclusions';
import type { ExclusionChange } from '../excluded/writes';
import { accessOf, type Access } from '../modelRoutes/logic';
import type { NameItem, RouteLine } from './catalog';
import { tried } from './catalogLines';
import { entryOfRoute } from './catalogReads';

/** An account that offers a model now: a route of its card, or an account of its "Not served" row. */
export interface Offer {
  /** The page's entry for it (an API key, an OpenAI-compatible entry, a login type); null when it has none. */
  entry: AliasEntry | null;
  access: Access;
  provider: string;
  host: string | null;
  /** The model as the account's service lists it: what an exclusion there says. */
  model: string;
  priority: number | null;
}

/**
 * - `on`: served here; the switch can turn it off.
 * - `off`: the place excludes exactly this model; the same switch turns it on again.
 * - `pattern`: a pattern of the place takes it out (`gemini-2.5-*`): locked, managed on Excluded.
 * - `fixed`: served here, and this page cannot write an exclusion for the account (`why`).
 */
export type ServeStatus = 'on' | 'off' | 'pattern' | 'fixed';

/**
 * Why an account has no place to write to: an OpenAI-compatible entry on a server without entry exclusions; a
 * list of the file this page cannot read; an account the configuration read here does not hold.
 */
export type FixedWhy = 'compatible' | 'unread' | 'missing';

export interface ServeLine {
  /** The place's id; for an account without a place, what tells it apart. The same before and after a write. */
  key: string;
  place: Place | null;
  access: Access;
  provider: string;
  host: string | null;
  /** The rule the switch writes: the model as this account lists it, or the rule that takes it out now. */
  rule: string;
  /** An account of the place offers the model now. */
  offered: boolean;
  priority: number | null;
  status: ServeStatus;
  /** `pattern`: the pattern that takes the model out. */
  pattern: string | null;
  /** `fixed`: why nothing can be written. */
  why: FixedWhy | null;
}

/** A key's prefix taken off a name (`team-a/gpt-5` of a key with the prefix `team-a` is its `gpt-5`). */
export function withoutPrefix(model: string, entry: AliasEntry | null): string {
  const prefix = entry?.store === 'api-key' ? entry.prefix?.trim() : '';
  const name = model.trim();
  return prefix && name.startsWith(`${prefix}/`) ? name.slice(prefix.length + 1) : name;
}

/**
 * The accounts behind a card's routes: the lines the proxy serves now under the model's own name. A route that
 * answers the name with another model (a row of the configuration gives the name to it) is a virtual model's,
 * not an offer of this model: it has no switch here. A model a key learned is named as its service lists it; any
 * other route carries the name it is served under, a key's prefix included.
 */
export function offersOfLines(
  name: string,
  lines: readonly RouteLine[],
  entries: readonly AliasEntry[]
): Offer[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const offers: Offer[] = [];
  for (const line of lines) {
    if (line.poolOf !== null || (line.state !== 'live' && line.state !== 'changed')) continue;
    const entry = line.entryId ? (byId.get(line.entryId) ?? null) : null;
    const upstream = line.upstream.trim();
    const bare = withoutPrefix(name, entry);
    const own = ruleKey(upstream) === ruleKey(name) || ruleKey(upstream) === ruleKey(bare);
    if (!own && !line.learned) continue;
    offers.push({
      entry,
      access: line.access,
      provider: line.provider,
      host: line.host,
      // Served under its own name: the model is the name, less the key's own prefix.
      model: line.learned ? upstream : ruleKey(upstream) === ruleKey(name) ? bare : upstream,
      priority: line.priority,
    });
  }
  return offers;
}

/** The accounts of a "Not served" row: what the gateway says would serve the name once it is served. */
export function offersOfAccounts(
  name: string,
  accounts: readonly ProvimuxVirtualModelAccount[],
  entries: readonly AliasEntry[]
): Offer[] {
  return accounts.map((account) => {
    const entry = entryOfRoute(account, entries);
    return {
      entry,
      access: accessOf(account.kind),
      provider: account.provider,
      host: account.host,
      model: withoutPrefix(name, entry),
      priority: account.priority,
    };
  });
}

/**
 * The accounts a held row had when its switch was pressed, found again in this read by what does not change from
 * one read to the next: a key's auth index, a login's type (an entry's id is valid for one read only).
 */
export function offersOfHeldLines(
  name: string,
  lines: readonly RouteLine[],
  entries: readonly AliasEntry[]
): Offer[] {
  return offersOfLines(
    name,
    lines.map((line) => ({
      ...line,
      entryId:
        entryOfRoute(
          {
            kind: line.access === 'sub' ? 'oauth' : 'apikey',
            auth_index: line.authIndex,
            provider: line.provider,
          },
          entries
        )?.id ?? null,
    })),
    entries
  );
}

/** The place an account's exclusion is written to; null when the configuration read here has none for it. */
export function placeOfOffer(offer: Offer, places: readonly Place[]): Place | null {
  const { entry } = offer;
  if (entry?.store === 'api-key') {
    return places.find((place) => place.kind === 'key' && place.entry.id === entry.id) ?? null;
  }
  const type =
    entry?.store === 'login'
      ? entry.channel
      : offer.access === 'sub'
        ? normalizeOAuthProviderKey(offer.provider)
        : '';
  if (!type) return null;
  return places.find((place) => place.kind === 'logins' && place.type === type) ?? null;
}

function whyFixed(offer: Offer, state: ExclusionState): FixedWhy {
  const { entry } = offer;
  if (!entry) return offer.access === 'sub' && !state.loginMapWritable ? 'unread' : 'missing';
  if (entry.store === 'api-key' && state.withoutExclusions.some((e) => e.id === entry.id)) {
    return 'compatible';
  }
  return 'unread';
}

const lineOrder = (a: ServeLine, b: ServeLine): number => {
  if (a.place && b.place) return placeOrder(a.place, b.place) || a.key.localeCompare(b.key);
  if (a.place || b.place) return a.place ? -1 : 1;
  return a.key.localeCompare(b.key);
};

/**
 * The lines of one model: every place that offers it now, every place whose rules take it out, and every place
 * that offered it when the row's switch was pressed (`remembered`): between the write that takes a rule out
 * and the proxy serving the route again, the place has neither a rule nor a route, and is still a line of its
 * row. `name` is the row's name: a place with no account left is found by it (less the key's own prefix).
 */
export function serveLines(input: {
  name: string;
  offers: readonly Offer[];
  remembered?: readonly Offer[];
  exclusions: ExclusionState;
}): ServeLine[] {
  const { name, offers, exclusions } = input;
  const lines: ServeLine[] = [];
  const offered = new Map<string, Offer[]>();
  const known = new Map<string, Offer>();
  const fixed = (offer: Offer, now: boolean) => {
    const key = `account:${offer.access}|${offer.provider}|${offer.host ?? ''}|${offer.entry?.id ?? ''}`;
    if (lines.some((line) => line.key === key)) return;
    lines.push({
      key,
      place: null,
      access: offer.access,
      provider: offer.provider,
      host: offer.host,
      rule: offer.model,
      offered: now,
      priority: offer.priority,
      status: 'fixed',
      pattern: null,
      why: whyFixed(offer, exclusions),
    });
  };
  for (const offer of offers) {
    const place = placeOfOffer(offer, exclusions.places);
    if (place) offered.set(place.id, [...(offered.get(place.id) ?? []), offer]);
    else fixed(offer, true);
  }
  for (const offer of input.remembered ?? []) {
    const place = placeOfOffer(offer, exclusions.places);
    if (!place) fixed(offer, false);
    else if (!known.has(place.id)) known.set(place.id, offer);
  }

  for (const place of exclusions.places) {
    const own = offered.get(place.id) ?? [];
    const first = own[0] ?? known.get(place.id);
    const bare = withoutPrefix(name, place.kind === 'key' ? place.entry : null);
    const models = [
      ...new Set([...(first ? [first.model] : []), ...own.map((o) => o.model), name.trim(), bare]),
    ].filter(Boolean);
    const taking = place.rules.filter((rule) =>
      models.some((model) => matchesExcludedRule(rule, model))
    );
    if (!first && !taking.length) continue;
    const pattern = taking.find(isPattern) ?? null;
    const exact = taking.find((rule) => !isPattern(rule)) ?? null;
    const priorities = [...new Set(own.map((offer) => offer.priority))];
    lines.push({
      key: place.id,
      place,
      access: place.kind === 'logins' ? 'sub' : 'api',
      provider: first?.provider ?? (place.kind === 'logins' ? place.type : place.entry.family),
      host: first?.host ?? (place.kind === 'key' ? place.entry.host : null),
      rule: pattern === null && exact !== null ? exact : (first?.model ?? bare),
      offered: own.length > 0,
      // Logins of one type with different priorities have no one priority to show.
      priority: priorities.length === 1 ? priorities[0] : null,
      status: pattern !== null ? 'pattern' : exact !== null ? 'off' : 'on',
      pattern,
      why: null,
    });
  }
  return lines.sort(lineOrder);
}

/** Whether a route line of a name is one of a place's accounts. */
export function lineOfPlace(
  line: Pick<RouteLine, 'entryId' | 'access' | 'provider'>,
  place: Place
): boolean {
  if (place.kind === 'key') return line.entryId === place.entry.id;
  return line.access === 'sub' && normalizeOAuthProviderKey(line.provider) === place.type;
}

/** What turning a line off means beyond the line itself. */
export interface ServeImpact {
  /** No other account of the row serves the model under its own name: under that name it will be served nowhere. */
  nowhere: boolean;
  /**
   * Every subscription of a login type: the virtual models these logins answer with the model. The exclusion
   * takes the model off them too, so they lose the account.
   */
  losing: string[];
  /**
   * One API key, or an OpenAI-compatible entry: the virtual models that send the model to it. The exclusion
   * does not reach them (the gateway matches it against the name a row serves): they keep the account, and still
   * send it the model. Only editing them takes the account out of them.
   */
  keeping: string[];
}

/**
 * What an exclusion on a line takes away, and what it leaves: the model's other accounts (those that serve it
 * now, and those this page cannot exclude), and the virtual models the same account answers with the same
 * model, which lose the account on a login type and keep it on a key (see the file's head). `items` is every
 * name of the page, not only the ones a filter shows.
 */
export function serveImpact(
  lines: readonly ServeLine[],
  line: ServeLine,
  items: readonly NameItem[]
): ServeImpact {
  const nowhere = !lines.some(
    (other) =>
      other.key !== line.key && other.offered && (other.status === 'on' || other.status === 'fixed')
  );
  const names: string[] = [];
  const { place } = line;
  if (place) {
    const rule = ruleKey(line.rule);
    for (const item of items) {
      if (!item.aliased) continue;
      const sends = item.lines.some((route) => {
        if (!lineOfPlace(route, place) || ruleKey(route.upstream) !== rule) return false;
        if (place.kind === 'logins') return route.state !== 'removed' && route.state !== 'idle';
        // A key's configured row can precede its route. Count it even while idle, unless the
        // gateway ignores the row or an exclusion also matches the alias itself (before prefixing).
        const alias = route.alias?.trim();
        return (
          tried(route) &&
          !!alias &&
          ruleKey(alias) !== rule &&
          !place.rules.some((pattern) => matchesExcludedRule(pattern, alias))
        );
      });
      if (sends) names.push(item.name);
    }
  }
  names.sort();
  return place?.kind === 'key'
    ? { nowhere, losing: [], keeping: names }
    : { nowhere, losing: names, keeping: [] };
}

/** Whether turning a line off asks first: no other account serves the model. */
export const asksFirst = (impact: ServeImpact): boolean => impact.nowhere;

/**
 * The places that take a model out, of a row's lines: what its "Excluded in 2 places" mark counts, so the mark
 * and the open row say the same.
 */
export const excludedLines = (lines: readonly ServeLine[]): ServeLine[] =>
  lines.filter((line) => line.status === 'off' || line.status === 'pattern');

/** The id a write of a line is known by while it runs: the exclusion's own (`<place id>|<rule, lower-case>`). */
export const writingIdOf = (line: ServeLine): string | null =>
  line.place ? `${line.place.id}|${ruleKey(line.rule)}` : null;

// --- a row's Exclude: every place at once ----------------------------------------------------------------------

/**
 * The places a row's Exclude writes to: those that serve the model now and can be excluded. A place that
 * excludes it already, one a pattern takes it out of, one this page cannot write to, and one that only remembers
 * the model are left as they are.
 */
export const excludable = (lines: readonly ServeLine[]): ServeLine[] =>
  lines.filter((line) => line.place !== null && line.status === 'on' && line.offered);

/**
 * What excluding every such place takes away, and what it leaves: `serveImpact` of each, together. `nowhere`:
 * no account is left that serves the model under its own name (one this page cannot exclude would be).
 */
export function excludeImpact(
  lines: readonly ServeLine[],
  items: readonly NameItem[]
): ServeImpact {
  const places = excludable(lines);
  const taken = new Set(places.map((line) => line.key));
  const impacts = places.map((line) => serveImpact(lines, line, items));
  const together = (names: (impact: ServeImpact) => string[]) =>
    [...new Set(impacts.flatMap(names))].sort();
  return {
    nowhere: !lines.some(
      (line) =>
        !taken.has(line.key) && line.offered && (line.status === 'on' || line.status === 'fixed')
    ),
    losing: together((impact) => impact.losing),
    keeping: together((impact) => impact.keeping),
  };
}

/**
 * Whether a row's Exclude asks before it writes: only when it takes something the owner may rely on.
 *
 * - A virtual model loses an account (a login type is among the places): always.
 * - While every model is served: a model tools asked for in the page's 30 days. Its requests would start to fail.
 *
 * Everything else is written at once, and the row stays in its place with its switches, so one press brings a
 * place back: a model no tool asked for, one whose use is not known, and, while only virtual models are served,
 * a model that is refused already. A virtual model that keeps sending the model to a key loses nothing, so it
 * does not ask; the row says so once it is excluded.
 */
export const excludeAsks = (
  impact: Pick<ServeImpact, 'losing'>,
  requests: number | null,
  onlyVirtual: boolean
): boolean => impact.losing.length > 0 || (!onlyVirtual && requests !== null && requests > 0);

/** The id a row's Exclude is known by while it runs. */
export const rowWritingIdOf = (name: string): string => `row|${ruleKey(name)}`;

/** A row's Exclude as the page is asked to write it: each place's change, with the place in words for the notice. */
export interface ExcludeAllRequest {
  /** The row's model, as its name says it. */
  model: string;
  changes: Array<{ change: ExclusionChange; place: string }>;
}
