import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle, IconInfo, IconShield } from '@/components/ui/icons';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type { ProvimuxVirtualModelsResponse } from '../../api/types';
import { switchState, type OtherItem, type UsageState } from './onlyVirtualModelsAnswer';
import { dropIgnoredBody, switchBody, type OnlyVirtualModelsSetting } from './onlyVirtualModelsSetting';
import type { RuleApplying } from './ruleApplied';
import { PreviewPanel } from './OnlyVirtualModelsPreview';
import shared from '../shared/Shared.module.scss';
import page from './ModelsPage.module.scss';
import styles from './OnlyVirtualModels.module.scss';

/** One write of the setting: the whole object, with what it means for the notification. */
export interface VirtualModelsWrite {
  body: Record<string, unknown>;
  kind: 'keep' | 'unkeep' | 'on' | 'off' | 'drop-ignored';
  /** The names kept or no longer kept; the ignored entries removed. */
  names: string[];
  /** Which button is busy while it runs. */
  id: string;
}

/** What the Models page holds of the setting, for the parts below. */
export interface VirtualModelsState {
  answer: ProvimuxVirtualModelsResponse;
  setting: OnlyVirtualModelsSetting;
  /** Virtual models, by key (the gateway's list and the read's `keep`). */
  virtualKeys: ReadonlySet<string>;
  /** Every other model, used ones first. */
  others: readonly OtherItem[];
  /** Models served that are neither bare virtual models nor among `others`: accounts' prefixed copies. */
  alsoServed: number;
  usage: UsageState;
  /** The day from which the names tools sent are counted, when it falls inside the 30 days. */
  usageSince?: string | null;
  /** The page's last write is not applied by the gateway yet: the answer still describes the rule before it. */
  applying?: RuleApplying;
  /** Why nothing can be written now, said in a line (edits not saved, no tag); null when it can. */
  blocked: string | null;
  /** A write or a read is running: every action waits, without a line. */
  busy: boolean;
  /** The write running: its id. */
  writing: string | null;
  write: (write: VirtualModelsWrite) => Promise<boolean>;
  /** The server's now, for "2 minutes ago". */
  nowMs: number;
}

// --- the switch -------------------------------------------------------------------------------------------

export interface SwitchProps {
  state: VirtualModelsState;
  /** Virtual models as the list shows them: kept chips can stop keeping there. */
  virtualModels: ReadonlyArray<{ key: string; name: string; kept: boolean }>;
  previewOpen: boolean;
  onPreview: (open: boolean) => void;
  /** "Show what isn't served": unfold that part of the list and bring it into view. */
  onShowNotServed: () => void;
}

/**
 * "Serve only virtual models": the switch, its state in one line, and, opened by turning it on, the
 * preview of what stops being served, where models tools use are kept in one click before anything is
 * switched. Turning it off asks nothing.
 */
export function OnlyVirtualModelsSwitch({
  state,
  virtualModels,
  previewOpen,
  onPreview,
  onShowNotServed,
}: SwitchProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const { answer, setting, others } = state;
  const applied = switchState(answer);
  const pending = applied !== 'not-applied' ? (state.applying ?? null) : null;
  const where = pending ? (setting.enabled ? 'on' : 'off') : applied;
  const served = virtualModels.length;
  const total = served + state.alsoServed + others.length;
  const preview = previewOpen && where === 'off' && applied === 'off';
  const switching = state.writing === 'switch';

  const toggle = (next: boolean) => {
    if (where === 'on' && !next) {
      void state.write({ body: switchBody(setting, false), kind: 'off', names: [], id: 'switch' });
      return;
    }
    if (where === 'off' && next && applied === 'on') {
      void state.write({ body: switchBody(setting, true), kind: 'on', names: [], id: 'switch' });
      return;
    }
    if (where === 'off') onPreview(next);
  };

  const stateText =
    where === 'not-applied'
      ? t('provimux.only_virtual_models.state_not_applied')
      : pending === 'applying'
        ? t('provimux.only_virtual_models.state_applying')
        : pending === 'late'
          ? t('provimux.only_virtual_models.state_late')
          : where === 'on'
            ? t('provimux.common.on')
            : preview
              ? t('provimux.only_virtual_models.state_preview')
              : t('provimux.common.off');

  const status = (() => {
    if (pending === 'applying')
      return { tone: 'busy', text: t('provimux.only_virtual_models.status_applying') };
    if (pending === 'late')
      return { tone: 'warning', text: t('provimux.only_virtual_models.status_late') };
    if (where === 'not-applied') {
      return {
        tone: undefined,
        text:
          answer.only_virtual_models.not_applied === 'home'
            ? t('provimux.only_virtual_models.status_home')
            : t('provimux.only_virtual_models.status_not_applied'),
      };
    }
    if (where === 'on') {
      return served === 0
        ? { tone: 'warning', text: t('provimux.only_virtual_models.status_on_none') }
        : {
            tone: 'on',
            text: t('provimux.only_virtual_models.status_on', {
              count: served + state.alsoServed,
              others: t('provimux.only_virtual_models.not_served_count', { count: others.length }),
            }),
          };
    }
    return {
      tone: undefined,
      text:
        served === 0
          ? t('provimux.only_virtual_models.status_off_none', { count: total })
          : t('provimux.only_virtual_models.status_off', {
              count: total,
              virtual: t('provimux.only_virtual_models.virtual_count', { count: served }),
            }),
    };
  })();

  return (
    <section
      className={styles.switchCard}
      data-state={where === 'on' ? 'on' : preview ? 'preview' : where}
      aria-labelledby={titleId}
    >
      <div className={styles.switchHead}>
        <span className={styles.switchIcon} aria-hidden="true">
          <IconShield size={17} />
        </span>
        <div className={styles.switchTitles}>
          <h2 id={titleId} className={styles.switchTitle}>
            {t('provimux.only_virtual_models.title')}
          </h2>
          <p className={styles.switchLede}>{t('provimux.only_virtual_models.lede')}</p>
        </div>
        <div className={styles.switchControl}>
          <ToggleSwitch
            checked={where === 'on' || preview}
            onChange={toggle}
            disabled={
              where === 'not-applied' ||
              switching ||
              pending === 'applying' ||
              (where === 'on' && (state.blocked !== null || state.busy))
            }
            ariaLabel={t('provimux.only_virtual_models.switch_label')}
            labelPosition="left"
            label={<span className={shared.switchState}>{stateText}</span>}
          />
        </div>
      </div>

      {/* While the preview is open, its first line says it better; not a change still being applied. */}
      {!preview || pending ? (
        <p
          className={styles.switchStatus}
          data-tone={status.tone}
          role="status"
          aria-busy={pending === 'applying' || undefined}
        >
          <span>
            {pending === 'late' ? (
              <IconAlertTriangle size={13} className={styles.statusIcon} aria-hidden="true" />
            ) : pending === 'applying' ? (
              <span className={styles.statusPulse} aria-hidden="true" />
            ) : null}
            {status.text}
          </span>
          {where === 'on' && !pending && others.length > 0 ? (
            <button type="button" className={page.textButton} onClick={onShowNotServed}>
              {t('provimux.only_virtual_models.show_not_served')}
            </button>
          ) : null}
        </p>
      ) : null}

      {where === 'on' && state.blocked !== null ? (
        <p className={styles.blocked}>
          <IconInfo size={13} />
          <span>{state.blocked}</span>
        </p>
      ) : null}

      <IgnoredLine state={state} />

      {preview ? (
        <PreviewPanel
          state={state}
          virtualModels={virtualModels}
          onCancel={() => onPreview(false)}
        />
      ) : null}
    </section>
  );
}

/**
 * keep entries the gateway ignores (a pattern, an empty one, `auto`), with a way to take them out. `auto` gets its
 * own reason: it looks like a name, so "not a pattern or empty" would not say why.
 */
function IgnoredLine({ state }: { state: VirtualModelsState }) {
  const { t } = useTranslation();
  const ignored = state.answer.keep_ignored;
  if (!ignored.length) return null;
  const values = ignored.map((entry) => entry.value);
  const reserved = ignored.filter((entry) => entry.reason === 'reserved');
  return (
    <p className={styles.ignored}>
      <IconInfo size={13} />
      <span>
        {t('provimux.only_virtual_models.ignored', {
          count: ignored.length,
          values: values.map((value) => (value.trim() ? value : '""')).join(', '),
        })}{' '}
        {reserved.length ? (
          <>
            {t('provimux.only_virtual_models.ignored_reserved', {
              value: reserved[0].value.trim(),
            })}{' '}
          </>
        ) : null}
        <button
          type="button"
          className={page.textButton}
          disabled={state.blocked !== null || state.busy}
          title={state.blocked ?? undefined}
          onClick={() =>
            void state.write({
              body: dropIgnoredBody(state.setting, values),
              kind: 'drop-ignored',
              names: values,
              id: 'ignored',
            })
          }
        >
          {t('provimux.only_virtual_models.ignored_remove', { count: ignored.length })}
        </button>
      </span>
    </p>
  );
}
