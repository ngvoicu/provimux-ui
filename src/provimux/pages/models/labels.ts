/** How the Models page names providers and sources, with the console's own labels. */
import type { TFunction } from 'i18next';
import { getTypeLabel } from '@/features/authFiles/constants';
import { familyLabel } from '../aliases/labels';
import type { AliasEntry } from '../aliases/types';
import { compatibleEntryOf, isOpenRouterHost } from '../modelRoutes/logic';
import type { RouteLine } from './catalog';
import type { Candidate } from './catalogEdits';

export const BLOCKED_TEXT: Record<NonNullable<Candidate['blocked']>, string> = {
  'in-name': 'provimux.models.pick_in_name',
  'own-name': 'provimux.models.pick_own_name',
  taken: 'provimux.models.pick_taken',
  prefixed: 'provimux.models.pick_prefixed',
};

/** "Claude", "OpenRouter", "lab": a provider as the routes carry it. */
export function providerName(t: TFunction, provider: string, host: string | null): string {
  if (isOpenRouterHost(host)) return 'OpenRouter';
  const entry = compatibleEntryOf(provider);
  if (entry !== null) return entry;
  return getTypeLabel(t, provider);
}

/** "Claude subscription", "Claude API key · api.example", "OpenRouter": where a model comes from. */
export function sourceName(t: TFunction, entry: AliasEntry): string {
  if (entry.store === 'login') {
    return t('provimux.models.source_login', { name: getTypeLabel(t, entry.channel) });
  }
  if (isOpenRouterHost(entry.host)) return 'OpenRouter';
  if (entry.family === 'openai-compatibility') return entry.groupName ?? entry.host ?? '?';
  const name = t('provimux.models.source_key', { name: familyLabel(t, entry.family) });
  const detail = entry.host ?? entry.keyPreview;
  return detail ? `${name} · ${detail}` : name;
}

/** The sentence a line's issue, or its state, reads as; null when there is nothing to say. */
export function lineSentence(t: TFunction, line: RouteLine, routesKnown: boolean): string | null {
  if (line.state === 'removed') return null;
  if (line.off) return t('provimux.models.line_off');
  switch (line.issue) {
    case 'incomplete':
      return t('provimux.models.issue_incomplete');
    case 'same-as-name':
      return t('provimux.models.issue_same_as_name');
    case 'duplicate':
      return t('provimux.models.issue_duplicate', {
        source: t('provimux.models.source_login', {
          name: providerName(t, line.provider, line.host),
        }),
      });
    case 'shadowed':
      return t('provimux.models.issue_shadowed');
    default:
      break;
  }
  if (line.state === 'idle' && routesKnown) return t('provimux.models.line_not_served');
  return null;
}
