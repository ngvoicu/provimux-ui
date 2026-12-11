import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle } from '@/components/ui/icons';
import { IconLiveLists } from '../../components/ProvimuxIcons';
import { AccessBadge } from '../shared/AccessBadge';
import { ProviderPill } from '../shared/ProviderPill';
import { useOpenInAccounts } from '../shared/accountsLink';
import type { ModelDetail, RouteLine } from './catalog';
import type { NameCardProps } from './NameCard';
import { Cooldown, ListAge, Priority } from './NameLineParts';
import { providerName } from './labels';
import styles from './ModelsPage.module.scss';

/**
 * Where the values a route's requests are sent with come from, naming the company: "Codex's own list offers this
 * model, but Provimux's built-in list doesn't have it yet. For requests sent upstream, not providers.dev and not the
 * model's limits: context from Codex's list; output: a default; …".
 */
function estimatedHint(t: TFunction, line: RouteLine): string {
  const provider = providerName(t, line.provider, line.host);
  const detail = line.detail;
  if (!detail) return t('provimux.models.estimated_hint', { provider });
  const value = (what: string, source: ModelDetail['context']) =>
    source === 'live'
      ? t('provimux.models.limit_from_list', { what, provider })
      : source === 'built-in'
        ? t('provimux.models.limit_built_in', { what })
        : t('provimux.models.limit_default', { what });
  // The joining is the language's own (Chinese has no spaces and its own semicolon and full stop).
  return t('provimux.models.estimated_full', {
    lead:
      line.estimated === 'new'
        ? t('provimux.models.estimated_lead', { provider })
        : t('provimux.models.estimated_default_lead'),
    limits: [
      value(t('provimux.models.limit_context'), detail.context),
      value(t('provimux.models.limit_output'), detail.output),
      value(t('provimux.models.limit_reasoning'), detail.reasoning),
    ].join(t('provimux.models.limit_separator')),
  });
}

/** The sentence a line's issue, or its state, reads as; null when there is nothing to say. */
function lineSentence(t: TFunction, line: RouteLine, routesKnown: boolean): string | null {
  if (line.state === 'removed') return null;
  if (line.off) return t('provimux.models.line_off');
  switch (line.issue) {
    case 'incomplete':
      return t('provimux.models.issue_incomplete');
    case 'same-as-name':
      return t('provimux.models.issue_same_as_name');
    case 'duplicate':
      return t('provimux.models.issue_duplicate', {
        source: t('provimux.models.source_login', {
          name: providerName(t, line.provider, line.host),
        }),
      });
    case 'shadowed':
      return t('provimux.models.issue_shadowed');
    default:
      break;
  }
  if (line.state === 'idle' && routesKnown) return t('provimux.models.line_not_served');
  return null;
}

export function Line({
  line,
  pool,
  name,
  routesKnown,
  offsetMs,
  locked,
  edit,
}: {
  line: RouteLine;
  /** The pool's other models on this route (an OpenAI-compatible entry with several under the name). */
  pool: readonly RouteLine[];
  name: string;
  routesKnown: boolean;
  offsetMs: number;
  locked: boolean;
  edit: NameCardProps['edit'];
}) {
  const { t } = useTranslation();
  const openInAccounts = useOpenInAccounts();
  const sentence = lineSentence(t, line, routesKnown);
  const blocking =
    line.issue === 'incomplete' || line.issue === 'same-as-name' || line.issue === 'duplicate';
  const rankTitle =
    line.rank === null
      ? line.state === 'removed'
        ? undefined
        : routesKnown || line.priority !== null
          ? t('provimux.models.rank_none')
          : t('provimux.models.rank_unknown')
      : line.sharesRank
        ? t('provimux.models.rank_shared', { rank: line.rank })
        : t('provimux.models.rank', { rank: line.rank });
  const sameName = line.upstream.trim().toLowerCase() === name.trim().toLowerCase();
  return (
    <li
      className={styles.line}
      data-state={line.state}
      data-off={line.off || undefined}
      data-issue={line.issue ? (blocking ? 'error' : 'warn') : undefined}
    >
      <div className={styles.lineMain}>
        <span
          className={styles.rank}
          data-shared={line.sharesRank || undefined}
          data-tried={line.rank !== null || undefined}
          title={rankTitle}
          aria-label={rankTitle}
        >
          {line.rank ?? '–'}
        </span>
        <AccessBadge access={line.access} kind={null} />
        <ProviderPill provider={line.provider} host={line.host} />
        {line.account && line.loginFile ? (
          <button
            type="button"
            className={`${styles.account} ${styles.accountLink}`}
            title={t('provimux.models.open_login', { name: line.account })}
            onClick={() => openInAccounts(line.loginFile!)}
          >
            {line.account}
          </button>
        ) : line.account ? (
          <span className={styles.account}>{line.account}</span>
        ) : null}
        {line.keyName ? (
          <span
            className={styles.keyName}
            title={t('provimux.models.key_name_title', { key: line.keyName })}
          >
            {t('provimux.models.key_name', { key: line.keyName })}
          </span>
        ) : null}
        <span className={styles.sends} data-same={sameName || undefined}>
          <span aria-hidden="true">→</span>
          <span className="visually-hidden">{t('provimux.models.sends')}</span>
          <code>{line.upstream}</code>
          {line.learned ? (
            <span
              className={styles.learned}
              title={t('provimux.models.learned_hint', {
                provider: providerName(t, line.provider, line.host),
              })}
            >
              <IconLiveLists size={11} aria-hidden="true" />
              {t('provimux.models.tag_learned')}
            </span>
          ) : null}
          {line.estimated ? (
            <span className={styles.estimated} title={estimatedHint(t, line)}>
              {line.estimated === 'new'
                ? t('provimux.models.tag_estimated')
                : t('provimux.models.tag_estimated_default')}
            </span>
          ) : null}
          {pool.map((mate) => (
            <span key={mate.key} className={styles.poolMate} data-state={mate.state}>
              <span className={styles.poolOr} title={t('provimux.models.several_hint')}>
                {t('provimux.models.several_or')}
              </span>
              <code>{mate.upstream}</code>
              {mate.state === 'changed' || mate.state === 'removed' ? (
                <span className={styles.tag} data-tone={mate.state}>
                  {t(
                    mate.state === 'changed'
                      ? 'provimux.models.tag_changed'
                      : 'provimux.models.tag_removed'
                  )}
                </span>
              ) : null}
            </span>
          ))}
        </span>
        <span className={styles.lineEnd}>
          {line.cooldown ? (
            <Cooldown cooldown={line.cooldown} upstream={line.upstream} offsetMs={offsetMs} />
          ) : null}
          {line.list ? <ListAge line={line} offsetMs={offsetMs} /> : null}
          <Priority line={line} locked={locked} edit={edit} />
          {line.state === 'new' ? (
            <span className={styles.tag} data-tone="new">
              {t('provimux.models.tag_unsaved')}
            </span>
          ) : line.state === 'changed' ? (
            <span className={styles.tag} data-tone="changed">
              {t('provimux.models.tag_changed')}
            </span>
          ) : line.state === 'removed' ? (
            <span className={styles.tag} data-tone="removed">
              {t('provimux.models.tag_removed')}
            </span>
          ) : null}
        </span>
      </div>
      {sentence ? (
        <p className={styles.lineSentence} data-tone={line.issue || line.off ? 'warn' : undefined}>
          {line.issue ? <IconAlertTriangle size={12} /> : null}
          <span>{sentence}</span>
        </p>
      ) : null}
    </li>
  );
}
