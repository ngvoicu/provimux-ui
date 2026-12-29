import { MODELS_PATH } from '../models/address';
import { isOpenRouterHost } from '../modelRoutes/logic';
import type { Account } from './accounts';

/**
 * Models showing what one account serves (design accounts-page.md, section 4): filtered to the account by its
 * auth index when the proxy reports routes (`?account=`); without them, to its login type or key family.
 * `tab`: the view it opens on, named when the sheet knows where the account's models are (Provider models,
 * while "Serve only virtual models" holds them back); without it Models lands on the view that holds them.
 */
export function modelsAddressOf(
  account: Account,
  routesKnown: boolean,
  view?: 'learned',
  tab?: 'provider'
): string {
  const params = new URLSearchParams();
  if (routesKnown && account.authIndexes.length) params.set('account', account.authIndexes[0]);
  else if (account.kind === 'sub') params.set('channel', account.loginType);
  else if (isOpenRouterHost(account.entry.host)) params.set('provider', 'openrouter');
  else params.set('family', account.entry.family);
  // Only the models the key learned by itself from its service's list (key-model-lists.md 7.2).
  if (view) params.set('view', view);
  if (tab) params.set('tab', tab);
  return `${MODELS_PATH}?${params.toString()}`;
}

/** Config field target used when an OAuth flow reports a missing configuration field. */
export function configFieldAddress(fieldId: string): string {
  return `/config?field=${encodeURIComponent(fieldId)}`;
}
