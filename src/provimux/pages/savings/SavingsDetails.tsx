import { useTranslation } from 'react-i18next';
import type { ProvimuxSavingsMetrics, ProvimuxSavingsResponse } from '../../api/types';
import { AccessBadge } from '../shared/AccessBadge';
import { ProviderPill } from '../shared/ProviderPill';
import { dayPoints, dayValue } from './days';
import { formatCompact, formatCount, formatDay } from './format';
import { accessOfKind, findBreakdown } from './logic';
import { pricesByEntry } from './prices';
import { Details, Money } from './parts';
import styles from './SavingsPage.module.scss';

export function DaysDetails({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const all = dayPoints(data);
  if (all === null) return null;
  // Days before recording began were not recorded: they are left out, not shown as zeros.
  const since = data.recording.since ?? '';
  const days = all.filter((point) => point.label >= since.slice(0, point.label.length));
  const months = days.length > 0 && days[0].label.length === 7;
  const max = Math.max(0, ...days.map((point) => Math.abs(point.saved)));
  return (
    <Details
      title={t('provimux.savings.days.title')}
      summary={
        months ? t('provimux.savings.days.summary_months') : t('provimux.savings.days.summary')
      }
    >
      <div className={styles.tableWrap}>
        <table className={`${styles.table} ${styles.daysTable}`}>
          <thead>
            <tr>
              <th scope="col">
                {months ? t('provimux.savings.days.col_month') : t('provimux.savings.days.col_day')}
              </th>
              <th scope="col">{t('provimux.savings.days.col_saved')}</th>
              <th scope="col">{t('provimux.savings.days.col_requests')}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((point) => (
              <tr key={point.label} data-idle={point.requests === 0 ? 'true' : undefined}>
                <td data-label={t('provimux.savings.days.col_day')}>
                  {months ? point.label : formatDay(point.label, lang, false)}
                </td>
                <td data-label={t('provimux.savings.days.col_saved')}>
                  <div className={styles.barCell}>
                    <span
                      className={styles.bar}
                      data-negative={point.saved < 0 ? 'true' : undefined}
                      style={{ width: `${max > 0 ? (Math.abs(point.saved) / max) * 100 : 0}%` }}
                      aria-hidden="true"
                    />
                    <Money
                      amount={point.saved}
                      valued={dayValue(point) !== 'none'}
                      noEntry={pricesByEntry(data)}
                    />
                    {dayValue(point) === 'partial' ? (
                      <span
                        className={styles.partialTag}
                        title={t('provimux.savings.days.partial_title')}
                      >
                        {t('provimux.savings.days.partial', {
                          priced: formatCount(point.priced, lang),
                          requests: formatCount(point.requests, lang),
                        })}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td data-label={t('provimux.savings.days.col_requests')}>
                  {formatCount(point.requests, lang)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Details>
  );
}

export function HostsDetails({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const breakdown = findBreakdown(data, ['kind', 'provider', 'host']);
  if (!breakdown || breakdown.rows.length === 0) return null;
  return (
    <Details
      title={t('provimux.savings.hosts.title')}
      summary={t('provimux.savings.hosts.summary')}
    >
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t('provimux.savings.hosts.col_kind')}</th>
              <th scope="col">{t('provimux.savings.hosts.col_provider')}</th>
              <th scope="col">{t('provimux.savings.hosts.col_host')}</th>
              <th scope="col">{t('provimux.savings.hosts.col_requests')}</th>
              <th scope="col">{t('provimux.savings.hosts.col_estimate')}</th>
              <th scope="col">{t('provimux.savings.hosts.col_reported')}</th>
            </tr>
          </thead>
          <tbody>
            {breakdown.rows.map((row, index) => {
              const access = accessOfKind(row.kind);
              return (
                <tr key={index}>
                  <td data-label={t('provimux.savings.hosts.col_kind')}>
                    <AccessBadge
                      access={access === 'oauth' ? 'sub' : access === 'apikey' ? 'api' : 'other'}
                      kind={row.kind ?? null}
                    />
                  </td>
                  <td data-label={t('provimux.savings.hosts.col_provider')}>
                    <ProviderPill provider={row.provider ?? 'unknown'} host={row.host} />
                  </td>
                  <td data-label={t('provimux.savings.hosts.col_host')}>
                    {row.host ? (
                      <code>{row.host}</code>
                    ) : (
                      <span className={styles.muted}>{t('provimux.savings.hosts.host_own')}</span>
                    )}
                  </td>
                  <td data-label={t('provimux.savings.hosts.col_requests')}>
                    {formatCount(row.requests, i18n.language)}
                  </td>
                  <td data-label={t('provimux.savings.hosts.col_estimate')}>
                    <Money
                      amount={row.estimate.cost_usd}
                      estimate
                      valued={row.estimate.priced_requests > 0}
                      noEntry={pricesByEntry(data)}
                    />
                  </td>
                  <td data-label={t('provimux.savings.hosts.col_reported')}>
                    {row.reported_cost.requests > 0 ? (
                      <Money amount={row.reported_cost.usd} />
                    ) : (
                      <span className={styles.muted}>—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Details>
  );
}

export function TokensDetails({ totals }: { totals: ProvimuxSavingsMetrics }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { input, output, unclassified } = totals.tokens;
  const split =
    input.cache_write_5m > 0 ||
    input.cache_write_1h > 0 ||
    input.cache_write_30m > 0 ||
    input.cache_write_12h > 0;
  const rows: Array<[string, number, boolean]> = [
    ['uncached', input.uncached, false],
    ['cache_read', input.cache_read, false],
    ['cache_write', input.cache_write, false],
    ...(split
      ? ([
          ...(input.cache_write_5m > 0 || input.cache_write_1h > 0
            ? [
                ['cache_write_5m', input.cache_write_5m, true],
                ['cache_write_1h', input.cache_write_1h, true],
              ]
            : []),
          ...(input.cache_write_30m > 0
            ? [['cache_write_30m', input.cache_write_30m, true]]
            : []),
          ...(input.cache_write_12h > 0
            ? [['cache_write_12h', input.cache_write_12h, true]]
            : []),
        ] as Array<[string, number, boolean]>)
      : []),
    ['output', output.total, false],
    ['reasoning', output.reasoning, true],
    ...(unclassified > 0
      ? ([['unclassified', unclassified, false]] as Array<[string, number, boolean]>)
      : []),
  ];
  return (
    <Details
      title={t('provimux.savings.tokens.title')}
      summary={t('provimux.savings.tokens.summary')}
    >
      <dl className={styles.tokens}>
        {rows.map(([key, value, sub]) => (
          <div key={key} data-sub={sub ? 'true' : undefined}>
            <dt>{t(`provimux.savings.tokens.${key}`)}</dt>
            <dd title={t('provimux.savings.tokens.exact', { value: formatCount(value, lang) })}>
              {formatCompact(value, lang)}
            </dd>
          </div>
        ))}
      </dl>
    </Details>
  );
}
