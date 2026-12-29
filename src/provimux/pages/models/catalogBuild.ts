import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import type { ProvimuxLimits, ProvimuxModelRoute } from '../../api/types';
import { clientNames, nameGroups, nameKey as aliasKey } from '../aliases/collisions';
import { draftEntries, isBlankNewRow, isBlocking, rowChanged, rowIssues } from '../aliases/draft';
import { draftPriority, priorityChanged } from '../aliases/priority';
import type { AliasEntry, AliasRow } from '../aliases/types';
import { accessOf, isCoolingAt } from '../modelRoutes/logic';
import { learnedByIndex } from '../keyLists/keyLists';
import {
  nameKey,
  namesOf,
  type CatalogInput,
  type LineState,
  type ModelDetail,
  type NameItem,
  type NameProblem,
  type RouteLine,
} from './catalog';
import { aliasNameKeys } from './catalogEdits';
import { entryOfRoute, servedOf } from './catalogReads';
import {
  accountsOf,
  channelOf,
  loginPriority,
  paidOverlap,
  pendingLine,
  rank,
  tried,
  upstreamOfServed,
} from './catalogLines';

interface Collected {
  name: string;
  lines: RouteLine[];
  limits: ProvimuxLimits | null;
  released: string | null;
}

/**
 * Every name, with its lines. A name the proxy serves gets one line per route, in its order; the draft's
 * rows that the proxy does not serve (yet) under a name get a line each; a route whose row the draft takes
 * out of the name is `removed`. Lines are ranked by priority, highest first.
 */
export function buildNames(input: CatalogInput): NameItem[] {
  const { draft, routes, lists, usage, nowMs } = input;
  const details = input.details ?? {};
  const detailOf = (authIndex: string | null, upstream: string): ModelDetail | null =>
    authIndex !== null ? (details[authIndex]?.[upstream] ?? null) : null;
  const base = draft.base;
  const entries = draftEntries(draft);
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  const issues = rowIssues(draft);
  const draftRows = new Map(draft.rows.map((row) => [row.id, row]));
  const listByIndex = new Map(
    (lists?.logins ?? []).filter((l) => l.auth_index).map((l) => [l.auth_index!, l])
  );
  // What each key learned from its service's list, by the names it serves them under (its prefix included).
  const learnedNames = learnedByIndex(lists, (index) => {
    const entry = entries.find((e) => e.store === 'api-key' && e.authIndexes.includes(index));
    return entry?.store === 'api-key' ? entry.prefix : null;
  });

  // A login type's accounts and priority, and an API key's host, from any of its routes: for lines the
  // proxy does not serve.
  const loginRoutes = new Map<string, ProvimuxModelRoute[]>();
  const keyHosts = new Map<string, string>();
  for (const model of routes?.models ?? []) {
    for (const route of model.routes) {
      if (route.kind === 'apikey' && route.auth_index && route.host) {
        keyHosts.set(route.auth_index, route.host);
      }
      if (route.kind !== 'oauth') continue;
      const channel = normalizeOAuthProviderKey(route.provider);
      const known = loginRoutes.get(channel) ?? [];
      if (!known.some((r) => r.auth_index === route.auth_index)) known.push(route);
      loginRoutes.set(channel, known);
    }
  }

  const byName = new Map<string, Collected>();
  const collect = (key: string, name: string) => {
    const found = byName.get(key) ?? { name, lines: [], limits: null, released: null };
    byName.set(key, found);
    return found;
  };

  const keyPriority = (entry: AliasEntry | null) =>
    entry?.store === 'api-key' ? draftPriority(draft, entry) : null;
  const keyPriorityEdited = (entry: AliasEntry | null) =>
    entry?.store === 'api-key' && priorityChanged(draft, entry.id);
  const isOff = (entry: AliasEntry | null) => entry?.store === 'api-key' && entry.disabled;

  /** The base rows of an entry that answer under a name, in order (a key's later ones are shadowed). */
  const baseRowsFor = (entry: AliasEntry, key: string) =>
    base.rows.filter((row) => row.entryId === entry.id && namesOf(row, entry, base).includes(key));
  /** A row's state on a route the proxy serves: as saved, changed by the draft, or taken out of the name. */
  const stateOn = (entry: AliasEntry, baseRow: AliasRow, key: string): LineState => {
    const draftRow = draftRows.get(baseRow.id);
    if (!draftRow || !namesOf(draftRow, entry, base).includes(key)) return 'removed';
    return rowChanged(draftRow, baseRow) ? 'changed' : 'live';
  };
  /** The masked key a route of an OpenAI-compatible entry with several keys uses. */
  const keyNameOf = (entry: AliasEntry | null, authIndex: string | null) =>
    entry?.store === 'api-key' && entry.keyCount > 1 && authIndex
      ? (entry.keyPreviews?.[authIndex] ?? null)
      : null;

  const accounted = new Set<string>(); // `${rowId}\n${key}`

  // 1. What the proxy serves now.
  for (const model of routes?.models ?? []) {
    const key = nameKey(model.id);
    if (!key) continue;
    const found = collect(key, model.id);
    found.limits = model.limits;
    found.released = model.release_date ?? null;
    model.routes.forEach((route, index) => {
      const entry = entryOfRoute(route, entries);
      const rows = entry ? baseRowsFor(entry, key) : [];
      const baseRow = rows[0] ?? null;
      const draftRow = baseRow ? draftRows.get(baseRow.id) : undefined;
      let state: LineState = 'live';
      if (baseRow) {
        accounted.add(`${baseRow.id}\n${key}`);
        state = stateOn(entry!, baseRow, key);
      } else if (entry?.store === 'api-key') {
        // The key serves the name without a row (its service lists the model). A row the draft adds for that
        // model under its own name changes nothing of this route: it is this line, not a new one beside it.
        for (const row of draft.rows) {
          if (row.entryId !== entry.id || row.sourceIndex !== null || row.alias !== null) continue;
          if (namesOf(row, entry, base).includes(key)) accounted.add(`${row.id}\n${key}`);
        }
      }
      // A pool: the entry's other rows under the name are models of this route, not routes of their own.
      const pool =
        entry?.store === 'api-key' && entry.family === 'openai-compatibility' ? rows.slice(1) : [];
      const priority =
        route.kind === 'apikey' && entry?.store === 'api-key' ? keyPriority(entry) : route.priority;
      const learnedId =
        route.kind === 'apikey' && !baseRow && route.auth_index
          ? learnedNames.get(route.auth_index)?.get(key)
          : undefined;
      const lineKey = `route-${index}-${route.auth_index ?? route.provider}`;
      found.lines.push({
        key: lineKey,
        rowId: baseRow?.id ?? null,
        alias: (draftRow ?? baseRow)?.alias ?? null,
        entryId: entry?.id ?? null,
        access: accessOf(route.kind),
        provider: route.provider,
        host: route.host,
        account:
          route.kind === 'apikey'
            ? (route.host ?? route.login.label)
            : (route.login.email ?? route.login.label ?? route.login.name),
        keyName: route.kind === 'apikey' ? keyNameOf(entry, route.auth_index) : null,
        loginFile: route.kind === 'oauth' ? route.login.name : null,
        authIndex: route.auth_index,
        upstream:
          (draftRow ?? baseRow)?.upstream.trim() || learnedId || upstreamOfServed(route, model.id),
        priority,
        priorityEdited: keyPriorityEdited(entry),
        estimated: null,
        detail: null,
        reasoning: route.reasoning?.levels.length ? route.reasoning.levels : null,
        rank: null,
        sharesRank: false,
        cooldown: isCoolingAt(route.recorded_cooldown, nowMs) ? route.recorded_cooldown : null,
        list: route.auth_index ? (listByIndex.get(route.auth_index) ?? null) : null,
        state,
        issue: baseRow && draftRow ? issues[draftRow.id] : undefined,
        off: isOff(entry),
        learned: learnedId !== undefined,
        poolOf: null,
      });
      const routeLine = found.lines[found.lines.length - 1];
      for (const mate of pool) {
        accounted.add(`${mate.id}\n${key}`);
        const draftMate = draftRows.get(mate.id);
        found.lines.push({
          ...routeLine,
          key: `${lineKey}-pool-${mate.id}`,
          rowId: mate.id,
          alias: (draftMate ?? mate).alias,
          upstream: (draftMate ?? mate).upstream.trim(),
          state: stateOn(entry!, mate, key),
          issue: draftMate ? issues[draftMate.id] : undefined,
          cooldown: null,
          learned: false,
          poolOf: lineKey,
        });
      }
    });
  }

  // 2. The draft's rows the proxy does not serve under a name: new, moved, ignored, or not reported.
  for (const row of draft.rows) {
    if (isBlankNewRow(row)) continue;
    const entry = entryById.get(row.entryId);
    if (!entry) continue;
    const baseRow = base.rows.find((r) => r.id === row.id);
    for (const key of namesOf(row, entry, base)) {
      if (accounted.has(`${row.id}\n${key}`)) continue;
      const shown = clientNames(row, entry, base.forceModelPrefix).find((n) => nameKey(n) === key);
      const found = collect(key, shown ?? key);
      const wasHere = baseRow ? namesOf(baseRow, entry, base).includes(key) : false;
      found.lines.push(
        pendingLine(row, entry, {
          state: !baseRow
            ? 'new'
            : !wasHere
              ? 'new'
              : rowChanged(row, baseRow)
                ? 'changed'
                : 'idle',
          issue: issues[row.id],
          priority: keyPriority(entry) ?? loginPriority(loginRoutes.get(channelOf(entry)) ?? []),
          priorityEdited: keyPriorityEdited(entry),
          logins: entry.store === 'login' ? (loginRoutes.get(entry.channel) ?? []) : [],
          listByIndex,
          keyHosts,
          off: isOff(entry),
        })
      );
    }
  }

  // 3. Base rows the draft takes out of a name that the proxy did not report serving.
  for (const row of base.rows) {
    const entry = entryById.get(row.entryId);
    if (!entry) continue;
    const draftRow = draftRows.get(row.id);
    for (const key of namesOf(row, entry, base)) {
      if (accounted.has(`${row.id}\n${key}`)) continue;
      if (draftRow && namesOf(draftRow, entry, base).includes(key)) continue;
      const shown = clientNames(row, entry, base.forceModelPrefix).find((n) => nameKey(n) === key);
      collect(key, shown ?? key).lines.push(
        pendingLine(row, entry, {
          state: 'removed',
          issue: undefined,
          priority: keyPriority(entry),
          priorityEdited: false,
          logins: entry.store === 'login' ? (loginRoutes.get(entry.channel) ?? []) : [],
          listByIndex,
          keyHosts,
          off: isOff(entry),
        })
      );
    }
  }

  // The name check of the data layer, for one service answering a name with different models.
  const groups = nameGroups(draft, servedOf(routes));
  // The check groups names without case (upstream's alias lookup): a name of the page is in its group's key.
  const mixed = new Set(
    groups.filter((g) => g.verdict === 'several-models' && !g.pool).map((g) => g.key)
  );
  // His names: each alias row's (a key whose prefix is forced serves it only under that prefix).
  const aliasKeys = aliasNameKeys([...base.rows, ...draft.rows], entries, base.forceModelPrefix);
  // A kept name no account offers now still stands under his names: it is served once one does.
  for (const key of input.setNames?.kept ?? []) {
    if (!byName.has(key)) collect(key, input.setNames?.spelled.get(key) ?? key);
  }

  return [...byName.entries()].map(([key, found]): NameItem => {
    const kept = input.setNames?.kept.has(key) ?? false;
    const aliased = aliasKeys.has(key);
    const lines = rank(
      found.lines.map((line) => {
        const detail = line.access === 'sub' ? detailOf(line.authIndex, line.upstream) : null;
        if (!detail) return line;
        const estimated = detail.learned
          ? 'new'
          : detail.context === null || detail.output === null
            ? 'default'
            : null;
        return { ...line, detail, estimated };
      }),
      routes !== null
    );
    const triedLines = lines.filter(tried);
    const configLines = lines.filter((line) => line.rowId !== null);
    const problems: NameProblem[] = [];
    if (lines.some((line) => line.state !== 'removed' && isBlocking(line.issue))) {
      problems.push('ignored');
    }
    if (lines.some((line) => line.state !== 'removed' && line.issue === 'shadowed')) {
      problems.push('shadowed');
    }
    if (mixed.has(aliasKey(key))) problems.push('mixed');
    return {
      key,
      name: found.name,
      virtual: aliased || kept,
      aliased,
      kept,
      lines,
      accounts: accountsOf(lines, routes !== null),
      problems,
      edited: lines.some((line) => line.state !== 'live' && line.state !== 'idle'),
      fresh: configLines.length > 0 && configLines.every((line) => line.state === 'new'),
      requests: usage ? (usage[key] ?? 0) : null,
      released: found.released,
      limits: found.limits,
      learned: lines.some((line) => line.learned && line.state !== 'removed'),
      paid: paidOverlap(triedLines),
    };
  });
}
