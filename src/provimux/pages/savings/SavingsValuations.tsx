import { useTranslation } from 'react-i18next';
import type { ProvimuxSavingsCoveredAmount, ProvimuxSavingsResponse } from '../../api/types';
import { formatCount, formatMoney } from './format';
import { reasonWordKey, unknownReasonEntries } from './prices';
import { Money } from './parts';
import shared from '../shared/Shared.module.scss';
import styles from './SavingsPage.module.scss';

/* ---------- v2 receipt valuations (charged vs API-equivalent vs listed, unknown buckets, reported) ---------- */

function ValuationBucket({
  label,
  hint,
  total,
  saved,
  receipts,
}: {
  label: string;
  hint: string;
  total: ProvimuxSavingsCoveredAmount;
  saved: ProvimuxSavingsCoveredAmount;
  receipts: number;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const known = total.known_receipts > 0;
  return (
    <div className={styles.part}>
      <dt>{label}</dt>
      <dd>
        <Money amount={total.usd} estimate valued={known} />
        <span className={styles.partCount}>
          {t('provimux.savings.valuations.coverage', {
            known: formatCount(total.known_receipts, lang),
            receipts: formatCount(receipts, lang),
          })}
        </span>
        {saved.known_receipts > 0 ? (
          <span className={styles.partText}>
            {t('provimux.savings.valuations.caching_saved', {
              amount: formatMoney(saved.usd, lang, t),
            })}
          </span>
        ) : null}
        <span className={styles.partText}>{hint}</span>
      </dd>
    </div>
  );
}

export function ValuationsCard({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { receipts, valuations, reported_cost: reported } = data.totals;
  const unknowns = unknownReasonEntries(data.totals);
  return (
    <section className={`${shared.feature} ${styles.card}`} aria-labelledby="pmx-sv-valuations">
      <h2 id="pmx-sv-valuations" className={shared.featureTitle}>
        {t('provimux.savings.valuations.title')}
      </h2>
      <p className={shared.featureNote}>
        {t('provimux.savings.valuations.lede', {
          count: receipts,
          receipts: formatCount(receipts, lang),
        })}
      </p>
      <dl className={styles.parts}>
        <ValuationBucket
          label={t('provimux.savings.valuations.charged')}
          hint={t('provimux.savings.valuations.charged_hint')}
          total={valuations.charged.total}
          saved={valuations.charged.saved_by_caching}
          receipts={receipts}
        />
        <ValuationBucket
          label={t('provimux.savings.valuations.reference')}
          hint={t('provimux.savings.valuations.reference_hint')}
          total={valuations.reference.total}
          saved={valuations.reference.saved_by_caching}
          receipts={receipts}
        />
        <ValuationBucket
          label={t('provimux.savings.valuations.listed')}
          hint={t('provimux.savings.valuations.listed_hint')}
          total={valuations.listed.total}
          saved={valuations.listed.saved_by_caching}
          receipts={receipts}
        />
        <div className={styles.part}>
          <dt>
            {t('provimux.savings.valuations.reported')}{' '}
            <span className={styles.reported}>{t('provimux.savings.reported')}</span>
          </dt>
          <dd>
            {reported.requests > 0 ? (
              <>
                <Money amount={reported.usd} />
                <span className={styles.partCount}>
                  {t('provimux.savings.valuations.reported_requests', {
                    count: reported.requests,
                    requests: formatCount(reported.requests, lang),
                  })}
                </span>
                {reported.byok_upstream_usd > 0 ? (
                  <span className={styles.partText}>
                    {t('provimux.savings.valuations.byok_upstream', {
                      amount: formatMoney(reported.byok_upstream_usd, lang, t),
                    })}
                  </span>
                ) : null}
              </>
            ) : (
              <span className={styles.muted}>{t('provimux.savings.valuations.reported_none')}</span>
            )}
            <span className={styles.partText}>
              {t('provimux.savings.valuations.reported_hint')}
            </span>
          </dd>
        </div>
      </dl>
      {unknowns.length > 0 ? (
        <div className={styles.unknowns}>
          <p className={styles.unknownsTitle}>{t('provimux.savings.valuations.unknowns_title')}</p>
          <ul className={styles.unknownsList}>
            {unknowns.map(([reason, count]) => (
              <li key={reason}>
                <span>{t(`provimux.savings.models.unpriced_reason.${reasonWordKey(reason)}`)}</span>
                <b>{formatCount(count, lang)}</b>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
