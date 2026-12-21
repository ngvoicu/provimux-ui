import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { prefersReducedMotion } from '@/hooks/motion';
import type { ProvimuxModelListsResponse, ProvimuxModelRoutesResponse } from '../../api/types';
import type { AliasDraft } from '../aliases/types';
import type { ExclusionsWritten } from '../excluded/exclusionsApi';
import { EMPTY_EXCLUDED_FILTER } from '../excluded/exclusions';
import { ExcludedView, type ExclusionWriteRequest } from '../excluded/ExcludedView';
import type { DevinCooling } from '../modelRoutes/useDevinCooling';
import { MODELS_VIEWS, type ModelsView } from './address';
import {
  buildExcludeAllCall,
  buildExcludeOnKeyCall,
  buildServeWriteCall,
  buildVirtualModelsState,
  cardCanExcludeOnKey,
  deriveBoardCatalog,
  deriveBoardView,
  emptyStateForView,
  excludeBlockedMessage,
  hasDevinLogins,
  hasExcludePlaceSlot,
  hasOpenRouterKey,
  isProviderModelItem,
  providerOptionsOf,
  reachesSpellingOf,
  rowsOpenByDefault,
  serveBlockedMessage,
  showOptionsOf,
  viewForFilteredJump,
  type BoardNames,
} from './boardModel';
import {
  SHEET_OUT_MS,
  boardStep,
  cardIdOf,
  cardPickSources,
  createSheetRequestForModel,
  editSheetOpenArgs,
  initialBoardState,
  pendingFocusScroll,
  policySheetVisibility,
  refusedSheetCreateRequest,
  sheetSaveOutcome,
  syncBoardState,
} from './boardState';
import { nameKey, type ModelDetail, type NameItem, type RouteLine } from './catalog';
import { EMPTY_MODELS_FILTER, type ModelsFilter, type NameView } from './catalogFilter';
import type { Commit } from './commit';
import {
  ModelsBoardPolicyBar,
  ModelsBoardProviderView,
  ModelsBoardToolbar,
  ModelsBoardVirtualView,
  ModelsBoardWaiting,
} from './ModelsBoardParts';
import { ModelsSettingsSheet } from './ModelsSettingsSheet';
import { NameCard } from './NameCard';
import type { OtherItem } from './onlyVirtualModelsAnswer';
import { unkeepBody } from './onlyVirtualModelsSetting';
import { RefusedSheet } from './OnlyVirtualModelsNotServed';
import { PreviewSheet } from './OnlyVirtualModelsPreview';
import type { RowMake } from './OnlyVirtualModelsRows';
import { policyOf } from './policyState';
import type { ServeContext } from './ServeHere';
import type { ExcludeAllRequest, ServeLine } from './serveLines';
import { sourcesOfAccounts, type PickSource, type SheetRequest } from './sheetForm';
import { ViewEmpty } from './ViewEmpty';
import { VIEW_PANEL_ID, viewTabId } from './viewRows';
import { VirtualModelSheet } from './VirtualModelSheet';
import styles from './ModelsPage.module.scss';

export type { BoardNames };

export interface ModelsBoardProps {
  draft: AliasDraft;
  /**
   * Nothing can be edited (`!canEdit`): the list is marked locked and every control that writes is disabled.
   * Filters still work, and so does a row's chevron: its routes stay readable on a page that cannot write.
   */
  locked: boolean;
  busy: boolean;
  routes: ProvimuxModelRoutesResponse | null;
  routesKnown: boolean | null;
  routesError: string | null;
  routesOffsetMs: number;
  lists: ProvimuxModelListsResponse | null;
  usage: Record<string, number> | null;
  details?: Record<string, Record<string, ModelDetail>>;
  nowMs: number;
  filter: ModelsFilter;
  onFilter: (next: ModelsFilter) => void;
  /** The page's one write of names and priorities: sent when a button is pressed. */
  onCommit: Commit;
  /** The virtual model sheet holds edits (or no longer does): the page asks before it is left. */
  onSheetDirty?: (dirty: boolean) => void;
  /** "Exclude a model" holds a model typed or a place chosen (or no longer does): the page asks too. */
  onExcludeDirty?: (dirty: boolean) => void;
  devin: DevinCooling;
  onRoutesChanged: () => void;
  onSetLiveLists?: (next: boolean) => void;
  /** Devin's quota pause, written by the page under its write lock (it moves the configuration's tag). */
  onSetDevin?: (next: boolean) => void;
  /**
   * The view shown: Virtual models, Provider models or Excluded. null (or not given): the page has not chosen
   * yet, and the board shows the view its address lands on (`landingView`), then says so through `onView`.
   */
  view?: ModelsView | null;
  /** The address the page opened with: where a link without a view lands. A bare address when not given. */
  landing?: URLSearchParams;
  /**
   * The view changes: a tab or a jump was pressed (`by: 'user'`), or a link's results are known and it lands on
   * them, once (`by: 'landing'`). `model`: Excluded, searched for that model.
   */
  onView?: (view: ModelsView, change: { by: 'user' | 'landing'; model?: string }) => void;
  /** The model lists have not answered yet: what a key learned is not known, so "Learned" is not either. */
  listsReading?: boolean;
  /**
   * `lists` is an earlier answer: the latest read of the lists failed. It still draws what it drew, but no key
   * is offered a model beyond its rows on it (its first row would be decided on a list that may be gone).
   */
  listsStale?: boolean;
  /** OpenAI-compatible entries have exclusions of their own (a server with self-refreshing key lists). */
  compatibleExclusions?: boolean;
  /** A change of names is being saved: an exclusion, Keep and the switch wait for it. */
  dirty?: boolean;
  /** The exclusion being written: its id. */
  writing?: string | null;
  /** One exclusion written at once (Excluded models' own write), for a learned model a subscription serves. */
  onWriteExclusion?: (request: ExclusionWriteRequest, writing: string) => Promise<boolean>;
  /** A row's Exclude: the model excluded in every place of the row at once. Without it no row has the button. */
  onWriteExclusions?: (request: ExcludeAllRequest, writing: string) => Promise<ExclusionsWritten>;
  /** "Serve only virtual models"; absent, or without an answer, where the gateway has none. */
  names?: BoardNames;
  /** The virtual model sheet, open from the start on this request (a test's static render). */
  sheet?: SheetRequest;
  /** The settings sheet is open: the header's "Settings", or a link that names it (`?settings=lists`). */
  settings?: boolean;
  /** The settings sheet opens or closes. */
  onSettings?: (open: boolean) => void;
  /**
   * How many times the header's "New virtual model" was pressed: each press opens the virtual model sheet. The
   * button is the page's, so it is in reach from every view.
   */
  createAsked?: number;
  /**
   * The preview or the refused names, open from the start (a test's static render; the page opens them from
   * the policy line).
   */
  policySheet?: 'preview' | 'refused';
  /** Every row is open from the start (a test's static render of what an open row holds). */
  rowsOpen?: boolean;
}

const NO_ADDRESS = new URLSearchParams();
const noFilter = () => undefined;
const noWrite = async () => false;

/**
 * The page's three views (models-page.md): Provider models, Virtual models and Excluded. One search,
 * "Served by" and "Show" narrow all three, and each tab says how many rows its view lists now; a view
 * the filters leave empty says which other one holds the matches. Above the tabs, "Serve only virtual
 * models" in one line. Everything heavier is a sheet opened from here. Exported for static rendering
 * in tests.
 */
export function ModelsBoard(props: ModelsBoardProps) {
  const { t } = useTranslation();
  const {
    draft,
    locked,
    routes,
    routesKnown,
    routesError,
    lists,
    listsReading,
    listsStale,
    usage,
    details,
    nowMs,
    filter,
    onFilter,
    onView,
    onSettings,
    onWriteExclusion,
    onWriteExclusions,
  } = props;

  const createAsked = props.createAsked ?? 0;
  const [rawBoard, dispatch] = useReducer(
    boardStep,
    { sheet: props.sheet, createAsked, policySheet: props.policySheet },
    initialBoardState
  );

  // Stable sheet & held-selection dispatchers: a Sheet sliding out restarts if handed a new onClose.
  const openSheet = useCallback(
    (request: SheetRequest, stay = false) => dispatch({ type: 'open-sheet', request, stay }),
    []
  );
  const closeSheet = useCallback(() => dispatch({ type: 'close-sheet' }), []);
  const closePreview = useCallback(() => dispatch({ type: 'close-preview' }), []);
  const openRefused = useCallback(() => dispatch({ type: 'open-refused' }), []);
  const closeRefused = useCallback(() => dispatch({ type: 'close-refused' }), []);
  const closeSettings = useCallback(() => onSettings?.(false), [onSettings]);
  const holdCard = useCallback((item: NameItem) => dispatch({ type: 'hold-card', item }), []);
  const holdOther = useCallback((item: OtherItem) => dispatch({ type: 'hold-other', item }), []);
  const setOtherOpen = useCallback(
    (open: boolean) => dispatch({ type: 'set-other-open', open }),
    []
  );
  const showMoreOther = useCallback(() => dispatch({ type: 'show-more-other' }), []);

  // One sheet hands over to another, or to the list, once it has slid out: the Sheet gives the page
  // its scroll and its focus back then, and would take both from what opened in the meantime.
  const handoff = useRef<number | null>(null);
  const afterSheet = useCallback((run: () => void) => {
    if (handoff.current !== null) window.clearTimeout(handoff.current);
    handoff.current = window.setTimeout(() => {
      handoff.current = null;
      run();
    }, SHEET_OUT_MS);
  }, []);
  useEffect(
    () => () => {
      if (handoff.current !== null) window.clearTimeout(handoff.current);
    },
    []
  );

  // Pure catalog projection (independent of filter & held selections).
  const namesAnswer = props.names?.answer ?? null;
  const compatibleExclusions = props.compatibleExclusions === true;
  const catalog = useMemo(
    () =>
      deriveBoardCatalog({
        draft,
        routes,
        lists,
        listsStale,
        usage,
        details,
        nowMs,
        namesAnswer,
        compatibleExclusions,
      }),
    [draft, routes, lists, listsStale, usage, details, nowMs, namesAnswer, compatibleExclusions]
  );

  const namesState = useMemo(
    () =>
      buildVirtualModelsState(t, {
        catalog,
        names: props.names,
        etag: draft.base.etag,
        dirty: props.dirty,
        locked,
        writing: props.writing,
        nowMs,
      }),
    [catalog, draft.base.etag, locked, nowMs, props.dirty, props.names, props.writing, t]
  );
  const policy = useMemo(() => (namesState ? policyOf(namesState) : null), [namesState]);

  // Reconcile header create-trigger & policy-sheet validity synchronously with prop updates.
  const board = syncBoardState(rawBoard, {
    createAsked,
    policy,
    namesAnswer,
    onlyVirtual: catalog.onlyVirtual,
  });
  if (board !== rawBoard) {
    dispatch({
      type: 'sync',
      createAsked,
      policy,
      namesAnswer,
      onlyVirtual: catalog.onlyVirtual,
    });
  }

  // Pure view & filter projection (incorporates filter, held rows, reading flags & active tab).
  const landing = props.landing ?? NO_ADDRESS;
  const viewModel = useMemo(
    () =>
      deriveBoardView(catalog, {
        filter,
        held: board.held,
        routes,
        routesKnown,
        routesError,
        names: props.names,
        listsReading,
        view: props.view,
        landing,
      }),
    [
      board.held,
      catalog,
      filter,
      landing,
      listsReading,
      props.names,
      props.view,
      routes,
      routesError,
      routesKnown,
    ]
  );

  // Landing view notification: runs once when an address without `?tab=` resolves from counts.
  const pendingLanding = props.view == null;
  useEffect(() => {
    if (pendingLanding && viewModel.active !== null) {
      onView?.(viewModel.active, { by: 'landing' });
    }
  }, [onView, pendingLanding, viewModel.active]);

  // Post-save card focus: scroll a newly saved virtual model into view once its sheet slides out.
  const focusCardId = pendingFocusScroll(board, viewModel.active)?.cardId ?? null;
  useEffect(() => {
    if (!focusCardId) return;
    const timer = window.setTimeout(() => {
      const element = document.getElementById(focusCardId);
      if (!element) return;
      element.scrollIntoView({
        block: 'center',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
      dispatch({ type: 'focus-applied' });
    }, SHEET_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [catalog.items, focusCardId]);

  const goView = useCallback((next: ModelsView) => onView?.(next, { by: 'user' }), [onView]);
  const showExcluded = useCallback(
    (model: string) => {
      onFilter({ ...EMPTY_MODELS_FILTER, query: model });
      onView?.('excluded', { by: 'user', model });
    },
    [onFilter, onView]
  );

  const bar = useRef<HTMLDivElement | null>(null);
  const showFiltered = (next: ModelsFilter) => {
    onFilter(next);
    const jumpView = viewForFilteredJump(catalog, viewModel, next);
    if (jumpView !== null) goView(jumpView);
    const element = bar.current;
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({
        block: 'start',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  };
  const patchFilter = (patch: Partial<ModelsFilter>) => onFilter({ ...filter, ...patch });
  const clearFilters = () => onFilter(EMPTY_MODELS_FILTER);
  const toggleView = (view: NameView) => patchFilter({ view: filter.view === view ? 'all' : view });

  // Exclusion, serve-here & unkeep write handlers.
  const excludeOnKey = useCallback(
    (line: RouteLine, model: string) => {
      if (!onWriteExclusion) return;
      const call = buildExcludeOnKeyCall(t, {
        places: catalog.exclusionState.places,
        line,
        model,
      });
      if (call) void onWriteExclusion(call.request, call.writingId);
    },
    [catalog.exclusionState.places, onWriteExclusion, t]
  );

  const writeServe = useCallback(
    (line: ServeLine, excluded: boolean): Promise<boolean> => {
      if (!onWriteExclusion) return Promise.resolve(false);
      const call = buildServeWriteCall(t, { line, excluded });
      return call ? onWriteExclusion(call.request, call.writingId) : Promise.resolve(false);
    },
    [onWriteExclusion, t]
  );

  const excludeAll = useMemo(
    () =>
      onWriteExclusions
        ? (name: string, lines: readonly ServeLine[]): Promise<ExclusionsWritten> => {
            const call = buildExcludeAllCall(t, { name, lines });
            return onWriteExclusions(call.request, call.writingId);
          }
        : undefined,
    [onWriteExclusions, t]
  );

  const namesWrite = props.names?.write;
  const unkeep = useCallback(
    (name: string) => {
      if (!namesWrite) return;
      void namesWrite({
        body: unkeepBody(catalog.setting, name),
        kind: 'unkeep',
        names: [name],
        id: `unkeep|${nameKey(name)}`,
      });
    },
    [catalog.setting, namesWrite]
  );

  const refreshUsage = props.names?.refreshUsage;
  const openPreview = useCallback(() => {
    dispatch({ type: 'open-preview' });
    refreshUsage?.();
  }, [refreshUsage]);

  // Sheet open callbacks from cards, provider rows, and refused names.
  const makeFrom = useCallback(
    (name: string, sources: readonly PickSource[]) => {
      const request = createSheetRequestForModel({
        name,
        sources,
        draft,
        routes,
        others: catalog.candidateOthers,
        pickable: catalog.pickable,
        offered: catalog.servedByKeys,
      });
      // Made from a provider model's row: the owner goes on down that list.
      openSheet(request, true);
    },
    [catalog.candidateOthers, catalog.pickable, catalog.servedByKeys, draft, openSheet, routes]
  );
  const makeFromCard = useCallback(
    (named: NameItem) => makeFrom(named.name, cardPickSources(named)),
    [makeFrom]
  );
  const editCard = useCallback(
    (named: NameItem) => {
      const { request, stay } = editSheetOpenArgs(named);
      openSheet(request, stay);
    },
    [openSheet]
  );

  const excludeBlocked = excludeBlockedMessage(t, {
    writing: props.writing,
    dirty: props.dirty,
    locked,
  });
  const sheetBlocked = locked ? t('provimux.only_virtual_models.blocked_busy') : null;
  const offersKnown = routesKnown === true || catalog.onlyVirtual;
  const serveBlocked = serveBlockedMessage(t, { etag: draft.base.etag, dirty: props.dirty });
  const serveBusy = locked || props.writing != null;
  const serveWriting = props.writing ?? null;
  const serve = useMemo(
    (): ServeContext | undefined =>
      onWriteExclusion && offersKnown
        ? {
            exclusions: catalog.exclusionState,
            entries: catalog.entries,
            items: catalog.allItems,
            blocked: serveBlocked,
            busy: serveBusy,
            writing: serveWriting,
            write: writeServe,
            excludeAll,
            onlyVirtual: catalog.onlyVirtual,
            onManage: showExcluded,
            holdCard,
            holdOther,
            heldCards: board.held.cards,
            heldOthers: board.held.others,
          }
        : undefined,
    [
      board.held.cards,
      board.held.others,
      catalog.allItems,
      catalog.entries,
      catalog.exclusionState,
      catalog.onlyVirtual,
      excludeAll,
      holdCard,
      holdOther,
      offersKnown,
      onWriteExclusion,
      serveBlocked,
      serveBusy,
      serveWriting,
      showExcluded,
      writeServe,
    ]
  );

  const makeFromRow = useMemo(
    (): RowMake => ({
      from: 'model',
      open: (other) =>
        makeFrom(other.name, sourcesOfAccounts(other.name, other.accounts, catalog.entries)),
      blocked: sheetBlocked,
    }),
    [catalog.entries, makeFrom, sheetBlocked]
  );
  const makeNamed = useMemo(
    (): RowMake => ({
      from: 'name',
      // From the refused names' sheet: it closes, and the virtual model sheet opens with the name typed.
      open: (other) => {
        closeRefused();
        afterSheet(() => openSheet(refusedSheetCreateRequest(other)));
      },
      blocked: sheetBlocked,
    }),
    [afterSheet, closeRefused, openSheet, sheetBlocked]
  );

  const providerOptions = useMemo(
    () =>
      providerOptionsOf(t, {
        entries: catalog.entries,
        filterProvider: filter.provider,
        routes,
      }),
    [catalog.entries, filter.provider, routes, t]
  );
  const showOptions = useMemo(
    () => showOptionsOf(t, { showCount: viewModel.showCount, reading: viewModel.reading }),
    [t, viewModel.reading, viewModel.showCount]
  );
  const withDevin = hasDevinLogins(routesKnown, props.devin);
  const withOpenRouter = hasOpenRouterKey(routesKnown, catalog.entries);
  const rowsOpen = rowsOpenByDefault(props.rowsOpen, filter.view);

  const renderCard = (item: NameItem) => {
    const providerModel = isProviderModelItem(item, catalog.alsoServed);
    return (
      <NameCard
        key={`${rowsOpen ? filter.view : ''}:${item.key}`}
        id={cardIdOf(item.key)}
        item={item}
        excludedIn={catalog.excludedByName.get(item.key)}
        onShowExcluded={showExcluded}
        routesKnown={routesKnown === true}
        offsetMs={props.routesOffsetMs}
        locked={locked}
        onNewName={makeFromCard}
        onEdit={editCard}
        onCommit={props.onCommit}
        onExclude={
          cardCanExcludeOnKey({
            hasWriteExclusion: onWriteExclusion !== undefined,
            item,
            keyPlaces: catalog.keyPlaces,
          })
            ? excludeOnKey
            : undefined
        }
        excludeBlocked={excludeBlocked}
        providerModel={providerModel}
        serve={providerModel ? serve : undefined}
        excludePlace={hasExcludePlaceSlot({
          onlyVirtual: catalog.onlyVirtual,
          hasExcludeAll: serve?.excludeAll !== undefined,
          item,
          alsoServed: catalog.alsoServed,
        })}
        onUnkeep={namesState ? unkeep : undefined}
        keepBlocked={
          namesState?.blocked ??
          (namesState?.busy ? t('provimux.only_virtual_models.blocked_busy') : null)
        }
        keepWriting={props.writing === `unkeep|${item.key}`}
        servedOnlyVirtual={catalog.onlyVirtual}
        levels={catalog.levelsByBase.get(item.key)}
        reaches={item.lines.length === 0 ? reachesSpellingOf(catalog.offered, item.key) : undefined}
        open={rowsOpen}
      />
    );
  };

  const { previewShown, refusedShown } = policySheetVisibility(board, policy, catalog.onlyVirtual);
  const settingsOpen = props.settings === true;
  const hasUnread = draft.base.unread.length > 0;

  return (
    <>
      <ModelsBoardPolicyBar
        namesState={namesState}
        namesError={props.names?.error}
        notServedReading={viewModel.notServedReading}
        virtualChips={catalog.virtualChips}
        onlyVirtual={catalog.onlyVirtual}
        refusedCount={catalog.refused.length}
        routesKnown={routesKnown}
        routesError={routesError}
        routes={routes}
        onPreview={openPreview}
        onReview={openRefused}
        onShowNotServed={() => goView('provider')}
      />

      <ModelsBoardToolbar
        barRef={bar}
        active={viewModel.active}
        shown={viewModel.shown}
        reading={viewModel.reading}
        narrowed={viewModel.narrowed}
        filter={filter}
        providerOptions={providerOptions}
        showOptions={showOptions}
        attention={viewModel.attention}
        onView={goView}
        onPatchFilter={patchFilter}
        onClearFilters={clearFilters}
        onToggleAttention={toggleView}
      />

      <div
        id={VIEW_PANEL_ID}
        role="tabpanel"
        aria-labelledby={viewTabId(viewModel.active ?? MODELS_VIEWS[0])}
        className={styles.viewPanel}
        data-view={viewModel.active ?? undefined}
      >
        {viewModel.active === null ? (
          <ModelsBoardWaiting />
        ) : viewModel.active === 'excluded' ? (
          <ExcludedView
            state={draft.base}
            locked={locked}
            dirty={props.dirty === true}
            writing={props.writing ?? null}
            compatible={compatibleExclusions}
            routes={routes}
            routesKnown={routesKnown}
            filter={EMPTY_EXCLUDED_FILTER}
            onFilter={noFilter}
            onWrite={onWriteExclusion ?? noWrite}
            onDirty={props.onExcludeDirty}
            pageFilter={{
              visible: viewModel.excludedShown,
              narrowed: viewModel.narrowed,
              query: filter.query,
              empty: (
                <ViewEmpty
                  view="excluded"
                  state={emptyStateForView(viewModel, 'excluded')}
                  onView={goView}
                  onClear={clearFilters}
                />
              ),
            }}
          />
        ) : viewModel.active === 'provider' ? (
          <ModelsBoardProviderView
            viewModel={viewModel}
            hasUnread={hasUnread}
            locked={locked}
            busy={props.busy}
            onlyVirtual={catalog.onlyVirtual}
            namesState={namesState}
            otherOpen={board.otherOpen}
            otherLimit={board.otherLimit}
            rowsOpen={rowsOpen}
            makeFromRow={makeFromRow}
            serve={serve}
            renderCard={renderCard}
            onView={goView}
            onClearFilters={clearFilters}
            onSetOtherOpen={setOtherOpen}
            onShowMoreOther={showMoreOther}
          />
        ) : (
          <ModelsBoardVirtualView
            viewModel={viewModel}
            hasUnread={hasUnread}
            locked={locked}
            busy={props.busy}
            onlyVirtual={catalog.onlyVirtual}
            namesApply={catalog.namesApply}
            renderCard={renderCard}
            onView={goView}
            onClearFilters={clearFilters}
            onCreateVirtual={() => openSheet({ mode: 'create' })}
          />
        )}
      </div>

      {namesState ? (
        <>
          <PreviewSheet
            open={previewShown}
            state={namesState}
            virtualModels={catalog.virtualChips}
            onClose={closePreview}
          />
          <RefusedSheet
            open={refusedShown}
            state={namesState}
            refused={catalog.refused}
            make={makeNamed}
            onClose={closeRefused}
          />
        </>
      ) : null}

      <ModelsSettingsSheet
        open={settingsOpen}
        onClose={closeSettings}
        listsReading={listsReading === true}
        models={routes?.models ?? []}
        offsetMs={props.routesOffsetMs}
        nowMs={nowMs}
        devin={props.devin}
        withDevin={withDevin}
        withOpenRouter={withOpenRouter}
        lists={lists}
        onSetLiveLists={
          locked || props.dirty || props.devin.saving ? undefined : props.onSetLiveLists
        }
        onListsChanged={props.onRoutesChanged}
        onSetDevin={locked || props.dirty || props.devin.saving ? undefined : props.onSetDevin}
        onShowOpenRouter={() => {
          // The card's "Show its models": the sheet closes, then the list shows them.
          closeSettings();
          afterSheet(() => showFiltered({ ...EMPTY_MODELS_FILTER, provider: 'openrouter' }));
        }}
      />

      {board.sheet ? (
        <VirtualModelSheet
          key={board.sheet.serial}
          open={board.sheet.open}
          request={board.sheet.request}
          draft={draft}
          reads={catalog.sheetReads}
          existing={catalog.existing}
          onlyVirtual={catalog.onlyVirtual}
          routesKnown={routesKnown === true}
          locked={locked}
          onCommit={props.onCommit}
          onClose={closeSheet}
          onDirty={props.onSheetDirty}
          onSaved={(name) => {
            const { nextView } = sheetSaveOutcome(board.sheet, name, viewModel.active);
            if (nextView !== null) goView(nextView);
            dispatch({ type: 'sheet-saved', name, activeView: viewModel.active });
          }}
        />
      ) : null}
    </>
  );
}
