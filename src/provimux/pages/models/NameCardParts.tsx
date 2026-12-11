import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle } from '@/components/ui/icons';
import { IconExcluded } from '../../components/ProvimuxIcons';
import type { Exclusion } from '../excluded/exclusions';
import { placeInline } from '../excluded/labels';
import { setKeyPriority } from '../aliases/priority';
import { formatTokens, isOpenRouterHost } from '../modelRoutes/logic';
import { accountsAddressOfKeyLists } from '../shared/accountsLink';
import type { NameItem, RouteLine } from './catalog';
import type { Commit } from './commit';
import { excludedAddress } from './address';
import { providerName } from './labels';
import styles from './ModelsPage.module.scss';

/**
 * "Excluded in 2 places": the places that never serve this name, as a link to them on Excluded models. A
 * click switches the page's view (`onShow`); the address stays for a new tab or a copied link.
 */
export function ExcludedMark({
  name,
  in: exclusions,
  onShow,
}: {
  name: string;
  in: readonly Exclusion[];
  onShow?: (model: string) => void;
}) {
  const { t } = useTranslation();
  const places = new Map(exclusions.map((exclusion) => [exclusion.place.id, exclusion.place]));
  const where = [...places.values()].map((place) => placeInline(t, place)).join('; ');
  return (
    <Link
      to={excludedAddress(name)}
      onClick={(event) => {
        if (!onShow || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
          return;
        event.preventDefault();
        onShow(name);
      }}
      className={`${styles.tag} ${styles.tagLink}`}
      data-tone="excluded"
      title={t('provimux.models.excluded_mark_title', { places: where })}
    >
      <IconExcluded size={12} />
      {t('provimux.models.excluded_mark', { count: places.size })}
    </Link>
  );
}

/**
 * A name's details, shown on request: what clients are told about the model's size (context and output),
 * providers.dev's values for the entries its routes name, and its reasoning levels. A login's own list and the
 * built-in list only shape the requests sent upstream (the route's tag says so); they are never shown here.
 */
export function NameDetails({ id, item }: { id?: string; item: NameItem }) {
  const { t, i18n } = useTranslation();
  const size = (value: number | null | undefined) =>
    value ? (
      <>
        <span
          title={t('provimux.routes.tokens_exact', { value: value.toLocaleString(i18n.language) })}
        >
          {formatTokens(value, i18n.language)}
        </span>
        <span className={styles.detailSource}>{t('provimux.models.detail_providers_dev')}</span>
      </>
    ) : (
      <span className={styles.detailSource}>{t('provimux.models.detail_unknown')}</span>
    );
  const levels = [...new Set(item.lines.flatMap((line) => line.reasoning ?? []))];
  return (
    <dl id={id} className={styles.details}>
      <div>
        <dt>{t('provimux.models.detail_context')}</dt>
        <dd>{size(item.limits?.context)}</dd>
      </div>
      <div>
        <dt>{t('provimux.models.detail_output')}</dt>
        <dd>{size(item.limits?.output)}</dd>
      </div>
      {levels.length ? (
        <div>
          <dt>{t('provimux.models.detail_reasoning')}</dt>
          <dd>{levels.join(', ')}</dd>
        </div>
      ) : null}
    </dl>
  );
}

/**
 * A model a paid key learned by itself that a subscription also serves, while the key is tried first or shares
 * the requests (key-model-lists.md 12, decision 1): said plainly, with the three ways to keep the requests on the
 * subscription. The priority and the exclusion are each written when their button is pressed; the fixed list is
 * the key's setting on Accounts.
 */
export function PaidOverlap({
  item,
  locked,
  onCommit,
  onExclude,
  excludeBlocked,
}: {
  item: NameItem;
  locked: boolean;
  onCommit: Commit;
  onExclude?: (line: RouteLine, model: string) => void;
  excludeBlocked: string | null;
}) {
  const { t } = useTranslation();
  const [writing, setWriting] = useState(false);
  const tried = item.lines.filter((line) => line.state !== 'removed' && !line.off);
  const top = (lines: RouteLine[]) =>
    [...lines].sort((a, b) => (b.priority ?? -Infinity) - (a.priority ?? -Infinity))[0];
  const keyLine = top(tried.filter((line) => line.learned && line.access === 'api'));
  const subLine = top(tried.filter((line) => line.access === 'sub'));
  if (!keyLine || !subLine) return null;
  // The key by its kind and address ("Codex API key (api.openai.com)"), an entry by its name ("OpenRouter"),
  // so it never reads as the subscription's service.
  const keyService = providerName(t, keyLine.provider, keyLine.host);
  const named = keyLine.provider.startsWith('openai-compatible-') || isOpenRouterHost(keyLine.host);
  const key =
    named || !keyLine.host
      ? keyService
      : t('provimux.models.paid_key_named', { name: keyService, host: keyLine.host });
  const sub = providerName(t, subLine.provider, subLine.host);
  const below = subLine.priority !== null ? subLine.priority - 1 : null;
  const order =
    item.paid === 'key-first'
      ? t('provimux.models.paid_key_first', { key, sub })
      : item.paid === 'shared'
        ? t('provimux.models.paid_shared', { key, sub })
        : t('provimux.models.paid_unknown', { key });
  return (
    <div className={styles.paid} role="note">
      <p className={styles.paidTitle}>
        <IconAlertTriangle size={14} />
        <span>{t('provimux.models.paid_title', { key, sub, model: keyLine.upstream })}</span>
      </p>
      <p className={styles.paidText}>{order}</p>
      <div className={styles.paidActions}>
        <span className={styles.paidLead}>{t('provimux.models.paid_stop')}</span>
        {below !== null && keyLine.entryId ? (
          <button
            type="button"
            className={styles.ghost}
            data-tone="action"
            disabled={locked || writing}
            aria-busy={writing || undefined}
            title={t('provimux.models.paid_priority_title')}
            onClick={() => {
              setWriting(true);
              void onCommit((draft) => setKeyPriority(draft, keyLine.entryId!, below), {
                saved: t('provimux.models.priority_saved', { account: key, value: below }),
              }).finally(() => setWriting(false));
            }}
          >
            {t('provimux.models.paid_priority', { value: below })}
          </button>
        ) : null}
        {onExclude ? (
          <button
            type="button"
            className={styles.ghost}
            data-tone="action"
            disabled={excludeBlocked !== null}
            title={excludeBlocked ?? t('provimux.models.paid_exclude_title')}
            onClick={() => onExclude(keyLine, keyLine.upstream)}
          >
            {t('provimux.models.paid_exclude')}
          </button>
        ) : null}
        {keyLine.authIndex ? (
          <Link
            to={accountsAddressOfKeyLists(keyLine.authIndex)}
            className={styles.ghost}
            data-tone="action"
            title={t('provimux.models.paid_fix_title')}
          >
            {t('provimux.models.paid_fix')}
          </Link>
        ) : null}
      </div>
    </div>
  );
}
