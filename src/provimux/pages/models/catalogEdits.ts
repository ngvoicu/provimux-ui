import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import type { ProvimuxModelRoutesResponse, ProvimuxOtherModel } from '../../api/types';
import { nameKey as aliasKey } from '../aliases/collisions';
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
import type { AliasDraft, AliasEntry, KeyEntry, LoginEntry } from '../aliases/types';
import { listSettingsIn } from '../accounts/keyListSettings';
import { pickableModels, type PickableReads } from '../keyLists/keyLists';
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
   * Why it cannot be added to the name: already under it; the login serves it under its own name; or its
   * login type or key already answers the name with another model (Provimux would ignore, or never use,
   * the second row; an OpenAI-compatible entry pools them instead).
   */
  blocked: 'in-name' | 'own-name' | 'taken' | null;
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

/** Whether nothing can be written for a login type (2.5). */
const loginLocked = (draft: AliasDraft, entry: LoginEntry) =>
  entry.unread || loginMapUnread(draft.base);

/**
 * The gate's answer for the read's API keys (`keyLists.pickableModels`): what each one offers beyond its rows
 * that can go behind a virtual model. A key turned off offers nothing.
 */
export function pickableOf(
  state: Pick<AliasDraft['base'], 'entries' | 'rows'>,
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
                  ? { fixed: listSettingsIn('gemini', entry.storedGroup, entry.keyIndex).fixed }
                  : null,
            },
          ]
    ),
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
  pickable?: PickableModels | null
): Candidate[] {
  const entries = draftEntries(draft);
  const out: Candidate[] = [];
  /** What a key offers without a row, as read; nothing where the page could not read its list (2.5). */
  const beyondRows = (entry: AliasEntry): readonly string[] =>
    entry.store === 'api-key' && !keyListUnread(entry, draft.base.unread)
      ? (pickable?.get(entry.id) ?? [])
      : [];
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
   * as the proxy resolves them.
   */
  const servesAsModel = (entry: AliasEntry, upstream: string) =>
    beyondRows(entry).some(
      (id) => aliasKey(id) === aliasKey(targetKey) && aliasKey(id) !== aliasKey(upstream)
    );
  const blockedOf = (entry: AliasEntry, upstream: string, learned = false): Candidate['blocked'] =>
    entry.store === 'login' && aliasKey(upstream) === aliasKey(targetKey)
      ? 'own-name'
      : inName(entry, upstream) ||
          // A model the key serves by itself already answers its own name.
          (learned && aliasKey(upstream) === aliasKey(targetKey))
        ? 'in-name'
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
  if (!candidate.learned) return addKeyAlias(draft, entry.id, candidate.upstream, target);
  const listed = addKeyModel(draft, entry.id, candidate.upstream);
  return aliasKey(target) === aliasKey(candidate.upstream)
    ? listed
    : addKeyAlias(listed, entry.id, candidate.upstream, target);
}

/** The rows that give a name as an alias (not a key's model under its own name). */
const aliasRowsOf = (draft: AliasDraft, key: string) =>
  draft.rows.filter((row) => row.alias !== null && nameKey(row.alias) === key);

/**
 * Renames a name: every alias row of it takes the new name. Routes that serve the name as the model's own
 * name (a login's built-in model, a model an API key lists without an alias) keep it.
 */
export function renameName(draft: AliasDraft, key: string, to: string): AliasDraft {
  const next = to.trim();
  if (!next || nameKey(next) === key) return draft;
  return aliasRowsOf(draft, key).reduce(
    (current, row) => changeRow(current, row.id, { alias: next }),
    draft
  );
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
