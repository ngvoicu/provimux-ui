import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle, IconInfo, IconShield } from '@/components/ui/icons';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type { ProvimuxVirtualModelsResponse } from '../../api/types';
import type { OtherItem, UsageState } from './onlyVirtualModelsAnswer';
import { dropIgnoredBody, switchBody, type OnlyVirtualModelsSetting } from './onlyVirtualModelsSetting';
import { policyOf } from './policyState';
import type { RuleApplying } from './ruleApplied';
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

// --- the policy line --------------------------------------------------------------------------------------

export interface SwitchProps {
  state: VirtualModelsState;
  /** Virtual models as the list shows them: kept chips can stop keeping in the preview. */
  virtualModels: ReadonlyArray<{ key: string; name: string; kept: boolean }>;
  /** How many names tools asked for and were refused: the line's warning, which opens their sheet. */
  refused: number;
  /** Turned on while it is off: the preview sheet, where it is confirmed. */
  onPreview: () => void;
  /** "Review": the refused names, in their sheet. */
  onReview: () => void;
  /** "N not served": the Provider models view, which lists them. */
  onShowNotServed: () => void;
}

/**
 * "Serve only virtual models" in one line above the three views: what it is, where it stands and what that
 * serves, a warning when tools were refused, and the switch. Turning it on opens the preview in a sheet, where
 * it is confirmed; turning it off asks nothing. A change the gateway has not applied yet, a gateway where the
 * setting does not apply, and what keeps the page from writing are said here, in words, never left out.
 */
export function OnlyVirtualModelsSwitch({
  state,
  virtualModels,
  refused,
  onPreview,
  onReview,
  onShowNotServed,
}: SwitchProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const ledeId = useId();
  const { answer, setting, others } = state;
  const { applied, pending, where } = policyOf(state);
  const served = virtualModels.length;
  const total = served + state.alsoServed + others.length;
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
    if (where === 'off' && next) onPreview();
  };

  // What the line says after its title: a word for where the switch stands, then what that serves, or the
  // sentence that says why it is not simply on or off.
  const status: { tone?: 'on' | 'busy' | 'warning'; word?: string; text?: string } = (() => {
    if (pending === 'applying') {
      return {
        tone: 'busy',
        word: t('provimux.only_virtual_models.state_applying'),
        text: t('provimux.only_virtual_models.status_applying'),
      };
    }
    if (pending === 'late') {
      return {
        tone: 'warning',
        word: t('provimux.only_virtual_models.state_late'),
        text: t('provimux.only_virtual_models.status_late'),
      };
    }
    if (where === 'not-applied') {
      return {
        word: t('provimux.only_virtual_models.state_not_applied'),
        text:
          answer.only_virtual_models.not_applied === 'home'
            ? t('provimux.only_virtual_models.status_home')
            : t('provimux.only_virtual_models.status_not_applied'),
      };
    }
    if (where === 'on') {
      return served === 0
        ? { tone: 'warning', text: t('provimux.only_virtual_models.status_on_none') }
        : { tone: 'on', word: t('provimux.common.on') };
    }
    return { word: t('provimux.common.off') };
  })();
  // The counts stand only where the answer describes the rule the switch shows: not while a change waits. On
  // counts what is served, beside what is not; Off serves every model, and says so ("184 served" alone read as
  // 184 virtual models), or nothing more when no account offers a model.
  const counts = !pending && where !== 'not-applied' && !(where === 'on' && served === 0);
  const servedLine =
    where === 'on'
      ? t('provimux.only_virtual_models.line_served', { count: served + state.alsoServed })
      : total > 0
        ? t('provimux.only_virtual_models.line_all_served', { count: total })
        : null;
  const dot = (
    <span className={styles.policyDot} aria-hidden="true">
      ·
    </span>
  );

  return (
    <section
      className={styles.policy}
      data-state={where}
      data-tone={status.tone}
      aria-labelledby={titleId}
    >
      <div className={styles.policyLine}>
        <span className={styles.policyIcon} aria-hidden="true">
          <IconShield size={15} />
        </span>
        <h2
          id={titleId}
          className={styles.policyTitle}
          title={t('provimux.only_virtual_models.lede')}
        >
          {t('provimux.only_virtual_models.title')}
        </h2>
        <p
          className={styles.policyStatus}
          data-tone={status.tone}
          role="status"
          aria-busy={pending === 'applying' || undefined}
        >
          {pending === 'late' || (where === 'on' && served === 0 && !pending) ? (
            <IconAlertTriangle size={13} className={styles.statusIcon} aria-hidden="true" />
          ) : pending === 'applying' ? (
            <span className={styles.statusPulse} aria-hidden="true" />
          ) : null}
          {status.word ? <span className={styles.policyWord}>{status.word}</span> : null}
          {status.word && status.text ? (
            <span className={`${styles.policyDot} ${styles.policyDotText}`} aria-hidden="true">
              ·
            </span>
          ) : null}
          {status.text ? <span className={styles.policyText}>{status.text}</span> : null}
          {counts && servedLine !== null ? (
            <>
              {dot}
              <span>{servedLine}</span>
              {where === 'on' && others.length > 0 ? (
                <>
                  {dot}
                  <button
                    type="button"
                    className={styles.policyLink}
                    title={t('provimux.only_virtual_models.show_not_served')}
                    onClick={onShowNotServed}
                  >
                    {t('provimux.only_virtual_models.not_served_count', { count: others.length })}
                  </button>
                </>
              ) : null}
            </>
          ) : null}
        </p>
        {refused > 0 ? (
          <button
            type="button"
            className={styles.policyRefused}
            aria-haspopup="dialog"
            onClick={onReview}
          >
            <IconAlertTriangle size={13} aria-hidden="true" />
            <span>{t('provimux.only_virtual_models.refused_review', { count: refused })}</span>
          </button>
        ) : null}
        <span className={styles.policySwitch}>
          <ToggleSwitch
            checked={where === 'on'}
            onChange={toggle}
            disabled={
              where === 'not-applied' ||
              switching ||
              pending === 'applying' ||
              (where === 'on' && (state.blocked !== null || state.busy))
            }
            ariaLabel={t('provimux.only_virtual_models.switch_label')}
            ariaDescribedBy={ledeId}
          />
        </span>
        {/* What the setting does: the switch's description, and the preview's first sentence. */}
        <span id={ledeId} className="visually-hidden">
          {t('provimux.only_virtual_models.lede')}
        </span>
      </div>

      {where === 'on' && state.blocked !== null ? (
        <p className={styles.blocked}>
          <IconInfo size={13} />
          <span>{state.blocked}</span>
        </p>
      ) : null}

      <IgnoredLine state={state} />
    </section>
  );
}

/**
 * The line when the gateway's answer about the setting could not be read: the same place, saying so. The switch
 * is not drawn: where it stands is not known.
 */
export function OnlyVirtualModelsUnread({ message }: { message: string }) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <section
      className={styles.policy}
      data-state="unread"
      data-tone="warning"
      aria-labelledby={titleId}
    >
      <div className={styles.policyLine}>
        <span className={styles.policyIcon} aria-hidden="true">
          <IconShield size={15} />
        </span>
        <h2 id={titleId} className={styles.policyTitle}>
          {t('provimux.only_virtual_models.title')}
        </h2>
        <p className={styles.policyStatus} data-tone="warning" role="alert">
          <IconAlertTriangle size={13} className={styles.statusIcon} aria-hidden="true" />
          <span className={styles.policyText}>
            {t('provimux.only_virtual_models.read_failed', { message })}
          </span>
        </p>
      </div>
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
