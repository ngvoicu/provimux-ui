/**
 * Pure catalog projection, view filtering, option builders, and write-request helpers for
 * `ModelsBoard`. Zero React coupling.
 */
import type { TFunction } from 'i18next';
import { getTypeLabel } from '@/features/authFiles/constants';
import type {
  ProvimuxModelListsResponse,
  ProvimuxModelRoutesResponse,
  ProvimuxOtherModel,
  ProvimuxRefusedName,
  ProvimuxVirtualModelsResponse,
} from '../../api/types';
import { draftEntries } from '../aliases/draft';
import { familyLabel } from '../aliases/labels';
import type { AliasDraft, AliasEntry } from '../aliases/types';
import {
  excludedModels,
  placesExcluding,
  readExclusions,
  type ExcludedModel,
  type Exclusion,
  type ExclusionState,
  type Place,
} from '../excluded/exclusions';
import type { ExclusionWriteRequest } from '../excluded/ExcludedView';
import { placeInline } from '../excluded/labels';
import { compatibleEntryOf, isOpenRouterHost } from '../modelRoutes/logic';
import type { DevinCooling } from '../modelRoutes/useDevinCooling';
import { landingView, landingWaits, type ModelsView, type ViewCounts } from './address';
import { OTHER_PAGE, type HeldModelsState } from './boardState';
import type { ModelDetail, NameItem, RouteLine, SetNames } from './catalog';
import { buildNames } from './catalogBuild';
import { offeredOf, pickableOf, type PickableModels } from './catalogEdits';
import { accountNameOf, type ModelsFilter, type NameView } from './catalogFilter';
import { learnedNamesOf, type LearnedNames } from './notServedFilter';
import type { VirtualModelsState, VirtualModelsWrite } from './OnlyVirtualModels';
import {
  copyKeysOf,
  levelCopiesOf,
  offeredSpellingsOf,
  othersOf,
  refusedOf,
  servedCopiesOf,
  switchState,
  type OtherItem,
  type UsageState,
} from './onlyVirtualModelsAnswer';
import {
  readSetting,
  setNamesOf,
  virtualChipsOf,
  virtualModelKeys,
  type OnlyVirtualModelsSetting,
  type VirtualChip,
} from './onlyVirtualModelsSetting';
import type { RuleApplying } from './ruleApplied';
import {
  excludable,
  rowWritingIdOf,
  writingIdOf,
  type ExcludeAllRequest,
  type ServeLine,
} from './serveLines';
import type { SheetReads } from './sheetForm';
import {
  ATTENTION_VIEWS,
  SHOW_VIEWS,
  attentionOf,
  showCounts,
  type Attention,
  type AttentionView,
  type ShowCounts,
} from './showViews';
import {
  excludedMatching,
  isNarrowed,
  loginChannels,
  namesByView,
  nothingServedYet,
  viewEmptyState,
  viewHolding,
  viewRows,
  type NothingServedYet,
  type ViewEmptyState,
  type ViewRows,
  type ViewRowsInput,
} from './viewRows';

/** What the page read of "Serve only virtual models", and its one write. */
export interface BoardNames {
  /** GET /provimux/virtual-models; null until it answers (or on a gateway without it). */
  answer: ProvimuxVirtualModelsResponse | null;
  /** The last read failed (not a 404, which hides the switch). */
  error: string | null;
  usage: UsageState;
  /** The day from which the names tools sent are counted, when it falls inside the 30 days. */
  usageSince?: string | null;
  /** The page's last write is not applied by the gateway yet (within the limit, or past it). */
  applying?: RuleApplying;
  write: (write: VirtualModelsWrite) => Promise<boolean>;
  /** Reads the 30 days' usage again: the preview counts the names used, and the page may have been open for long. */
  refreshUsage?: () => void;
}

/** "Show": each view's name. */
export const VIEW_LABELS: Record<NameView, string> = {
  all: 'provimux.models.view_all',
  several: 'provimux.models.view_several',
  cooling: 'provimux.models.view_cooling',
  problems: 'provimux.models.view_problems',
  learned: 'provimux.models.view_learned',
  paid: 'provimux.models.view_paid',
};

/** The attention chip: what it says with its count, and what pressing it explains. */
export const ATTENTION_LABELS: Record<AttentionView, { text: string; title?: string }> = {
  problems: { text: 'provimux.models.count_problems' },
  paid: { text: 'provimux.models.count_paid', title: 'provimux.models.count_paid_title' },
  cooling: { text: 'provimux.models.count_cooling' },
};

// --- pure catalog derivation (independent of filter & held selections) ---------------------------

export interface BoardCatalogInput {
  draft: AliasDraft;
  routes: ProvimuxModelRoutesResponse | null;
  lists: ProvimuxModelListsResponse | null;
  listsStale?: boolean;
  usage: Record<string, number> | null;
  details?: Record<string, Record<string, ModelDetail>>;
  nowMs: number;
  namesAnswer: ProvimuxVirtualModelsResponse | null;
  compatibleExclusions: boolean;
}

export interface BoardCatalog {
  entries: AliasEntry[];
  candidateOthers: readonly ProvimuxOtherModel[] | null;
  setting: OnlyVirtualModelsSetting;
  setNames: SetNames | undefined;
  allItems: NameItem[];
  virtualKeys: Set<string>;
  others: OtherItem[];
  alsoServed: Set<string>;
  levelsByBase: Map<string, string[]>;
  levelKeys: Set<string>;
  offered: ReturnType<typeof offeredSpellingsOf>;
  onlyVirtual: boolean;
  /** Home decides models itself: the switch says so, and the list's words do not point at it. */
  namesApply: boolean;
  items: NameItem[];
  exclusionState: ExclusionState;
  exclusions: Exclusion[];
  keyPlaces: Set<string>;
  excludedByName: Map<string, Exclusion[]>;
  learnedNames: LearnedNames;
  excludedAll: ExcludedModel[];
  channels: Map<string, string>;
  virtualChips: VirtualChip[];
  refused: ProvimuxRefusedName[];
  pickable: PickableModels;
  servedByKeys: PickableModels;
  sheetReads: SheetReads;
  /** Every name on the page, served or held back: a name typed that is among them takes the models in. */
  existing: Set<string>;
}

export function levelsByBaseOf(
  allItems: readonly NameItem[],
  namesAnswer: ProvimuxVirtualModelsResponse | null
): Map<string, string[]> {
  const byBase = new Map<string, string[]>();
  const keys = new Set(allItems.map((item) => item.key));
  for (const [id, base] of levelCopiesOf(namesAnswer)) {
    if (!keys.has(base) || !keys.has(id)) continue;
    byBase.set(base, [...(byBase.get(base) ?? []), id].sort());
  }
  return byBase;
}

export function reachesSpellingOf(
  offered: ReturnType<typeof offeredSpellingsOf>,
  key: string
): string | undefined {
  const found = offered.get(key.toLowerCase());
  return found && !found.spellings.includes(key) ? [...found.spellings].sort()[0] : undefined;
}

export function keyPlaceIdsOf(places: readonly Place[]): Set<string> {
  return new Set(places.flatMap((place) => (place.kind === 'key' ? [place.entry.id] : [])));
}

export function excludedByNameOf(
  items: readonly NameItem[],
  exclusions: readonly Exclusion[]
): Map<string, Exclusion[]> {
  const byName = new Map<string, Exclusion[]>();
  if (!exclusions.length) return byName;
  for (const item of items) {
    const found = placesExcluding(exclusions, [item.name, ...item.lines.map((l) => l.upstream)]);
    if (found.length) byName.set(item.key, found);
  }
  return byName;
}

/**
 * Derive every catalog-level structure needed by `ModelsBoard` from its data reads. Independent
 * of the active filter and held selections so typing or toggling a row switch avoids rebuilding
 * the model catalog.
 */
export function deriveBoardCatalog(input: BoardCatalogInput): BoardCatalog {
  const { draft, routes, lists, usage, nowMs, details, namesAnswer, compatibleExclusions } = input;
  const entries = draftEntries(draft);
  const candidateOthers = namesAnswer?.others ?? null;
  const setting = readSetting(draft.base.document);
  const setNames = namesAnswer ? setNamesOf(namesAnswer, setting) : undefined;
  const allItems = buildNames({ draft, routes, lists, usage, nowMs, details, setNames });
  const virtualKeys = namesAnswer ? virtualModelKeys(namesAnswer, setting) : new Set<string>();
  const others = namesAnswer ? othersOf(namesAnswer, virtualKeys, usage) : [];
  const alsoServed = copyKeysOf(namesAnswer);
  const levelsByBase = levelsByBaseOf(allItems, namesAnswer);
  const levelKeys = new Set([...levelsByBase.values()].flat());
  const offered = offeredSpellingsOf(namesAnswer);
  const onlyVirtual = namesAnswer !== null && switchState(namesAnswer) === 'on';
  const namesApply = namesAnswer !== null && switchState(namesAnswer) !== 'not-applied';
  const byView = namesByView({ items: allItems, onlyVirtual, alsoServed, levelKeys, others });
  const items = [...byView.virtual, ...byView.copies, ...byView.provider];

  const exclusionState = readExclusions(draft.base, { compatible: compatibleExclusions });
  const exclusions = exclusionState.exclusions;
  const keyPlaces = keyPlaceIdsOf(exclusionState.places);
  const excludedByName = excludedByNameOf(items, exclusions);
  const learnedNames = learnedNamesOf(lists, entries);
  const excludedAll = excludedModels(exclusions, routes);
  const channels = loginChannels(routes, lists);
  const virtualChips = virtualChipsOf(namesAnswer, setNames, virtualKeys);
  const refused = refusedOf(namesAnswer, virtualKeys);

  // What each key offers beyond the rows of its settings that can go behind a virtual model (the
  // gate): on the lists' latest answer only. A failed read leaves nothing to pick beyond a key's
  // rows until one answers again.
  const pickLists = input.listsStale ? null : lists;
  const pickable = pickableOf(draft.base, {
    lists: pickLists,
    routes,
    others: candidateOthers,
    nowMs,
  });
  // What each key serves by itself, for the name check: from every read held, an older one included.
  const servedByKeys = offeredOf(draft.base, { lists, routes, others: candidateOthers });
  const sheetReads: SheetReads = {
    routes,
    others: candidateOthers,
    pickable,
    offered: servedByKeys,
    lists,
    nowMs,
    setNames,
  };
  const existing = new Set([
    ...allItems.map((item) => item.key),
    ...others.map((other) => other.key),
  ]);

  return {
    entries,
    candidateOthers,
    setting,
    setNames,
    allItems,
    virtualKeys,
    others,
    alsoServed,
    levelsByBase,
    levelKeys,
    offered,
    onlyVirtual,
    namesApply,
    items,
    exclusionState,
    exclusions,
    keyPlaces,
    excludedByName,
    learnedNames,
    excludedAll,
    channels,
    virtualChips,
    refused,
    pickable,
    servedByKeys,
    sheetReads,
    existing,
  };
}

// --- pure view & filter projection ---------------------------------------------------------------

export interface BoardReadingState {
  readonly routesReading: boolean;
  readonly notServedReading: boolean;
  readonly reading: boolean;
}

/**
 * Whether a read that can still add names has not answered yet (routes, held-back names, or — for
 * learned/paid views — model lists).
 */
export function boardReadingState(input: {
  routes: ProvimuxModelRoutesResponse | null;
  routesKnown: boolean | null;
  routesError: string | null;
  names?: Pick<BoardNames, 'answer' | 'error'>;
  filter: ModelsFilter;
  listsReading?: boolean;
}): BoardReadingState {
  const routesReading = input.routesKnown === null && input.routes === null && !input.routesError;
  const notServedReading =
    input.names !== undefined && input.names.answer === null && input.names.error === null;
  const reading =
    routesReading ||
    notServedReading ||
    ((input.filter.view === 'learned' || input.filter.view === 'paid') &&
      input.listsReading === true);
  return { routesReading, notServedReading, reading };
}

/**
 * Resolve the active tab: the page's chosen view once set, else what the landing address points at
 * (waiting until reads settle when the address narrows the list without naming a tab).
 */
export function resolveActiveView(input: {
  view?: ModelsView | null;
  landing: URLSearchParams;
  reading: boolean;
  shown: ViewCounts;
}): ModelsView | null {
  if (input.view != null) return input.view;
  if (!landingWaits(input.landing)) return landingView(input.landing, null);
  return input.reading ? null : landingView(input.landing, input.shown);
}

export interface BoardViewInput {
  filter: ModelsFilter;
  held: HeldModelsState;
  routes: ProvimuxModelRoutesResponse | null;
  routesKnown: boolean | null;
  routesError: string | null;
  names?: Pick<BoardNames, 'answer' | 'error'>;
  listsReading?: boolean;
  view?: ModelsView | null;
  landing: URLSearchParams;
}

export interface BoardViewModel {
  rowsInput: ViewRowsInput;
  rows: ViewRows;
  showCount: ShowCounts;
  nothingServed: NothingServedYet | null;
  excludedShown: ExcludedModel[];
  shown: ViewCounts;
  drawn: ViewCounts;
  narrowed: boolean;
  routesReading: boolean;
  notServedReading: boolean;
  reading: boolean;
  active: ModelsView | null;
  attention: Attention | null;
}

export function deriveBoardView(catalog: BoardCatalog, input: BoardViewInput): BoardViewModel {
  const rowsInput: ViewRowsInput = {
    items: catalog.allItems,
    onlyVirtual: catalog.onlyVirtual,
    alsoServed: catalog.alsoServed,
    levelKeys: catalog.levelKeys,
    others: catalog.others,
    filter: input.filter,
    entries: catalog.entries,
    learned: catalog.learnedNames,
    heldCards: input.held.cards,
    heldOthers: input.held.others,
  };
  const rows = viewRows(rowsInput);
  const showCount = showCounts(rowsInput);
  const nothingServed = nothingServedYet(rowsInput, rows);
  const excludedShown = excludedMatching(
    catalog.excludedAll,
    input.filter,
    catalog.entries,
    catalog.channels
  );
  const shown: ViewCounts = { ...rows.shown, excluded: excludedShown.length };
  const drawn: ViewCounts = {
    virtual: rows.virtual.length + rows.copies.length,
    provider:
      rows.used.length + rows.rest.length + rows.notServedUsed.length + rows.notServedRest.length,
    excluded: excludedShown.length,
  };
  const narrowed = isNarrowed(input.filter);
  const { routesReading, notServedReading, reading } = boardReadingState({
    routes: input.routes,
    routesKnown: input.routesKnown,
    routesError: input.routesError,
    names: input.names,
    filter: input.filter,
    listsReading: input.listsReading,
  });
  const active = resolveActiveView({
    view: input.view,
    landing: input.landing,
    reading,
    shown,
  });
  const attention = reading ? null : attentionOf(showCount);
  return {
    rowsInput,
    rows,
    showCount,
    nothingServed,
    excludedShown,
    shown,
    drawn,
    narrowed,
    routesReading,
    notServedReading,
    reading,
    active,
    attention,
  };
}

/** Empty-state descriptor for one of the three views under the current board view model. */
export function emptyStateForView(viewModel: BoardViewModel, view: ModelsView): ViewEmptyState {
  return viewEmptyState({
    view,
    narrowed: viewModel.narrowed,
    drawn: viewModel.drawn[view],
    shown: viewModel.shown,
    models: viewModel.rows.totals.virtual + viewModel.rows.totals.provider,
    reading: viewModel.reading,
    heldBackReading: viewModel.notServedReading,
  });
}

/**
 * When a control outside the list applies a filter (e.g. "Show its models" in Settings), compute
 * which view should be switched to if the current view holds no matches; null when staying put.
 */
export function viewForFilteredJump(
  catalog: Pick<BoardCatalog, 'excludedAll' | 'entries' | 'channels'>,
  viewModel: Pick<BoardViewModel, 'rowsInput' | 'active'>,
  nextFilter: ModelsFilter
): ModelsView | null {
  const counts: ViewCounts = {
    ...viewRows({ ...viewModel.rowsInput, filter: nextFilter }).shown,
    excluded: excludedMatching(catalog.excludedAll, nextFilter, catalog.entries, catalog.channels)
      .length,
  };
  const holds = viewHolding(counts, viewModel.active);
  return holds !== null && holds !== viewModel.active ? holds : null;
}

// --- toolbar options, list slicing & row predicates ----------------------------------------------

export interface SelectOption {
  value: string;
  label: string;
}

export function providerOptionsOf(
  t: TFunction,
  input: {
    entries: readonly AliasEntry[];
    filterProvider: string;
    routes: ProvimuxModelRoutesResponse | null;
  }
): SelectOption[] {
  const options: SelectOption[] = [
    { value: 'all', label: t('provimux.models.provider_all') },
    { value: 'logins', label: t('provimux.models.provider_logins') },
    { value: 'keys', label: t('provimux.models.provider_keys') },
  ];
  const seen = new Set(options.map((o) => o.value));
  const push = (value: string, label: string) => {
    if (seen.has(value)) return;
    seen.add(value);
    options.push({ value, label });
  };
  for (const entry of input.entries) {
    if (entry.store === 'login') {
      push(
        `login:${entry.channel}`,
        t('provimux.models.source_login', { name: getTypeLabel(t, entry.channel) })
      );
    } else if (isOpenRouterHost(entry.host)) {
      push('openrouter', 'OpenRouter');
    } else {
      push(
        `family:${entry.family}`,
        t('provimux.models.source_keys', { name: familyLabel(t, entry.family) })
      );
    }
  }
  if (!seen.has(input.filterProvider)) {
    const raw = input.filterProvider.replace(/^[a-z]+:/, '');
    push(
      input.filterProvider,
      input.filterProvider.startsWith('account:')
        ? t('provimux.models.source_account', {
            name: accountNameOf(input.routes, input.entries, raw),
          })
        : (compatibleEntryOf(raw) ?? getTypeLabel(t, raw))
    );
  }
  return options;
}

export function showOptionsOf(
  t: TFunction,
  input: { showCount: ShowCounts; reading: boolean }
): SelectOption[] {
  return SHOW_VIEWS.map((view) => ({
    value: view,
    label:
      view === 'all' || input.reading
        ? t(VIEW_LABELS[view])
        : t('provimux.models.view_count', {
            label: t(VIEW_LABELS[view]),
            count: input.showCount[view],
          }),
  }));
}

export interface OtherModelsSlice {
  readonly showOther: boolean;
  readonly shown: NameItem[];
  readonly remaining: number;
  readonly nextPageCount: number;
  readonly canHide: boolean;
}

/**
 * Fold & pagination state for the Provider models "Other models" section: unfolded automatically
 * when narrowed or when no used models stand above it.
 */
export function otherModelsSlice(
  rest: readonly NameItem[],
  input: { usedCount: number; narrowed: boolean; otherOpen: boolean; otherLimit: number }
): OtherModelsSlice {
  const showOther = input.narrowed || input.otherOpen || input.usedCount === 0;
  const shown = rest.slice(0, input.otherLimit);
  const remaining = Math.max(0, rest.length - shown.length);
  return {
    showOther,
    shown,
    remaining,
    nextPageCount: Math.min(OTHER_PAGE, remaining),
    canHide: !input.narrowed && input.usedCount > 0,
  };
}

/** A model under its own name: not a virtual model, nor one served with a virtual model (a copy). */
export const isProviderModelItem = (item: NameItem, alsoServed: ReadonlySet<string>): boolean =>
  !item.virtual && !item.fresh && !alsoServed.has(item.key);

/** While every model is served, a copy stands among provider models, which reserve an Exclude slot. */
export const hasExcludePlaceSlot = (input: {
  onlyVirtual: boolean;
  hasExcludeAll: boolean;
  item: NameItem;
  alsoServed: ReadonlySet<string>;
}): boolean =>
  !input.onlyVirtual &&
  input.hasExcludeAll &&
  !input.item.virtual &&
  !input.item.fresh &&
  input.alsoServed.has(input.item.key);

export const cardCanExcludeOnKey = (input: {
  hasWriteExclusion: boolean;
  item: NameItem;
  keyPlaces: ReadonlySet<string>;
}): boolean =>
  input.hasWriteExclusion &&
  input.item.lines.some((line) => line.learned && input.keyPlaces.has(line.entryId ?? ''));

/** Attention views start with their rows open so what needs a look is immediately in sight. */
export const rowsOpenByDefault = (
  rowsOpenProp: boolean | undefined,
  filterView: NameView
): boolean => rowsOpenProp === true || ATTENTION_VIEWS.some((view) => view === filterView);

/** Count of non-ghost items displayed in a section heading. */
export const sectionVisibleCount = (
  list: readonly NameItem[],
  ghosts: ReadonlySet<string>
): number => list.filter((item) => !ghosts.has(item.key)).length;

export const hasDevinLogins = (routesKnown: boolean | null, devin: DevinCooling): boolean =>
  routesKnown === true && (devin.logins?.enabled ?? 0) + (devin.logins?.disabled ?? 0) > 0;

export const hasOpenRouterKey = (
  routesKnown: boolean | null,
  entries: readonly AliasEntry[]
): boolean =>
  routesKnown === true &&
  entries.some((entry) => entry.store === 'api-key' && isOpenRouterHost(entry.host));

// --- policy state & exclusion write request builders ---------------------------------------------

export function excludeBlockedMessage(
  t: TFunction,
  input: { writing?: string | null; dirty?: boolean; locked: boolean }
): string | null {
  if (input.writing != null) return t('provimux.models.paid_exclude_busy');
  if (input.dirty) return t('provimux.models.paid_exclude_dirty');
  if (input.locked) return t('provimux.models.paid_exclude_busy');
  return null;
}

export function serveBlockedMessage(
  t: TFunction,
  input: { etag: string | null; dirty?: boolean }
): string | null {
  if (input.etag === null) return t('provimux.excluded.write_no_tag');
  if (input.dirty) return t('provimux.models.paid_exclude_dirty');
  return null;
}

export function buildVirtualModelsState(
  t: TFunction,
  input: {
    catalog: Pick<BoardCatalog, 'setting' | 'virtualKeys' | 'others'>;
    names: BoardNames | undefined;
    etag: string | null;
    dirty?: boolean;
    locked: boolean;
    writing?: string | null;
    nowMs: number;
  }
): VirtualModelsState | null {
  const answer = input.names?.answer ?? null;
  const write = input.names?.write;
  if (!answer || !write) return null;
  const blocked = input.dirty
    ? t('provimux.only_virtual_models.blocked_dirty')
    : input.catalog.setting.unreadable
      ? t('provimux.only_virtual_models.blocked_unreadable')
      : input.etag === null
        ? t('provimux.only_virtual_models.blocked_no_tag')
        : null;
  return {
    answer,
    setting: input.catalog.setting,
    virtualKeys: input.catalog.virtualKeys,
    others: input.catalog.others,
    alsoServed: servedCopiesOf(answer),
    usage: input.names?.usage ?? 'unknown',
    usageSince: input.names?.usageSince ?? null,
    applying: input.names?.applying ?? null,
    blocked,
    busy: input.locked || input.writing != null || input.names?.applying === 'applying',
    writing: input.writing ?? null,
    write,
    nowMs: input.nowMs,
  };
}

export function buildExcludeOnKeyCall(
  t: TFunction,
  input: { places: readonly Place[]; line: RouteLine; model: string }
): { request: ExclusionWriteRequest; writingId: string } | null {
  const place = input.places.find(
    (candidate) => candidate.kind === 'key' && candidate.entry.id === input.line.entryId
  );
  if (!place) return null;
  return {
    request: {
      change: { place, rule: input.model, excluded: true },
      model: input.model,
      place: placeInline(t, place),
    },
    writingId: `${place.id}|${input.model.toLowerCase()}`,
  };
}

export function buildServeWriteCall(
  t: TFunction,
  input: { line: ServeLine; excluded: boolean }
): { request: ExclusionWriteRequest; writingId: string } | null {
  const writingId = writingIdOf(input.line);
  if (!input.line.place || writingId === null) return null;
  return {
    request: {
      change: { place: input.line.place, rule: input.line.rule, excluded: input.excluded },
      model: input.line.rule,
      place: placeInline(t, input.line.place),
    },
    writingId,
  };
}

export function buildExcludeAllCall(
  t: TFunction,
  input: { name: string; lines: readonly ServeLine[] }
): { request: ExcludeAllRequest; writingId: string } {
  return {
    request: {
      model: input.name,
      changes: excludable(input.lines).map((line) => ({
        change: { place: line.place!, rule: line.rule, excluded: true },
        place: placeInline(t, line.place!),
      })),
    },
    writingId: rowWritingIdOf(input.name),
  };
}
