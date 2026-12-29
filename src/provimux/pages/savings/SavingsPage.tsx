import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconRefreshCw } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/Skeleton';
import { readSavingsUnavailable } from '../../api/normalizeSavings';
import { provimuxApi } from '../../api/provimuxApi';
import type { ProvimuxSavingsPeriod } from '../../api/types';
import { usePageClock } from '../shared/clocks';
import { useProvimuxResource } from '../shared/useProvimuxResource';
import { formatClock, formatExact, screenNow } from '../time';
import { DEFAULT_PERIOD, SAVINGS_PERIODS, isSavingsPeriod } from './logic';
import { SavingsUnavailableBanner, SavingsUnavailableView } from './SavingsUnavailable';
import { SavingsView } from './SavingsView';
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
