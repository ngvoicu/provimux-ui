import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconAlertTriangle, IconCopy } from '@/components/ui/icons';
import { useNotificationStore } from '@/stores';
import { copyToClipboard } from '@/utils/clipboard';
import type { ProvimuxSavingsResponse } from '../../api/types';
import { AccessBadge } from '../shared/AccessBadge';
import { ProviderPill } from '../shared/ProviderPill';
import { copyBlockText, copyLine } from './copy';
import { dayPoints, trendValues } from './days';
import { formatCompact, formatCount, formatMoney } from './format';
import { headlineOf, partValue, type HeadlinePart } from './logic';
import { coverageOf, hostOfProvider, ratesKey, unpricedModels, type SavingsState } from './prices';
import { Estimate, Money, UnpricedReasons } from './parts';
import { SavingsTrend } from './SavingsTrend';
import shared from '../shared/Shared.module.scss';
import styles from './SavingsPage.module.scss';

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

export function Headline({ data, states }: { data: ProvimuxSavingsResponse; states: SavingsState[] }) {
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
