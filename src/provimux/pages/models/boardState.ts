/**
 * Pure interactive state transitions for `ModelsBoard`: held model selections across list refreshes,
 * virtual model sheet lifecycle, policy sheet visibility/auto-closing, post-save focus targeting,
 * and "Other models" fold pagination. Zero React coupling.
 */
import type {
  ProvimuxModelRoutesResponse,
  ProvimuxOtherModel,
  ProvimuxVirtualModelsResponse,
} from '../../api/types';
import type { AliasDraft } from '../aliases/types';
import type { ModelsView } from './address';
import { nameKey, type NameItem } from './catalog';
import { candidatesFor, type PickableModels } from './catalogEdits';
import type { OtherItem } from './onlyVirtualModelsAnswer';
import type { PolicyState } from './policyState';
import { seedPick, type PickSource, type SheetRequest } from './sheetForm';

/**
 * How long a sheet takes to slide out and return scroll/focus to the page: the Sheet's own 280 ms,
 * with a little to spare.
 */
export const SHEET_OUT_MS = 340;

/** How many "Other models" are drawn at once; the rest on "Show more". */
export const OTHER_PAGE = 60;

/** The DOM id of a name's card (its key may hold any character). */
export const cardIdOf = (key: string): string =>
  `pmx-name-${Array.from(key)
    .map((c) => (/[a-z0-9-]/.test(c) ? c : `_${c.codePointAt(0)!.toString(16)}`))
    .join('')}`;

// --- held model selections -----------------------------------------------------------------------

/**
 * Models held in place after a "Serve here" or Exclude press while this board stays mounted.
 * A model no account serves any more vanishes from refreshed reads; keeping its initial snapshot
 * preserves its row position, remembered accounts, release date, and filter matches so the same
 * switch can bring it back.
 */
export interface HeldModelsState {
  readonly cards: ReadonlyMap<string, NameItem>;
  readonly others: ReadonlyMap<string, OtherItem>;
}

export const EMPTY_HELD_MODELS: HeldModelsState = {
  cards: new Map(),
  others: new Map(),
};

/**
 * Capture a card snapshot once per model key. Already-held keys are never overwritten so later
 * presses on a ghost row keep the routes and metadata from before exclusion.
 */
export function holdModelCard(held: HeldModelsState, item: NameItem): HeldModelsState {
  if (held.cards.has(item.key)) return held;
  return { ...held, cards: new Map(held.cards).set(item.key, item) };
}

/**
 * Capture a "Not served" row snapshot once per model key. Already-held keys are never overwritten
 * so later refreshes keep the accounts offered before exclusion.
 */
export function holdOtherModel(held: HeldModelsState, item: OtherItem): HeldModelsState {
  if (held.others.has(item.key)) return held;
  return { ...held, others: new Map(held.others).set(item.key, item) };
}

// --- sheet, policy-sheet, fold & focus state machine ---------------------------------------------

export interface VirtualSheetSlot {
  readonly request: SheetRequest;
  /** Monotonic mount key: changes only when opening a new sheet request, never on list refresh. */
  readonly serial: number;
  readonly open: boolean;
  /** Opened from a provider model's row: once saved, the list stays where the owner is working. */
  readonly stay: boolean;
}

export interface BoardState {
  /** The virtual model sheet: what it was opened for. Stays mounted while sliding out (`open: false`). */
  readonly sheet: VirtualSheetSlot | null;
  /** Card key to scroll into view after the virtual model sheet finishes sliding out on Virtual models. */
  readonly focusKey: string | null;
  /** Last observed header "New virtual model" press count. */
  readonly createSeen: number;
  readonly previewOpen: boolean;
  readonly refusedOpen: boolean;
  readonly otherOpen: boolean;
  readonly otherLimit: number;
  readonly held: HeldModelsState;
}

export interface BoardStateInit {
  sheet?: SheetRequest;
  createAsked?: number;
  policySheet?: 'preview' | 'refused';
}

export function initialBoardState(init: BoardStateInit = {}): BoardState {
  return {
    sheet: init.sheet ? { request: init.sheet, serial: 0, open: true, stay: false } : null,
    focusKey: null,
    createSeen: init.createAsked ?? 0,
    previewOpen: init.policySheet === 'preview',
    refusedOpen: init.policySheet === 'refused',
    otherOpen: false,
    otherLimit: OTHER_PAGE,
    held: EMPTY_HELD_MODELS,
  };
}

export interface BoardSyncInput {
  createAsked: number;
  policy: PolicyState | null;
  namesAnswer: ProvimuxVirtualModelsResponse | null;
  onlyVirtual: boolean;
}

export type BoardEvent =
  | { type: 'open-sheet'; request: SheetRequest; stay?: boolean }
  | { type: 'close-sheet' }
  | { type: 'sheet-saved'; name: string | null; activeView: ModelsView | null }
  | { type: 'focus-applied' }
  | { type: 'open-preview' }
  | { type: 'close-preview' }
  | { type: 'open-refused' }
  | { type: 'close-refused' }
  | { type: 'set-other-open'; open: boolean }
  | { type: 'show-more-other' }
  | { type: 'hold-card'; item: NameItem }
  | { type: 'hold-other'; item: OtherItem }
  | ({ type: 'sync' } & BoardSyncInput);

function openVirtualSheet(state: BoardState, request: SheetRequest, stay: boolean): BoardState {
  return {
    ...state,
    focusKey: null,
    sheet: {
      request,
      serial: (state.sheet?.serial ?? 0) + 1,
      open: true,
      stay,
    },
  };
}

/**
 * Reconcile prop-driven triggers (`createAsked`) and policy-sheet validity (`previewOpen`,
 * `refusedOpen`) without disturbing an open virtual model sheet or held selections on list refresh.
 * Returns the exact same reference when nothing needs to change.
 */
export function syncBoardState(state: BoardState, input: BoardSyncInput): BoardState {
  let next = state;
  if (input.createAsked !== next.createSeen) {
    next = {
      ...openVirtualSheet(next, { mode: 'create' }, false),
      createSeen: input.createAsked,
    };
  }
  // A policy sheet whose reason is gone closes for good so it does not reappear the next time the
  // switch is toggled. While reads are still pending (`policy === null` / `namesAnswer === null`),
  // leave the open flag intact.
  if (next.previewOpen && input.policy !== null && !input.policy.previews) {
    next = { ...next, previewOpen: false };
  }
  if (next.refusedOpen && input.namesAnswer !== null && !input.onlyVirtual) {
    next = { ...next, refusedOpen: false };
  }
  return next;
}

export interface SheetSaveOutcome {
  /** Tab to switch to after saving, or null to remain on the current tab. */
  readonly nextView: ModelsView | null;
  /** Name key to scroll into view once the sheet slides out; null when staying put or removed. */
  readonly focusKey: string | null;
}

/**
 * Where the board goes after `VirtualModelSheet` confirms a save:
 * - Created/edited from header or on Virtual models: show Virtual models and focus the saved card.
 * - Opened from a provider model row (`stay: true`) while not on Virtual models: stay on the
 *   current list without jumping focus (the Virtual tab count shows where the model went).
 * - Virtual model removed (`name === null`): clear focus and remain on the current view.
 */
export function sheetSaveOutcome(
  sheet: VirtualSheetSlot | null,
  name: string | null,
  activeView: ModelsView | null
): SheetSaveOutcome {
  const stay = sheet?.stay === true;
  const shows = name !== null && (activeView === 'virtual' || !stay);
  return {
    nextView: shows && activeView !== 'virtual' ? 'virtual' : null,
    focusKey: shows && name !== null ? nameKey(name) : null,
  };
}

/** One pure transition of `ModelsBoard` local state. Returns `state` unchanged on no-ops. */
export function boardStep(state: BoardState, event: BoardEvent): BoardState {
  switch (event.type) {
    case 'open-sheet':
      return openVirtualSheet(state, event.request, event.stay === true);
    case 'close-sheet':
      if (!state.sheet || !state.sheet.open) return state;
      return { ...state, sheet: { ...state.sheet, open: false } };
    case 'sheet-saved': {
      const { focusKey } = sheetSaveOutcome(state.sheet, event.name, event.activeView);
      return state.focusKey === focusKey ? state : { ...state, focusKey };
    }
    case 'focus-applied':
      return state.focusKey === null ? state : { ...state, focusKey: null };
    case 'open-preview':
      return state.previewOpen ? state : { ...state, previewOpen: true };
    case 'close-preview':
      return state.previewOpen ? { ...state, previewOpen: false } : state;
    case 'open-refused':
      return state.refusedOpen ? state : { ...state, refusedOpen: true };
    case 'close-refused':
      return state.refusedOpen ? { ...state, refusedOpen: false } : state;
    case 'set-other-open':
      return state.otherOpen === event.open ? state : { ...state, otherOpen: event.open };
    case 'show-more-other':
      return { ...state, otherLimit: state.otherLimit + OTHER_PAGE };
    case 'hold-card': {
      const held = holdModelCard(state.held, event.item);
      return held === state.held ? state : { ...state, held };
    }
    case 'hold-other': {
      const held = holdOtherModel(state.held, event.item);
      return held === state.held ? state : { ...state, held };
    }
    case 'sync':
      return syncBoardState(state, event);
  }
}

export interface PolicySheetVisibility {
  readonly previewShown: boolean;
  readonly refusedShown: boolean;
}

/** Effective open flags for the policy sheets: only shown while their precondition holds. */
export function policySheetVisibility(
  state: Pick<BoardState, 'previewOpen' | 'refusedOpen'>,
  policy: PolicyState | null,
  onlyVirtual: boolean
): PolicySheetVisibility {
  return {
    previewShown: state.previewOpen && policy?.previews === true,
    refusedShown: state.refusedOpen && onlyVirtual,
  };
}

export interface FocusScrollPlan {
  readonly key: string;
  readonly cardId: string;
}

/**
 * Whether the board should schedule a post-sheet scroll to a newly saved virtual model's card:
 * only when a focus key is pending, the sheet has closed, and Virtual models is the active view.
 */
export function pendingFocusScroll(
  state: Pick<BoardState, 'focusKey' | 'sheet'>,
  activeView: ModelsView | null
): FocusScrollPlan | null {
  if (!state.focusKey || state.sheet?.open === true || activeView !== 'virtual') return null;
  return { key: state.focusKey, cardId: cardIdOf(state.focusKey) };
}

// --- virtual model sheet open requests -----------------------------------------------------------

/**
 * Build the `create` sheet request for "Make a virtual model" on a model: pre-ticks the first
 * eligible source, or falls back to searching for the model name when no source can be ticked so
 * the picker explains why.
 */
export function createSheetRequestForModel(input: {
  name: string;
  sources: readonly PickSource[];
  draft: AliasDraft;
  routes: ProvimuxModelRoutesResponse | null;
  others: readonly ProvimuxOtherModel[] | null;
  pickable: PickableModels;
  offered: PickableModels;
}): SheetRequest {
  const pick = seedPick(
    candidatesFor(input.draft, input.routes, '', input.others, input.pickable, input.offered),
    input.sources
  );
  return { mode: 'create', ...(pick ? { picks: [pick] } : { query: input.name }) };
}

/** Active (non-off) sources of a name card for seeding a new virtual model. */
export function cardPickSources(item: NameItem): PickSource[] {
  return item.lines
    .filter((line) => !line.off)
    .map((line) => ({ entryId: line.entryId, upstream: line.upstream }));
}

/** Sheet request and stay-on-view flag for editing a card (virtual models move, provider models stay). */
export function editSheetOpenArgs(item: NameItem): { request: SheetRequest; stay: boolean } {
  return {
    request: { mode: 'edit', key: item.key, name: item.name },
    stay: !item.virtual,
  };
}

/** Sheet request when promoting a refused model name into a new virtual model. */
export function refusedSheetCreateRequest(other: Pick<OtherItem, 'name'>): SheetRequest {
  return { mode: 'create', name: other.name };
}
