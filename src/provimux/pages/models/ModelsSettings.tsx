import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconDownload, IconRefreshCw } from '@/components/ui/icons';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { useModelCatalogSync } from '@/features/authFiles/hooks/useModelCatalogSync';
import { useConfigStore, useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import { provimuxApi } from '../../api/provimuxApi';
import type { ProvimuxModel, ProvimuxModelListsResponse } from '../../api/types';
import { requestRefresh, type RefreshOutcome } from '../liveLists/refreshRequest';
import { DevinCoolingCard } from '../modelRoutes/DevinCoolingCard';
import { OpenRouterCard } from '../modelRoutes/OpenRouterCard';
import type { DevinCooling } from '../modelRoutes/useDevinCooling';
import { useRequestGuard } from '../shared/requestGuard';
import { formatClock, timeMs } from '../time';
import shared from '../shared/Shared.module.scss';
import styles from './ModelsPage.module.scss';

type RefreshState =
  { phase: 'idle' } | { phase: 'sending' } | { phase: 'answered'; outcome: RefreshOutcome };

export interface ModelsSettingsProps {
  models: readonly ProvimuxModel[];
  offsetMs: number;
  nowMs: number;
  devin: DevinCooling;
  /** The install has a Devin login: the Devin card is shown. */
  withDevin: boolean;
  /** The configuration has an OpenRouter entry: the OpenRouter card is shown. */
  withOpenRouter: boolean;
  /** Model lists' answer; null when the proxy has none (the card is not shown) or it is not read yet. */
  lists: ProvimuxModelListsResponse | null;
  onRoutesChanged: () => void;
  onListsChanged: () => void;
  /**
   * A card wrote the configuration (the live lists switch, Devin's quota pause): its tag moved, so the page reads
   * the configuration again, with its routes and lists, before its next write sends a stale If-Match.
   */
  onConfigWritten: () => void;
  onShowOpenRouter: () => void;
}

/**
 * The settings that decide what the list holds, as the cards of the page's Settings sheet
 * (`ModelsSettingsSheet`): the live model lists switch with its refresh, first; Devin's quota pause (only with
 * a Devin login); OpenRouter built in (only with an OpenRouter entry). One under the other: a sheet is narrow.
 */
export function ModelsSettings(props: ModelsSettingsProps) {
  const { withDevin, withOpenRouter, lists } = props;
  if (!withDevin && !withOpenRouter && !lists) return null;
  return (
    <div className={`${shared.features} ${styles.settings}`}>
      {lists ? (
        <ListsCard
          lists={lists}
          nowMs={props.nowMs}
          onChanged={props.onListsChanged}
          onWritten={props.onConfigWritten}
        />
      ) : null}
      {withDevin ? (
        <DevinCoolingCard
          models={props.models}
          offsetMs={props.offsetMs}
          nowMs={props.nowMs}
          devin={props.devin}
          onChanged={props.onConfigWritten}
        />
      ) : null}
      {withOpenRouter ? (
        <OpenRouterCard models={props.models} onShowModels={props.onShowOpenRouter} />
      ) : null}
    </div>
  );
}

/**
 * models.live-lists, and "Refresh lists now": what the Model lists page held, as one card. "Refresh lists now" is
 * `POST /models/refresh`, which updates the shared model catalog and, with live lists on, asks every login for its
 * list. With them off it cannot ask, so "Sync model catalog" stands beside it: the same catalog update, through
 * Auth Files' own action (`useModelCatalogSync`), the one the System page's models card had.
 */
function ListsCard({
  lists,
  nowMs,
  onChanged,
  onWritten,
}: {
  lists: ProvimuxModelListsResponse;
  nowMs: number;
  /** The lists may have moved (a refresh asked, the catalog synced): they and the routes are read again. */
  onChanged: () => void;
  /** The switch was written to the configuration: the page reads it again too. */
  onWritten: () => void;
}) {
  const { t, i18n } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState<RefreshState>({ phase: 'idle' });
  const refreshGuard = useRequestGuard();
  const switchGuard = useRequestGuard();
  const enabled = lists.options.live_lists;
  const { syncingModelCatalog, syncModelCatalog } = useModelCatalogSync(onChanged);

  const startRefresh = async () => {
    setRefresh({ phase: 'sending' });
    await requestRefresh(refreshGuard, (outcome) => {
      setRefresh({ phase: 'answered', outcome });
      if (outcome.kind !== 'failed') onChanged();
    });
  };

  const toggle = async (next: boolean) => {
    const { client, isCurrent } = switchGuard.begin();
    setSaving(true);
    try {
      await provimuxApi.setLiveLists(next, client);
      if (!isCurrent()) return;
      useConfigStore.getState().clearCache();
      showNotification(
        next ? t('provimux.lists.saved_on') : t('provimux.lists.saved_off'),
        'success'
      );
      onWritten();
    } catch (error) {
      if (!isCurrent()) return;
      showNotification(
        t('provimux.common.save_failed', { message: getErrorMessage(error) }),
        'error'
      );
    } finally {
      if (isCurrent()) setSaving(false);
    }
  };

  const status = (() => {
    if (refresh.phase === 'answered') {
      const { outcome } = refresh;
      if (outcome.kind === 'requested') {
        return {
          tone: undefined,
          text: t('provimux.live.refresh_requested', {
            time: formatClock(outcome.atMs, i18n.language, outcome.atMs),
          }),
        };
      }
      if (outcome.kind === 'catalog_failed') {
        return {
          tone: 'warning',
          text: t('provimux.live.refresh_catalog_failed', { message: outcome.message }),
        };
      }
      if (outcome.kind === 'unconfirmed') {
        return { tone: 'warning', text: t('provimux.live.refresh_unconfirmed') };
      }
      return {
        tone: 'error',
        text: t('provimux.live.refresh_failed', { message: outcome.message }),
      };
    }
    if (refresh.phase === 'sending') return null;
    return {
      tone: undefined,
      text:
        enabled === true ? t('provimux.models.lists_hint') : t('provimux.models.lists_off_hint'),
    };
  })();

  return (
    <section className={shared.feature} aria-labelledby="pmx-models-lists">
      <div className={shared.featureHead}>
        <div className={shared.featureTitles}>
          <h3 id="pmx-models-lists" className={shared.featureTitle}>
            {t('provimux.lists.switch_title')}
          </h3>
          <p className={shared.featureEyebrow}>
            <code>models.live-lists</code>
          </p>
        </div>
        <div className={shared.featureControl}>
          <ToggleSwitch
            checked={enabled === true}
            onChange={(next) => void toggle(next)}
            disabled={saving || enabled === null}
            ariaLabel={t('provimux.live.switch_label')}
            labelPosition="left"
            label={
              <span className={shared.switchState}>
                {enabled === null
                  ? t('provimux.common.unknown')
                  : enabled
                    ? t('provimux.common.on')
                    : t('provimux.common.off')}
              </span>
            }
          />
        </div>
      </div>
      <p className={shared.featureText}>
        {enabled === null
          ? t('provimux.live.unknown_text')
          : enabled
            ? t('provimux.lists.on_text')
            : t('provimux.lists.off_text')}
        {/* A server with self-refreshing key lists: the switch covers API keys too. */}
        {enabled !== null && lists.keys ? (
          <> {enabled ? t('provimux.models.lists_keys_on') : t('provimux.models.lists_keys_off')}</>
        ) : null}
      </p>
      <ReadingsStatusLine readings={lists.readings} nowMs={nowMs} />
      <div className={styles.refreshRow}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void startRefresh()}
          disabled={enabled !== true || refresh.phase === 'sending'}
          loading={refresh.phase === 'sending'}
        >
          <IconRefreshCw size={14} />
          {t('provimux.live.refresh_now')}
        </Button>
        {enabled !== true ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void syncModelCatalog()}
            disabled={syncingModelCatalog}
            loading={syncingModelCatalog}
          >
            {!syncingModelCatalog ? <IconDownload size={14} /> : null}
            {t('auth_files.sync_catalog_button')}
          </Button>
        ) : null}
        {status ? (
          <span
            className={styles.refreshHint}
            data-tone={status.tone}
            role={status.tone === 'error' ? 'alert' : status.tone ? 'status' : undefined}
            aria-live={status.tone ? undefined : 'polite'}
          >
            {status.text}
          </span>
        ) : (
          <span className={styles.refreshHint} aria-live="polite" />
        )}
      </div>
    </section>
  );
}

function ReadingsStatusLine({
  readings,
  nowMs,
}: {
  readings: ProvimuxModelListsResponse['readings'];
  nowMs: number;
}) {
  const { t, i18n } = useTranslation();
  if (readings.state === 'off' || readings.state === 'unknown') {
    if (!readings.last_failure) return null;
  }
  const parts: string[] = [];
  if (readings.state === 'held') {
    const generatedMs = timeMs(readings.generated_at);
    if (readings.dataset_version && generatedMs !== null) {
      parts.push(
        t('provimux.lists.readings_held', {
          version: readings.dataset_version,
          date: formatClock(generatedMs, i18n.language, nowMs),
        })
      );
    } else if (readings.dataset_version) {
      parts.push(t('provimux.lists.readings_held_version', { version: readings.dataset_version }));
    }
    if (readings.from_cache) parts.push(t('provimux.lists.readings_from_cache'));
  } else if (readings.state === 'none') {
    parts.push(t('provimux.lists.readings_none'));
  } else if (readings.state !== 'off' && readings.state !== 'unknown') {
    parts.push(t('provimux.lists.readings_unknown', { state: readings.state }));
  }
  const failureMs = timeMs(readings.last_failure?.at);
  const fetchedMs = timeMs(readings.fetched_at);
  if (failureMs !== null && (fetchedMs === null || failureMs > fetchedMs)) {
    parts.push(
      t('provimux.lists.readings_unreached', {
        since: formatClock(failureMs, i18n.language, nowMs),
      })
    );
  }
  if (!parts.length) return null;
  return <p className={shared.featureText}>{parts.join(' ')}</p>;
}
