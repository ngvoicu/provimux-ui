import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconAlertTriangle } from '@/components/ui/icons';
import type { ProvimuxSavingsUnavailablePayload } from '../../api/types';
import { formatCount, formatDay } from './format';
import shared from '../shared/Shared.module.scss';
import styles from './SavingsPage.module.scss';

/** Store outage view when GET /provimux/savings returns HTTP 503 with `{ error, recording }`. */
export function SavingsUnavailableView({
  payload,
  onRetry,
}: {
  payload: ProvimuxSavingsUnavailablePayload;
  onRetry?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { recording } = payload;
  return (
    <section
      className={`${shared.feature} ${styles.outage}`}
      role="alert"
      aria-labelledby="pmx-sv-outage"
    >
      <h2 id="pmx-sv-outage" className={shared.featureTitle}>
        <IconAlertTriangle size={16} /> {t('provimux.savings.outage.title')}
      </h2>
      <p className={shared.featureText}>{t('provimux.savings.outage.text')}</p>
      <dl className={styles.pairs}>
        {recording.pending_receipts > 0 ? (
          <div>
            <dt>{t('provimux.savings.outage.pending')}</dt>
            <dd>{formatCount(recording.pending_receipts, lang)}</dd>
          </div>
        ) : null}
        {recording.rejected_submissions > 0 ? (
          <div>
            <dt>{t('provimux.savings.outage.rejected')}</dt>
            <dd>{formatCount(recording.rejected_submissions, lang)}</dd>
          </div>
        ) : null}
        {recording.coverage_gap ? (
          <div>
            <dt>{t('provimux.savings.outage.gap')}</dt>
            <dd>
              {recording.coverage_gap.from === recording.coverage_gap.to
                ? formatDay(recording.coverage_gap.from, lang)
                : t('provimux.savings.basis.range', {
                    from: formatDay(recording.coverage_gap.from, lang),
                    to: formatDay(recording.coverage_gap.to, lang),
                  })}
            </dd>
          </div>
        ) : null}
        {recording.integrity_error ? (
          <div>
            <dt>{t('provimux.savings.outage.integrity')}</dt>
            <dd>{t('provimux.savings.outage.integrity_yes')}</dd>
          </div>
        ) : null}
      </dl>
      {recording.partial ? (
        <p className={shared.featureNote}>{t('provimux.savings.outage.partial_note')}</p>
      ) : null}
      {onRetry ? (
        <div>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {t('provimux.common.retry')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export function SavingsUnavailableBanner({ payload }: { payload: ProvimuxSavingsUnavailablePayload }) {
  const { t, i18n } = useTranslation();
  const { recording } = payload;
  const parts = [t('provimux.savings.outage.title')];
  if (recording.pending_receipts > 0) {
    parts.push(
      t('provimux.savings.state.pending_receipts', {
        count: recording.pending_receipts,
        pending: formatCount(recording.pending_receipts, i18n.language),
      })
    );
  }
  if (recording.rejected_submissions > 0) {
    parts.push(
      t('provimux.savings.state.partial_rejected', {
        count: recording.rejected_submissions,
        rejected: formatCount(recording.rejected_submissions, i18n.language),
      })
    );
  }
  return (
    <p className={shared.inlineError} role="alert">
      {parts.join(' ')}
    </p>
  );
}
