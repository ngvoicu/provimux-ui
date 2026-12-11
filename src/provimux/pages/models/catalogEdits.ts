import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import type { ProvimuxModelRoutesResponse, ProvimuxOtherModel } from '../../api/types';
import {
  clientNames,
  nameKey as aliasKey,
  servedAlias,
  servedOnlyPrefixed,
} from '../aliases/collisions';
import {
  addKeyAlias,
  addKeyModel,
  addLoginAlias,
  changeRow,
  draftEntries,
  isBlankNewRow,
  keyListUnread,
  loginMapUnread,
  removeRow,
} from '../aliases/draft';
import type { AliasDraft, AliasEntry, AliasRow, KeyEntry, LoginEntry } from '../aliases/types';
import { listSettingsIn } from '../accounts/keyListSettings';
import {
  GOOGLE_GEMINI_HOST,
  offeredModels,
  pickableModels,
  type PickableReads,
} from '../keyLists/keyLists';
import { nameKey, namesOf, type RouteLine } from './catalog';

export { keyListUnread } from '../aliases/draft';

// --- editing a name ---------------------------------------------------------------------------------

/** A model that can be put under a name: a login type's model, or a model an API key lists. */
export interface Candidate {
  key: string;
  entryId: string;
  store: 'login' | 'api-key';
  upstream: string;
  /**
   * Why it cannot be added to the name: already under it; the login serves it under its own name; its login
   * type or key already answers the name with another model (Provimux would ignore, or never use, the second
   * row; an OpenAI-compatible entry pools them instead), or the key serves a model of that name by itself; or
   * the key's prefix is forced, and the name does not start with it (`prefixed`: the key cannot serve it).
   */
  blocked: 'in-name' | 'own-name' | 'taken' | 'prefixed' | null;
  /**
   * An API key offers the model without a row of its settings (its service lists it): putting it under a name
   * gives the key a row for it (`addToName`). Set only when so.
   */
  learned?: true;
}

/**
 * The models each API key offers beyond its rows that can go behind a virtual model, by entry id
 * (`pickableOf`): the picker's gate, worked out where key lists are read (`keyLists.pickableModels`).
 */
export type PickableModels = ReadonlyMap<string, readonly string[]>;

/**
 * Stands in for a name not typed yet, so the ticked models can be shown in their order. Never saved; every
 * account can take it (a key whose prefix is forced serves it as `<prefix>/` it).
 */
export const UNNAMED = '\uffffpmx-unnamed';

/** Whether nothing can be written for a login type (2.5). */
const loginLocked = (draft: AliasDraft, entry: LoginEntry) =>
  entry.unread || loginMapUnread(draft.base);

/** `models.live-lists` in a configuration as read: unset is on (the gateway's `LiveListsOn`). */
export function liveListsIn(document: unknown): boolean {
  const models =
    document && typeof document === 'object'
      ? (document as Record<string, unknown>).models
      : undefined;
  const value =
    models && typeof models === 'object'
      ? (models as Record<string, unknown>)['live-lists']
      : undefined;
  return value !== false;
}

/**
 * The gate's answer for the read's API keys (`keyLists.pickableModels`): what each one offers beyond its rows
 * that can go behind a virtual model. A key turned off offers nothing. Whether a key has rows, its family, its
 * host, its list setting and `models.live-lists` are taken from this read of the configuration, never from the
 * lists: `reads.lists` must be the lists' latest answer, or null when their last read failed.
 */
export function pickableOf(
  state: Pick<AliasDraft['base'], 'entries' | 'rows' | 'document'>,
  reads: PickableReads
): Map<string, string[]> {
  const withRows = new Set(state.rows.map((row) => row.entryId));
  return pickableModels(
    state.entries.flatMap((entry) =>
      entry.store !== 'api-key' || entry.disabled
        ? []
        : [
            {
              id: entry.id,
              authIndexes: entry.authIndexes,
              prefix: entry.prefix,
              hasRows: withRows.has(entry.id),
              compatible: entry.family === 'openai-compatibility',
              gemini:
                entry.family === 'gemini'
                  ? {
                      fixed: listSettingsIn('gemini', entry.storedGroup, entry.keyIndex).fixed,
                      googleHost: entry.host === null || entry.host === GOOGLE_GEMINI_HOST,
                    }
                  : null,
            },
          ]
    ),
    { ...reads, liveListsOn: liveListsIn(state.document) }
  );
}

/**
 * What each of the read's API keys is known to serve by itself, beyond the names its rows give (`keyLists.
 * offeredModels`): the names a virtual model must not take on that key (rule 2). Wider than `pickableOf`: it reads
 * the lists as last answered, even when a later read failed, and what the routes and the held-back models say.
 */
export function offeredOf(
  state: Pick<AliasDraft['base'], 'entries' | 'rows' | 'forceModelPrefix'>,
  reads: Pick<PickableReads, 'routes' | 'others'> & {
    lists: Parameters<typeof offeredModels>[1]['lists'];
  }
): Map<string, string[]> {
  return offeredModels(
    state.entries.flatMap((entry) => {
      if (entry.store !== 'api-key') return [];
      // As the gateway leaves out of what a key learned: the model a row names, and the name it gives.
      const rowNames = new Set<string>();
      for (const row of state.rows) {
        if (row.entryId !== entry.id) continue;
        for (const name of [row.upstream, row.alias ?? '']) {
          if (name.trim()) rowNames.add(aliasKey(name));
        }
      }
      return [{ id: entry.id, authIndexes: entry.authIndexes, prefix: entry.prefix, rowNames }];
    }),
    reads
  );
}

/**
 * What can go under a name: every model each login type serves (from the routes) plus held-back
 * subscription models from `/provimux/virtual-models` (`others`), and every model each API key
 * lists, minus the login types' own aliases. A key offers the rows of its settings, and beyond them only
 * what `pickable` holds for it (a list held and in use): a key without rows and without such a list offers
 * nothing (its first row would replace what it serves now); a key turned off neither. Without `pickable` a
 * key offers its rows alone.
 */
export function candidatesFor(
  draft: AliasDraft,
  routes: ProvimuxModelRoutesResponse | null,
  targetKey: string,
  others?: readonly ProvimuxOtherModel[] | null,
  pickable?: PickableModels | null,
  offered?: PickableModels | null
): Candidate[] {
  const entries = draftEntries(draft);
  const out: Candidate[] = [];
  const force = draft.base.forceModelPrefix;
  /** What a key offers without a row, as read; nothing where the page could not read its list (2.5). */
  const beyondRows = (entry: AliasEntry): readonly string[] =>
    entry.store === 'api-key' && !keyListUnread(entry, draft.base.unread)
      ? (pickable?.get(entry.id) ?? [])
      : [];
  /** Every model the key is known to serve by itself: what its rows must not take the name of (rule 2). */
  const servedByItself = (entry: AliasEntry): readonly string[] =>
    entry.store === 'api-key'
      ? [...new Set([...beyondRows(entry), ...(offered?.get(entry.id) ?? [])])]
      : [];
  /** The name a row of the entry is written with to serve the name typed; null when the entry cannot serve it. */
  const aliasFor = (entry: AliasEntry): string | null =>
    targetKey === UNNAMED ? targetKey : servedAlias(targetKey, entry, force);
  const servedKeys = (name: string, entry: AliasEntry) =>
    clientNames({ alias: name, upstream: name }, entry, force).map(aliasKey);
  const inName = (entry: AliasEntry, upstream: string) =>
    draft.rows.some(
      (row) =>
        row.entryId === entry.id &&
        !isBlankNewRow(row) &&
        row.upstream.trim() === upstream &&
        namesOf(row, entry, draft.base).includes(targetKey)
    );
  const taken = (entry: AliasEntry, upstream: string) =>
    !(entry.store === 'api-key' && entry.family === 'openai-compatibility') &&
    draft.rows.some(
      (row) =>
        row.entryId === entry.id &&
        !isBlankNewRow(row) &&
        row.upstream.trim() !== upstream &&
        (entry.store === 'login'
          ? // A login type's alias table is keyed without case upstream: `Opus` and `opus` are one alias there.
            row.alias !== null && aliasKey(row.alias) === aliasKey(targetKey)
          : namesOf(row, entry, draft.base).includes(targetKey))
    );
  /**
   * The key serves a model of this very name without a row: an alias row with the name would replace that
   * model on the key (and an OpenAI-compatible entry does not pool the two). Names are compared without case,
   * as the proxy resolves them, and under the key's prefix too: an alias row and the model it would hide
   * share a name there.
   */
  const servesAsModel = (entry: AliasEntry, upstream: string) => {
    const alias = aliasFor(entry);
    if (!alias) return false;
    const mine = new Set(servedKeys(alias, entry));
    return servedByItself(entry).some(
      (id) =>
        aliasKey(id) !== aliasKey(upstream) &&
        (aliasKey(id) === aliasKey(alias) || servedKeys(id, entry).some((name) => mine.has(name)))
    );
  };
  const blockedOf = (entry: AliasEntry, upstream: string, learned = false): Candidate['blocked'] =>
    entry.store === 'login' && aliasKey(upstream) === aliasKey(targetKey)
      ? 'own-name'
      : inName(entry, upstream) ||
          // A model the key serves by itself already answers its own name.
          (learned && aliasKey(upstream) === aliasKey(aliasFor(entry) ?? targetKey))
        ? 'in-name'
        : entry.store === 'api-key' && targetKey !== '' && aliasFor(entry) === null
          ? 'prefixed'
          : taken(entry, upstream) || servesAsModel(entry, upstream)
            ? 'taken'
            : null;
  for (const entry of entries) {
    if (entry.store === 'login') {
      if (loginLocked(draft, entry)) continue;
      const aliases = new Set(
        draft.base.rows
          .filter((row) => row.entryId === entry.id && row.alias)
          .map((row) => nameKey(row.alias!))
      );
      const models = new Set<string>();
      for (const model of routes?.models ?? []) {
        const served = model.routes.some(
          (route) =>
            route.kind === 'oauth' && normalizeOAuthProviderKey(route.provider) === entry.channel
        );
        if (served && !aliases.has(nameKey(model.id))) models.add(model.id);
      }
      for (const other of others ?? []) {
        if (!other.name.trim()) continue;
        const offered = other.accounts.some(
          (account) =>
            account.kind === 'oauth' &&
            normalizeOAuthProviderKey(account.provider) === entry.channel
        );
        if (offered && !aliases.has(nameKey(other.name))) models.add(other.name);
      }
      for (const row of draft.rows) {
        if (row.entryId === entry.id && row.upstream.trim()) models.add(row.upstream.trim());
      }
      for (const upstream of [...models].sort()) {
        out.push({
          key: `${entry.id}\n${upstream}`,
          entryId: entry.id,
          store: 'login',
          upstream,
          blocked: blockedOf(entry, upstream),
        });
      }
      continue;
    }
    if (entry.disabled) continue;
    const upstreams = [
      ...new Set(
        draft.rows
          .filter((row) => row.entryId === entry.id && !isBlankNewRow(row))
          .map((row) => row.upstream.trim())
      ),
    ];
    const listed = new Set(upstreams);
    const beyond = beyondRows(entry).filter((id) => !listed.has(id));
    for (const upstream of upstreams) {
      out.push({
        key: `${entry.id}\n${upstream}`,
        entryId: entry.id,
        store: 'api-key',
        upstream,
        blocked: blockedOf(entry, upstream),
      });
    }
    for (const upstream of beyond) {
      out.push({
        key: `${entry.id}\n${upstream}`,
        entryId: entry.id,
        store: 'api-key',
        upstream,
        blocked: blockedOf(entry, upstream, true),
        learned: true,
      });
    }
  }
  return out;
}

/**
 * API keys that can give no model here: they have no rows (they serve a built-in list) and no list of their
 * own that is held and in use (`pickable`). A key whose list the page could not read is not one of them (the
 * line about unread parts names it).
 */
export const listlessKeys = (draft: AliasDraft, pickable?: PickableModels | null): KeyEntry[] =>
  draftEntries(draft).filter(
    (entry): entry is KeyEntry =>
      entry.store === 'api-key' &&
      entry.listSource === 'none' &&
      !keyListUnread(entry, draft.base.unread) &&
      !pickable?.get(entry.id)?.length
  );

/**
 * The API keys the draft gives their first row: from then on such a key serves its rows plus what its own
 * service lists, and its rows alone if that list stops refreshing. The sheet says so once.
 */
export const firstRowKeys = (draft: AliasDraft): KeyEntry[] =>
  draft.base.entries.filter(
    (entry): entry is KeyEntry =>
      entry.store === 'api-key' &&
      !draft.base.rows.some((row) => row.entryId === entry.id) &&
      draft.rows.some((row) => row.entryId === entry.id && !isBlankNewRow(row))
  );

/**
 * Whether a row takes edits here (aliases-page.md 2.5): not a login row of a login type, or of a login
 * alias map, the page could not read whole.
 */
export function rowEditable(draft: AliasDraft, rowId: string): boolean {
  const row = draft.rows.find((r) => r.id === rowId);
  if (!row) return false;
  if (row.store !== 'login') return true;
  if (loginMapUnread(draft.base)) return false;
  const entry = draftEntries(draft).find((e) => e.id === row.entryId);
  return !(entry?.store === 'login' && entry.unread);
}

/**
 * Puts a model under a name. A login type gets an alias row (`fork` on: the model keeps its own name too);
 * an API key gets a second row for the model, so it keeps answering under the model's name as well. A
 * login model whose own name is the name is already under it: nothing is added.
 *
 * A model a key offers without a row (`learned`) gets two rows, `{ name }` then `{ name, alias }`: the alias
 * row alone would take the model's own name away on that key, and stop a kept name from being served by it.
 * When the name is the model's own (compared without case) the first row is all there is to write.
 *
 * A key whose prefix is forced serves its rows only under it: its row is written without the prefix the name
 * starts with (`servedAlias`), so the key serves the name as typed.
 */
export function addToName(draft: AliasDraft, candidate: Candidate, name: string): AliasDraft {
  const target = name.trim();
  if (!target || candidate.blocked) return draft;
  const entry = draftEntries(draft).find((e) => e.id === candidate.entryId);
  if (!entry) return draft;
  if (entry.store === 'login') {
    return addLoginAlias(draft, entry.channel, {
      upstream: candidate.upstream,
      alias: target,
      fork: true,
    });
  }
  const alias =
    target === UNNAMED ? target : servedAlias(target, entry, draft.base.forceModelPrefix);
  if (alias === null) return draft;
  if (!candidate.learned) return addKeyAlias(draft, entry.id, candidate.upstream, alias);
  const listed = addKeyModel(draft, entry.id, candidate.upstream);
  return aliasKey(alias) === aliasKey(candidate.upstream)
    ? listed
    : addKeyAlias(listed, entry.id, candidate.upstream, alias);
}

/**
 * The rows that give a name as an alias (not a key's model under its own name): by their alias, or, for a key
 * whose prefix is forced, by the prefixed name they are served under.
 */
export function aliasRowsOf(draft: AliasDraft, key: string): AliasRow[] {
  const byId = new Map(draftEntries(draft).map((entry) => [entry.id, entry]));
  const force = draft.base.forceModelPrefix;
  return draft.rows.filter((row) => {
    if (row.alias === null) return false;
    if (nameKey(row.alias) === key) return true;
    const entry = byId.get(row.entryId);
    return (
      entry !== undefined &&
      servedOnlyPrefixed(row, entry, force) &&
      clientNames(row, entry, force).some((name) => nameKey(name) === key)
    );
  });
}

/**
 * The names alias rows give, as the list keys them (`nameKey`): each row's alias, and for a key whose prefix is
 * forced, the prefixed name it is served under instead. A name among them is a virtual model the owner set.
 */
export function aliasNameKeys(
  rows: readonly AliasRow[],
  entries: readonly AliasEntry[],
  forceModelPrefix: boolean
): Set<string> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const keys = new Set<string>();
  for (const row of rows) {
    if (!row.alias || !row.alias.trim()) continue;
    keys.add(nameKey(row.alias));
    const entry = byId.get(row.entryId);
    if (entry && servedOnlyPrefixed(row, entry, forceModelPrefix)) {
      for (const name of clientNames(row, entry, forceModelPrefix)) keys.add(nameKey(name));
    }
  }
  return keys;
}

/**
 * Renames a name: every alias row of it takes the new name. Routes that serve the name as the model's own
 * name (a login's built-in model, a model an API key lists without an alias) keep it. A key whose prefix is
 * forced is written the name without that prefix (`servedAlias`); a name it cannot serve is written as typed,
 * and the sheet holds the save (`renameConflicts`).
 */
export function renameName(draft: AliasDraft, key: string, to: string): AliasDraft {
  const next = to.trim();
  if (!next || nameKey(next) === key) return draft;
  const entries = draftEntries(draft);
  return aliasRowsOf(draft, key).reduce((current, row) => {
    const entry = entries.find((e) => e.id === row.entryId);
    const alias = entry ? (servedAlias(next, entry, draft.base.forceModelPrefix) ?? next) : next;
    return changeRow(current, row.id, { alias });
  }, draft);
}

/** Removes a name: every alias row of it goes (an API key's model goes back to its own name). */
export function removeName(draft: AliasDraft, key: string): AliasDraft {
  return aliasRowsOf(draft, key).reduce((current, row) => removeRow(current, row.id), draft);
}

/** Whether a line's row can be taken out of its name here. */
export function removable(draft: AliasDraft, line: RouteLine): boolean {
  if (!line.rowId || line.state === 'removed' || !rowEditable(draft, line.rowId)) return false;
  const row = draft.rows.find((r) => r.id === line.rowId);
  if (!row) return false;
  if (row.store === 'login') return true;
  if (row.alias !== null) return true;
  // A key's model under its own name: removing it would remove the model from the key's list.
  const mates = draft.rows.filter(
    (r) => r.id !== row.id && r.entryId === row.entryId && r.upstream.trim() === row.upstream.trim()
  );
  // A row the draft added for a model the key had no row for stays while a name of the model does.
  const own =
    row.sourceIndex === null &&
    !draft.base.rows.some(
      (r) => r.entryId === row.entryId && r.upstream.trim() === row.upstream.trim()
    );
  return own ? !mates.some((r) => r.alias !== null) : mates.length > 0;
}
