import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IconAlertTriangle, IconInfo } from '@/components/ui/icons';
import { routingModelsAddress, type RoutingNameVerdict } from './nameVerdict';
import styles from './RoutingNames.module.scss';

/**
 * Under the Routing page's model field: with "Serve only virtual models" on, the rule in one line;
 * for a typed model, whether the gateway serves it, the refusal in the warning tone. Nothing otherwise.
 */
export function ProvimuxRoutingNamesNote({ verdict }: { verdict: RoutingNameVerdict | null }) {
  const { t } = useTranslation();
  if (!verdict) return null;
  const refused = verdict.kind === 'refused';
  const text =
    verdict.kind === 'rule'
      ? t('provimux.routing.virtual_rule')
      : verdict.kind === 'refused'
        ? t('provimux.routing.virtual_refused', { name: verdict.name })
        : verdict.accounts === 0
          ? t('provimux.routing.virtual_none', { name: verdict.name })
          : verdict.levelOf
            ? t('provimux.routing.virtual_level', { name: verdict.name, base: verdict.levelOf })
            : verdict.copyOf !== null
              ? t('provimux.routing.virtual_copy', { name: verdict.name, base: verdict.copyOf })
              : t('provimux.routing.virtual_served', { name: verdict.name });
  return (
    <p
      className={styles.note}
      data-tone={refused ? 'refused' : verdict.kind === 'virtual' ? 'served' : undefined}
      role={refused ? 'alert' : 'status'}
    >
      {refused ? (
        <IconAlertTriangle size={13} aria-hidden="true" />
      ) : (
        <IconInfo size={13} aria-hidden="true" />
      )}
      <span>
        {text}{' '}
        <Link to={routingModelsAddress(verdict)} className={styles.link}>
          {refused
            ? t('provimux.routing.virtual_keep_link')
            : verdict.kind === 'virtual' && verdict.accounts > 0
              ? t('provimux.routing.virtual_who_link')
              : t('provimux.routing.virtual_link')}
        </Link>
      </span>
    </p>
  );
}

/**
 * Beside a tier's "Serving requests" (and the other states that say a tier may serve): for a refused model, that
 * no request for it gets there.
 */
export function ProvimuxRoutingTierNote({ verdict }: { verdict: RoutingNameVerdict | null }) {
  const { t } = useTranslation();
  if (verdict?.kind !== 'refused') return null;
  return (
    <span className={styles.tierNote}>
      <IconAlertTriangle size={12} aria-hidden="true" />
      {t('provimux.routing.virtual_tier_refused', { name: verdict.name })}
    </span>
  );
}
