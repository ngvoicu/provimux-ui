// The virtual model sheet: the one place a virtual model is made, renamed, given models and removed. What it
// holds while open, the draft its button saves (and that nothing reaches the page before), the order it
// previews, the checklist by account, what it says while only virtual models are served, a model of a key
// without rows, and that a priority is written when its button is pressed.
import { afterAll, describe, expect, test } from 'bun:test';
import { createElement, useEffect, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import i18n from '../../src/i18n/index';
import { normalizeAuthFilesResponse } from '@/services/api/authFiles';
import type { AuthFilesResponse } from '@/types/authFile';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type { ProvimuxVirtualModelsResponse } from '@/provimux/api/types';
import { draftEntries, startDraft } from '@/provimux/pages/aliases/draft';
import { planCommit } from '@/provimux/pages/aliases/plan';
import { readAliasState } from '@/provimux/pages/aliases/rows';
import type { AliasDraft, AliasState } from '@/provimux/pages/aliases/types';
import {
  candidatesFor,
  firstRowKeys,
  offeredOf,
  pickableOf,
} from '@/provimux/pages/models/catalogEdits';
import { buildNames } from '@/provimux/pages/models/catalogBuild';
import { EMPTY_MODELS_FILTER } from '@/provimux/pages/models/catalogFilter';
import { commitSent, type Commit, type CommitResult } from '@/provimux/pages/models/commit';
import { ModelsBoard, type BoardNames } from '@/provimux/pages/models/ModelsBoard';
import { Priority } from '@/provimux/pages/models/NameLineParts';
import { readSetting, setNamesOf } from '@/provimux/pages/models/onlyVirtualModelsSetting';
import {
  filterGroups,
  pickKeyOf,
  putBack,
  seedPick,
  setSheetOption,
  setSheetPriority,
  sheetDirty,
  sheetDraft,
  sheetView,
  shownPicks,
  sourcesOfAccounts,
  startSheet,
  takeOut,
  togglePick,
  type SheetReads,
  type SheetRequest,
  type SheetState,
  type SheetView,
} from '@/provimux/pages/models/sheetForm';
import { VirtualModelSheet } from '@/provimux/pages/models/VirtualModelSheet';
import type { DevinCooling } from '@/provimux/pages/modelRoutes/useDevinCooling';
import { keyListRow, ownerKeyLists } from './support/keyLists';
import {
  BoardUnderHeader,
  OWNER_NOW,
  existingNames,
  nameOf,
  ownerFixture,
  ownerLists,
  ownerNames,
  ownerRoutes,
  ownerState,
  renderSheet,
  textOf,
} from './support/models';
import { createSheetDom } from './support/sheetDom';

const initialLanguage = i18n.language;
afterAll(async () => {
  await i18n.changeLanguage(initialLanguage);
});

type Doc = Record<string, unknown>;
const noop = () => undefined;

const CLAUDE_KEY = 'claude/0/0';
const GEMINI = 'gemini/0/0';
const OPENROUTER = 'openai-compatibility/0/g';
const CODEX_MINI = pickKeyOf('login/codex', 'gpt-6-mini');
const GROK = pickKeyOf(OPENROUTER, 'x-ai/grok-5');
const GEMINI_FLASH = pickKeyOf(GEMINI, 'gemini-3-flash');

const others = () => readVirtualModels(ownerFixture('virtual-models')).others;

/** What the sheet reads on the owner's install, on a server whose keys keep lists of their own (the gate). */
const readsOf = (draft: AliasDraft, change: Partial<SheetReads> = {}): SheetReads => {
  const lists = ownerKeyLists();
  return {
    routes: ownerRoutes(),
    others: others(),
    lists,
    pickable: pickableOf(draft.base, {
      lists,
      routes: ownerRoutes(),
      others: others(),
      nowMs: OWNER_NOW,
    }),
    offered: offeredOf(draft.base, { lists, routes: ownerRoutes(), others: others() }),
    nowMs: OWNER_NOW,
    ...change,
  };
};

const viewOf = (
  draft: AliasDraft,
  state: SheetState,
  options: { reads?: Partial<SheetReads>; onlyVirtual?: boolean } = {}
): SheetView =>
  sheetView(draft, state, readsOf(draft, options.reads), {
    existing: existingNames(draft),
    onlyVirtual: options.onlyVirtual ?? false,
  });

const creating = (name: string, picked: string[] = []): SheetState => ({
  ...startSheet({ mode: 'create' }),
  name,
  picked,
});
const editing = (key: string, change: Partial<SheetState> = {}): SheetState => ({
  ...startSheet({ mode: 'edit', key, name: key }),
  ...change,
});

/** The order as rank (with "=" where it is shared), kind, and the model sent. */
const orderOf = (view: SheetView) =>
  view.order.map(
    (row) =>
      `${row.line.rank ?? '–'}${row.line.sharesRank ? '=' : ''} ${row.line.access} ${row.line.upstream}`
  );
const rowsOf = (draft: AliasDraft, entryId: string) =>
  draft.rows
    .filter((row) => row.entryId === entryId)
    .map((row) => ({ name: row.upstream, alias: row.alias }));
const pickOf = (view: SheetView, entryId: string, upstream: string) => {
  const found = view.groups
    .find((group) => group.entry.id === entryId)
    ?.items.find((pick) => pick.candidate.upstream === upstream);
  if (!found) throw new Error(`no ${upstream} under ${entryId}`);
  return found;
};

/** The sheet's own button, as drawn. */
const submitOf = (html: string): string => {
  const found = html.match(/<button[^>]*type="submit"[^>]*>/);
  if (!found) throw new Error('no submit button');
  return found[0];
};

/** The owner's configuration with something changed, read as the page reads it. */
const stateWith = (change: (config: Doc) => void): AliasState => {
  const config = structuredClone(ownerFixture('config')) as Doc;
  change(config);
  return {
    ...readAliasState(
      config,
      normalizeAuthFilesResponse(ownerFixture('credentials') as AuthFilesResponse).files
    ),
    etag: '"owner-1"',
  };
};
/** The owner's configuration with the switch on, and what it keeps. */
const switchedOn = (keep: string[] = []) =>
  stateWith((config) => {
    config.models = { ...(config.models as Doc), 'only-virtual-models': { enabled: true, keep } };
  });
const setNamesFor = (draft: AliasDraft) =>
  setNamesOf(null, readSetting(draft.base.document), 'config');

// --- what it holds ----------------------------------------------------------------------------------------

describe('what the sheet holds: closing it asks first only when there is something to lose', () => {
  test('a new one: a name typed or a model ticked; what "Make a virtual model" ticked for it is not an edit', () => {
    const plain: SheetRequest = { mode: 'create' };
    expect(sheetDirty(startSheet(plain), plain)).toBe(false);
    expect(sheetDirty({ ...startSheet(plain), name: ' ' }, plain)).toBe(false);
    expect(sheetDirty({ ...startSheet(plain), name: 'fast' }, plain)).toBe(true);
    expect(sheetDirty({ ...startSheet(plain), picked: [CODEX_MINI] }, plain)).toBe(true);

    const seeded: SheetRequest = { mode: 'create', name: 'sol', picks: [CODEX_MINI] };
    expect(startSheet(seeded)).toMatchObject({ mode: 'create', name: 'sol', picked: [CODEX_MINI] });
    expect(sheetDirty(startSheet(seeded), seeded)).toBe(false);
    expect(sheetDirty({ ...startSheet(seeded), picked: [] }, seeded)).toBe(true);
  });

  test('an edit: a rename, a model taken out, an option, a priority, or "remove" armed; each put back is no edit', () => {
    const draft = startDraft(ownerState());
    const request: SheetRequest = { mode: 'edit', key: 'opus', name: 'opus' };
    const start = startSheet(request);
    expect(start).toMatchObject({ mode: 'edit', key: 'opus', name: 'opus', picked: [] });
    expect(sheetDirty(start, request)).toBe(false);
    expect(sheetDirty({ ...start, name: 'big' }, request)).toBe(true);
    expect(sheetDirty({ ...start, removing: true }, request)).toBe(true);

    const taken = takeOut(start, { kind: 'row', rowId: 'login/claude#0' });
    expect(sheetDirty(taken, request)).toBe(true);
    expect(sheetDirty(putBack(taken, 'login/claude#0'), request)).toBe(false);

    // An option set, then set back to what the row holds: the edit is dropped.
    expect(draft.rows.find((row) => row.id === 'login/claude#0')).toMatchObject({ fork: true });
    const unforked = setSheetOption(start, draft, 'login/claude#0', { fork: false });
    expect(unforked.options).toEqual({ 'login/claude#0': { fork: false } });
    expect(sheetDirty(unforked, request)).toBe(true);
    expect(setSheetOption(unforked, draft, 'login/claude#0', { fork: true }).options).toEqual({});
    // A shown name typed, then cleared: the same.
    const shownAs = setSheetOption(start, draft, 'login/claude#0', { displayName: ' Opus ' });
    expect(shownAs.options).toEqual({ 'login/claude#0': { displayName: ' Opus ' } });
    expect(setSheetOption(shownAs, draft, 'login/claude#0', { displayName: ' ' }).options).toEqual(
      {}
    );

    // A priority back at the stored value: dropped too.
    const raised = setSheetPriority(start, draft, CLAUDE_KEY, 3);
    expect(raised.priorities).toEqual({ [CLAUDE_KEY]: 3 });
    expect(sheetDirty(raised, request)).toBe(true);
    expect(setSheetPriority(raised, draft, CLAUDE_KEY, 0).priorities).toEqual({});
  });
});

// --- a new virtual model ----------------------------------------------------------------------------------

describe('a new virtual model', () => {
  const draft = startDraft(ownerState());

  test('nothing typed: the button waits for a name; a name alone waits for a model', () => {
    const empty = viewOf(draft, creating(''));
    expect(empty.block).toBe('name');
    expect(empty.name).toEqual({ kind: 'hint' });
    expect(empty.order).toEqual([]);

    const named = viewOf(draft, creating('fast'));
    expect(named.block).toBe('models');
    expect(named.name).toEqual({ kind: 'free' });
  });

  test('a model ticked before the name is typed is shown in its place in the order; nothing goes under a stand-in', () => {
    const view = viewOf(draft, creating('', [GROK, CODEX_MINI]));
    expect(orderOf(view)).toEqual(['1 sub gpt-6-mini', '2 api x-ai/grok-5']);
    expect(view.block).toBe('name');
    // The draft the button would save holds nothing yet.
    expect(planCommit(view.working)).toEqual([]);
    expect(view.working.rows).toEqual(draft.rows);
  });

  test('a name and a model: the draft the button saves holds the row; the page’s draft holds nothing until then', () => {
    const state = creating('fast', [CODEX_MINI]);
    const view = viewOf(draft, state);
    expect(view.block).toBeNull();
    expect(view.name).toEqual({ kind: 'free' });
    expect(rowsOf(view.working, 'login/codex')).toContainEqual({
      name: 'gpt-6-mini',
      alias: 'fast',
    });
    expect(planCommit(view.working).map((unit) => unit.store)).toEqual(['login']);
    // The sheet's edits are its own: the draft it was given is as the page read it.
    expect(planCommit(draft)).toEqual([]);
    expect(rowsOf(draft, 'login/codex')).not.toContainEqual({ name: 'gpt-6-mini', alias: 'fast' });
    // What the button sends is the same change, made on the page's draft at that moment.
    expect(sheetDraft(draft, state, readsOf(draft)).rows).toEqual(view.working.rows);
  });

  test('a name that exists already: its routes are listed, and the models join it', () => {
    const before = viewOf(draft, creating('opus'));
    expect(before.name).toEqual({ kind: 'exists', name: 'opus' });
    expect(orderOf(before)).toEqual(['1 sub claude-opus-5-5']);
    // Nothing ticked yet: there is nothing to save.
    expect(before.block).toBe('unchanged');

    const joined = viewOf(draft, creating('opus', [GROK]));
    expect(joined.block).toBeNull();
    expect(orderOf(joined)).toEqual(['1 sub claude-opus-5-5', '2 api x-ai/grok-5']);
    expect(rowsOf(joined.working, OPENROUTER)).toContainEqual({
      name: 'x-ai/grok-5',
      alias: 'opus',
    });
  });

  test('a ticked model that cannot go under the name as typed: the save waits, and the model says why', () => {
    // gpt-6-mini is that model's own name on the Codex subscription.
    const view = viewOf(draft, creating('gpt-6-mini', [CODEX_MINI]));
    expect(view.block).toBe('conflict');
    expect(view.name).toEqual({ kind: 'conflict', count: 1 });
    const pick = pickOf(view, 'login/codex', 'gpt-6-mini');
    expect(pick).toMatchObject({ checked: true, conflict: true });
    expect(pick.candidate.blocked).toBe('own-name');
    // Unticking it is always possible.
    expect(togglePick(creating('gpt-6-mini', [CODEX_MINI]), pick).picked).toEqual([]);
  });

  test('a model that cannot go under the name is listed, not hidden, with its reason; its box takes no click', () => {
    const state = creating('fast', [CODEX_MINI]);
    const view = viewOf(draft, state);
    // One login type answers a name with one model: the Codex subscription's others are taken.
    const taken = pickOf(view, 'login/codex', 'gpt-6.1-terra');
    expect(taken).toMatchObject({ checked: false, disabled: 'taken', conflict: false });
    expect(togglePick(state, taken)).toBe(state);
    // Another account's model can still join.
    const free = pickOf(view, OPENROUTER, 'x-ai/grok-5');
    expect(free.disabled).toBeNull();
    expect(togglePick(state, free).picked).toEqual([CODEX_MINI, GROK]);
  });
});

// --- the order ----------------------------------------------------------------------------------------------

describe('the order preview: each route’s rank, kind, account and the model it sends', () => {
  const draft = startDraft(ownerState());

  test('subscriptions and API keys in the order Provimux tries them; equal priorities share a rank', () => {
    const mixed = viewOf(draft, creating('mix', [GROK, CODEX_MINI]));
    expect(orderOf(mixed)).toEqual(['1 sub gpt-6-mini', '2 api x-ai/grok-5']);
    expect(mixed.order.map((row) => row.line.priority)).toEqual([10, 0]);
    expect(mixed.order.map((row) => row.line.account)).toEqual([
      'office@providers.dev',
      'openrouter.ai',
    ]);

    const keys = viewOf(draft, creating('duo', [pickKeyOf(CLAUDE_KEY, 'claude-sonnet-5-5'), GROK]));
    expect(orderOf(keys)).toEqual(['1= api claude-sonnet-5-5', '1= api x-ai/grok-5']);
  });

  test('an API key’s priority changed in the sheet sorts the order again at once, and is part of what is saved', () => {
    const state = creating('mix', [GROK, CODEX_MINI]);
    const raised = setSheetPriority(state, draft, OPENROUTER, 11);
    const view = viewOf(draft, raised);
    expect(orderOf(view)).toEqual(['1 api x-ai/grok-5', '2 sub gpt-6-mini']);
    expect(view.working.priorities).toEqual({ [OPENROUTER]: 11 });
    expect(view.order[0].line.priorityEdited).toBe(true);
    expect(planCommit(view.working).map((unit) => unit.store)).toEqual(['api-key', 'login']);
    // Nothing of it is on the page's draft.
    expect(planCommit(draft)).toEqual([]);
  });

  test('only an API key’s priority, and only a whole number: a subscription’s is set on Accounts', () => {
    const state = creating('mix', [GROK, CODEX_MINI]);
    expect(setSheetPriority(state, draft, 'login/codex', 3)).toBe(state);
    expect(setSheetPriority(state, draft, OPENROUTER, 1.5)).toBe(state);
    expect(setSheetPriority(state, draft, 'no/such/key', 1)).toBe(state);
  });

  test('a model ticked here is taken out again from the order', () => {
    const state = creating('mix', [GROK, CODEX_MINI]);
    const view = viewOf(draft, state);
    expect(view.order.map((row) => row.take)).toEqual([
      { kind: 'pick', key: CODEX_MINI },
      { kind: 'pick', key: GROK },
    ]);
    expect(takeOut(state, view.order[0].take!).picked).toEqual([GROK]);
  });
});

// --- editing ------------------------------------------------------------------------------------------------

describe('editing a virtual model', () => {
  const draft = startDraft(ownerState());

  test('each route can be taken out, or says why it stays', () => {
    const view = viewOf(draft, editing('claude-opus-5-5'));
    expect(orderOf(view)).toEqual([
      '1 sub claude-opus-5-5',
      '2 sub devin/claude-opus-5-5',
      '3= api claude-opus-5-5',
      '3= api anthropic/claude-opus-5.5',
    ]);
    expect(view.order.map((row) => row.lock)).toEqual(['built-in', null, 'listed', null]);
    expect(view.order.map((row) => row.take)).toEqual([
      null,
      { kind: 'row', rowId: 'login/devin#0' },
      null,
      { kind: 'row', rowId: `${OPENROUTER}#0` },
    ]);
    // Options on the rows that put a model under the name.
    expect(view.order.map((row) => row.row?.id ?? null)).toEqual([
      null,
      'login/devin#0',
      null,
      `${OPENROUTER}#0`,
    ]);
    expect(view.aliased).toBe(true);
    expect(view.block).toBe('unchanged');
    expect(view.name).toEqual({ kind: 'hint' });
  });

  test('a model taken out is struck through until the save, and can be put back: from the order, or its box', () => {
    const start = editing('claude-opus-5-5');
    const taken = takeOut(start, { kind: 'row', rowId: 'login/devin#0' });
    const view = viewOf(draft, taken);
    const row = view.order.find((r) => r.line.upstream === 'devin/claude-opus-5-5')!;
    expect(row.line.state).toBe('removed');
    expect(row.putBack).toBe('login/devin#0');
    expect(view.block).toBeNull();
    expect(rowsOf(view.working, 'login/devin')).not.toContainEqual({
      name: 'devin/claude-opus-5-5',
      alias: 'claude-opus-5-5',
    });
    expect(putBack(taken, 'login/devin#0').removed).toEqual([]);

    // The same from the checklist: its box is ticked, unticking takes the row out, ticking puts it back.
    const before = pickOf(viewOf(draft, start), 'login/devin', 'devin/claude-opus-5-5');
    expect(before).toMatchObject({ checked: true, disabled: null, rowId: 'login/devin#0' });
    expect(togglePick(start, before).removed).toEqual(['login/devin#0']);
    const after = pickOf(view, 'login/devin', 'devin/claude-opus-5-5');
    expect(after).toMatchObject({ checked: false, restores: 'login/devin#0' });
    expect(togglePick(taken, after).removed).toEqual([]);

    // What the account offers under this name by itself stays: its box is ticked and takes no click. So does
    // a key's model under its own name (its row is the key's list).
    const builtIn = pickOf(viewOf(draft, start), 'login/claude', 'claude-opus-5-5');
    expect(builtIn).toMatchObject({ checked: true, disabled: 'built-in' });
    expect(togglePick(start, builtIn)).toBe(start);
    expect(pickOf(viewOf(draft, start), CLAUDE_KEY, 'claude-opus-5-5')).toMatchObject({
      checked: true,
      disabled: 'listed',
    });
  });

  test('a rename moves the rows that give the name; routes that serve the model’s own name keep it', () => {
    const view = viewOf(draft, editing('claude-opus-5-5', { name: 'big-opus' }));
    expect(view.name).toEqual({ kind: 'free' });
    expect(view.block).toBeNull();
    expect(orderOf(view)).toEqual([
      '1 sub devin/claude-opus-5-5',
      '2 api anthropic/claude-opus-5.5',
    ]);
    expect(view.keepsName).toBe(true);
    expect(rowsOf(view.working, 'login/devin')).toContainEqual({
      name: 'devin/claude-opus-5-5',
      alias: 'big-opus',
    });
    expect(rowsOf(view.working, OPENROUTER)).toContainEqual({
      name: 'anthropic/claude-opus-5.5',
      alias: 'big-opus',
    });

    // A name with nothing but rows of its own has nothing that keeps it.
    expect(viewOf(draft, editing('opus', { name: 'big' })).keepsName).toBe(false);
    // Renamed onto a name that exists: they join; an emptied field waits.
    expect(viewOf(draft, editing('haiku', { name: 'opus' })).name).toEqual({
      kind: 'exists',
      name: 'opus',
    });
    const emptied = viewOf(draft, editing('haiku', { name: ' ' }));
    expect(emptied.name).toEqual({ kind: 'empty' });
    expect(emptied.block).toBe('name');
  });

  test('a member’s options are part of the same save', () => {
    const state = setSheetOption(editing('terra'), draft, 'login/codex#0', {
      forceMapping: true,
      displayName: 'Terra',
    });
    const view = viewOf(draft, state);
    expect(view.block).toBeNull();
    expect(view.working.rows.find((row) => row.id === 'login/codex#0')).toMatchObject({
      alias: 'terra',
      forceMapping: true,
      displayName: 'Terra',
    });
    expect(planCommit(view.working).map((unit) => unit.store)).toEqual(['login']);
  });

  test('a row Provimux would ignore, in an account the save writes: nothing is saved, and the sheet names the row', () => {
    // The owner's Claude subscription gives "sonnet" to two models: Provimux ignores the second row.
    const state = setSheetOption(editing('opus'), draft, 'login/claude#0', { displayName: 'Opus' });
    const view = viewOf(draft, state);
    expect(view.block).toBe('ignored');
    expect(view.blocking.map(({ row, issue }) => [row.id, row.alias, issue])).toEqual([
      ['login/claude#2', 'sonnet', 'duplicate'],
    ]);
    // An account the save does not write holds nothing back.
    expect(viewOf(draft, editing('opus', { picked: [GROK] })).block).toBeNull();
    // Taken out in that name's own sheet, the row is gone and the save goes through.
    const fixed = viewOf(
      draft,
      takeOut(editing('sonnet'), { kind: 'row', rowId: 'login/claude#2' })
    );
    expect(fixed.block).toBeNull();
    expect(fixed.blocking).toEqual([]);
  });

  test('models added and a priority changed in one sheet are one change', () => {
    const state = setSheetPriority(editing('opus', { picked: [GROK] }), draft, OPENROUTER, 20);
    const view = viewOf(draft, state);
    expect(orderOf(view)).toEqual(['1 api x-ai/grok-5', '2 sub claude-opus-5-5']);
    expect(planCommit(view.working).map((unit) => unit.store)).toEqual(['api-key']);
    expect(view.working.priorities).toEqual({ [OPENROUTER]: 20 });
  });

  test('"Remove this virtual model" armed: the save removes it, and each model behind it keeps its own name', () => {
    const view = viewOf(draft, editing('haiku', { removing: true }));
    expect(view.block).toBeNull();
    expect(view.order.map((row) => [row.line.upstream, row.line.state, row.take])).toEqual([
      ['claude-haiku-5-5', 'removed', null],
    ]);
    expect(rowsOf(view.working, CLAUDE_KEY)).toContainEqual({
      name: 'claude-haiku-5-5',
      alias: null,
    });
    expect(view.working.rows.some((row) => row.alias === 'haiku')).toBe(false);
    // Armed, nothing else of the sheet is saved with it.
    const armed = editing('haiku', { removing: true, name: 'other', picked: [GROK] });
    expect(viewOf(draft, armed).working.rows).toEqual(view.working.rows);
  });

  test('a kept model’s own name has no row that gives it: no rename, nothing to remove, models can join it', () => {
    const kept = startDraft(switchedOn(['claude-haiku-5-5']));
    const reads = { setNames: setNamesFor(kept) };
    const view = viewOf(kept, editing('claude-haiku-5-5'), { reads });
    expect(view.aliased).toBe(false);
    expect(view.order.length).toBeGreaterThan(0);
    const joined = viewOf(kept, editing('claude-haiku-5-5', { picked: [GROK] }), { reads });
    expect(joined.block).toBeNull();
    expect(rowsOf(joined.working, OPENROUTER)).toContainEqual({
      name: 'x-ai/grok-5',
      alias: 'claude-haiku-5-5',
    });
  });
});

// --- while only virtual models are served -------------------------------------------------------------------

describe('while only virtual models are served: what a save stops serving, said before the button is pressed', () => {
  const draft = startDraft(switchedOn());
  const on = { onlyVirtual: true, reads: { setNames: setNamesFor(draft) } };

  test('a rename stops the old name; a removal stops the name; a new one stops nothing', () => {
    expect(viewOf(draft, editing('haiku', { name: 'haiku-2' }), on).dropped).toEqual(['haiku']);
    expect(viewOf(draft, editing('haiku', { removing: true }), on).dropped).toEqual(['haiku']);
    expect(viewOf(draft, creating('fast', [CODEX_MINI]), on).dropped).toEqual([]);
    expect(viewOf(draft, editing('haiku'), on).dropped).toEqual([]);
  });

  test('the last model taken out of a name stops it too; one of several does not', () => {
    const last = takeOut(editing('haiku'), { kind: 'row', rowId: `${CLAUDE_KEY}#2` });
    expect(viewOf(draft, last, on).dropped).toEqual(['haiku']);
    const one = takeOut(editing('sonnet'), { kind: 'row', rowId: 'login/claude#2' });
    expect(viewOf(draft, one, on).dropped).toEqual([]);
  });

  test('a name the switch also keeps stays served; with the switch off nothing is said', () => {
    const kept = startDraft(switchedOn(['haiku']));
    expect(
      viewOf(kept, editing('haiku', { removing: true }), {
        onlyVirtual: true,
        reads: { setNames: setNamesFor(kept) },
      }).dropped
    ).toEqual([]);
    expect(
      viewOf(draft, editing('haiku', { removing: true }), { reads: on.reads }).dropped
    ).toEqual([]);
  });
});

// --- a model of a key without rows --------------------------------------------------------------------------

describe('a model a key offers without a row (the gate says where that is safe)', () => {
  const draft = startDraft(ownerState());

  test('the Gemini key without rows is listed with its models, like any account', () => {
    const view = viewOf(draft, creating('flash'));
    const gemini = view.groups.find((group) => group.entry.id === GEMINI)!;
    expect(gemini.access).toBe('api');
    expect(gemini.items.map((pick) => pick.candidate.upstream).sort()).toEqual([
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-3-flash',
      'gemini-3-flash-lite',
      'gemini-3-pro',
    ]);
    expect(gemini.items.every((pick) => pick.candidate.learned === true)).toBe(true);
    expect(view.listless).toEqual([]);
  });

  test('ticked, it writes two rows, and the sheet says once that the key gets its first row', () => {
    const view = viewOf(draft, creating('flash', [GEMINI_FLASH]));
    expect(view.block).toBeNull();
    expect(orderOf(view)).toEqual(['1 api gemini-3-flash']);
    expect(rowsOf(view.working, GEMINI)).toEqual([
      { name: 'gemini-3-flash', alias: null },
      { name: 'gemini-3-flash', alias: 'flash' },
    ]);
    expect(view.firstRows.map((entry) => entry.id)).toEqual([GEMINI]);
    // A second model of the same key is still one first row.
    const two = viewOf(
      draft,
      creating('flash', [GEMINI_FLASH, pickKeyOf(OPENROUTER, 'x-ai/grok-5')])
    );
    expect(two.firstRows.map((entry) => entry.id)).toEqual([GEMINI]);
  });

  test('a name equal to a model the same key offers without a row is refused', () => {
    const view = viewOf(draft, creating('gemini-3-pro', [GEMINI_FLASH]));
    expect(view.block).toBe('conflict');
    expect(pickOf(view, GEMINI, 'gemini-3-flash')).toMatchObject({ conflict: true });
    expect(pickOf(view, GEMINI, 'gemini-3-flash').candidate.blocked).toBe('taken');
  });

  test('unticked again, or the sheet closed: the key has no row, as before', () => {
    const state = creating('flash', [GEMINI_FLASH]);
    const ticked = viewOf(draft, state);
    const unticked = togglePick(state, pickOf(ticked, GEMINI, 'gemini-3-flash'));
    const view = viewOf(draft, unticked);
    expect(rowsOf(view.working, GEMINI)).toEqual([]);
    expect(view.firstRows).toEqual([]);
    expect(planCommit(view.working)).toEqual([]);
    // Closing the sheet drops what it held: the page's draft never had the row.
    expect(rowsOf(draft, GEMINI)).toEqual([]);
    expect(firstRowKeys(draft)).toEqual([]);
  });

  test('where the gate offers nothing, the key is named below the list, and none of its models is listed', () => {
    const view = viewOf(draft, creating('flash'), { reads: { pickable: undefined } });
    expect(view.groups.some((group) => group.entry.id === GEMINI)).toBe(false);
    expect(view.listless.map((entry) => entry.id)).toEqual([GEMINI]);
  });
});

// --- the checklist --------------------------------------------------------------------------------------------

describe('the checklist: by account, subscriptions first, with a search and a kind', () => {
  const draft = startDraft(ownerState());
  const groups = viewOf(draft, creating('opus')).groups;
  const label = (entry: { id: string }) =>
    ({ [OPENROUTER]: 'OpenRouter', 'login/codex': 'Codex subscription' })[entry.id] ?? entry.id;

  test('one group per account, subscriptions before API keys', () => {
    expect(groups.map((group) => [group.access, group.entry.id])).toEqual([
      ['sub', 'login/claude'],
      ['sub', 'login/codex'],
      ['sub', 'login/devin'],
      ['api', GEMINI],
      ['api', CLAUDE_KEY],
      ['api', OPENROUTER],
    ]);
    // Within an account, the models that look like the name come first.
    expect(groups[0].items[0].candidate.upstream).toMatch(/opus/);
  });

  test('the search is over models and account names; the kind narrows to subscriptions or API keys', () => {
    const grok = filterGroups(groups, { query: 'grok', kind: 'all' }, label);
    expect(
      grok.map((group) => [group.entry.id, group.items.map((p) => p.candidate.upstream)])
    ).toEqual([[OPENROUTER, ['x-ai/grok-5']]]);
    const byAccount = filterGroups(groups, { query: 'openrouter', kind: 'all' }, label);
    expect(byAccount.map((group) => group.entry.id)).toEqual([OPENROUTER]);
    expect(byAccount[0].items).toHaveLength(7);
    expect(filterGroups(groups, { query: '', kind: 'sub' }, label).map((g) => g.entry.id)).toEqual([
      'login/claude',
      'login/codex',
      'login/devin',
    ]);
    expect(
      filterGroups(groups, { query: 'opus', kind: 'api' }, label).map((g) => g.entry.id)
    ).toEqual([CLAUDE_KEY, OPENROUTER]);
    expect(filterGroups(groups, { query: 'no-such-model', kind: 'all' }, label)).toEqual([]);
  });

  test('a long account lists its first models, and always the ticked ones', () => {
    const codex = viewOf(draft, creating('fast', [pickKeyOf('login/codex', 'gpt-6.2-sol')]))
      .groups[1];
    expect(codex.items.length).toBeGreaterThan(3);
    const shown = shownPicks(codex.items, 3).map((pick) => pick.candidate.upstream);
    expect(shown).toHaveLength(4);
    expect(shown).toContain('gpt-6.2-sol');
  });
});

// --- "Make a virtual model" ---------------------------------------------------------------------------------

describe('"Make a virtual model" on a model: the sheet opens with it ticked', () => {
  const draft = startDraft(ownerState());
  const entries = draftEntries(draft);
  const candidates = candidatesFor(draft, ownerRoutes(), '', others());

  test('a model a subscription offers: that login type’s model', () => {
    const sources = sourcesOfAccounts(
      'gpt-6.2-sol',
      [{ auth_index: 'li-codex-1', kind: 'oauth', provider: 'codex' }],
      entries
    );
    expect(sources).toEqual([{ entryId: 'login/codex', upstream: 'gpt-6.2-sol' }]);
    expect(seedPick(candidates, sources)).toBe(pickKeyOf('login/codex', 'gpt-6.2-sol'));
  });

  test('the first of its accounts that can give it; none: nothing is ticked, and the sheet searches for it', () => {
    const sources = [
      { entryId: 'login/none', upstream: 'gpt-6-mini' },
      { entryId: 'login/codex', upstream: 'gpt-6-mini' },
    ];
    expect(seedPick(candidates, sources)).toBe(CODEX_MINI);
    expect(seedPick(candidates, [{ entryId: null, upstream: 'gpt-6-mini' }])).toBeNull();
    expect(seedPick(candidates, [])).toBeNull();
    // An account the page knows no entry for gives no source.
    expect(
      sourcesOfAccounts(
        'x',
        [{ auth_index: 'ak-unknown', kind: 'api_key', provider: 'claude' }],
        entries
      )
    ).toEqual([]);
  });
});

// --- drawn --------------------------------------------------------------------------------------------------

describe('the sheet, drawn', () => {
  const draft = startDraft(ownerState());
  const drawn = (request: SheetRequest, options: Parameters<typeof renderSheet>[1] = {}) =>
    renderSheet(request, { draft, ...options, reads: { ...readsOf(draft), ...options.reads } });

  test('a new virtual model: the name, an empty order, every account’s models, and a button that waits', async () => {
    await i18n.changeLanguage('en');
    const html = drawn({ mode: 'create' });
    const text = textOf(html);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(text).toContain('New virtual model');
    expect(text).toContain('Tools send this name.');
    expect(text).toContain('Answered by, in the order Provimux tries them');
    expect(text).toContain('No model yet: add one below.');
    expect(text).toContain('there is nothing to drag');
    // The checklist: a search, the kind, a group per account.
    expect(html).toContain('placeholder="Search models or accounts"');
    expect(html).toMatch(/role="group" aria-label="Kind of account"/);
    expect([...html.matchAll(/<section[^>]*aria-label="([^"]+)"/g)].map((m) => m[1])).toEqual([
      'Claude subscription',
      'Codex subscription',
      'Devin subscription',
      'Gemini API key · fi******-1',
      'Claude API key · fi******-1',
      'OpenRouter',
    ]);
    expect(text).toMatch(/OpenRouter paid per token/);
    // The button waits, and says for what.
    expect(submitOf(html)).toContain('disabled=""');
    expect(text).toContain('Type a name first.');
    expect(text).toContain('Create virtual model');
    expect(text).not.toContain('Remove this virtual model');
    // No stored key is drawn.
    expect(html).not.toContain('fixture-key-');
  });

  test('with a name and models: the order with rank, kind, account and model; a key’s priority has two buttons, a subscription’s links to Accounts', async () => {
    await i18n.changeLanguage('en');
    const html = drawn({ mode: 'create', name: 'fast', picks: [GROK, CODEX_MINI] });
    const text = textOf(html);
    expect(text).toContain('This name is free.');
    expect(text).toMatch(
      /1 Subscription Codex office@providers\.dev → sends gpt-6-mini priority 10 2 API key OpenRouter openrouter\.ai → sends x-ai\/grok-5 paid per token − priority 0 \+/
    );
    expect(html).toContain('aria-label="Lower the priority of openrouter.ai"');
    expect(html).toContain('aria-label="Raise the priority of openrouter.ai"');
    // The subscription's priority is a link to its login on Accounts, not a field.
    expect(html).toMatch(/<a[^>]*href="\/provimux\/accounts[^"]*"[^>]*>priority 10<\/a>/);
    expect(html).toContain('aria-label="Take gpt-6-mini out of fast"');
    expect(text).toMatch(/Codex subscription 1 ticked/);
    // The button is ready.
    expect(submitOf(html)).not.toContain('disabled');
    // A model that cannot join says why, beside it.
    expect(text).toContain('gpt-6.1-terra uses this name for another model');
  });

  test('an edit: what answers it, what stays and why, its options, and "Remove this virtual model"', async () => {
    await i18n.changeLanguage('en');
    const html = drawn({ mode: 'edit', key: 'claude-opus-5-5', name: 'claude-opus-5-5' });
    const text = textOf(html);
    expect(text).toContain('Edit claude-opus-5-5');
    expect(html).toMatch(/<input[^>]*value="claude-opus-5-5"/);
    expect(text).toContain("Routes that serve the model's own name keep claude-opus-5-5.");
    expect(text).toContain("can't be taken out here");
    expect(text).toContain("in the key's list");
    expect(html).toContain('aria-label="Take devin/claude-opus-5-5 out of claude-opus-5-5"');
    expect(html.match(/>Options<\/button>/g)).toHaveLength(2);
    expect(text).toContain('Remove this virtual model');
    expect(text).toContain('Save changes');
    expect(submitOf(html)).toContain('disabled=""');
    expect(text).toContain('Nothing changed yet.');
    // The page's old editor words are gone.
    expect(text).not.toContain('Rename');
  });

  test('a model taken out: struck through with "Put back"; the button is ready', async () => {
    await i18n.changeLanguage('en');
    const html = drawn(
      { mode: 'edit', key: 'claude-opus-5-5', name: 'claude-opus-5-5' },
      { initial: { removed: ['login/devin#0'] } }
    );
    expect(html).toContain('aria-label="Put devin/claude-opus-5-5 back under claude-opus-5-5"');
    expect(html).toMatch(/<li[^>]*data-state="removed"/);
    expect(submitOf(html)).not.toContain('disabled');
  });

  test('"remove" armed: it says what goes, the button removes, and there is a way back', async () => {
    await i18n.changeLanguage('en');
    const html = drawn(
      { mode: 'edit', key: 'haiku', name: 'haiku' },
      { initial: { removing: true } }
    );
    const text = textOf(html);
    expect(text).toContain('haiku will be removed. Each model behind it keeps its own name.');
    expect(text).toContain("Don't remove it");
    expect(text).toContain('Remove virtual model');
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Don(&#x27;|')t remove it/);
    // Nothing to add while it is being removed.
    expect(html).not.toContain('placeholder="Search models or accounts"');
    expect(submitOf(html)).not.toContain('disabled');
  });

  test('the page takes no write now: the button waits and says so', async () => {
    await i18n.changeLanguage('en');
    const html = drawn({ mode: 'create', name: 'fast', picks: [CODEX_MINI] }, { locked: true });
    expect(submitOf(html)).toContain('disabled=""');
    expect(textOf(html)).toContain('Wait for the current change to finish.');
  });

  test('a key’s first row: one calm note, no question', async () => {
    await i18n.changeLanguage('en');
    const html = drawn({ mode: 'create', name: 'flash', picks: [GEMINI_FLASH] });
    const text = textOf(html);
    expect(text).toContain(
      'Gemini API key · fi******-1 had no model in its settings until now. Once saved, it serves the models in its settings plus what its own service lists, as it does today.'
    );
    expect(html.match(/had no model in its settings until now/g)).toHaveLength(1);
    expect(submitOf(html)).not.toContain('disabled');
    // Without such a pick the note is not there.
    expect(textOf(drawn({ mode: 'create', name: 'flash', picks: [CODEX_MINI] }))).not.toContain(
      'had no model in its settings until now'
    );
  });

  describe('while only virtual models are served', () => {
    const on = startDraft(switchedOn());
    const drawnOn = (request: SheetRequest, initial?: Partial<SheetState>) =>
      renderSheet(request, {
        draft: on,
        onlyVirtual: true,
        initial,
        reads: { ...readsOf(on), setNames: setNamesFor(on) },
      });

    test('a new one is served as soon as it is created, and the sheet says so', async () => {
      await i18n.changeLanguage('en');
      expect(textOf(drawnOn({ mode: 'create' }))).toContain(
        'Serve only virtual models is on. The virtual model is served as soon as it is created.'
      );
      expect(textOf(drawnOn({ mode: 'create', name: 'fast', picks: [CODEX_MINI] }))).toContain(
        'Serve only virtual models is on. fast is served as soon as it is created.'
      );
      // With the switch off there is nothing to say.
      expect(textOf(renderSheet({ mode: 'create' }, { draft }))).not.toContain(
        'Serve only virtual models is on.'
      );
    });

    test('a rename and a removal say which name stops being served, before the button is pressed', async () => {
      await i18n.changeLanguage('en');
      const request: SheetRequest = { mode: 'edit', key: 'haiku', name: 'haiku' };
      expect(textOf(drawnOn(request))).not.toContain('will no longer be served');
      expect(textOf(drawnOn(request, { name: 'haiku-2' }))).toContain(
        'Serve only virtual models is on. 1 name will no longer be served: haiku'
      );
      const removing = textOf(drawnOn(request, { removing: true }));
      expect(removing).toContain('haiku will be removed.');
      expect(removing).toContain(
        'Serve only virtual models is on. 1 name will no longer be served: haiku'
      );
    });
  });
});

// --- on the page --------------------------------------------------------------------------------------------

const devin = (logins: DevinCooling['logins']): DevinCooling => ({
  value: false,
  readError: null,
  logins,
  saving: false,
  read: async () => undefined,
  set: async () => ({ ok: true }),
});

/** The gateway's answer with the switch on: what is not a virtual model is held back. */
const answerOn = (): ProvimuxVirtualModelsResponse => {
  const raw = structuredClone(ownerFixture('virtual-models')) as {
    only_virtual_models: { enabled: boolean };
  };
  raw.only_virtual_models.enabled = true;
  return readVirtualModels(raw);
};
/** The routes the gateway serves then: its virtual models alone. */
const gatedRoutes = (answer: ProvimuxVirtualModelsResponse) => {
  const virtual = new Set(answer.virtual_models.map((item) => item.name));
  return { ...ownerRoutes(), models: ownerRoutes().models.filter((m) => virtual.has(m.id)) };
};

const boardProps = (
  draft: AliasDraft,
  change: Record<string, unknown> = {}
): Record<string, unknown> => ({
  draft,
  locked: false,
  busy: false,
  // On Virtual models, where a virtual model's Edit is (a bare address opens Provider models).
  view: 'virtual',
  routes: ownerRoutes(),
  routesKnown: true,
  routesError: null,
  routesOffsetMs: 0,
  lists: ownerLists(),
  usage: null,
  nowMs: OWNER_NOW,
  filter: EMPTY_MODELS_FILTER,
  onFilter: noop,
  onCommit: async () => 'saved' as const,
  devin: devin({ enabled: 1, disabled: 0 }),
  onRoutesChanged: noop,
  ...change,
});
const namesOf = (answer: ProvimuxVirtualModelsResponse): BoardNames => ({
  answer,
  error: null,
  usage: 'known',
  write: async () => true,
});

describe('on the page: one sheet, opened from the toolbar, a card, a model that is not served, a refused name', () => {
  test('the page has no editor in a card, no composer, and no bar that saves: "Edit" opens the sheet', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const html = renderToStaticMarkup(
      createElement(MemoryRouter, null, createElement(ModelsBoard, boardProps(draft)))
    );
    expect(html).not.toContain('role="dialog"');
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*aria-label="Edit opus"/);
    // "New virtual model" is the page's button, in its header (models-policy.test.ts): the board draws none
    // beside its tabs, and no composer.
    expect(textOf(html)).not.toContain('New virtual model');
    expect(html).not.toMatch(/<form[^>]*aria-label="New virtual model"/);
  });

  test('the sheet drawn by the page reads what the gateway holds back: a model that is not served can be ticked', async () => {
    await i18n.changeLanguage('en');
    const answer = answerOn();
    const draft = startDraft(ownerState());
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(
          ModelsBoard,
          boardProps(draft, {
            routes: gatedRoutes(answer),
            names: namesOf(answer),
            // Provider models, under the page's search: the model's row, not served, drawn open.
            rowsOpen: true,
            view: 'provider',
            filter: { ...EMPTY_MODELS_FILTER, query: 'gpt-6.2-sol' },
            sheet: { mode: 'create', query: 'gpt-6.2-sol' },
          })
        )
      )
    );
    expect(html).toContain('role="dialog"');
    expect(html).toMatch(/<input[^>]*type="search"[^>]*value="gpt-6.2-sol"/);
    const sheet = html.slice(html.indexOf('role="dialog"'));
    expect(textOf(sheet)).toMatch(/Codex subscription gpt-6\.2-sol/);
    // A provider model that is not served offers the same in its open row.
    expect(html).toContain('aria-label="Make a virtual model with gpt-6.2-sol"');
  });

  test('pressed through: the toolbar’s sheet creates, a card’s sheet edits, each with one write and no page-wide save', async () => {
    await i18n.changeLanguage('en');
    const dom = createSheetDom();
    const answer = answerOn();
    // The page, stood in for: its draft, and its one write (the change is made on the draft, and "saved").
    const page = {
      draft: startDraft(ownerState()),
      show: (_draft: AliasDraft) => undefined as void,
    };
    const commits: Array<{ saved?: string }> = [];
    const onCommit: Commit = async (change, options = {}) => {
      commits.push(options);
      page.draft = change(page.draft);
      page.show(page.draft);
      return 'saved';
    };
    function Harness({ vm }: { vm: ProvimuxVirtualModelsResponse }) {
      const [draft, setDraft] = useState(page.draft);
      useEffect(() => {
        page.show = setDraft;
      }, []);
      return createElement(
        MemoryRouter,
        null,
        // Under the page's header, stood in for: "New virtual model" is pressed there.
        createElement(BoardUnderHeader, {
          board: boardProps(draft, { routes: gatedRoutes(vm), names: namesOf(vm), onCommit }),
        })
      );
    }
    const dialog = () => dom.findAll((node) => node.getAttribute('role') === 'dialog').at(-1)!;
    const inSheet = (what: string, predicate: (node: (typeof dom)['body']) => boolean) => {
      const found = dialog().findAll(predicate)[0];
      if (!found) throw new Error(`not in the sheet: ${what}`);
      return found;
    };
    const search = () =>
      inSheet(
        'the search',
        (n) => n.tagName === 'INPUT' && n.getAttribute('aria-label') === 'Search models or accounts'
      );
    // A model's box: the input of the label that holds its name.
    const box = (model: string) =>
      inSheet(
        `the box of ${model}`,
        (n) =>
          n.tagName === 'INPUT' &&
          n.parentNode?.tagName === 'LABEL' &&
          n.parentNode.textContent.trim() === model
      );
    const tick = (model: string) =>
      dom.fire(() =>
        (dom.props(box(model)).onChange as (event: { target: { checked: boolean } }) => void)({
          target: { checked: true },
        })
      );
    const submit = () =>
      dom.fire(() =>
        (
          dom.props(inSheet('the form', (n) => n.tagName === 'FORM')).onSubmit as (event: {
            preventDefault: () => void;
          }) => void
        )({ preventDefault: noop })
      );

    try {
      dom.render(createElement(Harness, { vm: answer }));
      expect(dom.findAll((node) => node.getAttribute('role') === 'dialog')).toHaveLength(0);

      // 1. "New virtual model": a name, a model the gateway holds back, and the button.
      await dom.click(dom.button('New virtual model'));
      expect(dialog().textContent).toContain('Tools send this name.');
      await dom.type(
        inSheet(
          'the name',
          (n) => n.tagName === 'INPUT' && n.getAttribute('placeholder') === 'e.g. opus'
        ),
        'sol'
      );
      await dom.type(search(), 'gpt-6.2-sol');
      await tick('gpt-6.2-sol');
      // Ticking writes nothing.
      expect(commits).toHaveLength(0);
      expect(page.draft.rows.some((row) => row.alias === 'sol')).toBe(false);
      expect(dialog().textContent).toContain('sol is served as soon as it is created.');
      await submit();
      expect(commits).toEqual([{ saved: 'sol created' }]);
      expect(
        page.draft.rows.some(
          (row) =>
            row.entryId === 'login/codex' &&
            row.upstream === 'gpt-6.2-sol' &&
            row.alias === 'sol' &&
            row.fork === true
        )
      ).toBe(true);
      // The sheet closed with the save; once it has slid out, the page brings the new name's card into view.
      const made = dom.find(
        'the card of sol',
        (node) =>
          node.getAttribute('id') === 'pmx-name-sol' && node.getAttribute('aria-label') === 'sol'
      ) as ReturnType<typeof dom.find> & { scrollIntoView: () => void };
      let shown = 0;
      made.scrollIntoView = () => {
        shown += 1;
      };
      expect(shown).toBe(0);
      await dom.actAsync(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));
      expect(shown).toBe(1);

      // 2. "Edit" on a card: the same sheet, on that name.
      const card = dom.find(
        'the card of opus',
        (node) => node.tagName === 'ARTICLE' && node.getAttribute('aria-label') === 'opus'
      );
      await dom.click(
        card.findAll((n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Edit')[0]
      );
      expect(dialog().textContent).toContain('Edit opus');
      await dom.type(search(), 'gpt-6.2-sol');
      await tick('gpt-6.2-sol');
      expect(commits).toHaveLength(1);
      await submit();
      expect(commits).toEqual([{ saved: 'sol created' }, { saved: 'opus saved' }]);
      expect(
        page.draft.rows.some(
          (row) =>
            row.entryId === 'login/codex' &&
            row.upstream === 'gpt-6.2-sol' &&
            row.alias === 'opus' &&
            row.fork === true
        )
      ).toBe(true);

      // 3. What the gateway holds back, read again while a sheet is open, reaches its list.
      await dom.click(
        card.findAll((n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Edit')[0]
      );
      await dom.type(search(), 'gpt-6.3-nova');
      expect(dialog().textContent).toContain('No model matches.');
      dom.render(
        createElement(Harness, {
          vm: {
            ...answer,
            others: [
              ...answer.others,
              {
                name: 'gpt-6.3-nova',
                accounts: [
                  {
                    auth_index: 'li-codex-1',
                    provider: 'codex',
                    kind: 'oauth',
                    priority: 10,
                    host: null,
                    login: { name: null, email: null, label: null },
                  },
                ],
              },
            ],
          },
        })
      );
      expect(dialog().textContent).toContain('gpt-6.3-nova');
    } finally {
      dom.teardown();
    }
  });

  test('a save that was not sent keeps the sheet open with its edits; one that was sent closes it', async () => {
    await i18n.changeLanguage('en');
    expect((['saved', 'partial', 'failed'] as CommitResult[]).map(commitSent)).toEqual([
      true,
      true,
      true,
    ]);
    expect((['busy', 'blocked', 'nothing'] as CommitResult[]).map(commitSent)).toEqual([
      false,
      false,
      false,
    ]);

    const dom = createSheetDom();
    const draft = startDraft(ownerState());
    const answers: CommitResult[] = ['busy', 'saved'];
    let closed = 0;
    const saved: Array<string | null> = [];
    try {
      dom.render(
        createElement(
          MemoryRouter,
          null,
          createElement(VirtualModelSheetUnderTest, {
            draft,
            onCommit: async () => answers.shift()!,
            onClose: () => {
              closed += 1;
            },
            onSaved: (name: string | null) => saved.push(name),
          })
        )
      );
      const form = dom.find('the form', (n) => n.tagName === 'FORM');
      const submit = () =>
        dom.fire(() =>
          (dom.props(form).onSubmit as (event: { preventDefault: () => void }) => void)({
            preventDefault: noop,
          })
        );
      await submit();
      expect(closed).toBe(0);
      expect(dom.body.textContent).toContain('Wait for the current change to finish.');
      await submit();
      expect(closed).toBe(1);
      expect(saved).toEqual(['fast']);
    } finally {
      dom.teardown();
    }
  });
});

/** The sheet alone, on a new virtual model "fast" with one model ticked. */
function VirtualModelSheetUnderTest(props: {
  draft: AliasDraft;
  onCommit: Commit;
  onClose: () => void;
  onSaved: (name: string | null) => void;
}) {
  return createElement(VirtualModelSheet, {
    open: true,
    request: { mode: 'create', name: 'fast', picks: [CODEX_MINI] },
    draft: props.draft,
    reads: readsOf(props.draft),
    existing: existingNames(props.draft),
    onlyVirtual: false,
    routesKnown: true,
    locked: false,
    onCommit: props.onCommit,
    onClose: props.onClose,
    onSaved: props.onSaved,
  });
}

// --- priorities ---------------------------------------------------------------------------------------------

describe('an API key’s priority on a route is written when "Apply" is pressed', () => {
  const draft = startDraft(ownerState());
  const keyLine = () => nameOf(ownerNames(draft), 'haiku').lines[0];

  const mount = (result: CommitResult) => {
    const dom = createSheetDom();
    const calls: Array<{ change: (draft: AliasDraft) => AliasDraft; saved?: string }> = [];
    const onCommit: Commit = async (change, options = {}) => {
      calls.push({ change, saved: options.saved });
      return result;
    };
    dom.render(
      createElement(
        MemoryRouter,
        null,
        createElement(Priority, { line: keyLine(), locked: false, onCommit })
      )
    );
    return { dom, calls };
  };
  const field = (dom: ReturnType<typeof createSheetDom>) =>
    dom.findAll((node) => node.tagName === 'INPUT')[0];

  test('one press, one write of that key’s priority, with its own notice; nothing waits for a page-wide save', async () => {
    await i18n.changeLanguage('en');
    const { dom, calls } = mount('saved');
    try {
      expect(keyLine()).toMatchObject({ access: 'api', entryId: CLAUDE_KEY, priority: 0 });
      await dom.click(dom.button('priority 0'));
      expect(dom.body.textContent).toContain(
        'Applies to every model of this key. Saved when you press Apply.'
      );
      await dom.type(field(dom), '7');
      expect(calls).toHaveLength(0);
      await dom.click(dom.button('Apply'));
      expect(calls).toHaveLength(1);
      expect(calls[0].saved).toBe('Priority of api.anthropic.com set to 7');
      const written = calls[0].change(draft);
      expect(written.priorities).toEqual({ [CLAUDE_KEY]: 7 });
      expect(planCommit(written).map((unit) => unit.store)).toEqual(['api-key']);
      // Sent: the field closes.
      expect(field(dom)).toBeUndefined();
    } finally {
      dom.teardown();
    }
  });

  test('the page was reading or writing: nothing is sent, and the field stays to press Apply again', async () => {
    await i18n.changeLanguage('en');
    const { dom, calls } = mount('busy');
    try {
      await dom.click(dom.button('priority 0'));
      await dom.type(field(dom), '7');
      await dom.click(dom.button('Apply'));
      expect(calls).toHaveLength(1);
      expect(field(dom)).toBeDefined();
    } finally {
      dom.teardown();
    }
  });

  test('the value it has already, or no whole number: no write', async () => {
    await i18n.changeLanguage('en');
    const { dom, calls } = mount('saved');
    try {
      await dom.click(dom.button('priority 0'));
      await dom.type(field(dom), 'x');
      expect(dom.props(dom.button('Apply')).disabled).toBe(true);
      await dom.type(field(dom), '0');
      await dom.click(dom.button('Apply'));
      expect(calls).toHaveLength(0);
      expect(field(dom)).toBeUndefined();
    } finally {
      dom.teardown();
    }
  });
});

// --- a rename is checked as a pick is ---------------------------------------------------------------------------

/** Claude's key without its claude-sonnet-5-5 row, which its own list then serves as learned. */
const sonnetLearned = () => {
  const state = stateWith((config) => {
    const claude = (config['api-keys'] as Record<string, Array<Doc & { keys: Doc[] }>>).claude;
    claude[0].keys[0].models = [
      { name: 'claude-opus-5-5' },
      { name: 'claude-haiku-5-5', alias: 'haiku' },
    ];
  });
  const draft = startDraft(state);
  const lists = ownerKeyLists({
    keys: [keyListRow('ak-anthropic-1', 'claude', ['claude-sonnet-5-5'])],
  });
  return { draft, lists };
};

describe('a rename is checked as a model ticked under the new name is (rule 2, and the rows)', () => {
  test('Edit haiku → claude-sonnet-5-5, a name its key answers with its own row: the save waits, and says why', () => {
    const draft = startDraft(ownerState());
    const view = viewOf(draft, editing('haiku', { name: 'claude-sonnet-5-5' }));
    expect(view.renameConflicts.map((c) => [c.entry.id, c.row.upstream, c.why])).toEqual([
      [CLAUDE_KEY, 'claude-haiku-5-5', 'taken'],
    ]);
    expect(view.name).toMatchObject({ kind: 'rename', why: 'taken' });
    expect(view.block).toBe('conflict');
  });

  test('Edit haiku → claude-sonnet-5-5, a model the same key learned: refused in any case, as the gateway compares', () => {
    const { draft, lists } = sonnetLearned();
    for (const name of ['claude-sonnet-5-5', 'Claude-Sonnet-5-5', ' CLAUDE-SONNET-5-5 ']) {
      const view = viewOf(draft, editing('haiku', { name }), { reads: { lists } });
      expect({ name, why: view.renameConflicts.map((c) => c.why), block: view.block }).toEqual({
        name,
        why: ['taken'],
        block: 'conflict',
      });
    }
    // With the gate's map alone empty (the lists' last read failed), the routes still say the key serves it.
    const blind = viewOf(draft, editing('haiku', { name: 'claude-sonnet-5-5' }), {
      reads: { lists, pickable: new Map() },
    });
    expect(blind.block).toBe('conflict');
    // A name nothing of its accounts serves is free.
    const free = viewOf(draft, editing('haiku', { name: 'fast' }), { reads: { lists } });
    expect(free.renameConflicts).toEqual([]);
    expect(free.block).toBeNull();
    expect(free.name).toEqual({ kind: 'free' });
  });

  test('drawn: the name field says which account serves that name, and Save waits', async () => {
    await i18n.changeLanguage('en');
    const { draft, lists } = sonnetLearned();
    const html = renderSheet(
      { mode: 'edit', key: 'haiku', name: 'haiku' },
      { draft, reads: readsOf(draft, { lists }), initial: { name: 'claude-sonnet-5-5' } }
    );
    expect(textOf(html)).toContain(
      "already serves a model called claude-sonnet-5-5, so this virtual model can't take that name there."
    );
    expect(textOf(html)).toContain('Pick a name its accounts can take.');
    expect(submitOf(html)).toContain('disabled=""');
  });
});

// --- a key whose prefix is forced -------------------------------------------------------------------------------

describe('a key whose prefix is forced: its models go under the name as it serves it, and are counted', () => {
  /** `force-model-prefix: true`, and the Gemini key's prefix `team`. */
  const forced = (alias?: string) =>
    startDraft(
      stateWith((config) => {
        config.routing = { ...(config.routing as Doc), 'force-model-prefix': true };
        const group = (config['api-keys'] as Record<string, Doc[]>).gemini[0];
        group.prefix = 'team';
        if (alias) {
          (group.keys as Doc[])[0].models = [
            { name: 'gemini-2.5-flash' },
            { name: 'gemini-2.5-flash', alias },
          ];
        }
      })
    );
  const FLASH = pickKeyOf(GEMINI, 'gemini-2.5-flash');
  const onlyVirtual = {
    onlyVirtual: true,
    reads: { setNames: { kept: new Set<string>(), spelled: new Map<string, string>() } },
  };

  test('haiku and team/haiku have separate members, writes and warnings', () => {
    const draft = forced('haiku');
    for (const [name, next, member, other] of [
      ['haiku', 'qa', CLAUDE_KEY, GEMINI],
      ['team/haiku', 'team/qa', GEMINI, CLAUDE_KEY],
    ]) {
      for (const change of [{ name: next }, { removing: true }]) {
        const view = viewOf(draft, editing(name, change), onlyVirtual);
        expect(view.aliased).toBe(true);
        expect(view.block).toBeNull();
        expect(view.renameConflicts).toEqual([]);
        expect(view.dropped).toEqual([name]);
        expect(planCommit(view.working).flatMap((write) => write.entryIds)).toEqual([member]);
        expect(rowsOf(view.working, other)).toEqual(rowsOf(draft, other));
      }
    }
  });

  test('a forced alias alone cannot turn an unrelated bare provider model into a virtual model', () => {
    const draft = forced('swe-2');
    const names = ownerNames(draft);
    expect(nameOf(names, 'swe-2')).toMatchObject({ virtual: false, aliased: false });
    expect(nameOf(names, 'team/swe-2')).toMatchObject({ virtual: true, aliased: true });
    const view = viewOf(draft, editing('swe-2', { removing: true }), onlyVirtual);
    expect(view.aliased).toBe(false);
    expect(planCommit(view.working)).toEqual([]);
    expect(view.dropped).toEqual([]);
  });

  test('an alias equal to its forced prefix serves both spellings through the same row', () => {
    const draft = forced('team');
    for (const key of ['team', 'team/team']) {
      expect(nameOf(ownerNames(draft), key)).toMatchObject({ aliased: true, virtual: true });
      const view = viewOf(draft, editing(key, { name: 'team/qa' }), onlyVirtual);
      expect(view.aliased).toBe(true);
      expect(view.block).toBeNull();
      expect(view.dropped).toEqual(['team', 'team/team']);
      expect(rowsOf(view.working, GEMINI).at(-1)?.alias).toBe('qa');
    }
  });

  test('team/test-virtual with Flash: one member, Create ready; the row is written without the prefix', () => {
    const draft = forced();
    const view = viewOf(draft, creating('team/test-virtual', [FLASH]));
    expect(orderOf(view)).toEqual(['1 api gemini-2.5-flash']);
    expect(view.block).toBeNull();
    expect(rowsOf(view.working, GEMINI)).toEqual([
      { name: 'gemini-2.5-flash', alias: null },
      { name: 'gemini-2.5-flash', alias: 'test-virtual' },
    ]);
    // Once saved, the name the key serves is a virtual model of the list, and its sheet edits it.
    const saved = startDraft({ ...draft.base, rows: view.working.rows });
    const named = nameOf(
      buildNames({
        draft: saved,
        routes: ownerRoutes(),
        lists: null,
        usage: null,
        nowMs: OWNER_NOW,
      }),
      'team/test-virtual'
    );
    expect(named).toMatchObject({ aliased: true, virtual: true });
    const renamed = viewOf(saved, editing('team/test-virtual', { name: 'team/qa' }));
    expect(renamed.aliased).toBe(true);
    expect(renamed.block).toBeNull();
    expect(rowsOf(renamed.working, GEMINI).at(-1)).toEqual({
      name: 'gemini-2.5-flash',
      alias: 'qa',
    });
    // A name without the prefix cannot be served by that key: the rename waits, naming the prefixed one.
    const bare = viewOf(saved, editing('team/test-virtual', { name: 'qa' }));
    expect(bare.renameConflicts.map((c) => c.why)).toEqual(['prefixed']);
    expect(bare.name).toMatchObject({ kind: 'rename', why: 'prefixed', suggestion: 'team/qa' });
    expect(bare.block).toBe('conflict');
  });

  test('test-virtual without the prefix: Flash cannot go under it, and says why; nothing is written', () => {
    const draft = forced();
    const view = viewOf(draft, creating('test-virtual', [FLASH]));
    expect(pickOf(view, GEMINI, 'gemini-2.5-flash')).toMatchObject({ conflict: true });
    expect(pickOf(view, GEMINI, 'gemini-2.5-flash').candidate.blocked).toBe('prefixed');
    expect(view.block).toBe('conflict');
    expect(rowsOf(view.working, GEMINI)).toEqual([]);
    // Before a name is typed the ticked model is in the order already.
    expect(orderOf(viewOf(draft, creating('', [FLASH])))).toEqual(['1 api gemini-2.5-flash']);
  });

  test('drawn: the model says the key serves its models only under its prefix', async () => {
    await i18n.changeLanguage('en');
    const draft = forced();
    const html = renderSheet(
      { mode: 'create' },
      { draft, reads: readsOf(draft), initial: { name: 'test-virtual', picked: [FLASH] } }
    );
    expect(textOf(html)).toContain('gemini-2.5-flash serves models only under its prefix');
    expect(submitOf(html)).toContain('disabled=""');
  });
});

// --- the name's mode is the one the sheet was opened in ----------------------------------------------------------

describe('whether the name can be changed is decided by the name the sheet opened on', () => {
  test('"Add models under this name" on a provider model: still fixed once a model is ticked under it', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const request: SheetRequest = { mode: 'edit', key: 'gemini-3-pro', name: 'gemini-3-pro' };
    const ticked = { ...startSheet(request), picked: [CODEX_MINI] };
    const view = viewOf(draft, ticked);
    // The tick gives the name an alias row in the working draft; the name stays the model's own.
    expect(view.working.rows.some((row) => row.alias === 'gemini-3-pro')).toBe(true);
    expect(view.aliased).toBe(false);
    const html = renderSheet(request, { draft, reads: readsOf(draft), initial: ticked });
    const name = html.match(/<input[^>]*placeholder="e\.g\. opus"[^>]*>/)![0];
    expect(name).toContain('disabled=""');
    expect(textOf(html)).toContain("gemini-3-pro is a model's own name, so it stays as it is.");
    expect(textOf(html)).toContain('Add a model to gemini-3-pro');
  });

  test('Edit haiku, its model’s own id typed: the field stays editable mid-typing', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    for (const name of ['claude-haiku', 'claude-haiku-5-5']) {
      expect(viewOf(draft, editing('haiku', { name })).aliased).toBe(true);
      const html = renderSheet(
        { mode: 'edit', key: 'haiku', name: 'haiku' },
        { draft, reads: readsOf(draft), initial: { name } }
      );
      const field = html.match(/<input[^>]*placeholder="e\.g\. opus"[^>]*>/)![0];
      expect({ name, disabled: field.includes('disabled=""') }).toEqual({ name, disabled: false });
      expect(textOf(html)).toContain('Edit haiku');
    }
  });
});
