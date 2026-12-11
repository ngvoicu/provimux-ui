import { useTranslation } from 'react-i18next';
import { Meter } from '@/features/dashboard/components/Meter';
import type { ProvimuxSavingsMetrics, ProvimuxSavingsResponse } from '../../api/types';
import { AccessBadge } from '../shared/AccessBadge';
import { formatCount, formatRate } from './format';
import { apiKeyCostOf, byAccess, findBreakdown, hitRateOf, hostName, keyLabel } from './logic';
import { coverageOf, pricesByEntry } from './prices';
import { Card, Estimate, Money } from './parts';
import shared from '../shared/Shared.module.scss';
import styles from './SavingsPage.module.scss';

export function AccessCard({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const access = byAccess(data);
  const counts = access
    ? { oauth: access.oauth.requests, apikey: access.apikey.requests, other: access.other.requests }
    : null;
  const total = counts ? counts.oauth + counts.apikey + counts.other : 0;
  return (
    <Card id="pmx-sv-access" title={t('provimux.savings.access.title')}>
      {counts ? (
        <>
          <ul className={styles.accessList}>
            <li>
              <AccessBadge access="sub" kind="oauth" />
              <b>{formatCount(counts.oauth, i18n.language)}</b>
            </li>
            <li>
              <AccessBadge access="api" kind="apikey" />
              <b>{formatCount(counts.apikey, i18n.language)}</b>
            </li>
            {counts.other > 0 ? (
              <li>
                <span className={shared.access}>{t('provimux.savings.access.other')}</span>
                <b>{formatCount(counts.other, i18n.language)}</b>
              </li>
            ) : null}
          </ul>
          {total > 0 ? (
            <Meter
              value={(counts.oauth / total) * 100}
              tone="good"
              ariaLabel={t('provimux.savings.access.share_label')}
            />
          ) : null}
        </>
      ) : (
        <p className={styles.big}>
          {t('provimux.savings.access.requests', {
            count: data.totals.requests,
          })}
        </p>
      )}
      <p className={shared.featureNote}>
        {t('provimux.savings.access.text')} {t('provimux.savings.attempts')}
      </p>
    </Card>
  );
}

export function SubscriptionCard({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const access = byAccess(data);
  if (!access) return null;
  return (
    <Card id="pmx-sv-subscription" title={t('provimux.savings.subscription.title')}>
      {access.oauth.requests > 0 ? (
        <p className={styles.big}>
          <Money
            amount={access.oauth.estimate.cost_usd}
            estimate
            valued={access.oauth.estimate.priced_requests > 0}
          />
        </p>
      ) : (
        <p className={shared.featureText}>{t('provimux.savings.subscription.none')}</p>
      )}
      {coverageOf(access.oauth).partial ? (
        <p className={styles.partial} data-partial="true">
          {t('provimux.savings.subscription.partial', {
            priced: formatCount(access.oauth.estimate.priced_requests, i18n.language),
            requests: formatCount(access.oauth.requests, i18n.language),
          })}
        </p>
      ) : null}
      <p className={shared.featureNote}>{t('provimux.savings.subscription.text')}</p>
    </Card>
  );
}

export function ApiKeyCard({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const cost = apiKeyCostOf(data);
  if (!cost) return null;
  const hosts = data.reported_cost_hosts.map(hostName);
  const hostsText = [...new Set(hosts)].join(', ');
  return (
    <Card id="pmx-sv-apikeys" title={t('provimux.savings.apikeys.title')}>
      {cost.requests === 0 ? (
        <p className={shared.featureText}>{t('provimux.savings.apikeys.none')}</p>
      ) : (
        <>
          {cost.reportedRequests > 0 ? (
            <>
              <p className={styles.big}>
                <Money amount={cost.reportedUsd} />{' '}
                <span className={styles.reported}>{t('provimux.savings.reported')}</span>
              </p>
              <p className={shared.featureText}>
                {t('provimux.savings.apikeys.reported', {
                  hosts: hostsText || '—',
                  reported: formatCount(cost.reportedRequests, i18n.language),
                  requests: formatCount(cost.requests, i18n.language),
                })}
              </p>
            </>
          ) : (
            <p className={shared.featureText}>
              {t('provimux.savings.apikeys.reported_none', {
                requests: formatCount(cost.requests, i18n.language),
              })}
            </p>
          )}
          <dl className={styles.pairs}>
            <div>
              <dt>
                {cost.pricedRequests < cost.requests
                  ? t('provimux.savings.apikeys.estimate_partial', {
                      priced: formatCount(cost.pricedRequests, i18n.language),
                      requests: formatCount(cost.requests, i18n.language),
                    })
                  : t('provimux.savings.apikeys.estimate')}
              </dt>
              <dd>
                <Money amount={cost.estimateUsd} estimate valued={cost.pricedRequests > 0} />
              </dd>
            </div>
            {cost.unreported && cost.unreported.requests > 0 && cost.reportedRequests > 0 ? (
              <div>
                <dt>
                  {cost.unreported.pricedRequests < cost.unreported.requests
                    ? t('provimux.savings.apikeys.unreported_partial', {
                        count: cost.unreported.requests,
                        priced: formatCount(cost.unreported.pricedRequests, i18n.language),
                      })
                    : t('provimux.savings.apikeys.unreported', {
                        count: cost.unreported.requests,
                      })}
                </dt>
                <dd>
                  <Money
                    amount={cost.unreported.estimateUsd}
                    estimate
                    valued={cost.unreported.pricedRequests > 0}
                  />
                </dd>
              </div>
            ) : null}
          </dl>
        </>
      )}
    </Card>
  );
}

export function HitRateCard({ totals }: { totals: ProvimuxSavingsMetrics }) {
  const { t, i18n } = useTranslation();
  const rate = hitRateOf(totals);
  return (
    <Card id="pmx-sv-hit" title={t('provimux.savings.hit_rate.title')}>
      <p className={styles.big}>
        {rate === null ? t('provimux.savings.hit_rate.none') : formatRate(rate, i18n.language)}
      </p>
      {rate !== null ? (
        <Meter
          value={rate * 100}
          tone="good"
          ariaLabel={t('provimux.savings.hit_rate.meter_label')}
        />
      ) : null}
      <p className={shared.featureNote}>{t('provimux.savings.hit_rate.text')}</p>
    </Card>
  );
}

/* ---------- 6. per client key ---------- */

function KeyName({ row }: { row: { key?: Parameters<typeof keyLabel>[0] } }) {
  const { t } = useTranslation();
  const label = keyLabel(row.key);
  switch (label.kind) {
    case 'name':
      return <span className={styles.keyName}>{label.text}</span>;
    case 'tail':
      return (
        <code className={styles.key}>{t('provimux.savings.keys.tail', { tail: label.text })}</code>
      );
    case 'id':
      return (
        <code className={styles.key} title={t('provimux.savings.keys.id_title')}>
          {t('provimux.savings.keys.id', { id: label.text })}
        </code>
      );
    case 'none':
      return <span className={styles.muted}>{t('provimux.savings.keys.none')}</span>;
    default:
      return <span className={styles.muted}>{t('provimux.savings.keys.other')}</span>;
  }
}

export function KeysCard({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const breakdown = findBreakdown(data, ['key']);
  if (!breakdown) return null;
  return (
    <section className={`${shared.feature} ${styles.card}`} aria-labelledby="pmx-sv-keys">
      <h2 id="pmx-sv-keys" className={shared.featureTitle}>
        {t('provimux.savings.keys.title')}
      </h2>
      <p className={shared.featureNote}>{t('provimux.savings.keys.text')}</p>
      {breakdown.rows.length === 0 ? (
        <p className={shared.featureText}>{t('provimux.savings.keys.empty')}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t('provimux.savings.keys.col_key')}</th>
                <th scope="col">{t('provimux.savings.keys.col_requests')}</th>
                <th scope="col">
                  {t('provimux.savings.keys.col_saved')} <Estimate />
                </th>
                <th scope="col">
                  {t('provimux.savings.keys.col_cost')} <Estimate />
                </th>
              </tr>
            </thead>
            <tbody>
              {breakdown.rows.map((row, index) => (
                <tr key={index}>
                  <td data-label={t('provimux.savings.keys.col_key')}>
                    <KeyName row={row} />
                  </td>
                  <td data-label={t('provimux.savings.keys.col_requests')}>
                    {formatCount(row.requests, i18n.language)}
                  </td>
                  <td data-label={t('provimux.savings.keys.col_saved')}>
                    <Money
                      amount={row.estimate.saved_by_caching_usd}
                      valued={row.estimate.priced_requests > 0}
                      noEntry={pricesByEntry(data)}
                    />
                    {coverageOf(row).partial ? (
                      <span
                        className={styles.partialTag}
                        title={t('provimux.savings.days.partial_title')}
                      >
                        {' '}
                        {t('provimux.savings.days.partial', {
                          priced: formatCount(row.estimate.priced_requests, i18n.language),
                          requests: formatCount(row.requests, i18n.language),
                        })}
                      </span>
                    ) : null}
                  </td>
                  <td data-label={t('provimux.savings.keys.col_cost')}>
                    <Money
                      amount={row.estimate.cost_usd}
                      valued={row.estimate.priced_requests > 0}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {breakdown.truncated ? (
        <p className={shared.featureNote}>
          {t('provimux.savings.keys.truncated', { count: breakdown.rows.length })}
        </p>
      ) : null}
    </section>
  );
}
