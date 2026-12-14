/**
 * The Models page's one list (design models-page.md): every name a client can send, with the routes that
 * serve it in the order they are tried. Built from four reads, none of which it changes:
 *
 * - the configuration's draft (the Aliases data layer: `src/provimux/pages/aliases/`), which says which
 *   routes come from a row of the configuration, what is not saved yet, and what the proxy will ignore;
 * - `/provimux/model-routes`, every name the proxy serves now, each route with its priority and cooldown;
 * - `/provimux/model-lists`, each login's list source and age;
 * - `/provimux/savings` for 30 days, which names were used (by the name tools sent, where the gateway says).
 *
 * Without Provimux's endpoints the list holds the configuration's names only, with no order. Pure.
 */
import type {
  ProvimuxFieldSource,
  ProvimuxLimits,
  ProvimuxModelListLogin,
  ProvimuxModelListsResponse,
  ProvimuxModelRoutesResponse,
  ProvimuxRecordedCooldown,
} from '../../api/types';
import { clientNames } from '../aliases/collisions';
import type { AliasDraft, AliasEntry, AliasRow, AliasState, RowIssue } from '../aliases/types';
import type { Access } from '../modelRoutes/logic';
import type { OverlapOrder } from '../keyLists/keyLists';

/**
 * A model name on this page, as the gateway compares names: trimmed, nothing else. `GPT-5.5`
 * and `gpt-5.5` are two names: the gateway lists, counts, serves and refuses them apart, so the page shows them
 * apart. The alias pages' collision check folds case (`aliasKey`): upstream resolves aliases without regard to it.
 */
export const nameKey = (name: string): string => name.trim();

// --- the lines -------------------------------------------------------------------------------------

/**
 * A route line's state:
 * - `live`: the proxy serves it now, as the configuration says;
 * - `new`: a row of the draft, not saved yet;
 * - `changed`: the proxy serves it now; the draft changes its row (an option, or the name moves away);
 * - `removed`: the proxy serves it now; the draft takes it out of this name;
 * - `idle`: a row of the configuration that the proxy does not serve under this name (it ignores the
 *   row, the key is turned off, or the proxy does not say what it serves).
 */
export type LineState = 'live' | 'new' | 'changed' | 'removed' | 'idle';

export interface RouteLine {
  /** Unique among the lines of one name. */
  key: string;
  /** The configuration row behind the line; null for a route the proxy serves without one (built in). */
  rowId: string | null;
  /** The row's alias before the gateway adds the key's prefix. Exclusions match this spelling. */
  alias: string | null;
  /** The page's entry for the route (an API key, or a login type); null when the page has none. */
  entryId: string | null;
  access: Access;
  /** The provider id, as Model routes and Auth Files name it: `claude`, `openai-compatible-openrouter`. */
  provider: string;
  host: string | null;
  /** The login's account (e-mail) or the key's host; null when not known. */
  account: string | null;
  /**
   * Which key of an OpenAI-compatible entry with several keys the route is (its masked key): the entry's routes
   * otherwise read the same. null for every other route.
   */
  keyName: string | null;
  /** A login's file name on Auth Files, to open it there. */
  loginFile: string | null;
  authIndex: string | null;
  /** The model the route sends upstream. */
  upstream: string;
  /** The priority the route is tried with: the proxy's, or for an API key the draft's. null: not known. */
  priority: number | null;
  /** The draft changes this API key's priority. */
  priorityEdited: boolean;
  /**
   * A limit of the model behind the route is estimated: the login's own list offers the model and the
   * built-in list does not have it yet ('new'), or no list states its context or output ('default').
   */
  estimated: 'new' | 'default' | null;
  /** Where the login's list says each limit of the model comes from; null when not known (or an API key). */
  detail: ModelDetail | null;
  /** The reasoning levels the route offers, as the proxy reports them; null when not reported. */
  reasoning: string[] | null;
  /** 1-based: routes of rank 1 are tried first. null: not tried, or not known. */
  rank: number | null;
  /** Another tried route of the name has the same priority: the routing strategy chooses between them. */
  sharesRank: boolean;
  cooldown: ProvimuxRecordedCooldown | null;
  /** A login's model list, as Model lists reports it. */
  list: ProvimuxModelListLogin | null;
  state: LineState;
  /** The row's issue (design aliases-page.md 3.5); undefined when it has none. */
  issue: RowIssue | undefined;
  /** The API key is turned off. */
  off: boolean;
  /**
   * An API key serves it because its service's list names it, and no row of its settings does: it learned it
   * by itself (key-model-lists.md 3.1). `upstream` is then the id as the service lists it.
   */
  learned: boolean;
  /**
   * Another model of a pool (two rows of one OpenAI-compatible entry under one name): the key of the route line
   * it takes turns with. The proxy reports one route per key for the pool; the line's own row is the second
   * model. It has no rank of its own and is drawn on that route's line. null for every other line.
   */
  poolOf: string | null;
}

export type NameProblem =
  /** A row of the name is ignored by the proxy (no model or no name, equal to the model, repeated). */
  | 'ignored'
  /** A key never answers a row: an earlier row of the key has the name. */
  | 'shadowed'
  /** One service answers the name with different models. */
  | 'mixed';

export interface NameItem {
  /** `nameKey`: trimmed, exactly as written. */
  key: string;
  /** As the proxy lists it, or as typed. */
  name: string;
  /**
   * A virtual model configured by the owner: an alias row of the configuration (in the read or the draft)
   * gives it, or `models.only-virtual-models.keep` lists it.
   */
  virtual: boolean;
  /** An alias row of the configuration (in the read or the draft) gives it: it can be renamed and removed. */
  aliased: boolean;
  /** `models.only-virtual-models.keep` lists it: kept under its own name. */
  kept: boolean;
  lines: RouteLine[];
  /**
   * How many accounts Provimux can send a request for this name to, or will once saved (design models-page.md
   * 2): of the lines tried, those it serves now (a row it does not serve is left out, where it says what it
   * serves), each account once, as Accounts counts them (a login; an API key; an OpenAI-compatible entry
   * with all its keys). Another name for the same model has accounts of its own.
   */
  accounts: number;
  problems: NameProblem[];
  /** The draft changes something of this name. */
  edited: boolean;
  /** Every configuration row of the name is new: a name made on this page, not saved yet. */
  fresh: boolean;
  /** Requests in the last 30 days; null when not known. */
  requests: number | null;
  /** When its provider released the model, a day or a month as the gateway states it; null when it states none. */
  released: string | null;
  /** What clients are told of the model's context and output: providers.dev's values for the entries its routes
   *  name (model-routes), never a login's list. */
  limits: ProvimuxLimits | null;
  /** A key serves it because it learned it from its service's list. */
  learned: boolean;
  /**
   * A key learned it and a subscription serves it too (both tried): who is tried first between that key and the
   * subscription. null: no such overlap. `paysPerToken(paid)` is the case the owner wants to see.
   */
  paid: OverlapOrder | null;
}

/** Where a login's model list says the values it sends a model's requests with come from (model-lists.md 13.6): its
 *  own list, the built-in list, or neither (null: a default). Used for requests sent upstream, never the model's
 *  limits. */
export interface ModelDetail {
  /** The login's own list has the model and the built-in list does not, yet. */
  learned: boolean;
  context: ProvimuxFieldSource;
  output: ProvimuxFieldSource;
  reasoning: ProvimuxFieldSource;
}

export interface CatalogInput {
  draft: AliasDraft;
  /** null: the proxy does not report its routes (no Provimux endpoint, or not read yet). */
  routes: ProvimuxModelRoutesResponse | null;
  lists: ProvimuxModelListsResponse | null;
  /** Requests per `nameKey`; null when not known. */
  usage: Record<string, number> | null;
  /** The server's now, for cooldowns. */
  nowMs: number;
  /** Per login (auth index), its models by id, with where each limit comes from (Model lists per login). */
  details?: Record<string, Record<string, ModelDetail>>;
  /** Names the gateway counts as his besides alias rows; absent on a gateway without the setting. */
  setNames?: SetNames;
}

/**
 * Virtual models configured without an alias row, by `nameKey`: models kept under their own name
 * (`models.only-virtual-models.keep`).
 */
export interface SetNames {
  kept: ReadonlySet<string>;
  /** Each name as written, for a kept model no account offers (it has no route to take a spelling from). */
  spelled: ReadonlyMap<string, string>;
}

/** The row's client names, compared as names are (trimmed, exactly). */
export const namesOf = (row: AliasRow, entry: AliasEntry, state: Pick<AliasState, 'forceModelPrefix'>) =>
  row.upstream.trim() || row.alias?.trim()
    ? clientNames(row, entry, state.forceModelPrefix).map(nameKey).filter(Boolean)
    : [];
