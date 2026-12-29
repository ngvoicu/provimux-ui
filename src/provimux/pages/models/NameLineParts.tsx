import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { IconTimer } from '@/components/ui/icons';
import type { ProvimuxRecordedCooldown } from '../../api/types';
import { setKeyPriority } from '../aliases/priority';
import { listAge, sourceKind } from '../modelLists/logic';
import { useOpenInAccounts } from '../shared/accountsLink';
import { formatDuration, formatExact, formatRelative, serverNow, timeMs } from '../time';
import { usePageClock, useSecondClock } from '../shared/clocks';
import type { RouteLine } from './catalog';
import type { Commit } from './commit';
import { providerName } from './labels';
import styles from './ModelsPage.module.scss';

const KNOWN_REASONS = new Set([
  'quota',
  'credential_quota',
  'transient_rate_limit',
  'transient_error',
  'unauthorized',
  'payment_required',
  'not_found',
  'model_not_supported',
  'invalid_grant',
  'cloudflare_challenge',
]);

/** A cooldown's reason and details in words: "quota · HTTP 429 · this model · backoff level 2". */
function cooldownDetails(
  t: TFunction,
  cooldown: ProvimuxRecordedCooldown,
  upstream: string
): { reason: string; details: string } {
  const reason = KNOWN_REASONS.has(cooldown.reason)
    ? t(`provimux.cooldown.reason.${cooldown.reason}`)
    : t('provimux.cooldown.reason.unknown', { code: cooldown.reason });
  const scope =
    cooldown.scope === 'credential'
      ? t('provimux.cooldown.scope_credential')
      : cooldown.scope === 'model'
        ? cooldown.model && cooldown.model !== upstream
          ? t('provimux.cooldown.scope_model_as', { model: cooldown.model })
          : t('provimux.cooldown.scope_model')
        : t('provimux.cooldown.scope_unknown', { scope: cooldown.scope });
  const details = [
    reason,
    cooldown.http_status !== null ? `HTTP ${cooldown.http_status}` : null,
    scope,
    cooldown.backoff_level !== null
      ? t('provimux.cooldown.backoff', { level: cooldown.backoff_level })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return { reason, details };
}

/**
 * A cooldown Provimux recorded on the route, counting down: a record (when it ends, why), never a verdict
 * that the route is unavailable.
 */
export function Cooldown({
  cooldown,
  upstream,
  offsetMs,
}: {
  cooldown: ProvimuxRecordedCooldown;
  upstream: string;
  offsetMs: number;
}) {
  const { t, i18n } = useTranslation();
  const now = serverNow(useSecondClock(), offsetMs);
  const until = timeMs(cooldown.until) ?? now;
  const left = until - now;
  const { reason, details } = cooldownDetails(t, cooldown, upstream);
  return (
    <span
      className={styles.cooldown}
      data-ended={left <= 0 || undefined}
      title={`${t('provimux.cooldown.until', { time: formatExact(until, i18n.language) })} · ${details}`}
    >
      <IconTimer size={12} />
      {left > 0
        ? t('provimux.models.cooldown_left', { duration: formatDuration(left), reason })
        : t('provimux.models.cooldown_ended')}
    </span>
  );
}

/** A login's model list: its source and how old it is (what the Model lists page showed per login). */
export function ListAge({ line, offsetMs }: { line: RouteLine; offsetMs: number }) {
  const { t, i18n } = useTranslation();
  const list = line.list!;
  const now = serverNow(usePageClock(), offsetMs);
  const kind = sourceKind(list.source);
  const fetched = timeMs(list.live.fetched_at);
  const source =
    kind === 'live'
      ? t('provimux.models.list_live', { provider: providerName(t, line.provider, line.host) })
      : kind === 'unknown'
        ? t('provimux.models.list_unknown', { source: list.source })
        : t(`provimux.models.list_${kind === 'built-in' ? 'built_in' : kind}`);
  // A held list a day old means its fetches have been failing; after 7 days the login no longer uses it.
  const age = listAge(list, now);
  const text =
    kind === 'live' && fetched !== null
      ? t('provimux.models.list_age', { source, age: formatRelative(fetched, now, i18n.language) })
      : t('provimux.models.list_only', { source });
  return (
    <span
      className={styles.listAge}
      data-age={age === 'old' || age === 'expired' ? age : undefined}
      title={
        list.live.listed_models !== null
          ? t('provimux.models.list_hint', { count: list.live.listed_models })
          : undefined
      }
    >
      {text}
    </span>
  );
}

/**
 * The priority a route is tried with. An API key's is stored in the configuration this page writes, so it
 * is changed here and written when Apply is pressed (it applies to every model of the key); a login's is in
 * its login file, set on Accounts.
 */
export function Priority({
  line,
  locked,
  onCommit,
}: {
  line: RouteLine;
  locked: boolean;
  onCommit: Commit;
}) {
  const { t } = useTranslation();
  const openInAccounts = useOpenInAccounts();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false);
  const value = line.priority === null ? '?' : String(line.priority);
  // A route of an API key the page knows (a login type's entry is never an 'api' route).
  const keyEntry = line.access === 'api' && line.entryId !== null;

  if (line.state === 'removed') return null;
  if (keyEntry && editing) {
    const parsed = /^-?\d+$/.test(text.trim()) ? Number(text.trim()) : null;
    const apply = async () => {
      if (parsed === null || writing) return;
      if (parsed === line.priority) return setEditing(false);
      setWriting(true);
      const result = await onCommit((draft) => setKeyPriority(draft, line.entryId!, parsed), {
        saved: t('provimux.models.priority_saved', {
          account: line.account ?? providerName(t, line.provider, line.host),
          value: parsed,
        }),
      });
      setWriting(false);
      // Not sent (the page was reading or writing): the field stays, to press Apply again.
      if (result !== 'busy' && result !== 'blocked') setEditing(false);
    };
    return (
      <span className={styles.priorityEdit}>
        <label>
          <span className="visually-hidden">{t('provimux.models.priority_label')}</span>
          <input
            className={styles.priorityInput}
            value={text}
            inputMode="numeric"
            autoFocus
            disabled={writing}
            aria-invalid={parsed === null || undefined}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void apply();
              if (event.key === 'Escape') setEditing(false);
            }}
          />
        </label>
        <button
          type="button"
          className={styles.ghost}
          disabled={parsed === null || writing || locked}
          aria-busy={writing || undefined}
          onClick={() => void apply()}
        >
          {t('provimux.models.apply')}
        </button>
        <button
          type="button"
          className={styles.ghost}
          disabled={writing}
          onClick={() => setEditing(false)}
        >
          {t('provimux.models.cancel')}
        </button>
        <span className={styles.priorityHint}>{t('provimux.models.priority_apply_hint')}</span>
      </span>
    );
  }
  if (keyEntry) {
    return (
      <button
        type="button"
        className={styles.priority}
        data-edited={line.priorityEdited || undefined}
        disabled={locked}
        title={t('provimux.models.priority_key_title')}
        onClick={() => {
          setText(line.priority === null ? '0' : String(line.priority));
          setEditing(true);
        }}
      >
        {t('provimux.models.priority', { value })}
      </button>
    );
  }
  if (line.access === 'sub' && line.loginFile) {
    return (
      <button
        type="button"
        className={styles.priority}
        title={t('provimux.models.priority_login_title')}
        onClick={() => openInAccounts(line.loginFile!)}
      >
        {t('provimux.models.priority', { value })}
      </button>
    );
  }
  return (
    <span
      className={styles.priority}
      data-static
      title={
        line.access === 'api'
          ? t('provimux.models.priority_key_hint')
          : t('provimux.models.priority_login_title')
      }
    >
      {t('provimux.models.priority', { value })}
    </span>
  );
}
