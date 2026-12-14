import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconAlertTriangle, IconInfo, IconPlus, IconSearch, IconX } from '@/components/ui/icons';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { getTypeLabel } from '@/features/authFiles/constants';
import { prefersReducedMotion } from '@/hooks/motion';
import type {
  ProvimuxModelListsResponse,
  ProvimuxModelRoutesResponse,
  ProvimuxVirtualModelsResponse,
} from '../../api/types';
import { familyLabel } from '../aliases/labels';
import { draftEntries } from '../aliases/draft';
import type { AliasDraft } from '../aliases/types';
import { compatibleEntryOf, isOpenRouterHost } from '../modelRoutes/logic';
import type { DevinCooling } from '../modelRoutes/useDevinCooling';
import { nameKey, type ModelDetail, type NameItem, type RouteLine } from './catalog';
import { buildNames } from './catalogBuild';
import { candidatesFor, offeredOf, pickableOf } from './catalogEdits';
import type { Commit } from './commit';
import {
  EMPTY_MODELS_FILTER,
  accountNameOf,
  type ModelsFilter,
  type NameView,
} from './catalogFilter';
import type { ExclusionsWritten } from '../excluded/exclusionsApi';
import { ExcludedView, type ExclusionWriteRequest } from '../excluded/ExcludedView';
import { placeInline } from '../excluded/labels';
import { accountsAddressToAdd } from '../shared/accountsLink';
import {
  EMPTY_EXCLUDED_FILTER,
  excludedModels,
  placesExcluding,
  readExclusions,
  type Exclusion,
} from '../excluded/exclusions';
import {
  MODELS_VIEWS,
  landingView,
  landingWaits,
  type ModelsView,
  type ViewCounts,
} from './address';
import { NameCard } from './NameCard';
import type { ServeContext } from './ServeHere';
import {
  excludable,
  rowWritingIdOf,
  writingIdOf,
  type ExcludeAllRequest,
  type ServeLine,
} from './serveLines';
import {
  copyKeysOf,
  levelCopiesOf,
  servedCopiesOf,
  offeredSpellingsOf,
  othersOf,
  refusedOf,
  switchState,
  type OtherItem,
  type UsageState,
} from './onlyVirtualModelsAnswer';
import {
  readSetting,
  setNamesOf,
  unkeepBody,
  virtualChipsOf,
  virtualModelKeys,
} from './onlyVirtualModelsSetting';
import {
  OnlyVirtualModelsSwitch,
  OnlyVirtualModelsUnread,
  type VirtualModelsState,
  type VirtualModelsWrite,
} from './OnlyVirtualModels';
import { NotServedRows, RefusedSheet } from './OnlyVirtualModelsNotServed';
import { PreviewSheet } from './OnlyVirtualModelsPreview';
import { learnedNamesOf } from './notServedFilter';
import type { RowMake } from './OnlyVirtualModelsRows';
import { policyOf } from './policyState';
import type { RuleApplying } from './ruleApplied';
import { ModelsSettingsSheet } from './ModelsSettingsSheet';
import {
  ATTENTION_VIEWS,
  SHOW_VIEWS,
  attentionOf,
  showCounts,
  type AttentionView,
} from './showViews';
import { ViewEmpty } from './ViewEmpty';
import { ViewTabs } from './ViewTabs';
import {
  VIEW_PANEL_ID,
  excludedMatching,
  isNarrowed,
  loginChannels,
  namesByView,
  nothingServedYet,
  viewEmptyState,
  viewHolding,
  viewRows,
  viewTabId,
  type ViewRowsInput,
} from './viewRows';
import { VirtualModelSheet } from './VirtualModelSheet';
import {
  seedPick,
  sourcesOfAccounts,
  type PickSource,
  type SheetReads,
  type SheetRequest,
} from './sheetForm';
import shared from '../shared/Shared.module.scss';
import styles from './ModelsPage.module.scss';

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

/**
 * How long the sheet takes to slide out and give the page its scroll back: the Sheet's own 280 ms, with a
 * little to spare.
 */
const SHEET_OUT_MS = 340;

const NO_ADDRESS = new URLSearchParams();
const noFilter = () => undefined;
const noWrite = async () => false;

/** How many of the other models are drawn at once; the rest on "Show more". */
const OTHER_PAGE = 60;

/** "Show": each view's name. */
const VIEW_LABELS: Record<NameView, string> = {
  all: 'provimux.models.view_all',
  several: 'provimux.models.view_several',
  cooling: 'provimux.models.view_cooling',
  problems: 'provimux.models.view_problems',
  learned: 'provimux.models.view_learned',
  paid: 'provimux.models.view_paid',
};

/** The attention chip: what it says with its count, and what pressing it explains. */
const ATTENTION_LABELS: Record<AttentionView, { text: string; title?: string }> = {
  problems: { text: 'provimux.models.count_problems' },
  paid: { text: 'provimux.models.count_paid', title: 'provimux.models.count_paid_title' },
  cooling: { text: 'provimux.models.count_cooling' },
};

/**
 * The page's three views (models-page.md): Provider models (every model an account offers under its own name;
 * used ones first, the rest folded until asked for or narrowed), Virtual models (the names the owner set or
 * keeps) and Excluded. One search, "Served by" and "Show" narrow all three, and each tab says how many rows
 * its view lists now; a view the filters leave empty says which other one holds the matches. Above the tabs,
 * "Serve only virtual models" in one line. Everything heavier is a sheet opened from here: a virtual model is
 * made and edited in one, the switch's preview and the refused names are two more, and the settings (with how
 * the order is decided) another, opened from the page's header. Exported for static rendering in tests.
 */
export function ModelsBoard(props: ModelsBoardProps) {
  const { t } = useTranslation();
  const { draft, locked, routes, routesKnown, lists, usage, nowMs, filter, onFilter } = props;
  const showLabelId = useId();
  const showId = useId();
  // The virtual model sheet: what it was opened for. It stays mounted while it slides out.
  const [sheet, setSheet] = useState<{
    request: SheetRequest;
    serial: number;
    open: boolean;
    /** Opened from a provider model's row: once saved, the list stays where the owner is working. */
    stay: boolean;
  } | null>(props.sheet ? { request: props.sheet, serial: 0, open: true, stay: false } : null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const openSheet = useCallback((request: SheetRequest, stay = false) => {
    setFocusKey(null);
    setSheet((prev) => ({ request, serial: (prev?.serial ?? 0) + 1, open: true, stay }));
  }, []);
  const closeSheet = useCallback(
    () => setSheet((prev) => (prev ? { ...prev, open: false } : prev)),
    []
  );
  // The header's "New virtual model": each press opens the sheet. A board drawn anew (the page read again after
  // an error) starts from the presses there were, so it opens nothing by itself.
  const createAsked = props.createAsked ?? 0;
  const [createSeen, setCreateSeen] = useState(createAsked);
  if (createAsked !== createSeen) {
    setCreateSeen(createAsked);
    openSheet({ mode: 'create' });
  }
  // One sheet hands over to another, or to the list, once it has slid out: the Sheet gives the page its scroll
  // and its focus back then, and would take both from what opened in the meantime.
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
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherLimit, setOtherLimit] = useState(OTHER_PAGE);
  const [previewOpen, setPreviewOpen] = useState(props.policySheet === 'preview');
  const [refusedOpen, setRefusedOpen] = useState(props.policySheet === 'refused');
  // The rows a "Serve here" switch was pressed on, as they were then. A model no account serves any more leaves
  // the reads; its row stays where it is while this view is open, so the same switch can bring it back.
  const [heldCards, setHeldCards] = useState<ReadonlyMap<string, NameItem>>(() => new Map());
  const [heldOthers, setHeldOthers] = useState<ReadonlyMap<string, OtherItem>>(() => new Map());
  const holdCard = useCallback(
    (item: NameItem) =>
      setHeldCards((held) => (held.has(item.key) ? held : new Map(held).set(item.key, item))),
    []
  );
  const holdOther = useCallback(
    (item: OtherItem) =>
      setHeldOthers((held) => (held.has(item.key) ? held : new Map(held).set(item.key, item))),
    []
  );

  const entries = useMemo(() => draftEntries(draft), [draft]);
  const { details } = props;
  // "Serve only virtual models": which models the gateway counts as virtual (alias rows + keep), and the rest.
  const namesAnswer = props.names?.answer ?? null;
  const candidateOthers = namesAnswer?.others ?? null;
  const setting = useMemo(() => readSetting(draft.base.document), [draft.base.document]);
  const setNames = useMemo(
    () => (namesAnswer ? setNamesOf(namesAnswer, setting) : undefined),
    [namesAnswer, setting]
  );
  const allItems = useMemo(
    () => buildNames({ draft, routes, lists, usage, nowMs, details, setNames }),
    [draft, routes, lists, usage, nowMs, details, setNames]
  );
  const virtualKeys = useMemo(
    () => (namesAnswer ? virtualModelKeys(namesAnswer, setting) : new Set<string>()),
    [namesAnswer, setting]
  );
  const others = useMemo(
    () => (namesAnswer ? othersOf(namesAnswer, virtualKeys, usage) : []),
    [namesAnswer, virtualKeys, usage]
  );
  const alsoServed = useMemo(() => copyKeysOf(namesAnswer), [namesAnswer]);
  const levelsByBase = useMemo(() => {
    const byBase = new Map<string, string[]>();
    const keys = new Set(allItems.map((item) => item.key));
    for (const [id, base] of levelCopiesOf(namesAnswer)) {
      if (!keys.has(base) || !keys.has(id)) continue;
      byBase.set(base, [...(byBase.get(base) ?? []), id].sort());
    }
    return byBase;
  }, [allItems, namesAnswer]);
  const levelKeys = useMemo(() => new Set([...levelsByBase.values()].flat()), [levelsByBase]);
  const offered = useMemo(() => offeredSpellingsOf(namesAnswer), [namesAnswer]);
  const reachesOf = (key: string) => {
    const found = offered.get(key.toLowerCase());
    return found && !found.spellings.includes(key) ? [...found.spellings].sort()[0] : undefined;
  };
  const onlyVirtual = namesAnswer !== null && switchState(namesAnswer) === 'on';
  // Home decides models itself: the switch says so, and the list's words do not point at it.
  const namesApply = namesAnswer !== null && switchState(namesAnswer) !== 'not-applied';
  // Every name, in the view it belongs to. With the switch on, the cards are virtual models and what is served
  // with them; every other model is a row of Provider models, not served.
  const byView = useMemo(
    () => namesByView({ items: allItems, onlyVirtual, alsoServed, levelKeys, others }),
    [allItems, alsoServed, levelKeys, onlyVirtual, others]
  );
  const items = useMemo(() => [...byView.virtual, ...byView.copies, ...byView.provider], [byView]);
  // Where each name is excluded (by its name or a model it sends upstream), for its mark and link.
  const compatibleExclusions = props.compatibleExclusions === true;
  const exclusionState = useMemo(
    () => readExclusions(draft.base, { compatible: compatibleExclusions }),
    [draft.base, compatibleExclusions]
  );
  const exclusions = exclusionState.exclusions;
  const { onWriteExclusion } = props;
  /** "Exclude it on this key": the key's place, the model as its service lists it, written at once. */
  const excludeOnKey = useCallback(
    (line: RouteLine, model: string) => {
      const place = exclusionState.places.find(
        (candidate) => candidate.kind === 'key' && candidate.entry.id === line.entryId
      );
      if (!place || !onWriteExclusion) return;
      void onWriteExclusion(
        {
          change: { place, rule: model, excluded: true },
          model,
          place: placeInline(t, place),
        },
        `${place.id}|${model.toLowerCase()}`
      );
    },
    [exclusionState.places, onWriteExclusion, t]
  );
  /** "Serve here": one exclusion of a row's line written, or taken out, as Excluded models writes it. */
  const writeServe = useCallback(
    (line: ServeLine, excluded: boolean): Promise<boolean> => {
      const id = writingIdOf(line);
      if (!line.place || id === null || !onWriteExclusion) return Promise.resolve(false);
      return onWriteExclusion(
        {
          change: { place: line.place, rule: line.rule, excluded },
          model: line.rule,
          place: placeInline(t, line.place),
        },
        id
      );
    },
    [onWriteExclusion, t]
  );
  const { onWriteExclusions } = props;
  /** A row's Exclude: each place of its lines that serves the model, as the change its own switch writes. */
  const excludeAll = useMemo(
    () =>
      onWriteExclusions
        ? (name: string, lines: readonly ServeLine[]): Promise<ExclusionsWritten> =>
            onWriteExclusions(
              {
                model: name,
                changes: excludable(lines).map((line) => ({
                  change: { place: line.place!, rule: line.rule, excluded: true },
                  place: placeInline(t, line.place!),
                })),
              },
              rowWritingIdOf(name)
            )
        : undefined,
    [onWriteExclusions, t]
  );
  const excludeBlocked =
    props.writing != null
      ? t('provimux.models.paid_exclude_busy')
      : props.dirty
        ? t('provimux.models.paid_exclude_dirty')
        : locked
          ? t('provimux.models.paid_exclude_busy')
          : null;
  const namesWrite = props.names?.write;
  const namesState = useMemo((): VirtualModelsState | null => {
    if (!namesAnswer || !namesWrite) return null;
    const blocked = props.dirty
      ? t('provimux.only_virtual_models.blocked_dirty')
      : setting.unreadable
        ? t('provimux.only_virtual_models.blocked_unreadable')
        : draft.base.etag === null
          ? t('provimux.only_virtual_models.blocked_no_tag')
          : null;
    return {
      answer: namesAnswer,
      setting,
      virtualKeys,
      others,
      alsoServed: servedCopiesOf(namesAnswer),
      usage: props.names?.usage ?? 'unknown',
      usageSince: props.names?.usageSince ?? null,
      applying: props.names?.applying ?? null,
      blocked,
      busy: locked || props.writing != null || props.names?.applying === 'applying',
      writing: props.writing ?? null,
      write: namesWrite,
      nowMs,
    };
  }, [
    namesAnswer,
    namesWrite,
    props.dirty,
    props.names?.usage,
    props.names?.usageSince,
    props.names?.applying,
    props.writing,
    setting,
    draft.base.etag,
    locked,
    virtualKeys,
    others,
    nowMs,
    t,
  ]);
  /** Virtual models as the preview's chips show them: kept ones can stop being kept there. */
  const virtualChips = useMemo(
    () => virtualChipsOf(namesAnswer, setNames, virtualKeys),
    [namesAnswer, setNames, virtualKeys]
  );
  const refused = useMemo(() => refusedOf(namesAnswer, virtualKeys), [namesAnswer, virtualKeys]);
  const unkeep = useCallback(
    (name: string) => {
      if (!namesWrite) return;
      void namesWrite({
        body: unkeepBody(setting, name),
        kind: 'unkeep',
        names: [name],
        id: `unkeep|${nameKey(name)}`,
      });
    },
    [namesWrite, setting]
  );
  const refreshUsage = props.names?.refreshUsage;
  /** The switch turned on while off: the preview, on the 30 days' use as it is now. */
  const openPreview = useCallback(() => {
    setPreviewOpen(true);
    refreshUsage?.();
  }, [refreshUsage]);
  // Each sheet's close is the same function from one render to the next: a Sheet that is sliding out starts
  // over when it is handed a new one, and would stay open.
  const closePreview = useCallback(() => setPreviewOpen(false), []);
  const closeRefused = useCallback(() => setRefusedOpen(false), []);
  const { onSettings } = props;
  const closeSettings = useCallback(() => onSettings?.(false), [onSettings]);
  const keyPlaces = useMemo(
    () =>
      new Set(
        exclusionState.places.flatMap((place) => (place.kind === 'key' ? [place.entry.id] : []))
      ),
    [exclusionState.places]
  );
  const excludedByName = useMemo(() => {
    const byName = new Map<string, Exclusion[]>();
    if (!exclusions.length) return byName;
    for (const item of items) {
      const found = placesExcluding(exclusions, [item.name, ...item.lines.map((l) => l.upstream)]);
      if (found.length) byName.set(item.key, found);
    }
    return byName;
  }, [exclusions, items]);
  // What each view lists under the page's search, "Served by" and "Show": the rows, and so the counts.
  const learnedNames = useMemo(() => learnedNamesOf(lists, entries), [lists, entries]);
  const rowsInput = useMemo(
    (): ViewRowsInput => ({
      items: allItems,
      onlyVirtual,
      alsoServed,
      levelKeys,
      others,
      filter,
      entries,
      learned: learnedNames,
      heldCards,
      heldOthers,
    }),
    [
      allItems,
      alsoServed,
      entries,
      filter,
      heldCards,
      heldOthers,
      learnedNames,
      levelKeys,
      onlyVirtual,
      others,
    ]
  );
  const rows = useMemo(() => viewRows(rowsInput), [rowsInput]);
  // "Show": how many rows each of its views would list, under the search and "Served by" as they are.
  const showCount = useMemo(() => showCounts(rowsInput), [rowsInput]);
  const nothingServed = useMemo(() => nothingServedYet(rowsInput, rows), [rowsInput, rows]);
  const excludedAll = useMemo(() => excludedModels(exclusions, routes), [exclusions, routes]);
  const channels = useMemo(() => loginChannels(routes, lists), [routes, lists]);
  const excludedShown = useMemo(
    () => excludedMatching(excludedAll, filter, entries, channels),
    [channels, entries, excludedAll, filter]
  );
  const shown = useMemo(
    (): ViewCounts => ({ ...rows.shown, excluded: excludedShown.length }),
    [excludedShown.length, rows.shown]
  );
  const narrowed = isNarrowed(filter);
  // A read that can still add names has not answered (the routes, what the gateway holds back, or, for what
  // a key learned, the model lists): an empty result is not known to be empty yet, and neither is a count.
  const routesReading = routesKnown === null && routes === null && !props.routesError;
  const notServedReading =
    props.names !== undefined && props.names.answer === null && props.names.error === null;
  const reading =
    routesReading ||
    notServedReading ||
    ((filter.view === 'learned' || filter.view === 'paid') && props.listsReading === true);

  // The view: the page's, once it has one; until then the one its address lands on. A link without a view
  // waits for the counts, so the page never opens on one view and then moves to another.
  const landing = props.landing ?? NO_ADDRESS;
  const active: ModelsView | null =
    props.view ??
    (landingWaits(landing)
      ? reading
        ? null
        : landingView(landing, shown)
      : landingView(landing, null));
  const { onView } = props;
  const pending = props.view == null;
  useEffect(() => {
    if (pending && active !== null) onView?.(active, { by: 'landing' });
  }, [active, onView, pending]);
  const goView = useCallback((view: ModelsView) => onView?.(view, { by: 'user' }), [onView]);
  /** A name's "excluded" mark, and "Manage in Excluded": that view, searched for the model alone. */
  const showExcluded = useCallback(
    (model: string) => {
      onFilter({ ...EMPTY_MODELS_FILTER, query: model });
      onView?.('excluded', { by: 'user', model });
    },
    [onFilter, onView]
  );
  /**
   * A filter set by one press away from the list (a settings card, in the settings sheet): shown in the view
   * that holds its matches, and the list is brought back into sight.
   */
  const bar = useRef<HTMLDivElement | null>(null);
  const showFiltered = (next: ModelsFilter) => {
    onFilter(next);
    const holds = viewHolding(
      {
        ...viewRows({ ...rowsInput, filter: next }).shown,
        excluded: excludedMatching(excludedAll, next, entries, channels).length,
      },
      active
    );
    if (holds !== null && holds !== active) goView(holds);
    const element = bar.current;
    if (element && typeof element.scrollIntoView === 'function')
      element.scrollIntoView({
        block: 'start',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
  };
  const set = (patch: Partial<ModelsFilter>) => onFilter({ ...filter, ...patch });
  const toggleView = (view: NameView) => set({ view: filter.view === view ? 'all' : view });

  // A name made or changed in the sheet: bring its card into view once it is drawn, and once the sheet has
  // slid out (closing, it puts the page's scroll back where it was when it opened).
  const sheetOpen = sheet?.open === true;
  useEffect(() => {
    if (!focusKey || sheetOpen || active !== 'virtual') return;
    const timer = window.setTimeout(() => {
      const element = document.getElementById(cardIdOf(focusKey));
      if (!element) return;
      element.scrollIntoView({
        block: 'center',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
      setFocusKey(null);
    }, SHEET_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [active, focusKey, items, sheetOpen]);

  const providerOptions = useMemo(() => {
    const options = [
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
    for (const entry of entries) {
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
    if (!seen.has(filter.provider)) {
      const raw = filter.provider.replace(/^[a-z]+:/, '');
      push(
        filter.provider,
        filter.provider.startsWith('account:')
          ? t('provimux.models.source_account', { name: accountNameOf(routes, entries, raw) })
          : (compatibleEntryOf(raw) ?? getTypeLabel(t, raw))
      );
    }
    return options;
  }, [entries, filter.provider, routes, t]);

  // "Show": every view, always, so an address that names one (`?view=paid`) finds it; each with how many rows
  // it lists, once the reads that decide that have answered.
  const showOptions = SHOW_VIEWS.map((view) => ({
    value: view,
    label:
      view === 'all' || reading
        ? t(VIEW_LABELS[view])
        : t('provimux.models.view_count', { label: t(VIEW_LABELS[view]), count: showCount[view] }),
  }));
  // The one chip of the bar: drawn only while something needs attention.
  const attention = reading ? null : attentionOf(showCount);

  // Devin's pause and OpenRouter's support are Provimux's: shown only where Provimux answers, and only
  // when the install has a Devin login, or an OpenRouter entry.
  const withDevin =
    routesKnown === true &&
    (props.devin.logins?.enabled ?? 0) + (props.devin.logins?.disabled ?? 0) > 0;
  const withOpenRouter =
    routesKnown === true &&
    entries.some((entry) => entry.store === 'api-key' && isOpenRouterHost(entry.host));

  // What each key offers beyond the rows of its settings that can go behind a virtual model (the gate): on the
  // lists' latest answer only. A failed read leaves nothing to pick beyond a key's rows until one answers again.
  const pickLists = props.listsStale ? null : lists;
  const pickable = useMemo(
    () => pickableOf(draft.base, { lists: pickLists, routes, others: candidateOthers, nowMs }),
    [draft.base, pickLists, routes, candidateOthers, nowMs]
  );
  // What each key serves by itself, for the name check: from every read held, an older one included.
  const servedByKeys = useMemo(
    () => offeredOf(draft.base, { lists, routes, others: candidateOthers }),
    [draft.base, lists, routes, candidateOthers]
  );
  const sheetReads = useMemo(
    (): SheetReads => ({
      routes,
      others: candidateOthers,
      pickable,
      offered: servedByKeys,
      lists,
      nowMs,
      setNames,
    }),
    [routes, candidateOthers, pickable, servedByKeys, lists, nowMs, setNames]
  );
  // Every name on the page, served or held back: a name typed that is among them takes the models in.
  const existing = useMemo(
    () => new Set([...allItems.map((item) => item.key), ...others.map((other) => other.key)]),
    [allItems, others]
  );
  /**
   * "Make a virtual model" on a model: the sheet, with the model's first source that can be put under a name
   * ticked. Where none can (a key that gives no model here), the picker is searched for the model instead, so
   * the note under it says why.
   */
  const makeFrom = useCallback(
    (name: string, sources: readonly PickSource[]) => {
      const pick = seedPick(
        candidatesFor(draft, routes, '', candidateOthers, pickable, servedByKeys),
        sources
      );
      // Made from a provider model's row: the owner goes on down that list.
      openSheet({ mode: 'create', ...(pick ? { picks: [pick] } : { query: name }) }, true);
    },
    [candidateOthers, draft, openSheet, pickable, routes, servedByKeys]
  );
  const makeFromCard = useCallback(
    (named: NameItem) =>
      makeFrom(
        named.name,
        named.lines
          .filter((line) => !line.off)
          .map((line) => ({ entryId: line.entryId, upstream: line.upstream }))
      ),
    [makeFrom]
  );
  const editCard = useCallback(
    (named: NameItem) =>
      openSheet({ mode: 'edit', key: named.key, name: named.name }, !named.virtual),
    [openSheet]
  );
  const sheetBlocked = locked ? t('provimux.only_virtual_models.blocked_busy') : null;
  // Provider cards get their accounts from routes. Held-back rows get theirs independently
  // from virtual-models, even when the first routes read is still pending or failed.
  const offersKnown = routesKnown === true || onlyVirtual;
  const serveBlocked =
    draft.base.etag === null
      ? t('provimux.excluded.write_no_tag')
      : props.dirty
        ? t('provimux.models.paid_exclude_dirty')
        : null;
  const serveBusy = locked || props.writing != null;
  const serveWriting = props.writing ?? null;
  const onManage = showExcluded;
  const serve = useMemo(
    (): ServeContext | undefined =>
      onWriteExclusion && offersKnown
        ? {
            exclusions: exclusionState,
            entries,
            items: allItems,
            blocked: serveBlocked,
            busy: serveBusy,
            writing: serveWriting,
            write: writeServe,
            excludeAll,
            onlyVirtual,
            onManage,
            holdCard,
            holdOther,
            heldCards,
            heldOthers,
          }
        : undefined,
    [
      allItems,
      entries,
      excludeAll,
      exclusionState,
      heldCards,
      heldOthers,
      holdCard,
      holdOther,
      onManage,
      onWriteExclusion,
      offersKnown,
      onlyVirtual,
      serveBlocked,
      serveBusy,
      serveWriting,
      writeServe,
    ]
  );
  const makeFromRow = useMemo(
    (): RowMake => ({
      from: 'model',
      open: (other) => makeFrom(other.name, sourcesOfAccounts(other.name, other.accounts, entries)),
      blocked: sheetBlocked,
    }),
    [entries, makeFrom, sheetBlocked]
  );
  const makeNamed = useMemo(
    (): RowMake => ({
      from: 'name',
      // From the refused names' sheet: it closes, and the virtual model sheet opens with the name typed.
      open: (other) => {
        setRefusedOpen(false);
        afterSheet(() => openSheet({ mode: 'create', name: other.name }));
      },
      blocked: sheetBlocked,
    }),
    [afterSheet, openSheet, sheetBlocked]
  );

  // Each attention view starts with its rows open. Scope the chevron's state to that visit so a
  // manual collapse survives a search or refresh, but entering another attention view opens it again.
  const rowsOpen = props.rowsOpen === true || ATTENTION_VIEWS.some((view) => view === filter.view);

  // A model under its own name: not a virtual model, nor one served with a virtual model (a copy of it).
  const isProviderModel = (item: NameItem) =>
    !item.virtual && !item.fresh && !alsoServed.has(item.key);
  const card = (item: NameItem) => (
    <NameCard
      key={`${rowsOpen ? filter.view : ''}:${item.key}`}
      id={cardIdOf(item.key)}
      item={item}
      excludedIn={excludedByName.get(item.key)}
      onShowExcluded={showExcluded}
      routesKnown={routesKnown === true}
      offsetMs={props.routesOffsetMs}
      locked={locked}
      onNewName={makeFromCard}
      onEdit={editCard}
      onCommit={props.onCommit}
      onExclude={
        onWriteExclusion &&
        item.lines.some((line) => line.learned && keyPlaces.has(line.entryId ?? ''))
          ? excludeOnKey
          : undefined
      }
      excludeBlocked={excludeBlocked}
      providerModel={isProviderModel(item)}
      serve={isProviderModel(item) ? serve : undefined}
      // While every model is served a copy stands among the provider models, which have Exclude.
      excludePlace={
        !onlyVirtual &&
        serve?.excludeAll !== undefined &&
        !item.virtual &&
        !item.fresh &&
        alsoServed.has(item.key)
      }
      onUnkeep={namesState ? unkeep : undefined}
      keepBlocked={
        namesState?.blocked ??
        (namesState?.busy ? t('provimux.only_virtual_models.blocked_busy') : null)
      }
      keepWriting={props.writing === `unkeep|${item.key}`}
      servedOnlyVirtual={onlyVirtual}
      levels={levelsByBase.get(item.key)}
      reaches={item.lines.length === 0 ? reachesOf(item.key) : undefined}
      open={rowsOpen}
    />
  );

  const section = (id: 'used' | 'rest' | 'copies', list: NameItem[], body?: ReactNode) => (
    <section className={styles.section} aria-labelledby={`pmx-models-${id}`}>
      <div className={styles.sectionHead}>
        <h2 id={`pmx-models-${id}`} className={styles.sectionTitle}>
          {id === 'copies'
            ? t('provimux.only_virtual_models.section_copies')
            : t(`provimux.models.section_${id}`)}
          <span className={styles.sectionCount}>
            {list.filter((item) => !rows.ghosts.has(item.key)).length}
          </span>
        </h2>
        <p className={styles.sectionHint}>
          {id === 'copies'
            ? t('provimux.only_virtual_models.section_copies_hint')
            : t(`provimux.models.section_${id}_hint`)}
        </p>
      </div>
      {body ?? <div className={styles.cards}>{list.map(card)}</div>}
    </section>
  );

  // "Other models" is folded until asked for; a search or a filter unfolds it, and so does having no used model
  // above it (the view would hold one button otherwise).
  const showOther = narrowed || otherOpen || rows.used.length === 0;
  const otherShown = rows.rest.slice(0, otherLimit);

  // What a view says in place of its rows, and which other views list rows now.
  const drawn: ViewCounts = {
    virtual: rows.virtual.length + rows.copies.length,
    provider:
      rows.used.length + rows.rest.length + rows.notServedUsed.length + rows.notServedRest.length,
    excluded: excludedShown.length,
  };
  const emptyOf = (view: ModelsView) =>
    viewEmptyState({
      view,
      narrowed,
      drawn: drawn[view],
      shown,
      models: rows.totals.virtual + rows.totals.provider,
      reading,
      heldBackReading: notServedReading,
    });
  const clearFilters = () => onFilter(EMPTY_MODELS_FILTER);
  const newVirtual = (
    <Button
      size="sm"
      className={styles.newName}
      onClick={() => openSheet({ mode: 'create' })}
      disabled={locked}
      aria-haspopup="dialog"
    >
      <IconPlus size={14} />
      {t('provimux.models.new_virtual')}
    </Button>
  );
  const waiting = (
    <div className={shared.skeletons} aria-busy="true" aria-label={t('provimux.common.loading')}>
      <Skeleton height={56} />
    </div>
  );
  const noModels = (
    <EmptyState
      title={
        draft.base.unread.length
          ? t('provimux.models.empty_title_unread')
          : t('provimux.models.empty_title')
      }
      description={t('provimux.models.empty_text')}
      action={
        <div className={styles.emptyLinks}>
          <Link to={accountsAddressToAdd()} className={styles.link}>
            {t('provimux.models.empty_link_accounts')}
          </Link>
        </div>
      }
    />
  );

  /** Virtual models: the names the owner set or keeps; then, only they served, their copies under a prefix. */
  const virtualView = () => {
    const empty = emptyOf('virtual');
    return (
      <>
        {empty.kind === 'no-models' ? noModels : null}
        {empty.kind === 'reading' ? waiting : null}
        {empty.kind === 'no-match' ? (
          <ViewEmpty view="virtual" state={empty} onView={goView} onClear={clearFilters} />
        ) : null}
        {empty.kind === 'empty' ? (
          <ViewEmpty
            view="virtual"
            state={empty}
            onView={goView}
            title={t('provimux.models.virtual_none_title')}
            text={
              onlyVirtual
                ? t('provimux.models.virtual_none_text_on')
                : t('provimux.models.virtual_none_text')
            }
            action={newVirtual}
          />
        ) : null}
        {drawn.virtual > 0 ? (
          <div
            className={styles.namesBox}
            data-locked={locked || undefined}
            aria-busy={props.busy || undefined}
          >
            {rows.virtual.length ? (
              <section className={styles.section} aria-label={t('provimux.models.section_virtual')}>
                <p className={styles.sectionHint}>
                  {namesApply
                    ? t('provimux.only_virtual_models.section_virtual_hint')
                    : t('provimux.models.section_virtual_hint')}
                </p>
                <div className={styles.cards}>{rows.virtual.map(card)}</div>
              </section>
            ) : null}
            {rows.copies.length ? section('copies', rows.copies) : null}
          </div>
        ) : null}
      </>
    );
  };

  /**
   * Provider models: every model an account offers under its own name. The switch does not change the view's
   * shape, only what each row says: with it on, none is served, and each row has Keep.
   */
  const providerView = () => {
    const empty = emptyOf('provider');
    return (
      <>
        {empty.kind === 'no-models' ? noModels : null}
        {empty.kind === 'reading' ? waiting : null}
        {empty.kind === 'no-match' ? (
          <ViewEmpty view="provider" state={empty} onView={goView} onClear={clearFilters} />
        ) : null}
        {empty.kind === 'empty' ? (
          <ViewEmpty
            view="provider"
            state={empty}
            onView={goView}
            title={t('provimux.models.provider_none_title')}
            text={t('provimux.models.provider_none_text')}
          />
        ) : null}
        {drawn.provider > 0 ? (
          <div
            className={styles.namesBox}
            data-locked={locked || undefined}
            aria-busy={props.busy || undefined}
          >
            {onlyVirtual && namesState ? (
              <NotServedRows
                state={namesState}
                used={rows.notServedUsed}
                rest={rows.notServedRest}
                ghosts={rows.ghosts}
                restOpen={otherOpen}
                onRestOpen={setOtherOpen}
                narrowed={narrowed}
                make={makeFromRow}
                serve={serve}
                nothingServed={nothingServed}
                rowsOpen={rowsOpen}
              />
            ) : (
              <>
                {rows.used.length ? section('used', rows.used) : null}
                {rows.rest.length
                  ? section(
                      'rest',
                      rows.rest,
                      showOther ? (
                        <>
                          <div className={styles.cards}>{otherShown.map(card)}</div>
                          {rows.rest.length > otherShown.length ? (
                            <button
                              type="button"
                              className={styles.more}
                              onClick={() => setOtherLimit((n) => n + OTHER_PAGE)}
                            >
                              {t('provimux.models.show_more', {
                                count: Math.min(OTHER_PAGE, rows.rest.length - otherShown.length),
                                total: rows.rest.length - otherShown.length,
                              })}
                            </button>
                          ) : null}
                          {!narrowed && rows.used.length ? (
                            <button
                              type="button"
                              className={styles.more}
                              onClick={() => setOtherOpen(false)}
                            >
                              {t('provimux.models.other_hide')}
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <button
                          type="button"
                          className={styles.fold}
                          aria-expanded={false}
                          onClick={() => setOtherOpen(true)}
                        >
                          <span>
                            {t('provimux.models.other_show', { count: rows.rest.length })}
                          </span>
                          <span className={styles.foldSample}>
                            {rows.rest
                              .slice(0, 6)
                              .map((item) => item.name)
                              .join(', ')}
                            {rows.rest.length > 6 ? ', …' : ''}
                          </span>
                        </button>
                      )
                    )
                  : null}
              </>
            )}
          </div>
        ) : null}
      </>
    );
  };

  /** Excluded: the models accounts never serve, under the page's search and "Served by". */
  const excludedView = () => (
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
        visible: excludedShown,
        narrowed,
        query: filter.query,
        empty: (
          <ViewEmpty
            view="excluded"
            state={emptyOf('excluded')}
            onView={goView}
            onClear={clearFilters}
          />
        ),
      }}
    />
  );

  // The policy's sheets: the preview only while turning the switch on still asks first (it is off, in the file
  // and at the gateway), the refused names only while only virtual models are served.
  const policy = namesState ? policyOf(namesState) : null;
  const previewShown = previewOpen && policy?.previews === true;
  const refusedShown = refusedOpen && onlyVirtual;
  // A sheet whose reason is gone is closed for good: it does not come back by itself the next time the switch
  // is turned.
  if (previewOpen && policy !== null && !policy.previews) setPreviewOpen(false);
  if (refusedOpen && namesAnswer !== null && !onlyVirtual) setRefusedOpen(false);
  const settingsOpen = props.settings === true;

  return (
    <>
      {namesState ? (
        <OnlyVirtualModelsSwitch
          state={namesState}
          virtualModels={virtualChips}
          refused={onlyVirtual ? refused.length : 0}
          onPreview={openPreview}
          onReview={() => setRefusedOpen(true)}
          onShowNotServed={() => goView('provider')}
        />
      ) : props.names?.error ? (
        <OnlyVirtualModelsUnread message={props.names.error} />
      ) : notServedReading ? (
        // Not answered yet: the line's place, without a word (a gateway without the setting draws none).
        <div aria-busy="true" aria-label={t('provimux.common.loading')}>
          <Skeleton height={46} />
        </div>
      ) : null}

      {routesKnown === false ? (
        <p className={shared.note}>
          <IconInfo size={13} />
          <span>{t('provimux.models.routes_unknown')}</span>
        </p>
      ) : props.routesError && !routes ? (
        <p className={shared.inlineError} role="alert">
          {t('provimux.models.routes_failed', { message: props.routesError })}
        </p>
      ) : null}

      <div ref={bar} className={styles.viewsBar}>
        <ViewTabs
          view={active}
          counts={{
            virtual: reading ? null : shown.virtual,
            provider: reading ? null : shown.provider,
            excluded: shown.excluded,
          }}
          narrowed={narrowed}
          onView={goView}
        />
        <div className={`${shared.toolbar} ${styles.toolbar}`} role="search">
          <label className={shared.search}>
            <IconSearch size={15} className={shared.searchIcon} />
            <input
              type="search"
              value={filter.query}
              placeholder={t('provimux.models.search_placeholder')}
              aria-label={t('provimux.models.search_placeholder')}
              onChange={(event) => set({ query: event.target.value })}
            />
          </label>
          <Select
            value={filter.provider}
            options={providerOptions}
            onChange={(value) => set({ provider: value })}
            ariaLabel={t('provimux.models.provider_label')}
            size="sm"
            fullWidth={false}
            className={shared.providerSelect}
          />
          <div className={styles.show}>
            <span id={showLabelId} className={styles.showLabel}>
              {t('provimux.models.view_label')}
            </span>
            <Select
              id={showId}
              value={filter.view}
              options={showOptions}
              onChange={(value) => set({ view: value as NameView })}
              // Named by its label and by what it shows ("Show, Needs a look (1)"); its list, by the label.
              ariaLabel={t('provimux.models.view_label')}
              ariaLabelledBy={`${showLabelId} ${showId}`}
              size="sm"
              fullWidth={false}
              className={styles.showSelect}
              dropdownClassName={styles.showList}
              dropdownMinWidth={260}
            />
          </div>
          {narrowed ? (
            <button
              type="button"
              className={shared.clear}
              onClick={() => onFilter(EMPTY_MODELS_FILTER)}
            >
              <IconX size={12} />
              {t('provimux.common.clear_filters')}
            </button>
          ) : null}
          {attention ? (
            <button
              type="button"
              className={`${shared.chip} ${styles.attention}`}
              data-view={attention.view}
              aria-pressed={filter.view === attention.view}
              title={
                ATTENTION_LABELS[attention.view].title
                  ? t(ATTENTION_LABELS[attention.view].title!)
                  : undefined
              }
              onClick={() => toggleView(attention.view)}
            >
              <IconAlertTriangle size={13} aria-hidden="true" />
              {t(ATTENTION_LABELS[attention.view].text, { count: attention.count })}
            </button>
          ) : null}
        </div>
      </div>

      <div
        id={VIEW_PANEL_ID}
        role="tabpanel"
        aria-labelledby={viewTabId(active ?? MODELS_VIEWS[0])}
        className={styles.viewPanel}
        data-view={active ?? undefined}
      >
        {active === null
          ? waiting
          : active === 'excluded'
            ? excludedView()
            : active === 'provider'
              ? providerView()
              : virtualView()}
      </div>

      {namesState ? (
        <>
          <PreviewSheet
            open={previewShown}
            state={namesState}
            virtualModels={virtualChips}
            onClose={closePreview}
          />
          <RefusedSheet
            open={refusedShown}
            state={namesState}
            refused={refused}
            make={makeNamed}
            onClose={closeRefused}
          />
        </>
      ) : null}

      <ModelsSettingsSheet
        open={settingsOpen}
        onClose={closeSettings}
        listsReading={props.listsReading === true}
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

      {sheet ? (
        <VirtualModelSheet
          key={sheet.serial}
          open={sheet.open}
          request={sheet.request}
          draft={draft}
          reads={sheetReads}
          existing={existing}
          onlyVirtual={onlyVirtual}
          routesKnown={routesKnown === true}
          locked={locked}
          onCommit={props.onCommit}
          onClose={closeSheet}
          onDirty={props.onSheetDirty}
          onSaved={(name) => {
            // A virtual model made from the header shows in its own view; one made from a provider model's
            // row leaves that list where it is (its tab's count says where the name went).
            const shows = name !== null && (active === 'virtual' || !sheet.stay);
            if (shows && active !== 'virtual') goView('virtual');
            setFocusKey(shows && name !== null ? nameKey(name) : null);
          }}
        />
      ) : null}
    </>
  );
}

/** The DOM id of a name's card (its key may hold any character). */
const cardIdOf = (key: string) =>
  `pmx-name-${Array.from(key)
    .map((c) => (/[a-z0-9-]/.test(c) ? c : `_${c.codePointAt(0)!.toString(16)}`))
    .join('')}`;
