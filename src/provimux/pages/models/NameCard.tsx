import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconAlertTriangle,
  IconChevronDown,
  IconChevronUp,
  IconPencil,
  IconPlus,
  IconX,
} from '@/components/ui/icons';
import type { ProvimuxModelRoutesResponse, ProvimuxOtherModel } from '../../api/types';
import type { Exclusion } from '../excluded/exclusions';
import type { AliasDraft, AliasEntry } from '../aliases/types';
import { paysPerToken } from '../keyLists/keyLists';
import type { NameItem, RouteLine } from './catalog';
import { ExcludedMark, NameDetails, PaidOverlap } from './NameCardParts';
import { Line } from './NameLine';
import { NameEditor } from './NameEditor';
import styles from './ModelsPage.module.scss';

export interface NameCardProps {
  id: string;
  item: NameItem;
  /** The exclusions that take this name out somewhere (by its name or a model it sends upstream). */
  excludedIn?: readonly Exclusion[];
  /** Opens Excluded models searched for this name; without it the mark is a plain link. */
  onShowExcluded?: (model: string) => void;
  draft: AliasDraft;
  entries: readonly AliasEntry[];
  routes: ProvimuxModelRoutesResponse | null;
  /** Registered models from `/provimux/virtual-models` `others` (includes held-back login models). */
  others?: readonly ProvimuxOtherModel[] | null;
  /** The proxy reports its routes: lines carry an order and a "not served now". */
  routesKnown: boolean;
  offsetMs: number;
  locked: boolean;
  open: boolean;
  onToggle: () => void;
  onRenamed: (to: string) => void;
  /** "Name it": the composer, with this model already chosen. */
  onNewName: (item: NameItem) => void;
  edit: (change: (draft: AliasDraft) => AliasDraft) => void;
  /**
   * "Exclude it on this key", for a model a key learned that a subscription also serves: written at once, as
   * Excluded models writes it. Absent: the key cannot take an exclusion here (the button is not offered).
   */
  onExclude?: (line: RouteLine, model: string) => void;
  /** Why an exclusion cannot be written now (edits not saved, a write running); null when it can. */
  excludeBlocked?: string | null;
  /**
   * "Stop keeping", for a model kept under its own name (`models.only-virtual-models.keep`): written at once.
   * Absent: the gateway has no such setting, and the button is not offered.
   */
  onUnkeep?: (name: string) => void;
  /** Why the setting cannot be written now; null when it can. */
  keepBlocked?: string | null;
  /** The model is being written (its Keep or Stop keeping). */
  keepWriting?: boolean;
  /** With the switch on, a model that stops being kept is refused at once: the button says so. */
  servedOnlyVirtual?: boolean;
  /**
   * The ids an account registers as this name with a thinking level (`opus(high)`), served through it:
   * not names of their own, so drawn here rather than on cards.
   */
  levels?: readonly string[];
  /**
   * No account registers this spelling, one registers it in another case (`b-coder` for `B-Coder`): a request for
   * it reaches that one through upstream's lower-case lookup and is served.
   */
  reaches?: string;
}

/** One name: its routes in the order they are tried, what needs a look, and its editor when open. */
export const NameCard = memo(function NameCard(props: NameCardProps) {
  const { t } = useTranslation();
  const { item, open, locked } = props;
  const meta = [
    item.accounts === 0
      ? props.reaches && item.lines.length === 0
        ? t('provimux.only_virtual_models.accounts_reaches', { name: props.reaches })
        : t('provimux.models.accounts_none')
      : t('provimux.models.accounts_count', { count: item.accounts }),
    item.requests !== null && item.requests > 0
      ? t('provimux.models.requests', { count: item.requests })
      : null,
  ].filter(Boolean);
  const [details, setDetails] = useState(false);
  const detailsId = `${props.id}-details`;

  return (
    <article
      id={props.id}
      className={styles.name}
      data-own={item.virtual || undefined}
      data-problem={item.problems.length > 0 || undefined}
      data-open={open || undefined}
      aria-label={item.name}
    >
      <header className={styles.nameHead}>
        <div className={styles.nameTitle}>
          <h3 className={styles.nameText}>{item.name}</h3>
          {item.fresh ? (
            <span className={styles.tag} data-tone="new">
              {t('provimux.models.tag_unsaved')}
            </span>
          ) : item.virtual && (item.aliased || !item.kept) ? (
            <span className={styles.tag} data-tone="own">
              {t('provimux.models.tag_virtual')}
            </span>
          ) : null}
          {item.kept && !item.fresh ? (
            <span
              className={styles.tag}
              data-tone="kept"
              title={t('provimux.only_virtual_models.kept_title', { name: item.name })}
            >
              {t('provimux.only_virtual_models.tag_kept')}
            </span>
          ) : null}
          {item.problems.length ? (
            <span className={styles.tag} data-tone="problem">
              <IconAlertTriangle size={12} />
              {t('provimux.models.tag_problem')}
            </span>
          ) : null}
          {props.excludedIn?.length ? (
            <ExcludedMark name={item.name} in={props.excludedIn} onShow={props.onShowExcluded} />
          ) : null}
          {item.paid !== null && paysPerToken(item.paid) ? (
            <span
              className={styles.tag}
              data-tone="paid"
              title={t('provimux.models.tag_paid_title')}
            >
              <IconAlertTriangle size={12} />
              {t('provimux.models.tag_paid')}
            </span>
          ) : null}
        </div>
        <p className={styles.nameMeta}>{meta.join(' · ')}</p>
        <div className={styles.nameActions}>
          <button
            type="button"
            className={styles.ghost}
            aria-expanded={details}
            aria-controls={detailsId}
            onClick={() => setDetails((shown) => !shown)}
          >
            {details ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />}
            {t('provimux.models.details')}
          </button>
          {!item.virtual ? (
            <button
              type="button"
              className={styles.ghost}
              disabled={locked}
              onClick={() => props.onNewName(item)}
            >
              <IconPlus size={13} />
              {t('provimux.models.make_virtual')}
            </button>
          ) : null}
          {item.kept && props.onUnkeep ? (
            <button
              type="button"
              className={styles.ghost}
              data-danger
              disabled={props.keepBlocked != null || props.keepWriting}
              aria-busy={props.keepWriting || undefined}
              aria-label={t('provimux.only_virtual_models.unkeep_label', { name: item.name })}
              title={
                props.keepBlocked ??
                t(
                  props.servedOnlyVirtual
                    ? 'provimux.only_virtual_models.unkeep_title_on'
                    : 'provimux.only_virtual_models.unkeep_title',
                  { name: item.name }
                )
              }
              onClick={() => props.onUnkeep!(item.name)}
            >
              <IconX size={13} />
              {t('provimux.only_virtual_models.unkeep')}
            </button>
          ) : null}
          <button
            type="button"
            className={styles.ghost}
            aria-expanded={open}
            onClick={props.onToggle}
          >
            <IconPencil size={13} />
            {item.virtual ? t('provimux.models.edit') : t('provimux.models.add_models')}
          </button>
        </div>
      </header>

      {item.lines.length === 0 ? (
        <p className={styles.noLines}>
          {props.reaches
            ? t('provimux.only_virtual_models.no_account_reaches', { name: props.reaches })
            : t('provimux.only_virtual_models.no_account')}
        </p>
      ) : null}
      {props.levels?.length ? (
        <p className={styles.noLines}>
          {t('provimux.only_virtual_models.levels', {
            ids: props.levels.join(', '),
            name: item.name,
          })}
        </p>
      ) : null}
      <ol
        className={styles.lines}
        aria-label={t('provimux.models.lines_label', { name: item.name })}
      >
        {item.lines
          .filter((line) => line.poolOf === null)
          .map((line) => (
            <Line
              key={line.key}
              line={line}
              pool={item.lines.filter((mate) => mate.poolOf === line.key)}
              name={item.name}
              routesKnown={props.routesKnown}
              offsetMs={props.offsetMs}
              locked={locked}
              edit={props.edit}
            />
          ))}
      </ol>
      {details ? <NameDetails id={detailsId} item={item} /> : null}

      {item.paid !== null && paysPerToken(item.paid) ? (
        <PaidOverlap
          item={item}
          locked={locked}
          edit={props.edit}
          onExclude={props.onExclude}
          excludeBlocked={props.excludeBlocked ?? null}
        />
      ) : null}

      {item.problems.includes('mixed') ? (
        <p className={styles.problem}>
          <IconAlertTriangle size={13} />
          <span>
            {t('provimux.models.problem_mixed', {
              name: item.name,
              models: [...new Set(item.lines.map((l) => l.upstream))].join(', '),
            })}
          </span>
        </p>
      ) : null}

      {open ? (
        <NameEditor
          item={item}
          draft={props.draft}
          entries={props.entries}
          routes={props.routes}
          others={props.others}
          edit={props.edit}
          onRenamed={props.onRenamed}
          onClose={props.onToggle}
        />
      ) : null}
    </article>
  );
});
