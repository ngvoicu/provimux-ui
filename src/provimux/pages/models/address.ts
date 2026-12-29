import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import { initialModelsFilter, type ModelsFilter } from './catalogFilter';

export const MODELS_PATH = '/provimux/models';

/**
 * Where an old page's address leads on the Models page, its filter kept: Aliases (`?store`, `?family`,
 * `?channel`), the old login alias editor (`?provider=<login type>`), and Model routes (`?provider=<id>`). The
 * two alias pages listed virtual models, so their addresses name that view; Model routes listed every model
 * served, and lands like any other link.
 */
export function modelsAddressFor(pathname: string, search: string): string {
  const from = new URLSearchParams(search);
  const to = new URLSearchParams();
  if (pathname === '/auth-files/oauth-model-alias') {
    to.set('tab', 'virtual');
    const channel = normalizeOAuthProviderKey(from.get('provider') ?? '');
    if (channel) to.set('channel', channel);
    else to.set('store', 'login');
  } else if (pathname === '/provimux/aliases') {
    to.set('tab', 'virtual');
    for (const key of ['store', 'family', 'channel']) {
      const value = from.get(key)?.trim();
      if (value) to.set(key, value);
    }
  } else if (pathname === '/provimux/model-routes') {
    const provider = from.get('provider')?.trim();
    if (provider) to.set('provider', provider);
  }
  const query = to.toString();
  return query ? `${MODELS_PATH}?${query}` : MODELS_PATH;
}

/**
 * The page's three views (`?tab=`): every model an account offers under its own name, the names the owner set
 * or keeps, and the models accounts never serve.
 */
export type ModelsView = 'provider' | 'virtual' | 'excluded';

/**
 * The views in the order of their tabs. Wherever the page chooses a view by itself it takes the first that
 * fits: a bare address opens the first one, and a link without a view tries them in this order.
 */
export const MODELS_VIEWS: readonly ModelsView[] = ['provider', 'virtual', 'excluded'];

/** How many rows each view lists under the page's search and filters. */
export type ViewCounts = Record<ModelsView, number>;

/** The view an address names (`?tab=virtual`, `provider`, `excluded`); null when it names none. */
export function explicitViewOf(params: URLSearchParams): ModelsView | null {
  const tab = params.get('tab');
  return MODELS_VIEWS.find((view) => view === tab) ?? null;
}

/** The address narrows the list: a search, an account or a kind of account, or one of the "Show" views. */
function narrows(params: URLSearchParams): boolean {
  const filter = initialModelsFilter(params);
  return filter.query !== '' || filter.provider !== 'all' || filter.view !== 'all';
}

/**
 * The address alone does not say which view to open: it has no `tab`, and it narrows the list, so the view is
 * the first one that holds a match, known once the page's reads have answered.
 */
export const landingWaits = (params: URLSearchParams): boolean =>
  explicitViewOf(params) === null && narrows(params);

/**
 * The view the page opens on (design models-page.md, the three views):
 * - a `tab` in the address always wins;
 * - a bare address opens the first view, Provider models, whatever "Serve only virtual models" says;
 * - any other address (`?account=`, `?family=`, `?provider=`, `?channel=`, `?store=`, `?view=`, `?q=`, and the
 *   old Model routes address, which becomes one of these) opens the first view that holds a match, in the
 *   tabs' order. An account whose every model is behind a virtual model opens Virtual models.
 *
 * `counts` is null until the reads that decide them have answered: the answer is then the view to wait on,
 * which is also where a link with no match anywhere stays.
 */
export function landingView(params: URLSearchParams, counts: ViewCounts | null): ModelsView {
  const explicit = explicitViewOf(params);
  if (explicit) return explicit;
  if (!counts || !narrows(params)) return MODELS_VIEWS[0];
  return MODELS_VIEWS.find((view) => counts[view] > 0) ?? MODELS_VIEWS[0];
}

/** Replace all spellings of the filters, including an excluded mark's search, keeping the tab and settings. */
export function filterAddress(
  current: URLSearchParams,
  { query, provider, view }: ModelsFilter
): URLSearchParams {
  const params = new URLSearchParams(current);
  for (const key of ['account', 'family', 'provider', 'channel', 'store', 'view', 'q', 'model']) {
    params.delete(key);
  }
  if (query.trim()) params.set('q', query.trim());
  if (view !== 'all') params.set('view', view);
  if (provider === 'logins') params.set('store', 'login');
  else if (provider === 'keys') params.set('store', 'api-key');
  else if (provider === 'openrouter') params.set('provider', provider);
  else if (provider.startsWith('account:'))
    params.set('account', provider.slice('account:'.length));
  else if (provider.startsWith('login:')) params.set('channel', provider.slice('login:'.length));
  else if (provider.startsWith('family:')) params.set('family', provider.slice('family:'.length));
  else if (provider.startsWith('id:')) params.set('provider', provider.slice('id:'.length));
  return params;
}

/**
 * The address after a press that changes the view: the view named, every other parameter as it was, so a
 * reload opens the same view under the same link. With `model` (a name's "excluded" mark) it is that mark's own
 * link: Excluded, searched for that model alone. Leaving such a link for another view keeps its search, which
 * the page still shows: the model becomes the address's `q` (unless it has one, which is the search shown).
 */
export function viewAddress(
  current: URLSearchParams,
  view: ModelsView,
  model?: string
): URLSearchParams {
  if (view === 'excluded' && model?.trim()) {
    return new URLSearchParams({ tab: 'excluded', model: model.trim() });
  }
  const params = new URLSearchParams(current);
  const searched = params.get('model')?.trim();
  params.delete('model');
  if (searched && !params.get('q')?.trim()) params.set('q', searched);
  params.set('tab', view);
  return params;
}

/**
 * The part of the page's settings a link opens them on (`?settings=lists`: the live model lists, where
 * Accounts sends "The switch is on Models, under its settings").
 */
export type ModelsSettingsPart = 'lists';

/** The settings an address opens the page with; null when it names none. */
export function settingsOf(params: URLSearchParams): ModelsSettingsPart | null {
  return params.get('settings') === 'lists' ? 'lists' : null;
}

/** Models on Provider models: the System page's "every model your accounts serve" (proposal 4). */
export const MODELS_PROVIDER_ADDRESS = `${MODELS_PATH}?tab=provider`;

/**
 * Models on Virtual models: where a link about virtual models leads (a provider form's "N virtual models", a
 * name Routing found to be one), since a link without a view opens Provider models first.
 */
export const MODELS_VIRTUAL_ADDRESS = `${MODELS_PATH}?tab=virtual`;

/** Models, with its settings open on the live model lists. */
export const MODELS_LISTS_SETTINGS_ADDRESS = `${MODELS_PATH}?settings=lists`;

/**
 * The address once the settings are closed: everything else as it was, so a reload does not open them again.
 */
export function withoutSettings(current: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(current);
  params.delete('settings');
  return params;
}

/** Models' excluded models, searched for one model (its name, or a pattern that takes it out). */
export function excludedAddress(model?: string): string {
  const params = new URLSearchParams({ tab: 'excluded' });
  if (model?.trim()) params.set('model', model.trim());
  return `${MODELS_PATH}?${params.toString()}`;
}
