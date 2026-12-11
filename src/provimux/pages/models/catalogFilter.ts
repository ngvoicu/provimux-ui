import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import type { ProvimuxModelRoutesResponse } from '../../api/types';
import type { AliasEntry } from '../aliases/types';
import { isOpenRouterHost } from '../modelRoutes/logic';
import { paysPerToken } from '../keyLists/keyLists';
import type { NameItem, RouteLine } from './catalog';

/** The name's paid overlap is one the owner should see: the key is tried first, or shares the requests. */
export const paysWhileSubscribed = (item: NameItem): boolean =>
  item.paid !== null && paysPerToken(item.paid);

// --- sections, filter, summary ----------------------------------------------------------------------

export type Section = 'virtual' | 'used' | 'rest';

/**
 * Where a name stands: virtual models first, then provider models used in the last 30 days, then every other
 * model. A virtual model with an edit not saved counts as virtual while it lasts.
 */
export const sectionOf = (item: NameItem): Section =>
  item.virtual || item.fresh ? 'virtual' : (item.requests ?? 0) > 0 ? 'used' : 'rest';

const byRequestsThenName = (a: NameItem, b: NameItem) =>
  (b.requests ?? 0) - (a.requests ?? 0) || a.name.localeCompare(b.name);

/** The names of each section, in their order: unsaved virtual models first, then by use, then by name. */
export function sections(items: readonly NameItem[]): Record<Section, NameItem[]> {
  const out: Record<Section, NameItem[]> = { virtual: [], used: [], rest: [] };
  for (const item of items) out[sectionOf(item)].push(item);
  out.virtual.sort((a, b) => Number(b.fresh) - Number(a.fresh) || byRequestsThenName(a, b));
  out.used.sort(byRequestsThenName);
  out.rest.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** `learned`: a key learned the name from its service's list; `paid`: that, and a subscription serves it too. */
export type NameView = 'all' | 'several' | 'cooling' | 'problems' | 'learned' | 'paid';

export interface ModelsFilter {
  query: string;
  /**
   * 'all', `login:<channel>`, `family:<family>`, `openrouter`, `id:<provider id>`, or `account:<auth index>`
   * (one account: a login, or an API key; any index of an OpenAI-compatible entry names the entry).
   */
  provider: string;
  view: NameView;
}

export const EMPTY_MODELS_FILTER: ModelsFilter = { query: '', provider: 'all', view: 'all' };

const FAMILIES = [
  'gemini',
  'interactions',
  'codex',
  'claude',
  'xai',
  'meta',
  'vertex',
  'openai-compatibility',
];

/**
 * The filter the page opens with, from its own parameters and the old pages' addresses (redirected here):
 * `?q=`, `?view=`, `?account=` (Accounts' link: one account, by its auth index), `?provider=` (Model routes:
 * a provider id, or `openrouter`), `?family=` (the provider forms' link), `?channel=` and `?store=` (the old
 * login alias address). The search is the page's one search, so `?model=` (an excluded mark's link,
 * `?tab=excluded&model=`) fills it too when there is no `?q=`.
 */
export function initialModelsFilter(params: URLSearchParams): ModelsFilter {
  const filter: ModelsFilter = {
    ...EMPTY_MODELS_FILTER,
    query: params.get('q')?.trim() || params.get('model')?.trim() || '',
  };
  const view = params.get('view');
  if (
    view === 'several' ||
    view === 'cooling' ||
    view === 'problems' ||
    view === 'learned' ||
    view === 'paid'
  ) {
    filter.view = view;
  }
  const account = params.get('account')?.trim() ?? '';
  const channel = normalizeOAuthProviderKey(params.get('channel') ?? '');
  const family = params.get('family')?.trim() ?? '';
  const provider = params.get('provider')?.trim() ?? '';
  if (account) filter.provider = `account:${account}`;
  else if (channel) filter.provider = `login:${channel}`;
  else if (FAMILIES.includes(family)) filter.provider = `family:${family}`;
  else if (provider === 'openrouter') filter.provider = 'openrouter';
  else if (provider) filter.provider = `id:${provider}`;
  else if (params.get('store') === 'login') filter.provider = 'logins';
  else if (params.get('store') === 'api-key') filter.provider = 'keys';
  return filter;
}

/**
 * The name of the account an `account:<auth index>` filter names: a login's e-mail (its label, else its
 * file), an API key's host or entry name; the index itself when nothing names it.
 */
export function accountNameOf(
  routes: ProvimuxModelRoutesResponse | null,
  entries: readonly AliasEntry[],
  index: string
): string {
  for (const model of routes?.models ?? []) {
    for (const route of model.routes) {
      if (route.auth_index !== index) continue;
      const name = route.login.email || route.login.label || route.host || route.login.name;
      if (name) return name;
    }
  }
  const entry = entries.find((e) => e.store === 'api-key' && e.authIndexes.includes(index));
  if (entry?.store === 'api-key') return entry.host ?? entry.groupName ?? index;
  return index;
}

/** The filter keys a line answers to. */
export function lineProviderKeys(
  line: Pick<RouteLine, 'provider' | 'access' | 'entryId' | 'authIndex' | 'host'>,
  entries: readonly AliasEntry[]
): string[] {
  const keys = [`id:${line.provider}`, line.access === 'sub' ? 'logins' : 'keys'];
  const entry = line.entryId ? entries.find((e) => e.id === line.entryId) : undefined;
  if (line.authIndex) keys.push(`account:${line.authIndex}`);
  // An OpenAI-compatible entry is one account with several keys: any of its indexes names all its lines.
  if (entry?.store === 'api-key' && entry.keyIndex === null) {
    for (const index of entry.authIndexes) keys.push(`account:${index}`);
  }
  if (entry?.store === 'login') keys.push(`login:${entry.channel}`);
  else if (entry?.store === 'api-key') keys.push(`family:${entry.family}`);
  else if (line.access === 'sub') keys.push(`login:${normalizeOAuthProviderKey(line.provider)}`);
  if (isOpenRouterHost(line.host)) keys.push('openrouter');
  return keys;
}

const coolingNow = (item: NameItem) => item.lines.some((line) => line.cooldown !== null);

/** Whether a name passes the filter. A name with an edit not saved always does, so it never vanishes. */
export function matches(
  item: NameItem,
  filter: ModelsFilter,
  entries: readonly AliasEntry[]
): boolean {
  if (filter.view === 'several' && item.accounts < 2) return false;
  if (filter.view === 'cooling' && !coolingNow(item)) return false;
  if (filter.view === 'problems' && item.problems.length === 0) return false;
  if (filter.view === 'learned' && !item.learned) return false;
  if (filter.view === 'paid' && !paysWhileSubscribed(item)) return false;
  if (
    filter.provider !== 'all' &&
    !item.lines.some((line) => lineProviderKeys(line, entries).includes(filter.provider))
  ) {
    return false;
  }
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [
    item.name,
    ...item.lines.flatMap((line) => [line.upstream, line.provider, line.account, line.host]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

export interface NamesSummary {
  names: number;
  virtual: number;
  /** Names Provimux can send to more than one account. */
  several: number;
  cooling: number;
  problems: number;
  /** Names a key learned from its service's list. */
  learned: number;
  /** Of them, those a subscription serves too while the key is tried first or shares the requests. */
  paid: number;
}

export function summarizeNames(items: readonly NameItem[]): NamesSummary {
  return {
    names: items.length,
    virtual: items.filter((item) => sectionOf(item) === 'virtual').length,
    several: items.filter((item) => item.accounts > 1).length,
    cooling: items.filter(coolingNow).length,
    problems: items.filter((item) => item.problems.length > 0).length,
    learned: items.filter((item) => item.learned).length,
    paid: items.filter(paysWhileSubscribed).length,
  };
}
