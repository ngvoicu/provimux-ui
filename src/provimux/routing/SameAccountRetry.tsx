import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { formatClock, formatExact, timeMs } from '../pages/time';
import { SAME_ACCOUNT_RETRY_SETTING } from './sameAccountRetryApi';
import {
  formatWaitMs,
  formatWaitRange,
  sameAccountRetryMode,
  type SameAccountRetryLoad,
} from './sameAccountRetryLogic';
import { useSameAccountRetry } from './useSameAccountRetry';
import styles from './SameAccountRetry.module.scss';

const K = 'provimux.same_account_retry';

export type SameAccountRetryVariant = 'policy' | 'config';

export interface ProvimuxSameAccountRetryProps {
  /** Changes whenever the parent page reloaded or saved configuration. */
  readAgainWhen?: unknown;
  /** Layout variant: compact sidebar block on Routing, wider card on Config -> Network. */
  variant?: SameAccountRetryVariant;
  /** Matches read-only section disablement for the retry button on read failure. */
  disabled?: boolean;
}

/**
 * Read-only status panel for Provimux's `routing.retry.same-account-retry`, wired to
 * `GET /v8/management/provimux/same-account-retry`. Renders nothing while loading or when
 * the gateway answers 404 (stock upstream CLIProxyAPI v8 or an older Provimux).
 */
export function ProvimuxSameAccountRetry({
  readAgainWhen,
  variant = 'policy',
  disabled = false,
}: ProvimuxSameAccountRetryProps) {
  const id = useId();
  const { load, reload } = useSameAccountRetry(readAgainWhen);
  return (
    <SameAccountRetryView
      id={id}
      load={load}
      variant={variant}
      disabled={disabled}
      onRead={() => void reload()}
    />
  );
}

export interface SameAccountRetryViewProps {
  id: string;
  load: SameAccountRetryLoad;
  variant?: SameAccountRetryVariant;
  disabled?: boolean;
  onRead: () => void;
}

/**
 * Pure presentation of the live `same-account-retry` status. Hidden gracefully on HTTP 404
 * (`kind === 'absent'`) and while loading; surfaces enabled/configured-vs-default, Home mode
 * distinction, applies scope, wait bounds, and accurate in-memory executor-call counters.
 */
export function SameAccountRetryView({
  id,
  load,
  variant = 'policy',
  disabled = false,
  onRead,
}: SameAccountRetryViewProps) {
  const { t, i18n } = useTranslation();

  if (load.kind === 'loading' || load.kind === 'absent') return null;

  const containerClass = variant === 'config' ? styles.card : styles.block;

  if (load.kind === 'error') {
    return (
      <section className={containerClass} aria-labelledby={`${id}-title`} data-variant={variant}>
        <div className={styles.head}>
          <h3 id={`${id}-title`} className={styles.title}>
            {t(`${K}.title`)}
          </h3>
          <span className={styles.readonlyTag}>{t(`${K}.read_only`)}</span>
        </div>
        <p className={styles.note} data-tone="warning" role="alert">
          {t(`${K}.read_failed`, { message: load.message })}
        </p>
        <div className={styles.actions}>
          <Button size="sm" variant="secondary" disabled={disabled} onClick={onRead}>
            {t(`${K}.read_again`)}
          </Button>
        </div>
      </section>
    );
  }

  const { state } = load;
  const mode = sameAccountRetryMode(state);
  const waitRange = formatWaitRange(t, state.waitMinMs, state.waitMaxMs);
  const retryAfterMax = formatWaitMs(t, state.retryAfterMaxMs);
  const sinceMs = timeMs(state.since);
  const observedMs = timeMs(state.observedAt);
  const formatCount = (value: number) => value.toLocaleString(i18n.language);

  const provenanceLabel = state.setInFile
    ? t(`${K}.source_configured`)
    : t(`${K}.source_default`);

  const offCopy = state.setInFile
    ? state.defaultEnabled
      ? t(`${K}.off_configured_default_on`)
      : t(`${K}.off_configured`)
    : t(`${K}.off_default`);

  return (
    <section
      className={containerClass}
      aria-labelledby={`${id}-title`}
      data-mode={mode}
      data-variant={variant}
    >
      <div className={styles.head}>
        <h3 id={`${id}-title`} className={styles.title}>
          {t(`${K}.title`)}
        </h3>
        <span className={styles.pill} data-mode={mode}>
          <span className={styles.dot} aria-hidden="true" />
          {t(`${K}.state_${mode}`)}
        </span>
      </div>

      <div className={styles.metaRow}>
        <span className={styles.badge} data-configured={state.setInFile}>
          {provenanceLabel}
        </span>
        <span className={styles.readonlyTag}>{t(`${K}.read_only`)}</span>
      </div>

      {mode === 'on' ? (
        <p className={styles.now}>
          {t(`${K}.on_text`, { wait: waitRange, retryAfter: retryAfterMax })}
        </p>
      ) : null}

      {mode === 'home' ? (
        <p className={styles.note} data-tone="warning">
          {t(`${K}.home_mode_note`)}
        </p>
      ) : null}

      {mode === 'off' ? <p className={styles.now}>{offCopy}</p> : null}

      <div className={styles.groups}>
        <div className={styles.group}>
          <p className={styles.groupLabel}>{t(`${K}.bounds_heading`)}</p>
          <dl className={styles.facts}>
            <div className={styles.factRow}>
              <dt>{t(`${K}.wait_bounds_label`)}</dt>
              <dd>{waitRange}</dd>
            </div>
            <div className={styles.factRow}>
              <dt>{t(`${K}.retry_after_max_label`)}</dt>
              <dd>{t(`${K}.retry_after_max_value`, { max: retryAfterMax })}</dd>
            </div>
          </dl>
        </div>

        <div className={styles.group}>
          <p className={styles.groupLabel}>
            {sinceMs !== null ? (
              <>
                {t(`${K}.counters_heading_since`)}{' '}
                <time
                  className={styles.sinceTime}
                  dateTime={state.since ?? undefined}
                  title={formatExact(sinceMs, i18n.language)}
                >
                  {formatClock(sinceMs, i18n.language, observedMs ?? undefined)}
                </time>
              </>
            ) : (
              t(`${K}.counters_heading`)
            )}
          </p>
          <dl className={styles.facts}>
            <div className={styles.factRow}>
              <dt>{t(`${K}.counter_second_calls`)}</dt>
              <dd>{formatCount(state.secondCalls)}</dd>
            </div>
            <div className={styles.factRow}>
              <dt>{t(`${K}.counter_without_error`)}</dt>
              <dd>{formatCount(state.secondCallsWithoutError)}</dd>
            </div>
            <div className={styles.factRow}>
              <dt>{t(`${K}.counter_with_error`)}</dt>
              <dd>{formatCount(state.secondCallsWithError)}</dd>
            </div>
            <div className={styles.factRow}>
              <dt>{t(`${K}.counter_left_during_wait`)}</dt>
              <dd>{formatCount(state.leftDuringWait)}</dd>
            </div>
          </dl>
        </div>
      </div>

      <p className={styles.accountingNote}>{t(`${K}.accounting_note`)}</p>

      <details className={styles.details}>
        <summary>{t(`${K}.details_label`)}</summary>
        <ul>
          <li>{t(`${K}.details_scope`)}</li>
          <li>{t(`${K}.details_exclusions`)}</li>
          <li>{t(`${K}.details_outcomes`)}</li>
        </ul>
        <p>
          {t(`${K}.details_setting`)} <code>{SAME_ACCOUNT_RETRY_SETTING}</code>
        </p>
      </details>
    </section>
  );
}
