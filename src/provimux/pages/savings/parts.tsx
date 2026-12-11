import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProvimuxSavingsModel } from '../../api/types';
import { formatMoney } from './format';
import { unpricedReasonsOf } from './prices';
import shared from '../shared/Shared.module.scss';
import styles from './SavingsPage.module.scss';

/* ---------- 1. the headline ---------- */

export function Estimate() {
  const { t } = useTranslation();
  return <span className={styles.estimate}>{t('provimux.savings.estimate')}</span>;
}

export function Money({
  amount,
  estimate = false,
  valued = true,
  noEntry = false,
}: {
  amount: number;
  estimate?: boolean;
  /** False when none of the requests behind it had a price: no amount, not $0.00. */
  valued?: boolean;
  /** An unvalued row of an answer priced by entry: labelled as a row with no providers.dev entry. */
  noEntry?: boolean;
}) {
  const { t, i18n } = useTranslation();
  if (!valued && noEntry) {
    return (
      <span
        className={styles.unpricedTag}
        title={t('provimux.savings.models.unpriced_entry_title')}
      >
        {t('provimux.savings.models.unpriced_entry')}
      </span>
    );
  }
  if (!valued) return <span className={styles.muted}>{t('provimux.savings.not_valued')}</span>;
  return (
    <>
      <span className={styles.money} data-amount="" data-negative={amount < 0 ? 'true' : undefined}>
        {formatMoney(amount, i18n.language, t)}
      </span>
      {estimate ? (
        <>
          {' '}
          <Estimate />
        </>
      ) : null}
    </>
  );
}

/** "unpriced", and why, from the model's own reasons (a gateway that does not say gives none). */
export function UnpricedReasons({ model }: { model: ProvimuxSavingsModel }) {
  const { t } = useTranslation();
  const reasons = unpricedReasonsOf(model).map((reason) =>
    t(`provimux.savings.models.unpriced_reason.${reason}`)
  );
  return (
    <>
      {t('provimux.savings.models.unpriced_entry')}
      {reasons.length > 0 ? `: ${reasons.join('; ')}` : null}
    </>
  );
}

/* ---------- 2–5 ---------- */

export function Card({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return (
    <section className={`${shared.feature} ${styles.card}`} aria-labelledby={id}>
      <h2 id={id} className={shared.featureTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/* ---------- reachable in one step ---------- */

export function Details({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <details className={styles.disclosure}>
      <summary>
        <span className={styles.disclosureTitle}>{title}</span>
        <span className={styles.disclosureSummary}>{summary}</span>
      </summary>
      <div className={styles.disclosureBody}>{children}</div>
    </details>
  );
}
