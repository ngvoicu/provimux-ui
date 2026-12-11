import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle, IconInfo } from '@/components/ui/icons';
import type { ProvimuxSavingsResponse } from '../../api/types';
import { timeMs } from '../time';
import { formatCount, formatDate, formatDay } from './format';
import {
  isBaseRates,
  isConditionalRates,
  priceSourceOf,
  ratesKey,
  recordedSinceInRange,
  savingsStates,
  zoneLabel,
  type SavingsState,
} from './prices';
import { AccessCard, ApiKeyCard, HitRateCard, KeysCard, SubscriptionCard } from './SavingsCards';
import { DaysDetails, HostsDetails, TokensDetails } from './SavingsDetails';
import { Headline } from './SavingsHeadline';
import { ModelsDetails } from './SavingsModelsDetails';
import { ValuationsCard } from './SavingsValuations';
import shared from '../shared/Shared.module.scss';
import styles from './SavingsPage.module.scss';

/** The page for one answer. Exported for static rendering in tests. */
export function SavingsView({ data }: { data: ProvimuxSavingsResponse }) {
  const { t } = useTranslation();
  const states = useMemo(() => savingsStates(data), [data]);

  if (states.includes('nothing_recorded')) {
    return (
      <>
        <Basis data={data} />
        <section className={`${shared.feature} ${styles.empty}`} aria-labelledby="pmx-sv-empty">
          <h2 id="pmx-sv-empty" className={shared.featureTitle}>
            {t('provimux.savings.state.nothing_recorded_title')}
          </h2>
          <p className={shared.featureText}>{t('provimux.savings.state.nothing_recorded')}</p>
        </section>
        <Notices data={data} states={states.filter((state) => state !== 'nothing_recorded')} />
      </>
    );
  }

  return (
    <>
      <Basis data={data} />
      <Notices data={data} states={states} />
      <Headline data={data} states={states} />
      {data.totals.receipts > 0 ? <ValuationsCard data={data} /> : null}
      <div className={styles.grid}>
        <AccessCard data={data} />
        <SubscriptionCard data={data} />
        <ApiKeyCard data={data} />
        <HitRateCard totals={data.totals} />
      </div>
      <KeysCard data={data} />
      <div className={styles.details}>
        <ModelsDetails data={data} />
        <DaysDetails data={data} />
        <HostsDetails data={data} />
        <TokensDetails totals={data.totals} />
      </div>
      <p className={shared.note}>
        <IconInfo size={14} />
        <span>
          {t('provimux.savings.attempts')}{' '}
          {t(
            isConditionalRates(data)
              ? 'provimux.savings.note_conditional'
              : ratesKey('provimux.savings.note_entry', data)
          )}
        </span>
      </p>
    </>
  );
}

/* ---------- what the numbers cover: always visible ---------- */

function Basis({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const source = priceSourceOf(data);
  const generated = timeMs(data.prices.providers_dev?.generated_at ?? null);
  const rates = isBaseRates(data)
    ? `, ${t('provimux.savings.basis.rates_base')}`
    : isConditionalRates(data)
      ? `, ${t('provimux.savings.basis.rates_conditional')}`
      : '';
  const prices =
    source === 'providers_dev'
      ? (generated !== null
          ? t('provimux.savings.basis.prices_providers_dev_dated', {
              date: formatDate(generated, lang),
            })
          : t('provimux.savings.basis.prices_providers_dev')) + rates
      : t('provimux.savings.basis.prices_none_providers_dev');
  const range =
    data.range.from === data.range.to
      ? t('provimux.savings.basis.range_one', { day: formatDay(data.range.from, lang) })
      : t('provimux.savings.basis.range', {
          from: formatDay(data.range.from, lang),
          to: formatDay(data.range.to, lang),
        });
  return (
    <p className={styles.basis} aria-label={t('provimux.savings.basis.label')}>
      <span className={styles.basisRange}>{range}</span>
      <span>{t('provimux.savings.basis.zone', { zone: zoneLabel(data) })}</span>
      {recordedSinceInRange(data) && data.recording.since ? (
        <span>
          {t('provimux.savings.basis.since', { day: formatDay(data.recording.since, lang) })}
        </span>
      ) : null}
      <span data-price-source={source}>{prices}</span>
    </p>
  );
}

/* ---------- states ---------- */

const WARNING_STATES: ReadonlySet<SavingsState> = new Set([
  'integrity_error',
  'partial_coverage',
  'not_persistent',
  'no_prices_held',
]);

function Notices({ data, states }: { data: ProvimuxSavingsResponse; states: SavingsState[] }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  // Unpriced models and a negative saving are said at the headline, where they change its meaning.
  const shown = states.filter((state) => state !== 'unpriced' && state !== 'negative_saving');
  if (shown.length === 0) return null;
  const text = (state: SavingsState): string => {
    switch (state) {
      case 'nothing_in_period':
        return t('provimux.savings.state.nothing_in_period', {
          day: formatDay(data.recording.since ?? data.today, lang),
        });
      case 'partial_coverage': {
        const { coverage_gap: gap, rejected_submissions: rejected } = data.recording;
        if (gap && rejected > 0) {
          return t('provimux.savings.state.partial_gap_rejected', {
            count: rejected,
            rejected: formatCount(rejected, lang),
            from: formatDay(gap.from, lang),
            to: formatDay(gap.to, lang),
          });
        }
        if (gap) {
          return t('provimux.savings.state.partial_gap', {
            from: formatDay(gap.from, lang),
            to: formatDay(gap.to, lang),
          });
        }
        if (rejected > 0) {
          return t('provimux.savings.state.partial_rejected', {
            count: rejected,
            rejected: formatCount(rejected, lang),
          });
        }
        return t('provimux.savings.state.partial_coverage');
      }
      case 'pending_receipts':
        return t('provimux.savings.state.pending_receipts', {
          count: data.recording.pending_receipts,
          pending: formatCount(data.recording.pending_receipts, lang),
        });
      case 'floating':
        return t('provimux.savings.state.floating', {
          count: data.totals.estimate.floating_requests,
        });
      case 'folded_days':
        return t('provimux.savings.state.folded_days', { count: data.recording.folded_days });
      default:
        return t(`provimux.savings.state.${state}`);
    }
  };
  return (
    <div className={styles.notices}>
      {shown.map((state) => (
        <p
          key={state}
          className={styles.notice}
          data-state={state}
          data-tone={WARNING_STATES.has(state) ? 'warning' : 'info'}
          role={WARNING_STATES.has(state) ? 'alert' : undefined}
        >
          {WARNING_STATES.has(state) ? <IconAlertTriangle size={14} /> : <IconInfo size={14} />}
          <span>{text(state)}</span>
        </p>
      ))}
    </div>
  );
}
