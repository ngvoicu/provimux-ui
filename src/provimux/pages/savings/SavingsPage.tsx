import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconAlertTriangle, IconCopy, IconInfo, IconRefreshCw } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/Skeleton';
import { Meter } from '@/features/dashboard/components/Meter';
import { useNotificationStore } from '@/stores';
import { copyToClipboard } from '@/utils/clipboard';
import { readSavingsUnavailable } from '../../api/normalize';
import { provimuxApi } from '../../api/provimuxApi';
import type {
  ProvimuxSavingsCoveredAmount,
  ProvimuxSavingsMetrics,
  ProvimuxSavingsModel,
  ProvimuxSavingsPeriod,
  ProvimuxSavingsRegime,
  ProvimuxSavingsResponse,
  ProvimuxSavingsUnavailablePayload,
  ProvimuxSavingsUnitRates,
} from '../../api/types';
import { usePageClock } from '../shared/clocks';
import { ProviderPill } from '../shared/ProviderPill';
import { AccessBadge } from '../shared/AccessBadge';
import { useProvimuxResource } from '../shared/useProvimuxResource';
import { formatClock, formatExact, screenNow, timeMs } from '../time';
import { SavingsTrend } from './SavingsTrend';
import {
  DEFAULT_PERIOD,
  SAVINGS_PERIODS,
  accessOfKind,
  apiKeyCostOf,
  byAccess,
  findBreakdown,
  headlineOf,
  partValue,
  type HeadlinePart,
  hitRateOf,
  hostName,
  isSavingsPeriod,
  keyLabel,
} from './logic';
import {
  coverageOf,
  isBaseRates,
  isConditionalRates,
  modelIsPriced,
  priceSourceOf,
  pricesByEntry,
  ratesKey,
  reasonWordKey,
  recordedSinceInRange,
  regimeDisplayRates,
  savingsStates,
  unknownReasonEntries,
  unpricedModels,
  unpricedReasonsOf,
  zoneLabel,
  type SavingsState,
} from './prices';
import { copyBlockText, copyLine } from './copy';
import { dayPoints, dayValue, trendValues } from './days';
import {
  formatCompact,
  formatCount,
  formatDate,
  formatDay,
  formatMoney,
  formatPerMtok,
  formatRate,
} from './format';
import shared from '../shared/Shared.module.scss';
import styles from './SavingsPage.module.scss';

/** On open, on a refresh, on a change of period, and every 60 s while the tab is visible. */
const POLL_MS = 60_000;
const PERIOD_STORAGE_KEY = 'provimux.savings.period';

/** The chosen period lasts for the session (this tab), across reloads. */
function storedPeriod(): ProvimuxSavingsPeriod {
  try {
    const value = window.sessionStorage.getItem(PERIOD_STORAGE_KEY);
    return isSavingsPeriod(value) ? value : DEFAULT_PERIOD;
  } catch {
    return DEFAULT_PERIOD;
  }
}

function storePeriod(period: ProvimuxSavingsPeriod) {
  try {
    window.sessionStorage.setItem(PERIOD_STORAGE_KEY, period);
  } catch {
    // Storage off: the choice lasts while the page is open.
  }
}

/** Savings: what caching saved, what each account kind served, what the API keys cost, and on what basis. */
export function SavingsPage() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<ProvimuxSavingsPeriod>(storedPeriod);
  const fetcher = useCallback(
    (client: Parameters<typeof provimuxApi.savings>[0]) => provimuxApi.savings(client, period),
    [period]
  );
  const resource = useProvimuxResource('savings', fetcher, POLL_MS);
  const { load } = resource;

  // An answer for an earlier choice is never shown as this one's (the hook drops it when it arrives late).
  const data =
    resource.data && (resource.data.range.period ?? period) === period ? resource.data : null;
  const unavailable = useMemo(
    () => readSavingsUnavailable(resource.rawError),
    [resource.rawError]
  );
  const waiting = data === null && (resource.loading || resource.data !== null);

  const choose = (next: ProvimuxSavingsPeriod) => {
    storePeriod(next);
    setPeriod(next);
  };

  return (
    <div className={shared.page}>
      <header className={shared.header}>
        <div className={shared.headerText}>
          <h1 className={shared.title}>{t('provimux.savings.title')}</h1>
          <p className={shared.lede}>{t('provimux.savings.lede')}</p>
        </div>
        <div className={shared.headerActions}>
          <UpdatedAt loadedAt={resource.loadedAt} offsetMs={resource.offsetMs} />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void load()}
            loading={resource.loading && data !== null}
          >
            <IconRefreshCw size={14} />
            {t('provimux.common.reload')}
          </Button>
        </div>
      </header>

      <div className={shared.toolbar}>
        <div
          className={`${shared.segmented} ${styles.periods}`}
          role="group"
          aria-label={t('provimux.savings.period_label')}
        >
          {SAVINGS_PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={period === value}
              onClick={() => choose(value)}
            >
              {t(`provimux.savings.period.${value}`)}
            </button>
          ))}
        </div>
      </div>

      {waiting ? (
        <div
          className={shared.skeletons}
          aria-busy="true"
          aria-label={t('provimux.common.loading')}
        >
          <Skeleton height={180} />
          <Skeleton height={140} />
          <Skeleton height={220} />
        </div>
      ) : data === null ? (
        unavailable ? (
          <SavingsUnavailableView payload={unavailable} onRetry={() => void load()} />
        ) : (
          <EmptyState
            title={t('provimux.savings.load_failed')}
            description={resource.error ?? undefined}
            action={
              <Button variant="secondary" onClick={() => void load()}>
                {t('provimux.common.retry')}
              </Button>
            }
          />
        )
      ) : (
        <>
          {unavailable ? (
            <SavingsUnavailableBanner payload={unavailable} />
          ) : resource.error ? (
            <p className={shared.inlineError} role="alert">
              {t('provimux.common.refresh_failed', { message: resource.error })}
            </p>
          ) : null}
          <SavingsView data={data} />
        </>
      )}
    </div>
  );
}

function UpdatedAt({ loadedAt, offsetMs }: { loadedAt: number | null; offsetMs: number }) {
  const { t, i18n } = useTranslation();
  const now = screenNow(usePageClock(), loadedAt, offsetMs);
  if (!loadedAt) return null;
  return (
    <span className={shared.updated} title={formatExact(loadedAt + offsetMs, i18n.language)}>
      {t('provimux.common.updated', {
        time: formatClock(loadedAt + offsetMs, i18n.language, now),
      })}
    </span>
  );
}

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

function SavingsUnavailableBanner({ payload }: { payload: ProvimuxSavingsUnavailablePayload }) {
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

/** A model's provider has no host in the answer; OpenRouter's own executor is named as OpenRouter. */
const hostOfProvider = (provider: string): string | undefined =>
  provider === 'openrouter' ? 'openrouter.ai' : undefined;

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

/* ---------- 1. the headline ---------- */

function Estimate() {
  const { t } = useTranslation();
  return <span className={styles.estimate}>{t('provimux.savings.estimate')}</span>;
}

function Money({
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

/**
 * A part of the headline (API keys, subscriptions, other): its amount only when some of its requests have a price,
 * and then how many it covers when not all do. None priced is "not valued" with its count of requests, never
 * $0.00. Review T-121, finding 3.
 */
function PartAmount({ part }: { part: HeadlinePart }) {
  const { t, i18n } = useTranslation();
  const value = partValue(part);
  const requests = formatCount(part.requests, i18n.language);
  if (value === 'empty') {
    return <span className={styles.muted}>{t('provimux.savings.headline.part_empty')}</span>;
  }
  if (value === 'none') {
    return (
      <span className={styles.partUnvalued} data-value="none">
        <Money amount={part.saved} valued={false} />
        <span className={styles.partCount}>
          {t('provimux.savings.headline.part_none', { count: part.requests, requests })}
        </span>
      </span>
    );
  }
  return (
    <>
      <span data-value={value}>
        <Money amount={part.saved} estimate />
      </span>
      {value === 'partial' ? (
        <span className={styles.partialTag} data-partial="true">
          {t('provimux.savings.headline.part_partial', {
            priced: formatCount(part.priced, i18n.language),
            requests,
          })}
        </span>
      ) : null}
    </>
  );
}

function Headline({ data, states }: { data: ProvimuxSavingsResponse; states: SavingsState[] }) {
  const { t, i18n } = useTranslation();
  const headline = headlineOf(data);
  const unpriced = states.includes('unpriced');
  const valued = data.totals.estimate.priced_requests > 0;
  const coverage = coverageOf(data.totals);
  const days = dayPoints(data);
  // From the first recorded day: the days before it are not zeros, they were not recorded.
  const since = data.recording.since ?? '';
  const recorded = days?.filter((point) => point.label >= since.slice(0, point.label.length));
  // A day with requests and none priced is a gap, never a point at zero (as "not valued" in the daily table).
  const trend = valued && recorded && recorded.length > 1 ? trendValues(recorded) : null;
  const gaps = trend?.some((value) => value === null) ?? false;

  return (
    <section className={`${shared.feature} ${styles.hero}`} aria-labelledby="pmx-sv-headline">
      <div className={styles.heroMain}>
        <h2 id="pmx-sv-headline" className={styles.heroTitle}>
          {t('provimux.savings.headline.title')} <Estimate />
        </h2>
        {valued ? (
          <p className={styles.heroAmount} data-negative={headline.total < 0 ? 'true' : undefined}>
            {formatMoney(headline.total, i18n.language, t)}
          </p>
        ) : (
          <p className={styles.heroUnvalued}>{t('provimux.savings.headline.unvalued')}</p>
        )}
        <p className={shared.featureText}>{t(ratesKey('provimux.savings.headline.text', data))}</p>
        {valued && coverage.partial ? (
          <p className={styles.partial} data-partial="true">
            {t('provimux.savings.headline.partial', {
              priced: formatCount(coverage.priced, i18n.language),
              requests: formatCount(coverage.requests, i18n.language),
            })}
          </p>
        ) : null}
        {valued && headline.apikey !== null && headline.oauth !== null ? (
          <dl className={styles.parts}>
            <div className={styles.part} data-access="api">
              <dt>
                <AccessBadge access="api" kind="apikey" /> {t('provimux.savings.headline.apikey')}
              </dt>
              <dd>
                <PartAmount part={headline.apikey} />
                <span className={styles.partText}>
                  {t('provimux.savings.headline.apikey_text')}
                </span>
              </dd>
            </div>
            <div className={styles.part} data-access="sub">
              <dt>
                <AccessBadge access="sub" kind="oauth" /> {t('provimux.savings.headline.oauth')}
              </dt>
              <dd>
                <PartAmount part={headline.oauth} />
                <span className={styles.partText}>{t('provimux.savings.headline.oauth_text')}</span>
              </dd>
            </div>
            {headline.other !== null ? (
              <div className={styles.part} data-access="other">
                <dt>{t('provimux.savings.headline.other')}</dt>
                <dd>
                  <PartAmount part={headline.other} />
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {states.includes('negative_saving') ? (
          // With requests unpriced, the negative amount is that of the priced ones only: no verdict on the period.
          <p className={styles.heroWarn} data-partial={coverage.partial ? 'true' : undefined}>
            {coverage.partial
              ? t('provimux.savings.headline.negative_partial', {
                  priced: formatCount(coverage.priced, i18n.language),
                  requests: formatCount(coverage.requests, i18n.language),
                })
              : t('provimux.savings.headline.negative')}
          </p>
        ) : null}
        {unpriced ? <UnpricedNote data={data} /> : null}
        <CopyLine data={data} />
      </div>
      {trend ? (
        <div className={styles.heroTrend}>
          <SavingsTrend
            values={trend}
            color="var(--pmx-sub)"
            ariaLabel={t(
              gaps ? 'provimux.savings.days.chart_label_gaps' : 'provimux.savings.days.chart_label',
              { from: data.range.from, to: data.range.to }
            )}
            className={styles.sparkline}
          />
        </div>
      ) : null}
    </section>
  );
}

/** "unpriced", and why, from the model's own reasons (a gateway that does not say gives none). */
function UnpricedReasons({ model }: { model: ProvimuxSavingsModel }) {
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

function UnpricedNote({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const models = unpricedModels(data);
  const { unpriced_requests: requests, unpriced_tokens: tokens } = data.totals.estimate;
  return (
    <div className={styles.unpriced} role="note">
      <p className={styles.unpricedTitle}>
        <IconAlertTriangle size={14} />
        {t('provimux.savings.unpriced.title')}
      </p>
      <p>
        {t('provimux.savings.unpriced.text_entry', {
          count: requests,
          requests: formatCount(requests, i18n.language),
          tokens: formatCompact(tokens, i18n.language),
        })}
      </p>
      <p className={styles.unpricedWhy}>{t('provimux.savings.unpriced.why_entry')}</p>
      {models.length > 0 ? <p>{t('provimux.savings.unpriced.models_entry')}</p> : null}
      {models.length > 0 ? (
        <ul className={styles.unpricedList}>
          {models.map((model) => (
            <li key={model.row_id}>
              <ProviderPill provider={model.provider} host={hostOfProvider(model.provider)} />
              <code>{model.model}</code>
              <span
                title={t('provimux.savings.tokens.exact', {
                  value: formatCount(model.tokens, i18n.language),
                })}
              >
                {formatCompact(model.tokens, i18n.language)}
              </span>
              <span className={styles.muted}>
                <UnpricedReasons model={model} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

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

function ValuationsCard({ data }: { data: ProvimuxSavingsResponse }) {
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

function CopyLine({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  // The line is always English, whatever the page's language.
  const result = copyLine(data, i18n.getFixedT('en'));
  const copy = async () => {
    if (!result.line) return;
    const copied = await copyToClipboard(result.line);
    showNotification(
      copied ? t('provimux.savings.copy.copied') : t('provimux.savings.copy.failed'),
      copied ? 'success' : 'error'
    );
  };
  return (
    <div className={styles.copy}>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => void copy()}
        disabled={result.line === null}
        aria-describedby="pmx-sv-copy-text"
      >
        <IconCopy size={14} />
        {t('provimux.savings.copy.button')}
      </Button>
      <span id="pmx-sv-copy-text" className={styles.copyText}>
        {result.line !== null ? (
          <q aria-label={t('provimux.savings.copy.preview_label')}>{result.line}</q>
        ) : (
          copyBlockText(data, result.block, t, i18n.language)
        )}
      </span>
    </div>
  );
}

/* ---------- 2–5 ---------- */

function Card({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return (
    <section className={`${shared.feature} ${styles.card}`} aria-labelledby={id}>
      <h2 id={id} className={shared.featureTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function AccessCard({ data }: { data: ProvimuxSavingsResponse }) {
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

function SubscriptionCard({ data }: { data: ProvimuxSavingsResponse }) {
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

function ApiKeyCard({ data }: { data: ProvimuxSavingsResponse }) {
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

function HitRateCard({ totals }: { totals: ProvimuxSavingsMetrics }) {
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

function KeysCard({ data }: { data: ProvimuxSavingsResponse }) {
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

/* ---------- reachable in one step ---------- */

function Details({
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

function priceWords(
  model: ProvimuxSavingsModel,
  t: (key: string, o?: Record<string, unknown>) => string
) {
  const price = model.price;
  if (!price) return null;
  const known = (value: string, set: string[]) => (set.includes(value) ? value : 'other');
  // `providers.dev` holds the key separator: its string is under providers_dev.
  const source = price.source === 'providers.dev' ? 'providers_dev' : price.source;
  return {
    source: t(`provimux.savings.models.source.${known(source, ['providers_dev'])}`, {
      source: price.source,
    }),
    match: t(`provimux.savings.models.match.${known(price.match, ['entry'])}`, {
      match: price.match,
    }),
    basis: t(
      `provimux.savings.models.basis.${known(price.basis, ['recorded', 'current', 'mixed'])}`,
      {
        basis: price.basis,
      }
    ),
  };
}

function formatUnitRates(
  rates: ProvimuxSavingsUnitRates,
  lang: string,
  none: string
): string {
  const base = [rates.input, rates.output, rates.cache_read].map(
    (value) => formatPerMtok(value, lang) ?? none
  );
  const writes = Object.entries(rates.cache_write)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ttl, value]) => {
      const formatted = formatPerMtok(value, lang);
      return formatted ? `${ttl}: ${formatted}` : null;
    })
    .filter((item): item is string => item !== null);
  return [...base, ...(writes.length > 0 ? writes : [none])].join(' · ');
}

function regimeSummary(
  regime: ProvimuxSavingsRegime,
  t: (key: string, o?: Record<string, unknown>) => string
): string {
  const parts: string[] = [];
  const knownBasis = ['included', 'per_use', 'listed', 'unknown'];
  parts.push(
    t(
      `provimux.savings.models.regime_basis.${knownBasis.includes(regime.basis) ? regime.basis : 'other'}`,
      { basis: regime.basis }
    )
  );
  const mode = regime.billing_mode ?? regime.billing;
  if (mode) parts.push(mode);
  if (regime.snapshot?.dataset_version) parts.push(regime.snapshot.dataset_version);
  if (regime.reference?.ref && regime.reference.status === 'known') {
    parts.push(t('provimux.savings.models.regime_ref', { ref: regime.reference.ref }));
  }
  return parts.join(' · ');
}

function ModelsDetails({ data }: { data: ProvimuxSavingsResponse }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  if (data.models.length === 0) return null;
  const none = t('provimux.savings.models.rate_none');
  return (
    <Details
      title={t('provimux.savings.models.title')}
      summary={t('provimux.savings.models.summary', { count: data.models.length })}
    >
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t('provimux.savings.models.col_model')}</th>
              <th scope="col">{t('provimux.savings.models.col_requests')}</th>
              <th scope="col">{t('provimux.savings.models.col_tokens')}</th>
              <th scope="col">{t('provimux.savings.models.col_price')}</th>
              <th scope="col">{t('provimux.savings.models.col_rates')}</th>
            </tr>
          </thead>
          <tbody>
            {data.models.map((model) => {
              const priced = modelIsPriced(model);
              const words = priceWords(model, t);
              const price = model.price;
              const regime = model.regime;
              const regimeRates = regime ? regimeDisplayRates(regime) : null;
              const legacyRates = price
                ? [
                    price.input_per_mtok,
                    price.output_per_mtok,
                    price.cache_read_per_mtok,
                    price.cache_write_per_mtok,
                    price.cache_write_1h_per_mtok,
                    ...(price.cache_write_30m_per_mtok !== null
                      ? [price.cache_write_30m_per_mtok]
                      : []),
                    ...(price.cache_write_12h_per_mtok !== null
                      ? [price.cache_write_12h_per_mtok]
                      : []),
                  ].map((value) => formatPerMtok(value, lang) ?? none)
                : null;
              return (
                <tr
                  key={model.row_id}
                  data-row-id={model.row_id}
                  data-unpriced={priced ? undefined : 'true'}
                >
                  <td data-label={t('provimux.savings.models.col_model')}>
                    <div className={styles.modelCell}>
                      <ProviderPill
                        provider={model.provider}
                        host={hostOfProvider(model.provider)}
                      />
                      <code>{model.model}</code>
                    </div>
                  </td>
                  <td data-label={t('provimux.savings.models.col_requests')}>
                    {formatCount(model.requests, lang)}
                  </td>
                  <td data-label={t('provimux.savings.models.col_tokens')}>
                    <span
                      title={t('provimux.savings.tokens.exact', {
                        value: formatCount(model.tokens, lang),
                      })}
                    >
                      {formatCompact(model.tokens, lang)}
                    </span>
                  </td>
                  <td data-label={t('provimux.savings.models.col_price')}>
                    {regime ? (
                      <div className={styles.priceCell}>
                        {regime.entry ? <code>{regime.entry}</code> : null}
                        <span className={styles.muted}>{regimeSummary(regime, t)}</span>
                        {!priced && model.unpriced_reasons.length > 0 ? (
                          <span className={styles.unpricedTag}>
                            <UnpricedReasons model={model} />
                          </span>
                        ) : null}
                      </div>
                    ) : price && words ? (
                      <div className={styles.priceCell}>
                        <code>{price.id}</code>
                        <span className={styles.muted}>
                          {words.source} · {words.match} · {words.basis}
                        </span>
                      </div>
                    ) : (
                      <span
                        className={styles.unpricedTag}
                        title={
                          model.model !== '~other'
                            ? t('provimux.savings.models.unpriced_entry_title')
                            : undefined
                        }
                      >
                        {model.model === '~other' ? (
                          t('provimux.savings.models.folded')
                        ) : (
                          <UnpricedReasons model={model} />
                        )}
                      </span>
                    )}
                  </td>
                  <td data-label={t('provimux.savings.models.col_rates')}>
                    {regimeRates ? (
                      <span className={styles.rates}>
                        {formatUnitRates(regimeRates.rates, lang, none)}
                        {regimeRates.fromReference ? (
                          <>
                            {' '}
                            <span className={styles.estimate}>
                              {t('provimux.savings.models.rate_reference')}
                            </span>
                          </>
                        ) : null}
                      </span>
                    ) : legacyRates ? (
                      <span className={styles.rates}>{legacyRates.join(' · ')}</span>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.models_truncated ? (
        <p className={shared.featureNote}>{t('provimux.savings.models.truncated')}</p>
      ) : null}
    </Details>
  );
}

function DaysDetails({ data }: { data: ProvimuxSavingsResponse }) {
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

function HostsDetails({ data }: { data: ProvimuxSavingsResponse }) {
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

function TokensDetails({ totals }: { totals: ProvimuxSavingsMetrics }) {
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
