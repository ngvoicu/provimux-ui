import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/i18n';
import { readVirtualModels } from '@/provimux/api/normalizeVirtualModels';
import type {
  ProvimuxModelRoutesResponse,
  ProvimuxVirtualModelsResponse,
} from '@/provimux/api/types';
import { startDraft } from '@/provimux/pages/aliases/draft';
import {
  buildExcludeAllCall,
  buildExcludeOnKeyCall,
  buildServeWriteCall,
  buildVirtualModelsState,
  boardReadingState,
  deriveBoardCatalog,
  deriveBoardView,
  excludeBlockedMessage,
  otherModelsSlice,
  providerOptionsOf,
  resolveActiveView,
  rowsOpenByDefault,
  sectionVisibleCount,
  serveBlockedMessage,
  showOptionsOf,
  viewForFilteredJump,
  type BoardNames,
} from '@/provimux/pages/models/boardModel';
import {
  EMPTY_HELD_MODELS,
  OTHER_PAGE,
  SHEET_OUT_MS,
  boardStep,
  cardIdOf,
  cardPickSources,
  createSheetRequestForModel,
  editSheetOpenArgs,
  holdModelCard,
  holdOtherModel,
  initialBoardState,
  pendingFocusScroll,
  policySheetVisibility,
  refusedSheetCreateRequest,
  sheetSaveOutcome,
  syncBoardState,
} from '@/provimux/pages/models/boardState';
import { EMPTY_MODELS_FILTER } from '@/provimux/pages/models/catalogFilter';
import { ModelsBoard } from '@/provimux/pages/models/ModelsBoard';
import { policyOf } from '@/provimux/pages/models/policyState';
import { offersOfLines, serveLines } from '@/provimux/pages/models/serveLines';
import { sheetView, startSheet } from '@/provimux/pages/models/sheetForm';
import {
  OWNER_NOW,
  nameOf,
  ownerFixture,
  ownerLists,
  ownerNames,
  ownerRoutes,
  ownerState,
  ownerUsage,
} from './support/models';
import { createSheetDom } from './support/sheetDom';

type Doc = Record<string, unknown>;
const noop = () => undefined;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const answerOf = (enabled: boolean, mutate?: (raw: Doc) => void): ProvimuxVirtualModelsResponse => {
  const raw = clone(ownerFixture('virtual-models')) as Doc;
  (raw.only_virtual_models as Doc).enabled = enabled;
  mutate?.(raw);
  return readVirtualModels(raw);
};

const routesWithoutModel = (
  routes: ProvimuxModelRoutesResponse,
  modelId: string
): ProvimuxModelRoutesResponse => ({
  ...routes,
  models: routes.models.filter((model) => model.id !== modelId),
});

describe('pure module boundaries and i18n keys', () => {
  test('boardState.ts and boardModel.ts have zero React imports', () => {
    for (const file of [
      'src/provimux/pages/models/boardState.ts',
      'src/provimux/pages/models/boardModel.ts',
    ]) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/from\s+['"]react(?:-dom|-router-dom)?['"]/);
    }
  });

  test('every provimux translation key referenced in the extracted ModelsBoard modules exists in en.json', () => {
    const en = JSON.parse(readFileSync('src/provimux/locales/en.json', 'utf8')) as Doc;
    const get = (path: string): unknown =>
      path.split('.').reduce<unknown>((node, key) => (node as Doc | undefined)?.[key], en);
    for (const file of [
      'src/provimux/pages/models/boardState.ts',
      'src/provimux/pages/models/boardModel.ts',
      'src/provimux/pages/models/ModelsBoardParts.tsx',
      'src/provimux/pages/models/ModelsBoard.tsx',
    ]) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/'(provimux\.[a-z_.]+)'/g)) {
        const key = match[1];
        const known = get(key) !== undefined || get(`${key}_other`) !== undefined;
        expect({ file, key, known }).toEqual({ file, key, known: true });
      }
    }
  });
});

describe('held model selections and vanished selected model across list refreshes', () => {
  test('holdModelCard and holdOtherModel capture the first snapshot and stay reference-stable on repeat holds', () => {
    const draft = startDraft(ownerState());
    const gemini = nameOf(ownerNames(draft), 'gemini-2.5-pro');
    const stripped = { ...gemini, lines: [], accounts: 0, released: null };

    const held1 = holdModelCard(EMPTY_HELD_MODELS, gemini);
    expect(held1.cards.get(gemini.key)).toBe(gemini);
    // Re-holding after routes disappear must NOT overwrite the initial snapshot.
    const held2 = holdModelCard(held1, stripped);
    expect(held2).toBe(held1);
    expect(held2.cards.get(gemini.key)).toBe(gemini);

    const other = {
      key: 'gpt-6.2-sol',
      name: 'gpt-6.2-sol',
      requests: 12,
      released: '2026-10-01',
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
    };
    const heldOther1 = holdOtherModel(held1, other);
    expect(heldOther1.others.get(other.key)).toBe(other);
    const heldOther2 = holdOtherModel(heldOther1, { ...other, accounts: [], released: null });
    expect(heldOther2).toBe(heldOther1);
    expect(heldOther2.others.get(other.key)?.accounts).toHaveLength(1);
  });

  test('vanished held provider card stays rendered in place as a ghost row across refresh and returns cleanly when routes recover', () => {
    const draft = startDraft(ownerState());
    const initialRoutes = ownerRoutes();
    const initialCatalog = deriveBoardCatalog({
      draft,
      routes: initialRoutes,
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      namesAnswer: answerOf(false),
      compatibleExclusions: false,
    });
    const gemini = nameOf(initialCatalog.allItems, 'gemini-2.5-pro');

    // User presses Serve-here / Exclude -> board holds the pre-exclusion card snapshot.
    const state = boardStep(initialBoardState(), { type: 'hold-card', item: gemini });
    expect(state.held.cards.get('gemini-2.5-pro')).toBe(gemini);

    // List refresh drops gemini-2.5-pro from routes (vanished model).
    const vanishedRoutes = routesWithoutModel(initialRoutes, 'gemini-2.5-pro');
    const refreshedCatalog = deriveBoardCatalog({
      draft,
      routes: vanishedRoutes,
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      namesAnswer: answerOf(false),
      compatibleExclusions: false,
    });
    const filter = { ...EMPTY_MODELS_FILTER, query: 'gemini-2.5-pro' };
    const refreshedView = deriveBoardView(refreshedCatalog, {
      filter,
      held: state.held,
      routes: vanishedRoutes,
      routesKnown: true,
      routesError: null,
      view: 'provider',
      landing: new URLSearchParams(),
    });

    // Rendered in place as a ghost row, excluded from tab/section counts, preserving release date.
    const allProvider = [...refreshedView.rows.used, ...refreshedView.rows.rest];
    const ghost = allProvider.find((item) => item.key === 'gemini-2.5-pro');
    expect(ghost).toBeDefined();
    expect(ghost?.lines).toEqual([]);
    expect(ghost?.released).toBe(gemini.released);
    expect(refreshedView.rows.ghosts.has('gemini-2.5-pro')).toBe(true);
    expect(refreshedView.shown.provider).toBe(0);
    expect(refreshedView.drawn.provider).toBe(1);
    expect(sectionVisibleCount(allProvider, refreshedView.rows.ghosts)).toBe(0);

    // Subsequent refresh restores the route -> no longer a ghost, counted again.
    const recoveredView = deriveBoardView(initialCatalog, {
      filter,
      held: state.held,
      routes: initialRoutes,
      routesKnown: true,
      routesError: null,
      view: 'provider',
      landing: new URLSearchParams(),
    });
    expect(recoveredView.rows.ghosts.has('gemini-2.5-pro')).toBe(false);
    expect(recoveredView.shown.provider).toBe(1);
    expect(recoveredView.drawn.provider).toBe(1);
  });

  test('vanished held "Not served" model stays visible as a ghost row when onlyVirtual is on', () => {
    const draft = startDraft(ownerState());
    const answer = answerOf(true);
    const catalog1 = deriveBoardCatalog({
      draft,
      routes: ownerRoutes(),
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      namesAnswer: answer,
      compatibleExclusions: false,
    });
    const target = catalog1.others[0];
    expect(target).toBeDefined();

    const state = boardStep(initialBoardState(), { type: 'hold-other', item: target });
    const vanishedAnswer: ProvimuxVirtualModelsResponse = {
      ...answer,
      others: answer.others.filter((item) => item.name !== target.name),
    };
    const catalog2 = deriveBoardCatalog({
      draft,
      routes: routesWithoutModel(ownerRoutes(), target.name),
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      namesAnswer: vanishedAnswer,
      compatibleExclusions: false,
    });
    const view = deriveBoardView(catalog2, {
      filter: { ...EMPTY_MODELS_FILTER, query: target.name },
      held: state.held,
      routes: routesWithoutModel(ownerRoutes(), target.name),
      routesKnown: true,
      routesError: null,
      view: 'provider',
      landing: new URLSearchParams(),
    });

    const drawnOthers = [...view.rows.notServedUsed, ...view.rows.notServedRest];
    expect(drawnOthers.some((item) => item.key === target.key)).toBe(true);
    expect(view.rows.ghosts.has(target.key)).toBe(true);
    expect(view.shown.provider).toBe(0);
    expect(view.drawn.provider).toBe(1);
  });
});

describe('sheet state machine, list refresh stability, and policy sheet auto-closing', () => {
  test('list refresh while virtual model sheet is open preserves sheet mount serial, open state, and held rows', () => {
    const draft = startDraft(ownerState());
    const gemini = nameOf(ownerNames(draft), 'gemini-2.5-pro');
    const answer1 = answerOf(false);
    const policyOff = policyOf({
      answer: answer1,
      setting: { enabled: false, keep: [], unreadable: false },
      applying: null,
    });

    let state = initialBoardState({ createAsked: 2 });
    // Starting with createAsked: 2 does not auto-open the sheet on mount.
    expect(state.sheet).toBeNull();
    expect(state.createSeen).toBe(2);

    // Open edit sheet and hold a card.
    state = boardStep(state, {
      type: 'open-sheet',
      request: { mode: 'edit', key: 'opus', name: 'opus' },
      stay: false,
    });
    state = boardStep(state, { type: 'hold-card', item: gemini });
    expect(state.sheet).toEqual({
      request: { mode: 'edit', key: 'opus', name: 'opus' },
      serial: 1,
      open: true,
      stay: false,
    });

    // Simulate list / virtual-models refresh arriving with new data while sheet stays open.
    const answer2 = answerOf(false, (raw) => {
      (raw.others as Doc[]).push({ name: 'gpt-6.3-nova', accounts: [] });
    });
    const afterRefresh = syncBoardState(state, {
      createAsked: 2,
      policy: policyOff,
      namesAnswer: answer2,
      onlyVirtual: false,
    });
    // Reference-identical: sheet serial does NOT remount, typed edits and focus remain intact.
    expect(afterRefresh).toBe(state);
    expect(afterRefresh.sheet?.serial).toBe(1);
    expect(afterRefresh.sheet?.open).toBe(true);
    expect(afterRefresh.held.cards.has('gemini-2.5-pro')).toBe(true);

    // Header "New virtual model" press increments createAsked -> opens fresh create sheet with serial 2.
    const afterCreate = syncBoardState(afterRefresh, {
      createAsked: 3,
      policy: policyOff,
      namesAnswer: answer2,
      onlyVirtual: false,
    });
    expect(afterCreate.createSeen).toBe(3);
    expect(afterCreate.sheet).toEqual({
      request: { mode: 'create' },
      serial: 2,
      open: true,
      stay: false,
    });
    // Subsequent refresh at createAsked: 3 is a reference-preserving no-op.
    expect(
      syncBoardState(afterCreate, {
        createAsked: 3,
        policy: policyOff,
        namesAnswer: answer2,
        onlyVirtual: false,
      })
    ).toBe(afterCreate);
  });

  test('vanished edited model during list refresh keeps sheet stable and sheetView degrades cleanly', () => {
    const draft = startDraft(ownerState());
    const editArgs = editSheetOpenArgs(nameOf(ownerNames(draft), 'opus'));
    expect(editArgs).toEqual({
      request: { mode: 'edit', key: 'opus', name: 'opus' },
      stay: false,
    });

    const state = boardStep(initialBoardState(), {
      type: 'open-sheet',
      request: editArgs.request,
      stay: editArgs.stay,
    });

    // Refreshed draft/routes no longer contain 'opus'.
    const emptyDraft = {
      ...draft,
      rows: draft.rows.filter((row) => row.alias !== 'opus'),
      base: { ...draft.base, rows: draft.base.rows.filter((row) => row.alias !== 'opus') },
    };
    const refreshedRoutes = routesWithoutModel(ownerRoutes(), 'opus');
    const catalog = deriveBoardCatalog({
      draft: emptyDraft,
      routes: refreshedRoutes,
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      namesAnswer: answerOf(false),
      compatibleExclusions: false,
    });

    // Board state keeps the open sheet mounted with the same serial.
    const synced = syncBoardState(state, {
      createAsked: 0,
      policy: null,
      namesAnswer: answerOf(false),
      onlyVirtual: false,
    });
    expect(synced).toBe(state);
    expect(synced.sheet?.open).toBe(true);
    expect(synced.sheet?.serial).toBe(1);

    // sheetView against the vanished model computes cleanly with empty order and aliased: false.
    const view = sheetView(emptyDraft, startSheet(editArgs.request), catalog.sheetReads, {
      existing: catalog.existing,
      onlyVirtual: catalog.onlyVirtual,
    });
    expect(view.order).toEqual([]);
    expect(view.aliased).toBe(false);
  });

  test('close-sheet keeps slot mounted for slide-out animation and is idempotent when closed', () => {
    let state = boardStep(initialBoardState(), {
      type: 'open-sheet',
      request: { mode: 'create' },
    });
    expect(state.sheet).toEqual({
      request: { mode: 'create' },
      serial: 1,
      open: true,
      stay: false,
    });

    state = boardStep(state, { type: 'close-sheet' });
    expect(state.sheet).toEqual({
      request: { mode: 'create' },
      serial: 1,
      open: false,
      stay: false,
    });
    expect(boardStep(state, { type: 'close-sheet' })).toBe(state);
    expect(boardStep(initialBoardState(), { type: 'close-sheet' })).toEqual(initialBoardState());
  });

  test('policy sheets wait while reads are pending, then close permanently when their precondition disappears', () => {
    const answerOff = answerOf(false);
    const answerOn = answerOf(true);
    const policyPreviews = policyOf({
      answer: answerOff,
      setting: { enabled: false, keep: [], unreadable: false },
      applying: null,
    });
    const policyOn = policyOf({
      answer: answerOn,
      setting: { enabled: true, keep: [], unreadable: false },
      applying: null,
    });

    // Preview opened before policy arrives: flag preserved, visibility false until policy loads.
    let state = initialBoardState({ policySheet: 'preview' });
    expect(policySheetVisibility(state, null, false)).toEqual({
      previewShown: false,
      refusedShown: false,
    });
    expect(
      syncBoardState(state, {
        createAsked: 0,
        policy: null,
        namesAnswer: null,
        onlyVirtual: false,
      })
    ).toBe(state);

    // When policy arrives with previews: true, it is visible.
    expect(policySheetVisibility(state, policyPreviews, false)).toEqual({
      previewShown: true,
      refusedShown: false,
    });

    // Once switch turns on (previews: false), preview closes permanently.
    state = syncBoardState(state, {
      createAsked: 0,
      policy: policyOn,
      namesAnswer: answerOn,
      onlyVirtual: true,
    });
    expect(state.previewOpen).toBe(false);
    // Does not reopen automatically if policy later reverts to previews: true.
    expect(policySheetVisibility(state, policyPreviews, false).previewShown).toBe(false);

    // Refused sheet behaves identically: visible while onlyVirtual is true, closes permanently when off.
    let refused = boardStep(initialBoardState(), { type: 'open-refused' });
    expect(policySheetVisibility(refused, policyOn, true)).toEqual({
      previewShown: false,
      refusedShown: true,
    });
    refused = syncBoardState(refused, {
      createAsked: 0,
      policy: policyPreviews,
      namesAnswer: answerOff,
      onlyVirtual: false,
    });
    expect(refused.refusedOpen).toBe(false);
    expect(policySheetVisibility(refused, policyOn, true).refusedShown).toBe(false);
  });
});

describe('focus preservation and post-save scroll transitions', () => {
  test('sheetSaveOutcome routes view switching and focus target by sheet stay flag and active view', () => {
    const headerSheet = {
      request: { mode: 'create' as const },
      serial: 1,
      open: true,
      stay: false,
    };
    const rowSheet = { request: { mode: 'create' as const }, serial: 2, open: true, stay: true };

    // Created from header while on provider: switch to virtual and focus saved card.
    expect(sheetSaveOutcome(headerSheet, '  sol  ', 'provider')).toEqual({
      nextView: 'virtual',
      focusKey: 'sol',
    });
    // Created from header while already on virtual: stay on virtual, focus saved card.
    expect(sheetSaveOutcome(headerSheet, 'sol', 'virtual')).toEqual({
      nextView: null,
      focusKey: 'sol',
    });
    // Created from a provider model row while on provider: stay on provider, do not jump focus.
    expect(sheetSaveOutcome(rowSheet, 'sol', 'provider')).toEqual({
      nextView: null,
      focusKey: null,
    });
    // Edited/created with stay: true while already on virtual: focus the saved card.
    expect(sheetSaveOutcome(rowSheet, 'sol', 'virtual')).toEqual({
      nextView: null,
      focusKey: 'sol',
    });
    // Virtual model removed (name === null): no view jump and no focus target.
    expect(sheetSaveOutcome(headerSheet, null, 'virtual')).toEqual({
      nextView: null,
      focusKey: null,
    });
  });

  test('pendingFocusScroll waits for sheet close on virtual view, encodes card ids, and clears on apply or new sheet', () => {
    expect(cardIdOf('team/claude-opus:4.5')).toBe('pmx-name-team_2fclaude-opus_3a4_2e5');

    let state = boardStep(initialBoardState(), {
      type: 'open-sheet',
      request: { mode: 'create' },
      stay: false,
    });
    state = boardStep(state, { type: 'sheet-saved', name: 'team/sol', activeView: 'provider' });
    expect(state.focusKey).toBe('team/sol');

    // Sheet is still open -> do not scroll yet.
    expect(pendingFocusScroll(state, 'virtual')).toBeNull();

    // Sheet closes, but still on provider view -> do not scroll yet.
    state = boardStep(state, { type: 'close-sheet' });
    expect(pendingFocusScroll(state, 'provider')).toBeNull();

    // On virtual view with sheet closing -> ready to scroll to encoded card id.
    expect(pendingFocusScroll(state, 'virtual')).toEqual({
      key: 'team/sol',
      cardId: 'pmx-name-team_2fsol',
    });

    // Opening another sheet before scroll fires cancels stale pending focus.
    const reopened = boardStep(state, {
      type: 'open-sheet',
      request: { mode: 'create' },
    });
    expect(reopened.focusKey).toBeNull();
    expect(pendingFocusScroll(reopened, 'virtual')).toBeNull();

    // Applying focus clears focusKey cleanly.
    const applied = boardStep(state, { type: 'focus-applied' });
    expect(applied.focusKey).toBeNull();
    expect(boardStep(applied, { type: 'focus-applied' })).toBe(applied);
  });

  test('ModelsBoard keeps open edit sheet mounted with edits across list refresh even when target model vanishes', async () => {
    await i18n.changeLanguage('en');
    const dom = createSheetDom();
    const draft = startDraft(ownerState());
    const routes = ownerRoutes();
    const vm = answerOf(false);
    const names: BoardNames = {
      answer: vm,
      error: null,
      usage: 'known',
      write: async () => true,
    };

    const render = (currentRoutes: ProvimuxModelRoutesResponse) =>
      dom.render(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsBoard, {
            draft,
            locked: false,
            busy: false,
            view: 'virtual',
            routes: currentRoutes,
            routesKnown: true,
            routesError: null,
            routesOffsetMs: 0,
            lists: ownerLists(),
            usage: ownerUsage(),
            nowMs: OWNER_NOW,
            filter: EMPTY_MODELS_FILTER,
            onFilter: noop,
            onCommit: async () => 'saved' as const,
            devin: {
              cooling: false,
              logins: { enabled: 1, disabled: 0 },
              saving: false,
              error: null,
              read: async () => undefined,
              set: async () => ({ ok: true }),
            },
            onRoutesChanged: noop,
            names,
          })
        )
      );

    try {
      render(routes);
      const opusCard = dom.find(
        'opus card',
        (node) => node.tagName === 'ARTICLE' && node.getAttribute('aria-label') === 'opus'
      );
      await dom.click(
        opusCard.findAll(
          (node) => node.tagName === 'BUTTON' && node.textContent.trim() === 'Edit'
        )[0]
      );
      const dialog = () => dom.findAll((node) => node.getAttribute('role') === 'dialog').at(-1)!;
      const nameInput = () =>
        dialog().findAll(
          (node) => node.tagName === 'INPUT' && node.getAttribute('placeholder') === 'e.g. opus'
        )[0];

      // User types a new name in the open sheet.
      await dom.type(nameInput(), 'opus-prime');
      expect(dom.props(nameInput()).value).toBe('opus-prime');

      // A background list refresh drops opus from routes while the sheet is open.
      render(routesWithoutModel(routes, 'opus'));
      // Sheet stayed mounted (same serial) and preserved the typed input.
      expect(dom.props(nameInput()).value).toBe('opus-prime');
    } finally {
      dom.teardown();
    }
  });

  test('ModelsBoard post-save focus safely waits when card is absent and scrolls once list refresh renders it', async () => {
    await i18n.changeLanguage('en');
    const dom = createSheetDom();
    const initialDraft = startDraft(ownerState());
    let nextDraft = initialDraft;
    const routes = ownerRoutes();
    const vm = answerOf(false);
    const names: BoardNames = {
      answer: vm,
      error: null,
      usage: 'known',
      write: async () => true,
    };

    const render = (currentDraft: typeof initialDraft) =>
      dom.render(
        createElement(
          MemoryRouter,
          null,
          createElement(ModelsBoard, {
            draft: currentDraft,
            locked: false,
            busy: false,
            view: 'virtual',
            sheet: { mode: 'create', name: 'nova-star', picks: ['login/codex\ngpt-6.2-sol'] },
            routes,
            routesKnown: true,
            routesError: null,
            routesOffsetMs: 0,
            lists: ownerLists(),
            usage: ownerUsage(),
            nowMs: OWNER_NOW,
            filter: EMPTY_MODELS_FILTER,
            onFilter: noop,
            // Defer applying the saved draft until the simulated refresh arrives later.
            onCommit: async (change) => {
              nextDraft = change(initialDraft);
              return 'saved' as const;
            },
            devin: {
              cooling: false,
              logins: { enabled: 1, disabled: 0 },
              saving: false,
              error: null,
              read: async () => undefined,
              set: async () => ({ ok: true }),
            },
            onRoutesChanged: noop,
            names,
          })
        )
      );

    try {
      render(initialDraft);
      const dialog = dom.findAll((node) => node.getAttribute('role') === 'dialog').at(-1)!;
      const form = dialog.findAll((node) => node.tagName === 'FORM')[0];
      await dom.fire(() =>
        (dom.props(form).onSubmit as (event: { preventDefault: () => void }) => void)({
          preventDefault: noop,
        })
      );

      // Card is not yet in DOM before refresh; waiting past SHEET_OUT_MS must not throw.
      await dom.actAsync(
        () => new Promise<void>((resolve) => setTimeout(resolve, SHEET_OUT_MS + 40))
      );
      expect(dom.findAll((node) => node.getAttribute('id') === cardIdOf('nova-star'))).toHaveLength(
        0
      );

      // List refresh delivers the newly saved draft with nova-star -> card scrolls into view once.
      render(nextDraft);
      const createdCard = dom.find(
        'nova-star card',
        (node) => node.getAttribute('id') === cardIdOf('nova-star')
      ) as ReturnType<typeof dom.find> & { scrollIntoView: () => void };
      let scrollCalls = 0;
      createdCard.scrollIntoView = () => {
        scrollCalls += 1;
      };
      await dom.actAsync(
        () => new Promise<void>((resolve) => setTimeout(resolve, SHEET_OUT_MS + 40))
      );
      expect(scrollCalls).toBe(1);
    } finally {
      dom.teardown();
    }
  });
});

describe('pure sheet seed helpers, pagination, filters, and write builders', () => {
  test('sheet seed helpers build create/edit/refused requests cleanly', () => {
    const draft = startDraft(ownerState());
    const catalog = deriveBoardCatalog({
      draft,
      routes: ownerRoutes(),
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      namesAnswer: answerOf(false),
      compatibleExclusions: false,
    });
    const providerItem = nameOf(catalog.allItems, 'gemini-2.5-pro');
    const virtualItem = nameOf(catalog.allItems, 'opus');

    expect(editSheetOpenArgs(providerItem)).toEqual({
      request: { mode: 'edit', key: 'gemini-2.5-pro', name: 'gemini-2.5-pro' },
      stay: true,
    });
    expect(editSheetOpenArgs(virtualItem)).toEqual({
      request: { mode: 'edit', key: 'opus', name: 'opus' },
      stay: false,
    });
    expect(refusedSheetCreateRequest({ name: 'gpt-6.2-sol' })).toEqual({
      mode: 'create',
      name: 'gpt-6.2-sol',
    });

    const subProviderItem = nameOf(catalog.allItems, 'claude-opus-5-5');
    const withPick = createSheetRequestForModel({
      name: subProviderItem.name,
      sources: cardPickSources(subProviderItem),
      draft,
      routes: ownerRoutes(),
      others: catalog.candidateOthers,
      pickable: catalog.pickable,
      offered: catalog.servedByKeys,
    });
    expect(withPick).toEqual({
      mode: 'create',
      picks: ['login/claude\nclaude-opus-5-5'],
    });

    // No eligible source -> falls back to query search for the model name.
    const fallback = createSheetRequestForModel({
      name: 'unpickable-model',
      sources: [],
      draft,
      routes: ownerRoutes(),
      others: catalog.candidateOthers,
      pickable: catalog.pickable,
      offered: catalog.servedByKeys,
    });
    expect(fallback).toEqual({ mode: 'create', query: 'unpickable-model' });
  });

  test('otherModelsSlice, show-more-other, and reading/view/jump helpers preserve exact rules', async () => {
    await i18n.changeLanguage('en');
    const draft = startDraft(ownerState());
    const catalog = deriveBoardCatalog({
      draft,
      routes: ownerRoutes(),
      lists: ownerLists(),
      usage: ownerUsage(),
      nowMs: OWNER_NOW,
      namesAnswer: answerOf(false),
      compatibleExclusions: false,
    });

    // Pagination via boardStep.
    let state = initialBoardState();
    expect(state.otherLimit).toBe(OTHER_PAGE);
    state = boardStep(state, { type: 'set-other-open', open: true });
    expect(state.otherOpen).toBe(true);
    state = boardStep(state, { type: 'show-more-other' });
    expect(state.otherLimit).toBe(OTHER_PAGE * 2);

    const syntheticRest = Array.from({ length: 75 }, (_, i) => ({
      ...catalog.allItems[0],
      key: `m-${i}`,
      name: `m-${i}`,
    }));
    expect(
      otherModelsSlice(syntheticRest, {
        usedCount: 2,
        narrowed: false,
        otherOpen: false,
        otherLimit: OTHER_PAGE,
      })
    ).toMatchObject({
      showOther: false,
      remaining: 15,
      nextPageCount: 15,
      canHide: true,
    });
    expect(
      otherModelsSlice(syntheticRest, {
        usedCount: 0,
        narrowed: false,
        otherOpen: false,
        otherLimit: OTHER_PAGE,
      })
    ).toMatchObject({
      showOther: true,
      canHide: false,
    });

    // Reading & landing active view resolution.
    expect(
      boardReadingState({
        routes: null,
        routesKnown: null,
        routesError: null,
        names: { answer: null, error: null },
        filter: EMPTY_MODELS_FILTER,
      })
    ).toEqual({ routesReading: true, notServedReading: true, reading: true });

    expect(
      resolveActiveView({
        view: null,
        landing: new URLSearchParams('q=opus'),
        reading: true,
        shown: { provider: 0, virtual: 1, excluded: 0 },
      })
    ).toBeNull();
    expect(
      resolveActiveView({
        view: null,
        landing: new URLSearchParams('q=opus'),
        reading: false,
        shown: { provider: 0, virtual: 1, excluded: 0 },
      })
    ).toBe('virtual');

    // Filtered jump from Settings card ("Show its models"): moves when current view has no match,
    // stays put (null) when current view already holds matches.
    const vmExcluded = deriveBoardView(catalog, {
      filter: EMPTY_MODELS_FILTER,
      held: EMPTY_HELD_MODELS,
      routes: ownerRoutes(),
      routesKnown: true,
      routesError: null,
      view: 'excluded',
      landing: new URLSearchParams(),
    });
    expect(
      viewForFilteredJump(catalog, vmExcluded, { ...EMPTY_MODELS_FILTER, query: 'opus' })
    ).toBe('provider');
    const vmVirtual = deriveBoardView(catalog, {
      filter: EMPTY_MODELS_FILTER,
      held: EMPTY_HELD_MODELS,
      routes: ownerRoutes(),
      routesKnown: true,
      routesError: null,
      view: 'virtual',
      landing: new URLSearchParams(),
    });
    expect(
      viewForFilteredJump(catalog, vmVirtual, { ...EMPTY_MODELS_FILTER, query: 'opus' })
    ).toBeNull();
    const vm = vmExcluded;

    // Toolbar options, rowsOpenByDefault, and write request builders.
    const providerOpts = providerOptionsOf(i18n.t, {
      entries: catalog.entries,
      filterProvider: 'account:li-claude-1',
      routes: ownerRoutes(),
    });
    expect(providerOpts.some((opt) => opt.value === 'account:li-claude-1')).toBe(true);
    const showOpts = showOptionsOf(i18n.t, { showCount: vm.showCount, reading: false });
    expect(showOpts[0].value).toBe('all');
    expect(rowsOpenByDefault(false, 'problems')).toBe(true);
    expect(rowsOpenByDefault(false, 'all')).toBe(false);
    expect(SHEET_OUT_MS).toBe(340);

    // Write builders and block messages.
    const gemini = nameOf(catalog.allItems, 'gemini-2.5-pro');
    const lines = serveLines({
      name: gemini.name,
      offers: offersOfLines(gemini.name, gemini.lines, catalog.entries),
      exclusions: catalog.exclusionState,
    });
    const serveCall = buildServeWriteCall(i18n.t, { line: lines[0], excluded: true });
    expect(serveCall).not.toBeNull();
    expect(serveCall?.request.change.excluded).toBe(true);
    const excludeAllCall = buildExcludeAllCall(i18n.t, { name: gemini.name, lines });
    expect(excludeAllCall.writingId).toBe('row|gemini-2.5-pro');
    expect(excludeAllCall.request.changes.length).toBeGreaterThan(0);

    const keyLine = gemini.lines.find((line) => line.entryId !== null)!;
    const keyCall = buildExcludeOnKeyCall(i18n.t, {
      places: catalog.exclusionState.places,
      line: keyLine,
      model: 'gemini-2.5-pro',
    });
    expect(keyCall?.writingId).toContain('|gemini-2.5-pro');

    expect(
      excludeBlockedMessage(i18n.t, { writing: 'x', dirty: false, locked: false })
    ).toBeTruthy();
    expect(serveBlockedMessage(i18n.t, { etag: null, dirty: false })).toBeTruthy();
    expect(
      buildVirtualModelsState(i18n.t, {
        catalog,
        names: {
          answer: answerOf(false),
          error: null,
          usage: 'known',
          write: async () => true,
        },
        etag: '"owner-1"',
        dirty: false,
        locked: false,
        writing: null,
        nowMs: OWNER_NOW,
      })?.blocked
    ).toBeNull();
  });
});
