/**
 * The virtual model sheet, as pure functions: what it holds while open (`SheetState`), the draft that makes
 * (`sheetDraft`), and everything it draws (`sheetView`). The sheet keeps its edits to itself: they reach the
 * page only when its button is pressed, as one change the page writes at once (`commit.ts`). So closing it
 * drops them, and nothing else on the page ever waits on them.
 */
import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import type {
  ProvimuxModelListsResponse,
  ProvimuxModelRoutesResponse,
  ProvimuxOtherModel,
} from '../../api/types';
import { changeRow, draftEntries, isBlocking, removeRow, rowIssues } from '../aliases/draft';
import { blockedEntries, planCommit } from '../aliases/plan';
import { setKeyPriority, storedPriority } from '../aliases/priority';
import type {
  AliasDraft,
  AliasEntry,
  AliasRow,
  AliasRowPatch,
  KeyEntry,
  RowIssue,
} from '../aliases/types';
import { nameKey, type NameItem, type RouteLine, type SetNames } from './catalog';
import { buildNames } from './catalogBuild';
import {
  UNNAMED,
  addToName,
  aliasRowsOf,
  candidatesFor,
  firstRowKeys,
  listlessKeys,
  removable,
  removeName,
  renameName,
  rowEditable,
  type Candidate,
  type PickableModels,
} from './catalogEdits';
import { rank } from './catalogLines';
import { droppedBySave } from './onlyVirtualModelsAnswer';

// --- what opens it, and what it holds ---------------------------------------------------------------------

/** What the sheet is opened for. */
export type SheetRequest =
  | {
      mode: 'create';
      /** The name already typed ("Make it a virtual model" on a refused name). */
      name?: string;
      /** Models already ticked, by candidate key ("Make a virtual model" on a model). */
      picks?: readonly string[];
      /** The picker's search to start with: a model that cannot be ticked is shown with its reason. */
      query?: string;
    }
  | {
      mode: 'edit';
      /** The name as the page lists it (`nameKey`). */
      key: string;
      name: string;
    };

/** A member's options, as the sheet changes them. */
export type RowOptions = Pick<AliasRowPatch, 'fork' | 'forceMapping' | 'displayName'>;

export interface SheetState {
  mode: 'create' | 'edit';
  /** Edit: the name as read. */
  key: string | null;
  /** The name field. */
  name: string;
  /** Models ticked here, by candidate key, in the order they were ticked. */
  picked: readonly string[];
  /** Rows of the read taken out of the name. */
  removed: readonly string[];
  /** Options changed, by row id; a value equal to the read's is not held. */
  options: Readonly<Record<string, RowOptions>>;
  /** API keys' priorities changed, by entry id; a value equal to the stored one is not held. */
  priorities: Readonly<Record<string, number>>;
  /** Edit: "Remove this virtual model" is armed; the button removes it. */
  removing: boolean;
}

export const startSheet = (request: SheetRequest): SheetState => ({
  mode: request.mode,
  key: request.mode === 'edit' ? request.key : null,
  name: request.name ?? '',
  picked: request.mode === 'create' ? [...(request.picks ?? [])] : [],
  removed: [],
  options: {},
  priorities: {},
  removing: false,
});

/** Whether the sheet holds something its request did not start with: closing asks first. */
export function sheetDirty(state: SheetState, request: SheetRequest): boolean {
  const start = startSheet(request);
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
  return (
    state.name.trim() !== start.name.trim() ||
    !same(state.picked, start.picked) ||
    state.removed.length > 0 ||
    Object.keys(state.options).length > 0 ||
    Object.keys(state.priorities).length > 0 ||
    state.removing
  );
}

// --- its edits ---------------------------------------------------------------------------------------------

/** An API key's priority in the sheet; back at the stored value, the edit is dropped. */
export function setSheetPriority(
  state: SheetState,
  draft: AliasDraft,
  entryId: string,
  value: number
): SheetState {
  const entry = draft.base.entries.find((e) => e.id === entryId);
  if (!entry || entry.store !== 'api-key') return state;
  if (!Number.isInteger(value) || Math.abs(value) > 2_147_483_647) return state;
  const priorities = { ...state.priorities };
  if (value === storedPriority(draft.base, entry).value) delete priorities[entryId];
  else priorities[entryId] = value;
  return { ...state, priorities };
}

const optionOf = (row: AliasRow, field: keyof RowOptions) =>
  field === 'displayName' ? (row.displayName ?? '').trim() : row[field] === true;

/** A member's option in the sheet; back at the row's value, the edit is dropped. */
export function setSheetOption(
  state: SheetState,
  draft: AliasDraft,
  rowId: string,
  patch: RowOptions
): SheetState {
  const row = draft.rows.find((r) => r.id === rowId);
  if (!row) return state;
  const held: RowOptions = { ...state.options[rowId], ...patch };
  for (const field of Object.keys(held) as Array<keyof RowOptions>) {
    const value = held[field];
    const next = field === 'displayName' ? String(value ?? '').trim() : value === true;
    if (next === optionOf(row, field)) delete held[field];
  }
  const options = { ...state.options };
  if (Object.keys(held).length) options[rowId] = held;
  else delete options[rowId];
  return { ...state, options };
}

// --- the draft it makes --------------------------------------------------------------------------------------

export interface SheetReads {
  routes: ProvimuxModelRoutesResponse | null;
  /** Models the gateway holds back, with their accounts (`/provimux/virtual-models`). */
  others?: readonly ProvimuxOtherModel[] | null;
  /** What each API key offers beyond its rows that can go behind a virtual model (the gate). */
  pickable?: PickableModels | null;
  /**
   * What each API key is known to serve by itself (`offeredOf`): names its rows must not take (rule 2). Wider
   * than `pickable`, and read even from a list answer a later read could not renew.
   */
  offered?: PickableModels | null;
  lists?: ProvimuxModelListsResponse | null;
  nowMs: number;
  setNames?: SetNames;
}

/**
 * The page's draft with the sheet's edits on it, in a fixed order: options, removals, the rename, the ticked
 * models (one at a time: a pick decides what the next one may do), then priorities. Removing the virtual
 * model is that alone.
 */
export function sheetDraft(draft: AliasDraft, state: SheetState, reads: SheetReads): AliasDraft {
  if (state.mode === 'edit' && state.key !== null && state.removing) {
    return removeName(draft, state.key);
  }
  let next = memberEdits(draft, state);
  if (state.mode === 'edit' && state.key !== null) {
    next = renameName(next, state.key, state.name);
  }
  const target = state.name.trim();
  if (target) {
    for (const key of state.picked) {
      const candidate = candidatesFor(
        next,
        reads.routes,
        nameKey(target),
        reads.others,
        reads.pickable,
        reads.offered
      ).find((c) => c.key === key);
      if (candidate) next = addToName(next, candidate, target);
    }
  }
  for (const [entryId, value] of Object.entries(state.priorities)) {
    next = setKeyPriority(next, entryId, value);
  }
  return next;
}

/** The members' options and the rows taken out: the edits a rename and the ticked models come after. */
function memberEdits(draft: AliasDraft, state: SheetState): AliasDraft {
  let next = draft;
  // A name typed that exists already shows its routes too: they take the same edits as in "Edit".
  for (const [rowId, patch] of Object.entries(state.options)) {
    next = changeRow(next, rowId, patch);
  }
  for (const rowId of state.removed) next = removeRow(next, rowId);
  return next;
}

/** A row a rename gives the new name, where its account cannot take it. */
export interface RenameConflict {
  row: AliasRow;
  entry: AliasEntry;
  /**
   * `taken`: the account answers the new name with another model already, or (a key) serves a model of that
   * name by itself (rule 2); `prefixed`: the key's prefix is forced, and the new name does not start with it.
   */
  why: 'taken' | 'prefixed';
}

/**
 * Edit: the members a rename cannot take along. A rename gives every alias row of the name the new name, so
 * each is checked as a model ticked under the new name is (`candidatesFor`), on the draft as it is before the
 * rename: a key whose prefix is forced and that the name does not start with; another row of the account that
 * answers the name with another model; a model the same key serves by itself under that name (rule 2, without
 * case). None while the name is unchanged, empty, or the virtual model is being removed.
 */
export function renameConflicts(
  draft: AliasDraft,
  state: SheetState,
  reads: SheetReads
): RenameConflict[] {
  const target = state.name.trim();
  if (state.mode !== 'edit' || state.key === null || state.removing) return [];
  if (!target || nameKey(target) === state.key) return [];
  const before = memberEdits(draft, state);
  const members = aliasRowsOf(before, state.key);
  if (!members.length) return [];
  const candidates = candidatesFor(
    before,
    reads.routes,
    nameKey(target),
    reads.others,
    reads.pickable,
    reads.offered
  );
  const entries = new Map(draftEntries(before).map((entry) => [entry.id, entry]));
  return members.flatMap((row) => {
    const entry = entries.get(row.entryId);
    const why = candidates.find(
      (candidate) => candidate.entryId === row.entryId && candidate.upstream === row.upstream.trim()
    )?.blocked;
    return entry && (why === 'taken' || why === 'prefixed') ? [{ row, entry, why }] : [];
  });
}

/**
 * The name's item in the order. Before a name is typed the models are shown under a stand-in (`UNNAMED`), which a
 * key whose prefix is forced serves as `<prefix>/` it: those lines are the stand-in's too.
 */
function itemOf(names: readonly NameItem[], key: string, servedKnown: boolean): NameItem | null {
  if (key !== UNNAMED) return names.find((name) => name.key === key) ?? null;
  const found = names.filter((name) => name.key === key || name.key.endsWith(`/${UNNAMED}`));
  if (found.length < 2) return found[0] ?? null;
  return {
    ...found[0],
    lines: rank(
      found.flatMap((name) => name.lines),
      servedKnown
    ),
  };
}

// --- what it draws -------------------------------------------------------------------------------------------

/** Why a member stays under the name here. */
export type MemberLock =
  /** The account offers the model under this name by itself. */
  | 'built-in'
  /** A key's model under its own name: its row is the key's list. */
  | 'listed'
  /** A row the page could not read whole. */
  | 'unread';

/** One route of the name, as the order shows it. */
export interface OrderRow {
  line: RouteLine;
  /**
   * Another model of the route above (an OpenAI-compatible entry with several under the name): it takes turns
   * with that one, and has no place in the order of its own.
   */
  mate: boolean;
  /** The first line of its row: the row's buttons are drawn here, once. */
  first: boolean;
  /** Taking it out: a model ticked here is unticked, a row of the read is removed. null: it stays (`lock`). */
  take: { kind: 'pick'; key: string } | { kind: 'row'; rowId: string } | null;
  lock: MemberLock | null;
  /** A row the sheet took out: its id, to put it back. */
  putBack: string | null;
  /** The row whose options can be changed here. */
  row: AliasRow | null;
  /** A login type's line that stands for several logins: how many the proxy reports. */
  logins: number;
}

export interface PickItem {
  candidate: Candidate;
  checked: boolean;
  /**
   * Why the box takes no click: the model cannot go under the name (`in-name`, `own-name`, `taken`), or it
   * is under it and stays (`built-in`, `listed`, `unread`).
   */
  disabled: NonNullable<Candidate['blocked']> | MemberLock | null;
  /** Ticked here, and it cannot go under the name as typed: the save waits. */
  conflict: boolean;
  /** The row of the read that puts it under the name, when unticking takes that row out. */
  rowId: string | null;
  /** A row the sheet took out that ticking puts back. */
  restores: string | null;
  /** How much the model looks like the name. */
  score: number;
}

export interface PickGroup {
  entry: AliasEntry;
  access: 'sub' | 'api';
  items: PickItem[];
}

/** What the line under the name field says. */
export type NameFeedback =
  | { kind: 'hint' }
  | { kind: 'free' }
  /** The name is on the page already: the models join it. */
  | { kind: 'exists'; name: string }
  /** Ticked models cannot go under it. */
  | { kind: 'conflict'; count: number }
  /**
   * Edit: accounts of the name cannot take the new name (`renameConflicts`): they answer it with another model
   * or serve a model of that name by itself (`taken`), or their prefix is forced and the name lacks it
   * (`prefixed`; `suggestion` is the name with the first such key's prefix).
   */
  | {
      kind: 'rename';
      why: 'taken' | 'prefixed';
      entries: AliasEntry[];
      suggestion: string | null;
    }
  /** Edit: the name field is empty. */
  | { kind: 'empty' };

/** A row Provimux would ignore, in an entry the save writes: nothing is saved while there is one. */
export interface BlockingRow {
  row: AliasRow;
  entry: AliasEntry;
  issue: RowIssue;
}

/** Why the sheet's button does nothing yet; null when it saves. */
export type SaveBlock = 'name' | 'models' | 'conflict' | 'ignored' | 'unchanged' | null;

export interface SheetView {
  /** The draft the button saves. */
  working: AliasDraft;
  /** The name the models go under, as typed (trimmed). */
  target: string;
  /**
   * The name can be renamed and removed here: an alias row gives it. Decided by the name the sheet was opened on,
   * never by what is typed or ticked since: a provider model's name stays fixed when a model is ticked under it,
   * and a virtual model's stays editable when its model's own name is typed.
   */
  aliased: boolean;
  /** Edit: members that cannot take the new name; the save waits while there is one. */
  renameConflicts: RenameConflict[];
  /** Edit: routes that serve the name as a model's own name keep it through a rename. */
  keepsName: boolean;
  order: OrderRow[];
  groups: PickGroup[];
  name: NameFeedback;
  blocking: BlockingRow[];
  block: SaveBlock;
  /** Names the save stops serving while only virtual models are served. */
  dropped: string[];
  /** Keys the save gives their first row. */
  firstRows: KeyEntry[];
  /** Keys that can give no model here. */
  listless: KeyEntry[];
}

/** The words of a name worth matching models on: "claude-opus-5-5" -> claude, opus. */
const wordsOf = (name: string) =>
  name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !/^\d+$/.test(word));

/** How many logins of each login type the proxy reports (served or held back). */
function loginCounts(reads: SheetReads): Map<string, number> {
  const byChannel = new Map<string, Set<string>>();
  const add = (kind: string | null, provider: string | null, index: string | null) => {
    if (kind !== 'oauth' || !provider || !index) return;
    const channel = normalizeOAuthProviderKey(provider);
    byChannel.set(channel, (byChannel.get(channel) ?? new Set()).add(index));
  };
  for (const model of reads.routes?.models ?? []) {
    for (const route of model.routes) add(route.kind, route.provider, route.auth_index);
  }
  for (const other of reads.others ?? []) {
    for (const account of other.accounts) add(account.kind, account.provider, account.auth_index);
  }
  return new Map([...byChannel].map(([channel, indexes]) => [channel, indexes.size]));
}

/**
 * Everything the sheet draws, from the page's draft and what the sheet holds. `existing` is every name on the
 * page, served or held back (`nameKey`); `onlyVirtual` is the switch.
 */
export function sheetView(
  draft: AliasDraft,
  state: SheetState,
  reads: SheetReads,
  page: { existing: ReadonlySet<string>; onlyVirtual: boolean }
): SheetView {
  const target = state.name.trim();
  const working = sheetDraft(draft, state, reads);
  // Before a name is typed the ticked models are shown under a stand-in, in the order they will be tried.
  const shownName = target || (state.mode === 'edit' ? (state.key ?? '') : UNNAMED);
  const shown = target ? working : sheetDraft(draft, { ...state, name: shownName }, reads);
  const shownKey = nameKey(shownName);
  const entries = draftEntries(shown);
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));

  // While the virtual model is being removed, the order shows what goes: the name as the working draft has it.
  const listKey = state.removing && state.key !== null ? state.key : shownKey;
  const names = buildNames({
    draft: shown,
    routes: reads.routes,
    lists: reads.lists ?? null,
    usage: null,
    nowMs: reads.nowMs,
    setNames: reads.setNames,
  });
  const item = itemOf(names, listKey, reads.routes !== null);
  // Edit: what stays under the name as read whatever the field says (a rename moves the alias rows alone).
  const stays =
    state.mode === 'edit' && state.key !== null
      ? (names.find((name) => name.key === state.key)?.lines ?? [])
      : [];

  const baseRows = new Set(draft.rows.map((row) => row.id));
  const removed = new Set(state.removed);
  const picked = new Set(state.picked);
  const counts = loginCounts(reads);
  const seenRows = new Set<string>();
  const lockOf = (line: RouteLine): MemberLock =>
    line.rowId === null ? 'built-in' : rowEditable(shown, line.rowId) ? 'listed' : 'unread';

  // Each route, then the other models of its entry that take turns with it.
  const lines = (item?.lines ?? [])
    .filter((line) => line.poolOf === null)
    .flatMap((line) => [line, ...(item?.lines ?? []).filter((mate) => mate.poolOf === line.key)]);
  const order: OrderRow[] = lines.map((line) => {
    const first = line.rowId === null || !seenRows.has(line.rowId);
    if (line.rowId !== null) seenRows.add(line.rowId);
    const entry = line.entryId ? entryById.get(line.entryId) : undefined;
    const gone = line.state === 'removed';
    const own = line.rowId !== null && !baseRows.has(line.rowId);
    const pickKey = `${line.entryId}\n${line.upstream}`;
    const take: OrderRow['take'] =
      gone || state.removing || !first
        ? null
        : own && picked.has(pickKey)
          ? { kind: 'pick', key: pickKey }
          : line.rowId !== null && !own && removable(shown, line)
            ? { kind: 'row', rowId: line.rowId }
            : null;
    const row =
      !gone && !state.removing && first && line.rowId !== null && rowEditable(shown, line.rowId)
        ? (shown.rows.find((r) => r.id === line.rowId && r.alias !== null) ?? null)
        : null;
    return {
      line,
      mate: line.poolOf !== null,
      first,
      take,
      lock: gone || state.removing || take || !first ? null : lockOf(line),
      putBack:
        gone && !state.removing && line.rowId !== null && removed.has(line.rowId)
          ? line.rowId
          : null,
      // Options of a row of the read only: a model ticked here gets its options once it is saved.
      row: row && baseRows.has(row.id) ? row : null,
      logins:
        entry?.store === 'login' && line.account === null ? (counts.get(entry.channel) ?? 0) : 0,
    };
  });

  // The models, by account. What is under the name is ticked; a row the sheet took out can be ticked back.
  const hints = wordsOf(target);
  const candidates = candidatesFor(
    shown,
    reads.routes,
    shownKey,
    reads.others,
    reads.pickable,
    reads.offered
  );
  const lineOf = (candidate: Candidate) =>
    (item?.lines ?? []).find(
      (line) =>
        line.entryId === candidate.entryId &&
        line.upstream === candidate.upstream &&
        line.state !== 'removed'
    );
  const removedRowOf = (candidate: Candidate) =>
    draft.rows.find(
      (row) =>
        removed.has(row.id) &&
        row.entryId === candidate.entryId &&
        row.upstream.trim() === candidate.upstream
    )?.id ?? null;
  const groups: PickGroup[] = [];
  for (const entry of entries) {
    const items = candidates
      .filter((candidate) => candidate.entryId === entry.id)
      .map((candidate): PickItem => {
        const mine = picked.has(candidate.key);
        // Under the name: by a row that gives it, or as the model's own name on this account (a route of the
        // order either way, so its box is ticked).
        const own = candidate.blocked === 'own-name' && !mine ? lineOf(candidate) : undefined;
        const under = candidate.blocked === 'in-name' || own !== undefined;
        const line = under && !mine ? (own ?? lineOf(candidate)) : undefined;
        const takeable =
          line !== undefined &&
          line.rowId !== null &&
          baseRows.has(line.rowId) &&
          removable(shown, line);
        const restores = !mine && !under ? removedRowOf(candidate) : null;
        return {
          candidate,
          checked: mine || under,
          disabled: state.removing
            ? (candidate.blocked ?? 'in-name')
            : mine || restores
              ? null
              : under
                ? takeable
                  ? null
                  : line
                    ? lockOf(line)
                    : 'in-name'
                : candidate.blocked,
          conflict: mine && candidate.blocked !== null && !under,
          rowId: takeable ? line!.rowId : null,
          restores,
          score: hints.filter((word) => candidate.upstream.toLowerCase().includes(word)).length,
        };
      });
    if (items.length) {
      groups.push({ entry, access: entry.store === 'login' ? 'sub' : 'api', items });
    }
  }
  // Subscriptions first; within an account the models that look like the name first, then by name.
  groups.sort((a, b) => Number(a.access === 'api') - Number(b.access === 'api'));
  for (const group of groups) {
    group.items.sort(
      (a, b) => b.score - a.score || a.candidate.upstream.localeCompare(b.candidate.upstream)
    );
  }

  const conflicts = groups.flatMap((group) => group.items).filter((pick) => pick.conflict).length;
  const renamed = state.mode === 'edit' && target !== '' && nameKey(target) !== state.key;
  const renameBlocks = renameConflicts(draft, state, reads);
  const renameWhy = renameBlocks.some((block) => block.why === 'prefixed') ? 'prefixed' : 'taken';
  const renameEntries = [
    ...new Map(
      renameBlocks
        .filter((block) => block.why === renameWhy)
        .map((block) => [block.entry.id, block.entry])
    ).values(),
  ];
  const prefixOf = (entry: AliasEntry | undefined) =>
    entry?.store === 'api-key' ? (entry.prefix?.trim() ?? '') : '';
  const name: NameFeedback =
    target === ''
      ? state.mode === 'edit'
        ? { kind: 'empty' }
        : { kind: 'hint' }
      : conflicts > 0
        ? { kind: 'conflict', count: conflicts }
        : renameBlocks.length > 0
          ? {
              kind: 'rename',
              why: renameWhy,
              entries: renameEntries,
              suggestion:
                renameWhy === 'prefixed' && prefixOf(renameEntries[0])
                  ? `${prefixOf(renameEntries[0])}/${target}`
                  : null,
            }
          : (state.mode === 'create' || renamed) && page.existing.has(nameKey(target))
            ? { kind: 'exists', name: target }
            : state.mode === 'create' || renamed
              ? { kind: 'free' }
              : { kind: 'hint' };

  const issues = rowIssues(working);
  const blockedIds = new Set(blockedEntries(working));
  const blocking: BlockingRow[] = working.rows.flatMap((row) => {
    const issue = issues[row.id];
    const entry =
      entryById.get(row.entryId) ?? draftEntries(working).find((e) => e.id === row.entryId);
    return issue && isBlocking(issue) && blockedIds.has(row.entryId) && entry
      ? [{ row, entry, issue }]
      : [];
  });

  const members = order.filter((row) => row.line.state !== 'removed').length;
  const block: SaveBlock = state.removing
    ? null
    : target === ''
      ? 'name'
      : conflicts > 0 || renameBlocks.length > 0
        ? 'conflict'
        : state.mode === 'create' && members === 0
          ? 'models'
          : blocking.length > 0
            ? 'ignored'
            : planCommit(working).length === 0
              ? 'unchanged'
              : null;

  // Whether the name can be renamed: from the name the sheet was opened on, never from the edits since.
  const aliased =
    state.mode === 'edit' && state.key !== null ? aliasRowsOf(draft, state.key).length > 0 : true;
  return {
    working,
    target,
    aliased,
    renameConflicts: renameBlocks,
    keepsName:
      aliased &&
      stays.some(
        (line) =>
          line.state !== 'removed' &&
          (line.rowId === null || shown.rows.find((row) => row.id === line.rowId)?.alias === null)
      ),
    order,
    groups,
    name,
    blocking,
    block,
    dropped: page.onlyVirtual && reads.setNames ? droppedBySave(working, reads.setNames) : [],
    firstRows: firstRowKeys(working),
    listless: listlessKeys(draft, reads.pickable),
  };
}

/** A click on a model's box. */
export function togglePick(state: SheetState, pick: PickItem): SheetState {
  const key = pick.candidate.key;
  if (state.picked.includes(key)) {
    return { ...state, picked: state.picked.filter((k) => k !== key) };
  }
  if (pick.restores) {
    return { ...state, removed: state.removed.filter((id) => id !== pick.restores) };
  }
  if (pick.disabled) return state;
  if (pick.checked) {
    return pick.rowId ? { ...state, removed: [...state.removed, pick.rowId] } : state;
  }
  return { ...state, picked: [...state.picked, key] };
}

/** The remove button of a route in the order. */
export function takeOut(state: SheetState, take: NonNullable<OrderRow['take']>): SheetState {
  return take.kind === 'pick'
    ? { ...state, picked: state.picked.filter((k) => k !== take.key) }
    : state.removed.includes(take.rowId)
      ? state
      : { ...state, removed: [...state.removed, take.rowId] };
}

/** "Put back" on a route the sheet took out. */
export const putBack = (state: SheetState, rowId: string): SheetState => ({
  ...state,
  removed: state.removed.filter((id) => id !== rowId),
});

// --- the picker's filter -------------------------------------------------------------------------------------

export type PickKind = 'all' | 'sub' | 'api';

export interface PickFilter {
  query: string;
  kind: PickKind;
}

/** The groups under the search (over models and account names) and the kind filter; ticked models stay. */
export function filterGroups(
  groups: readonly PickGroup[],
  filter: PickFilter,
  labelOf: (entry: AliasEntry) => string
): PickGroup[] {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return groups
    .filter((group) => filter.kind === 'all' || group.access === filter.kind)
    .map((group) => {
      const label = labelOf(group.entry).toLowerCase();
      return {
        ...group,
        items: group.items.filter((pick) => {
          const text = `${pick.candidate.upstream.toLowerCase()} ${label}`;
          return words.every((word) => text.includes(word));
        }),
      };
    })
    .filter((group) => group.items.length > 0);
}

/** How many of a group's models are listed before "Show more": the ticked ones always, then the first few. */
export function shownPicks(items: readonly PickItem[], limit: number): PickItem[] {
  let open = limit;
  return items.filter((pick) => pick.checked || open-- > 0);
}

/** The candidate key of a model on an entry (`Candidate.key`). */
export const pickKeyOf = (entryId: string, upstream: string): string => `${entryId}\n${upstream}`;

// --- what "Make a virtual model" ticks ---------------------------------------------------------------------------

/** A model on an account of the page: the entry that gives it, and its id there. */
export interface PickSource {
  entryId: string | null;
  upstream: string;
}

/** The first of a model's sources that can be put under a name: its candidate key; null when none can. */
export function seedPick(
  candidates: readonly Candidate[],
  sources: readonly PickSource[]
): string | null {
  for (const source of sources) {
    const found = candidates.find(
      (candidate) =>
        candidate.entryId === source.entryId &&
        candidate.upstream === source.upstream &&
        candidate.blocked === null
    );
    if (found) return found.key;
  }
  return null;
}

/**
 * The sources of a model the gateway holds back, from the accounts that offer it (highest priority first): a
 * login's type, or the API key with that auth index; a key's model also without the key's prefix.
 */
export function sourcesOfAccounts(
  name: string,
  accounts: ReadonlyArray<{ auth_index: string | null; kind: string | null; provider: string }>,
  entries: readonly AliasEntry[]
): PickSource[] {
  const out: PickSource[] = [];
  for (const account of accounts) {
    if (account.kind === 'oauth') {
      const channel = normalizeOAuthProviderKey(account.provider);
      const entry = entries.find((e) => e.store === 'login' && e.channel === channel);
      if (entry) out.push({ entryId: entry.id, upstream: name });
      continue;
    }
    const entry = entries.find(
      (e) =>
        e.store === 'api-key' &&
        account.auth_index !== null &&
        e.authIndexes.includes(account.auth_index)
    );
    if (!entry || entry.store !== 'api-key') continue;
    out.push({ entryId: entry.id, upstream: name });
    const lead = entry.prefix ? `${entry.prefix}/` : '';
    if (lead && name.startsWith(lead))
      out.push({ entryId: entry.id, upstream: name.slice(lead.length) });
  }
  return out;
}
