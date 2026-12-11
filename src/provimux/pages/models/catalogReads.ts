import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import type {
  ProvimuxModelListsResponse,
  ProvimuxModelRoute,
  ProvimuxModelRoutesResponse,
  ProvimuxModelUsage,
} from '../../api/types';
import { nameKey as aliasKey } from '../aliases/collisions';
import type { AliasEntry, ServedNames, ServedRoute } from '../aliases/types';
import { nameKey, type ModelDetail } from './catalog';

/**
 * 30 days of requests per name. With `requested_models`, the names tools sent: a virtual model's
 * requests under its name, a prefixed name with its prefix; the days before its `from` (recorded before the
 * gateway kept names) count by the model that answered, as all of them did before. Without it, the rows by model.
 */
export function usageByName(answer: ProvimuxModelUsage | null): Record<string, number> | null {
  if (!answer) return null;
  const usage: Record<string, number> = {};
  const add = (model: string | undefined, requests: number) => {
    if (!model || model === '~other') return;
    const key = nameKey(model);
    usage[key] = (usage[key] ?? 0) + requests;
  };
  const requested = answer.requested_models;
  if (requested && requested.from !== null) {
    for (const entry of requested.models) add(entry.model, entry.requests);
    for (const row of answer.before?.rows ?? []) add(row.model, row.requests);
    return usage;
  }
  const breakdown = answer.breakdowns.find((b) => b.by.length === 1 && b.by[0] === 'model');
  if (!breakdown) return null;
  for (const row of breakdown.rows) add(row.model, row.requests);
  return usage;
}

/** From the Model lists answers asked per login (`?auth_index=`), each login's models with their sources. */
export function detailsByLogin(
  answers: readonly ProvimuxModelListsResponse[]
): Record<string, Record<string, ModelDetail>> {
  const details: Record<string, Record<string, ModelDetail>> = {};
  for (const answer of answers) {
    for (const login of answer.logins) {
      if (!login.auth_index || !login.models) continue;
      const models: Record<string, ModelDetail> = {};
      for (const model of login.models) {
        models[model.id] = {
          learned: model.learned,
          context: model.sources.context,
          output: model.sources.output,
          reasoning: model.sources.reasoning_levels,
        };
      }
      details[login.auth_index] = models;
    }
  }
  return details;
}

/** The logins whose models to ask for, with what identifies their list's state (asked again when it changes). */
export const loginsToDetail = (lists: ProvimuxModelListsResponse | null) =>
  (lists?.logins ?? [])
    .filter((login) => login.auth_index && !login.disabled)
    .map((login) => ({
      authIndex: login.auth_index!,
      version: `${login.auth_index}|${login.source}|${login.live.fetched_at ?? ''}|${login.registered_models ?? ''}|${lists?.readings.state ?? ''}|${lists?.readings.dataset_version ?? ''}`,
    }));

/** The served names in the shape the name check of the data layer takes (aliases-page.md 4.4). */
export function servedOf(routes: ProvimuxModelRoutesResponse | null): ServedNames {
  if (!routes) return { known: false, byName: {} };
  const byName: Record<string, ServedRoute[]> = {};
  for (const model of routes.models) {
    // Keyed as the collision check keys names (without case): it is the check's input.
    const key = aliasKey(model.id);
    byName[key] = [
      ...(byName[key] ?? []),
      ...model.routes.map((route): ServedRoute => ({
        authIndex: route.auth_index,
        kind: route.kind === 'oauth' ? 'oauth' : route.kind === 'apikey' ? 'apikey' : null,
        provider: route.provider,
        host: route.host,
      })),
    ];
  }
  return { known: true, byName };
}

/** The page's entry a served route belongs to: the API key by its auth index, the login type by provider. */
export function entryOfRoute(
  route: Pick<ProvimuxModelRoute, 'kind' | 'auth_index' | 'provider'>,
  entries: readonly AliasEntry[]
): AliasEntry | null {
  if (route.kind === 'apikey') {
    if (!route.auth_index) return null;
    return (
      entries.find(
        (entry) => entry.store === 'api-key' && entry.authIndexes.includes(route.auth_index!)
      ) ?? null
    );
  }
  if (route.kind === 'oauth') {
    const channel = normalizeOAuthProviderKey(route.provider);
    return entries.find((entry) => entry.store === 'login' && entry.channel === channel) ?? null;
  }
  return null;
}

/** The provider id of an entry, as the proxy's routes carry it. */
export function providerOfEntry(entry: AliasEntry): string {
  if (entry.store === 'login') return entry.channel;
  if (entry.family === 'openai-compatibility') return `openai-compatible-${entry.groupName ?? ''}`;
  return entry.family;
}
